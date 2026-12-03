"""
schemas.py — Pydantic models (request bodies + API responses) for Project 5–7 (v2).
"""
from datetime import date, datetime
from typing import List, Optional

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

# "HH:MM" 24-hour, zero-padded (e.g. "05:30")
TIME_PATTERN = r"^([01]\d|2[0-3]):[0-5]\d$"
# lowercase letters, digits, underscore (e.g. "krishna_5to7")
USERNAME_PATTERN = r"^[a-z0-9_]{3,30}$"


# ---------- Auth ----------
class UserCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)           # display name
    username: str                                             # unique, lowercase
    email: EmailStr
    password: str = Field(min_length=6, max_length=72)        # bcrypt limit is 72 bytes

    @field_validator("username", mode="before")
    @classmethod
    def _clean_username(cls, v):
        return v.strip().lower().lstrip("@") if isinstance(v, str) else v

    @field_validator("username")
    @classmethod
    def _check_username(cls, v):
        import re
        if not re.match(USERNAME_PATTERN, v):
            raise ValueError("Username must be 3–30 characters: letters, numbers or underscore")
        return v


class LoginRequest(BaseModel):
    identifier: str = Field(min_length=1, max_length=255)     # email OR username
    password: str


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    username: str
    email: EmailStr
    avatar_path: Optional[str] = None      # relative URL, e.g. /media/avatar/3?v=17000
    current_streak: int
    longest_streak: int
    total_days: int
    total_minutes: int


class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class UsernameCheck(BaseModel):
    available: bool


class DeleteAccountRequest(BaseModel):
    confirm_username: str                  # user must type their own username


# ---------- Badges ----------
class BadgeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    badge_code: str
    badge_title: str
    unlocked_at: datetime


# ---------- Check-in ----------
class CheckinCreate(BaseModel):
    # Required only when the user did NOT tap "I'm Awake!" today (manual fallback).
    wakeup_time: Optional[str] = Field(default=None, pattern=TIME_PATTERN)
    workout_type: str = Field(min_length=1, max_length=100)
    duration_mins: int = Field(gt=0, le=600)
    fuel_note: Optional[str] = Field(default=None, max_length=255)
    extra_activity: Optional[str] = Field(default=None, max_length=100)
    description: Optional[str] = Field(default=None, max_length=1000)


class LogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    log_date: date
    day_number: int
    wakeup_time: str
    is_verified_5_to_7: bool
    wakeup_verified_live: bool
    wake_logged_at: Optional[datetime] = None
    is_complete: bool                       # False = only "I'm Awake!" so far
    workout_type: Optional[str] = None
    duration_mins: Optional[int] = None
    fuel_note: Optional[str] = None
    extra_activity: Optional[str] = None
    description: Optional[str] = None
    proof_path: Optional[str] = None
    kudos_count: int


class CheckinResponse(BaseModel):
    log: LogOut
    user: UserOut
    new_badges: List[BadgeOut] = []
    whatsapp_message: str
    whatsapp_url: str


class WakeUpResponse(BaseModel):
    log: LogOut
    user: UserOut


class TodayOut(BaseModel):
    """Always 200: log is null until the user taps 'I'm Awake!' or checks in."""
    log: Optional[LogOut] = None
    whatsapp_message: Optional[str] = None   # only once the workout is logged
    whatsapp_url: Optional[str] = None


class DeleteLogResponse(BaseModel):
    deleted: bool
    user: UserOut


# ---------- Leaderboard & Feed ----------
class LeaderboardEntry(BaseModel):
    rank: int
    user_id: int
    name: str
    username: str
    avatar_path: Optional[str] = None
    current_streak: int
    longest_streak: int
    total_days: int
    total_minutes: int
    badge_count: int


class FeedItem(BaseModel):
    id: int
    user_id: int
    user_name: str
    username: str
    avatar_path: Optional[str] = None
    log_date: date
    day_number: int
    wakeup_time: str
    is_verified_5_to_7: bool
    wakeup_verified_live: bool
    is_complete: bool                       # False = woke up, workout still pending
    workout_type: Optional[str] = None
    duration_mins: Optional[int] = None
    fuel_note: Optional[str] = None
    extra_activity: Optional[str] = None
    description: Optional[str] = None
    proof_path: Optional[str] = None
    kudos_count: int
