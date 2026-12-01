"""
database.py — SQLAlchemy engine + session setup for Project 5–7.

Local dev  : SQLite file `project5to7.db` (zero setup).
Production : set the DATABASE_URL env var (e.g. a Neon PostgreSQL URL).
"""
import os

from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker

SQLITE_URL = "sqlite:///./project5to7.db"

# Use DATABASE_URL if provided, otherwise fall back to local SQLite.
DATABASE_URL = os.getenv("DATABASE_URL", SQLITE_URL)

# Some hosts (and older Neon/Heroku-style URLs) give "postgres://",
# but SQLAlchemy 1.4+ requires "postgresql://".
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = DATABASE_URL.replace("postgres://", "postgresql://", 1)

# SQLite needs this flag because FastAPI serves requests across threads.
connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}

engine = create_engine(
    DATABASE_URL,
    connect_args=connect_args,
    pool_pre_ping=True,  # silently recycles dead connections (helps with serverless Postgres)
)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

# All ORM models inherit from this Base.
Base = declarative_base()


def get_db():
    """FastAPI dependency: yields a DB session and always closes it."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
