"""
main.py — FastAPI app for Project 5–7 (v2).

Run locally (from the backend/ folder):
    uvicorn main:app --reload --host 0.0.0.0 --port 8000
Interactive docs: http://127.0.0.1:8000/docs

v2 adds: username/email login, live "I'm Awake!" verification, workout extras,
avatar + proof photo uploads (served from /media), delete workout / account.
"""
import base64
import os
import time
import urllib.parse
from datetime import date, datetime, timedelta, timezone
from typing import List
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import Depends, FastAPI, File, HTTPException, Response, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError, jwt
from passlib.context import CryptContext
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

import models
import schemas
from database import Base, engine, get_db

# ------------------------------------------------------------------ setup
Base.metadata.create_all(bind=engine)  # creates tables on first run (does NOT alter old ones)

app = FastAPI(title="Project 5–7 API")

# Frontend is served separately, so allow cross-origin calls.
# TODO (production): replace "*" with your real frontend URL.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# ------------------------------------------------------------------ config
SECRET_KEY = os.getenv("SECRET_KEY", "dev-only-change-me")  # set a real one in production!
ALGORITHM = "HS256"
TOKEN_DAYS = 30  # long-lived so people stay logged in on mobile

# All "today" / wake-up checks use SERVER time in IST — never the phone's clock.
try:
    LOCAL_TZ = ZoneInfo(os.getenv("APP_TIMEZONE", "Asia/Kolkata"))
except ZoneInfoNotFoundError:  # tzdata missing -> fixed IST offset
    LOCAL_TZ = timezone(timedelta(hours=5, minutes=30))

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
bearer = HTTPBearer()

SUNDAY = 6                    # date.weekday(): Monday=0 ... Sunday=6
WINDOW_START, WINDOW_END = "05:00", "07:00"
MAX_IMAGE_BYTES = 600_000     # frontend compresses to ~150 KB; this is a safety cap

BADGES = {
    "first_step": "Day 1 Starter",
    "early_riser_7": "7-Day Early Bird",
    "five_am_club": "5 AM Club",
    "iron_lungs": "500-Minute Club",
    "hydration_pro": "Smart Fueler",
}


# ------------------------------------------------------------------ helpers
def today_local() -> date:
    return datetime.now(LOCAL_TZ).date()


def in_window(hhmm: str) -> bool:
    return WINDOW_START <= hhmm <= WINDOW_END  # zero-padded HH:MM compares correctly


def create_token(user_id: int) -> str:
    expires = datetime.now(timezone.utc) + timedelta(days=TOKEN_DAYS)
    return jwt.encode({"sub": str(user_id), "exp": expires}, SECRET_KEY, algorithm=ALGORITHM)


def get_current_user(
    creds: HTTPAuthorizationCredentials = Depends(bearer),
    db: Session = Depends(get_db),
) -> models.User:
    """Reads 'Authorization: Bearer <token>' and returns the logged-in user."""
    err = HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired token")
    try:
        payload = jwt.decode(creds.credentials, SECRET_KEY, algorithms=[ALGORITHM])
        user_id = int(payload["sub"])
    except (JWTError, KeyError, ValueError):
        raise err
    user = db.get(models.User, user_id)
    if not user:
        raise err
    return user


def done(uid: int):
    """Filter for a user's COMPLETED logs (workout submitted, not just 'I'm Awake!')."""
    return (models.DailyLog.user_id == uid, models.DailyLog.workout_type.isnot(None))


def today_log(db: Session, user: models.User):
    return db.query(models.DailyLog).filter(
        models.DailyLog.user_id == user.id, models.DailyLog.log_date == today_local()).first()


# ------------------------------------------------------------------ streak logic
def gap_ok(earlier: date, later: date) -> bool:
    """
    True if the streak survives between two dates.
    Consecutive days always count. A single skipped day counts ONLY if it was
    a Sunday (rest-day grace): Saturday -> Monday keeps the streak alive.
    """
    delta = (later - earlier).days
    if delta in (0, 1):
        return True
    return delta == 2 and (earlier + timedelta(days=1)).weekday() == SUNDAY


