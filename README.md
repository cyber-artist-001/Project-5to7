# 🌅 Project 5–7 — Morning Fitness & Accountability Tracker

A simple, mobile-friendly web app built for the **Project 5–7** morning accountability group (started by Krishna Toshniwal). Instead of scrolling through cluttered WhatsApp messages, members can quickly log their morning wake-up times and workouts, track their daily streaks, earn badges, and share their progress back to WhatsApp in one tap.

---

## ✨ What You Can Do

- **Quick Account Access:** Sign up with your email and a unique username, log in using either one, and stay signed in on your phone.
- **5–7 AM Check-In & Streak Tracking:** Log your wake-up time and workout in seconds. Waking up between 5:00 AM and 7:00 AM automatically builds your daily streak—and taking Sunday off as a rest day won't break your streak.
- **Community Dashboard & Leaderboard:**
  - Track your personal streak, total active days, and total workout minutes.
  - See who else woke up early today on the live community wall and cheer them on with kudos.
  - Climb the leaderboard and unlock milestone badges (*Day 1 Starter*, *7-Day Early Bird*, *5 AM Club*, *500-Minute Club*, *Smart Fueler*).
- **1-Click WhatsApp Share:** Automatically formats your daily summary so you can copy or share it straight into the WhatsApp group.

---

## 🛠️ Built With

- **Backend:** Python (FastAPI)
- **Database:** SQLite (for local testing) & PostgreSQL (for live hosting)
- **Frontend:** HTML, CSS, and JavaScript

---

## 📂 Project Folders

```text
Project-5to7/
├── backend/         # Server logic, database setup, and streak/badge rules
├── css/             # Website styling and mobile layout
├── js/              # Interactive buttons, forms, and WhatsApp share formatter
├── index.html       # Main website page
└── README.md
