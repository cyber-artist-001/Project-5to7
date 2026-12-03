"""
models.py — SQLAlchemy ORM models for Project 5–7 (v2).

Tables: users, daily_logs, user_badges

v2 changes
- users:       + username, avatar_url, avatar_version
- daily_logs:  + wakeup_verified_live, wake_logged_at, extra_activity,
                 description, proof_image_url, proof_version
               workout_type / duration_mins are now NULLABLE so the
               "I'm Awake!" tap can create a partial log before the workout.

Images are stored as compressed data-URL text in the DB (survives free-tier
hosts that wipe disk). They are `deferred`, so list queries (feed, leaderboard)
never load the heavy blobs. The API exposes light URLs via the *_path
properties below; the picture itself is served by /media/... endpoints.
"""
from datetime import datetime, timezone

from sqlalchemy import (
    Boolean, Column, Date, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
)
from sqlalchemy.orm import deferred, relationship

from database import Base


def utcnow():
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), nullable=False)                       # display name
    username = Column(String(30), unique=True, index=True, nullable=False)  # lowercase a-z0-9_
    email = Column(String(255), unique=True, index=True, nullable=False)
    password_hash = Column(String(255), nullable=False)

    # Profile photo: data-URL text (deferred) + a tiny version number for cache-busting.
    avatar_url = deferred(Column(Text, nullable=True))
    avatar_version = Column(Integer, default=0, nullable=False)      # 0 = no avatar

    # Running stats (updated on every check-in / delete)
    current_streak = Column(Integer, default=0, nullable=False)
    longest_streak = Column(Integer, default=0, nullable=False)
    total_days = Column(Integer, default=0, nullable=False)
    total_minutes = Column(Integer, default=0, nullable=False)

    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    logs = relationship("DailyLog", back_populates="user", cascade="all, delete-orphan")
    badges = relationship("UserBadge", back_populates="user", cascade="all, delete-orphan")

    @property
    def avatar_path(self):
        """Relative URL of the avatar image, or None."""
        return f"/media/avatar/{self.id}?v={self.avatar_version}" if self.avatar_version else None


class DailyLog(Base):
    __tablename__ = "daily_logs"
    # One log per user per day (updates to today's log reuse the same row).
    __table_args__ = (UniqueConstraint("user_id", "log_date", name="uq_user_logdate"),)

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)

    log_date = Column(Date, nullable=False, index=True)    # serialises as YYYY-MM-DD
    day_number = Column(Integer, nullable=False)           # the user's personal "Day #"

    # --- Stage 1: wake-up ---
    wakeup_time = Column(String(5), nullable=False)        # "HH:MM", 24-hour
    is_verified_5_to_7 = Column(Boolean, default=False, nullable=False)
    wakeup_verified_live = Column(Boolean, default=False, nullable=False)  # True = "I'm Awake!" tap
    wake_logged_at = Column(DateTime(timezone=True), nullable=True)        # server IST time of the tap

    # --- Stage 2: workout (NULL until the workout is submitted) ---
    workout_type = Column(String(100), nullable=True)
    duration_mins = Column(Integer, nullable=True)
    fuel_note = Column(String(255), nullable=True)         # pre-workout fuel / hydration
    extra_activity = Column(String(100), nullable=True)    # "Cold Shower", "Meditation", ...
    description = Column(Text, nullable=True)              # free-form workout notes

    proof_image_url = deferred(Column(Text, nullable=True))  # data-URL text (deferred)
    proof_version = Column(Integer, default=0, nullable=False)  # 0 = no proof photo

    kudos_count = Column(Integer, default=0, nullable=False)

    user = relationship("User", back_populates="logs")

    @property
    def is_complete(self):
        """False while the log is only an 'I'm Awake!' tap with no workout yet."""
        return self.workout_type is not None

    @property
    def proof_path(self):
        return f"/media/proof/{self.id}?v={self.proof_version}" if self.proof_version else None


class UserBadge(Base):
    __tablename__ = "user_badges"
    # A badge can only be unlocked once per user.
    __table_args__ = (UniqueConstraint("user_id", "badge_code", name="uq_user_badge"),)

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)

    badge_code = Column(String(50), nullable=False)        # e.g. "first_step"
    badge_title = Column(String(100), nullable=False)      # e.g. "Day 1 Starter"
    unlocked_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    user = relationship("User", back_populates="badges")