def recalc_streak(db: Session, user: models.User, today: date) -> None:
    """
    Recomputes current_streak from completed + verified logs (self-healing, so
    edits, deletes and missed days are always handled correctly).
    """
    dates = [
        d for (d,) in db.query(models.DailyLog.log_date)
        .filter(*done(user.id), models.DailyLog.is_verified_5_to_7.is_(True))
        .order_by(models.DailyLog.log_date.desc())
    ]
    streak = 0
    if dates and gap_ok(dates[0], today):  # latest verified day must still be "alive"
        streak = 1
        for newer, older in zip(dates, dates[1:]):
            if gap_ok(older, newer):
                streak += 1
            else:
                break
    user.current_streak = streak
    user.longest_streak = max(user.longest_streak, streak)


def sync_user_stats(db: Session, user: models.User, today: date) -> None:
    """Refreshes totals + streak on the user row (call after db.flush())."""
    user.total_days = db.query(func.count(models.DailyLog.id)).filter(*done(user.id)).scalar() or 0
    user.total_minutes = db.query(func.coalesce(func.sum(models.DailyLog.duration_mins), 0)) \
        .filter(*done(user.id)).scalar() or 0
    recalc_streak(db, user, today)


def next_day_number(db: Session, uid: int) -> int:
    """Personal Day # = highest completed Day # so far + 1 (stays tidy after deletes)."""
    return (db.query(func.max(models.DailyLog.day_number)).filter(*done(uid)).scalar() or 0) + 1


# ------------------------------------------------------------------ badges
def award_badges(db: Session, user: models.User) -> List[models.UserBadge]:
    """Checks all 5 badge rules and returns the ones newly unlocked."""
    have = {b.badge_code for b in user.badges}
    uid = user.id
    logs = db.query(func.count(models.DailyLog.id)).filter(*done(uid))

    five_am = logs.filter(models.DailyLog.wakeup_time >= "05:00",
                          models.DailyLog.wakeup_time <= "05:30").scalar()
    fueled = logs.filter(models.DailyLog.fuel_note.isnot(None),
                         models.DailyLog.fuel_note != "").scalar()

    earned = {
        "first_step": user.total_days >= 1,
        "early_riser_7": user.current_streak >= 7,
        "five_am_club": five_am >= 3,
        "iron_lungs": user.total_minutes >= 500,
        "hydration_pro": fueled >= 5,
    }

    new = []
    for code, ok in earned.items():
        if ok and code not in have:
            badge = models.UserBadge(user_id=uid, badge_code=code, badge_title=BADGES[code])
            db.add(badge)
            new.append(badge)
    return new


# ------------------------------------------------------------------ WhatsApp bridge
def build_whatsapp(log: models.DailyLog, user: models.User):
    """Returns (message, wa.me link) in the group's format (+ optional extras)."""
    tag = "⚡ Live-Verified" if log.wakeup_verified_live else "Manual Log"
    lines = [
        f"DAY {log.day_number} — PROJECT 5 TO 7 🌅",
        f"Wake up time: {log.wakeup_time} ({tag})",
        f"Workout: {log.duration_mins} mins ({log.workout_type})",
    ]
    if log.extra_activity and log.extra_activity != "None":
        lines.append(f"Extras: {log.extra_activity}")
    if log.description:
        lines.append(f"Notes: {log.description}")
    lines.append(f"Fuel: {log.fuel_note or 'None'}")
    lines.append(f"Streak: {user.current_streak} Days 🔥 | STAY HARD 💪")
    message = "\n".join(lines)
    return message, "https://wa.me/?text=" + urllib.parse.quote(message)


def checkin_response(log, user, new_badges):
    message, url = build_whatsapp(log, user)
    return {"log": log, "user": user, "new_badges": new_badges,
            "whatsapp_message": message, "whatsapp_url": url}


