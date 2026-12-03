# 🌅 Project 5–7 — Morning Fitness & Accountability Tracker
 
A simple, mobile-friendly web app built for the **Project 5–7** morning accountability group (started by Krishna Toshniwal). Instead of scrolling through cluttered WhatsApp messages, members can quickly log their morning wake-up times and workouts, track their daily streaks, earn badges, and share their progress back to WhatsApp in one tap.
 
## ✨ What You Can Do
 
- **Quick Account Access:** Sign up with a display name, a unique username and your email. Log in with either the username or the email, with a show/hide password eye, and stay signed in on your phone.
- **⚡ Live Wake-Up Verification:** Tap **I'm Awake!** between 5:00 and 7:00 AM (IST, checked on the server clock) for a **Live-Verified** badge. Forgot to tap? Log your workout manually and it shows as **Manual Log**.
- **5–7 AM Check-In & Streak Tracking:** Log your workout in seconds. Waking up between 5:00 and 7:00 AM builds your daily streak. Taking Sunday off as a rest day won't break your streak.
- **Workout Extras & Photos:** Add recovery extras (sun bath, pranayam, cold shower…), workout notes, a proof photo, and a profile photo. Photos are compressed on your phone before upload.
- **Community Dashboard & Leaderboard:**
  - Track your personal streak, total active days, and total workout minutes.
  - See who else woke up early today on the live community wall and cheer them on with kudos.
  - Climb the leaderboard and unlock milestone badges:
    - 🏅 Day 1 Starter
    - 🐦 7-Day Early Bird
    - 🌅 5 AM Club
    - 💪 500-Minute Club
    - 🥗 Smart Fueler
- **Your Data, Your Control:** Delete a workout (stats are recalculated) or delete your whole account from Profile & Settings.
- **1-Click WhatsApp Share:** Automatically formats your daily summary so you can share it straight into the WhatsApp group.
 
## 🛠️ Built With
 
| Component | Technology |
| :--- | :--- |
| **Backend** | Python (FastAPI) |
| **Database** | SQLite (local testing) & PostgreSQL (live hosting) |
| **Frontend** | HTML, CSS, and JavaScript |
 
## 📂 Project Structure
 
```text
Project-5to7/
├── backend/    # Server logic, database setup, and streak/badge rules
├── css/        # Website styling and mobile layout
├── js/         # Interactive buttons, forms, image compressor, WhatsApp share
├── index.html  # Main website page
└── README.md   # Project documentation
```
 
## 🚀 How to Run It
 
### 1. Start the Backend Server
 
```bash
cd backend
python -m venv venv
source venv/bin/activate        # Windows: venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```
 
Interactive API docs: `http://127.0.0.1:8000/docs`
 
> Upgrading from an older version? Delete the old `backend/project5to7.db` once so the new tables are created.
 
### 2. Open the Website
 
In a second terminal, from the project root:
 
```bash
python -m http.server 5500
```
 
Open `http://127.0.0.1:5500`.
 
**GitHub Codespaces:** set ports `8000` and `5500` to **Public** in the Ports tab, then open the forwarded `5500` URL. The frontend finds the API automatically.
 
## 🔧 Configuration (environment variables)
 
| Variable | Purpose | Default |
| :--- | :--- | :--- |
| `SECRET_KEY` | Signs login tokens — **set a long random value in production** | `dev-only-change-me` |
| `DATABASE_URL` | PostgreSQL URL (e.g. Neon). Leave empty for local SQLite | local SQLite file |
| `APP_TIMEZONE` | Timezone for "today" and the 5–7 AM window | `Asia/Kolkata` |
 
## 🙌 Credits
 
* **Concept & Community Lead:** Krishna Toshniwal
* **Developed by:** Siddhesh Bhoir
 
<p align="center">
  🌅 <strong>Wake Up Early. Stay Consistent. Grow Together.</strong> 💪
</p>
 