# ------------------------------------------------------------------ image helpers
def sniff_image(data: bytes):
    """Detects the real image type from magic bytes (never trust the filename)."""
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def upload_to_data_url(file: UploadFile) -> str:
    """Validates an uploaded image and returns it as a data-URL string."""
    data = file.file.read(MAX_IMAGE_BYTES + 1)
    if len(data) > MAX_IMAGE_BYTES:
        raise HTTPException(413, "Image too large (max ~600 KB). Please try a smaller photo.")
    mime = sniff_image(data)
    if not mime:
        raise HTTPException(415, "Only JPEG, PNG or WebP images are allowed")
    return f"data:{mime};base64,{base64.b64encode(data).decode()}"


def image_response(data_url):
    """Turns a stored data-URL back into image bytes. ?v=<version> makes caching safe."""
    if not data_url:
        raise HTTPException(404, "No image")
    header, b64 = data_url.split(",", 1)
    return Response(
        content=base64.b64decode(b64),
        media_type=header[5:].split(";")[0],
        headers={"Cache-Control": "public, max-age=31536000, immutable",
                 "X-Content-Type-Options": "nosniff"},
    )


# ------------------------------------------------------------------ auth routes
@app.post("/auth/register", response_model=schemas.Token, status_code=201)
def register(data: schemas.UserCreate, db: Session = Depends(get_db)):
    email = data.email.lower()
    if db.query(models.User).filter(models.User.username == data.username).first():
        raise HTTPException(400, "Username already taken")
    if db.query(models.User).filter(models.User.email == email).first():
        raise HTTPException(400, "Email already registered")
    user = models.User(name=data.name.strip(), username=data.username, email=email,
                       password_hash=pwd_context.hash(data.password))
    db.add(user)
    try:
        db.commit()
    except IntegrityError:  # two people grabbed the same username/email at once
        db.rollback()
        raise HTTPException(400, "Username or email already taken")
    db.refresh(user)
    return {"access_token": create_token(user.id), "user": user}


@app.get("/auth/username-available", response_model=schemas.UsernameCheck)
def username_available(username: str, db: Session = Depends(get_db)):
    """Live check for the sign-up form."""
    u = username.strip().lower().lstrip("@")
    import re
    if not re.match(schemas.USERNAME_PATTERN, u):
        return {"available": False}
    return {"available": not db.query(models.User).filter(models.User.username == u).first()}


@app.post("/auth/login", response_model=schemas.Token)
def login(data: schemas.LoginRequest, db: Session = Depends(get_db)):
    """`identifier` can be an email OR a username (usernames can't contain '@')."""
    ident = data.identifier.strip().lower()
    if "@" not in ident:
        ident = ident.lstrip("@")  # allow typing "@krishna_5to7"
    column = models.User.email if "@" in ident else models.User.username
    user = db.query(models.User).filter(column == ident).first()
    if not user or not pwd_context.verify(data.password, user.password_hash):
        raise HTTPException(401, "Incorrect username/email or password")
    return {"access_token": create_token(user.id), "user": user}


@app.get("/me", response_model=schemas.UserOut)
def me(user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    recalc_streak(db, user, today_local())  # resets a stale streak after missed days
    db.commit()
    return user


@app.get("/me/badges", response_model=List[schemas.BadgeOut])
def my_badges(user: models.User = Depends(get_current_user)):
    return user.badges


# ------------------------------------------------------------------ profile: avatar + delete account
@app.post("/users/me/avatar", response_model=schemas.UserOut)
def set_avatar(file: UploadFile = File(...),
               user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    user.avatar_url = upload_to_data_url(file)
    user.avatar_version = int(time.time())  # new version -> browsers fetch the new image
    db.commit()
    db.refresh(user)
    return user


@app.delete("/users/me/avatar", response_model=schemas.UserOut)
def remove_avatar(user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    user.avatar_url = None
    user.avatar_version = 0
    db.commit()
    db.refresh(user)
    return user


@app.delete("/users/me", status_code=204)
def delete_account(data: schemas.DeleteAccountRequest,
                   user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Deletes the user + all their logs and badges (cascade). Must type own username."""
    if data.confirm_username.strip().lower().lstrip("@") != user.username:
        raise HTTPException(400, "Username confirmation does not match")
    db.delete(user)
    db.commit()
    return Response(status_code=204)


# ------------------------------------------------------------------ media (public images)
@app.get("/media/avatar/{user_id}")
def media_avatar(user_id: int, db: Session = Depends(get_db)):
    row = db.query(models.User.avatar_url).filter(models.User.id == user_id).first()
    return image_response(row[0] if row else None)


@app.get("/media/proof/{log_id}")
def media_proof(log_id: int, db: Session = Depends(get_db)):
    row = db.query(models.DailyLog.proof_image_url).filter(models.DailyLog.id == log_id).first()
    return image_response(row[0] if row else None)


# ------------------------------------------------------------------ stage 1: live wake-up
@app.post("/logs/wake-up", response_model=schemas.WakeUpResponse)
def wake_up(user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    """
    "I'm Awake!" tap. Uses the SERVER's IST clock (the phone's clock is never trusted).
    Only counts inside 05:00–07:00. Creates today's partial log (no workout yet).
    """
    now = datetime.now(LOCAL_TZ)
    hhmm = now.strftime("%H:%M")
    if not in_window(hhmm):
        raise HTTPException(
            400, f"Live wake-up only counts between 5:00 and 7:00 AM IST (it's {hhmm} now). "
                 "You can still log your workout manually.")

    log = today_log(db, user)
    if log and not log.wakeup_verified_live:
        raise HTTPException(409, "You already checked in manually today")
    if not log:  # re-tapping later never overwrites the first tap
        log = models.DailyLog(
            user_id=user.id, log_date=now.date(), day_number=next_day_number(db, user.id),
            wakeup_time=hhmm, is_verified_5_to_7=True,
            wakeup_verified_live=True, wake_logged_at=now,
        )
        db.add(log)
        db.commit()
        db.refresh(log)
    return {"log": log, "user": user}


# ------------------------------------------------------------------ stage 2: workout check-in
@app.post("/checkin", response_model=schemas.CheckinResponse)
def checkin(data: schemas.CheckinCreate,
            user: models.User = Depends(get_current_user),
            db: Session = Depends(get_db)):
    """
    Completes today's log (or creates it / updates it).
    - Tapped "I'm Awake!" earlier: wake time + live badge are kept.
    - Didn't tap: `wakeup_time` is required, and the log is marked Manual.
    """
    today = today_local()
    log = today_log(db, user)
    live = bool(log and log.wakeup_verified_live)

    if not live and not data.wakeup_time:
        raise HTTPException(422, "wakeup_time is required when you didn't tap 'I'm Awake!'")

    fuel = (data.fuel_note or "").strip() or None
    extra = (data.extra_activity or "").strip()
    extra = None if extra in ("", "None") else extra
    desc = (data.description or "").strip() or None

    if not log:
        log = models.DailyLog(user_id=user.id, log_date=today,
                              day_number=next_day_number(db, user.id),
                              wakeup_time=data.wakeup_time)
        db.add(log)
    if not live:  # manual entry decides the wake time + verification
        log.wakeup_time = data.wakeup_time
        log.is_verified_5_to_7 = in_window(data.wakeup_time)
        log.wakeup_verified_live = False

    log.workout_type = data.workout_type.strip()
    log.duration_mins = data.duration_mins
    log.fuel_note = fuel
    log.extra_activity = extra
    log.description = desc

    db.flush()                       # autoflush is off, so flush before counting
    sync_user_stats(db, user, today)
    new_badges = award_badges(db, user)
    db.commit()
    db.refresh(log)
    db.refresh(user)
    return checkin_response(log, user, new_badges)


@app.get("/logs/today", response_model=schemas.TodayOut)
def logs_today(user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Always 200 (no more red 404s in the console). `log` is null before any activity."""
    log = today_log(db, user)
    if not log:
        return {"log": None}
    if not log.is_complete:  # woke up, workout still pending -> nothing to share yet
        return {"log": log}
    message, url = build_whatsapp(log, user)
    return {"log": log, "whatsapp_message": message, "whatsapp_url": url}


@app.post("/logs/{log_id}/proof", response_model=schemas.LogOut)
def upload_proof(log_id: int, file: UploadFile = File(...),
                 user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Attach a (frontend-compressed) workout proof photo to YOUR log."""
    log = db.get(models.DailyLog, log_id)
    if not log:
        raise HTTPException(404, "Log not found")
    if log.user_id != user.id:
        raise HTTPException(403, "You can only edit your own workouts")
    log.proof_image_url = upload_to_data_url(file)
    log.proof_version = int(time.time())
    db.commit()
    db.refresh(log)
    return log


@app.delete("/logs/{log_id}", response_model=schemas.DeleteLogResponse)
def delete_log(log_id: int, user: models.User = Depends(get_current_user),
               db: Session = Depends(get_db)):
    """Delete one of YOUR workouts; totals and streak are recalculated."""
    log = db.get(models.DailyLog, log_id)
    if not log:
        raise HTTPException(404, "Log not found")
    if log.user_id != user.id:
        raise HTTPException(403, "You can only delete your own workouts")
    db.delete(log)
    db.flush()
    sync_user_stats(db, user, today_local())
    db.commit()
    db.refresh(user)
    return {"deleted": True, "user": user}


# ------------------------------------------------------------------ leaderboard & feed
@app.get("/leaderboard", response_model=List[schemas.LeaderboardEntry])
def leaderboard(db: Session = Depends(get_db), _: models.User = Depends(get_current_user)):
    today = today_local()
    users = db.query(models.User).all()
    for u in users:                  # keep streaks honest for people who stopped logging
        recalc_streak(db, u, today)
    db.commit()
    users.sort(key=lambda u: (u.current_streak, u.total_days, u.total_minutes), reverse=True)
    return [
        {"rank": i, "user_id": u.id, "name": u.name, "username": u.username,
         "avatar_path": u.avatar_path, "current_streak": u.current_streak,
         "longest_streak": u.longest_streak, "total_days": u.total_days,
         "total_minutes": u.total_minutes, "badge_count": len(u.badges)}
        for i, u in enumerate(users, start=1)
    ]


@app.get("/feed", response_model=List[schemas.FeedItem])
def feed(limit: int = 50, today_only: bool = False, db: Session = Depends(get_db),
         _: models.User = Depends(get_current_user)):
    """
    Latest check-ins from everyone. Includes today's 'woke up, workout pending'
    rows (is_complete = false) so the group sees who is already up.
    today_only=true -> only the SERVER's "today" (IST), so phone clocks never matter.
    """
    L, U = models.DailyLog, models.User
    q = db.query(L, U).join(U, U.id == L.user_id)
    if today_only:
        q = q.filter(L.log_date == today_local())
    else:
        q = q.filter((L.workout_type.isnot(None)) | (L.log_date == today_local()))
    rows = q.order_by(L.log_date.desc(), L.id.desc()).limit(min(limit, 100)).all()
    return [
        {"id": l.id, "user_id": u.id, "user_name": u.name, "username": u.username,
         "avatar_path": u.avatar_path, "log_date": l.log_date, "day_number": l.day_number,
         "wakeup_time": l.wakeup_time, "is_verified_5_to_7": l.is_verified_5_to_7,
         "wakeup_verified_live": l.wakeup_verified_live, "is_complete": l.is_complete,
         "workout_type": l.workout_type, "duration_mins": l.duration_mins,
         "fuel_note": l.fuel_note, "extra_activity": l.extra_activity,
         "description": l.description, "proof_path": l.proof_path,
         "kudos_count": l.kudos_count}
        for l, u in rows
    ]


@app.post("/feed/{log_id}/kudos")
def give_kudos(log_id: int, db: Session = Depends(get_db), _: models.User = Depends(get_current_user)):
    """Atomic +1 kudos. (v1 has no per-user tracking, so repeat taps stack.)"""
    updated = db.query(models.DailyLog).filter(models.DailyLog.id == log_id).update(
        {models.DailyLog.kudos_count: models.DailyLog.kudos_count + 1})
    if not updated:
        raise HTTPException(404, "Log not found")
    db.commit()
    return {"kudos_count": db.get(models.DailyLog, log_id).kudos_count}
