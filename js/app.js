/* ==========================================================
   PROJECT 5–7 — app.js (Vanilla ES6+)
   Field names + routes match backend/main.py & schemas.py
   ========================================================== */

/* ---------- 1. CONFIG ---------- */
const API_BASE_URL = location.hostname.endsWith(".app.github.dev")
  ? `https://${location.hostname.replace(/-\d+\./, "-8000.")}`
  : "http://127.0.0.1:8000";

const ENDPOINTS = {
  register: "/auth/register",                  // POST {name, username, email, password} -> {access_token, token_type, user}
  login: "/auth/login",                     // POST {identifier, password} (email OR username) -> same
  usernameCheck: "/auth/username-available", // GET ?username=x -> {available}
  me: "/me",                             // GET  -> UserOut
  badges: "/me/badges",                      // GET  -> [{badge_code, badge_title, unlocked_at}]
  leaderboard: "/leaderboard",                   // GET  -> [LeaderboardEntry]
  checkin: "/checkin",                        // POST {wakeup_time, workout_type, duration_mins, fuel_note}
  logsToday: "/logs/today",                    // GET  -> {log|null, whatsapp_message?, whatsapp_url?} (always 200)
  feed: "/feed?limit=100",                 // GET  -> [FeedItem]
  kudos: (id) => `/feed/${id}/kudos`        // POST -> {kudos_count}
};

const STORAGE = { token: "p57_token", user: "p57_user" };

/* ---------- 2. DOM HELPERS ---------- */
const $ = (id) => document.getElementById(id);
const show = (el) => el.classList.remove("hidden");
const hide = (el) => el.classList.add("hidden");

// Tiny DOM builder: user text always goes through textContent (never innerHTML)
function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = String(text);
  return n;
}

function toast(msg, isError = false) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.toggle("err", isError);
  show(t);
  clearTimeout(toast._t);
  toast._t = setTimeout(() => hide(t), 2800);
}

// Today as YYYY-MM-DD in the phone's local time (matches backend's IST for the group)
function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/* ---------- 2b. UI EFFECTS (count-up, ring, avatars, confetti) ---------- */
const prefersReducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

// Animates a number inside `el` from its last value to `to`
function countUp(el, to, ms = 900) {
  to = Number(to) || 0;
  const from = el._v ?? 0;
  el._v = to;
  if (prefersReducedMotion || from === to) { el.textContent = to; return; }
  const t0 = performance.now();
  (function tick(now) {
    const k = Math.min((now - t0) / ms, 1);
    el.textContent = Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3)));
    if (k < 1) requestAnimationFrame(tick);
  })(t0);
}

// Streak ring: fills toward the 7-day goal (circumference of r=52 is ~327)
const RING_GOAL = 7, RING_LEN = 327;
function setRing(streak) {
  const offset = RING_LEN * (1 - Math.min(streak / RING_GOAL, 1));
  requestAnimationFrame(() => requestAnimationFrame(() =>
    $("ringFill").style.setProperty("--ring-offset", offset)));
}

// Avatar: gradient circle with initials; hue is derived from the name
function makeAvatar(name, large = false) {
  const words = String(name || "?").trim().split(/\s+/);
  const initials = ((words[0] || "?")[0] + (words.length > 1 ? words[words.length - 1][0] : "")).toUpperCase();
  let h = 0;
  for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) % 360;
  const a = el("div", "avatar" + (large ? " lg" : ""), initials);
  a.style.setProperty("--h", h);
  return a;
}

// Confetti: CSS-animated pieces dropped into #confettiLayer
function confetti(count = 80) {
  if (prefersReducedMotion) return;
  const layer = $("confettiLayer");
  const colors = ["#ffd23f", "#ff9933", "#f2572b", "#2f7bff", "#ffffff"];
  for (let i = 0; i < count; i++) {
    const p = el("i", "confetti-piece");
    p.style.left = Math.random() * 100 + "%";
    p.style.background = colors[i % colors.length];
    p.style.setProperty("--x", (Math.random() * 240 - 120) + "px");
    p.style.setProperty("--rot", (Math.random() * 1080 - 540) + "deg");
    p.style.setProperty("--dur", (2 + Math.random() * 1.6) + "s");
    p.style.setProperty("--delay", (Math.random() * 0.4) + "s");
    layer.append(p);
  }
  setTimeout(() => layer.replaceChildren(), 4500);
}

/* ---------- 3. SESSION (localStorage) ---------- */
const getToken = () => localStorage.getItem(STORAGE.token);
const getUser = () => JSON.parse(localStorage.getItem(STORAGE.user) || "null");
function saveSession(token, user) {
  if (token) localStorage.setItem(STORAGE.token, token);
  if (user) localStorage.setItem(STORAGE.user, JSON.stringify(user));
}
function clearSession() {
  localStorage.removeItem(STORAGE.token);
  localStorage.removeItem(STORAGE.user);
}

/* ---------- 4. API WRAPPER ---------- */
async function api(path, { method = "GET", body, auth = true } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (auth && getToken()) headers.Authorization = `Bearer ${getToken()}`;

  let res;
  try {
    res = await fetch(API_BASE_URL + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  } catch (err) {
    console.error("Request failed:", err);
    throw new Error("Can't reach the server. Check your connection.");
  }

  // 401 = bad/expired token, 403 = no token (FastAPI HTTPBearer)
  if (auth && (res.status === 401 || res.status === 403)) {
    logout();
    throw new Error("Session expired. Please log in again.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const d = data.detail; // string, or list of {msg} for validation errors
    const err = new Error(Array.isArray(d) ? d.map((e) => e.msg).join(", ") : d || "Something went wrong");
    err.status = res.status;
    throw err;
  }
  return data;
}

/* ---------- 5. AUTH FLOW ---------- */
let authMode = "login";

function setAuthMode(mode) {
  authMode = mode;
  const reg = mode === "register";
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.mode === mode));

  // Login shows ONE identifier field; Sign Up shows name + username + email.
  $("loginIdField").classList.toggle("hidden", reg);
  ["nameField", "usernameField", "emailField"].forEach((id) => $(id).classList.toggle("hidden", !reg));
  // Hidden fields must not be "required", or the browser blocks the submit.
  $("authIdentifier").required = !reg;
  ["authName", "authUsername", "authEmail"].forEach((id) => { $(id).required = reg; });

  $("authSubmit").textContent = reg ? "Create Account" : "Login";
  $("authPassword").autocomplete = reg ? "new-password" : "current-password";
  resetPasswordToggle();
  hide($("authError"));
}

/* ----- password show/hide (works for any .pw-toggle[data-target]) ----- */
function togglePassword(btn) {
  const input = $(btn.dataset.target);
  const wasShown = input.type === "text";
  input.type = wasShown ? "password" : "text";
  btn.setAttribute("aria-pressed", String(!wasShown));
  btn.setAttribute("aria-label", wasShown ? "Show password" : "Hide password");
}

function resetPasswordToggle() {
  $("authPassword").type = "password";
  document.querySelectorAll(".pw-toggle").forEach((b) => {
    b.setAttribute("aria-pressed", "false");
    b.setAttribute("aria-label", "Show password");
  });
}

/* ----- live username check on the sign-up form ----- */
const USERNAME_HINT = "3–30 characters: letters, numbers, underscore";
let usernameTimer;

function setUsernameHint(text, state = "") {
  const h = $("usernameHint");
  h.textContent = text;
  h.className = "field-hint" + (state ? " " + state : "");
}

function handleUsernameInput() {
  const input = $("authUsername");
  input.value = input.value.toLowerCase().replace(/[^a-z0-9_]/g, "");   // same rule as backend
  const u = input.value;
  clearTimeout(usernameTimer);
  if (!u) return setUsernameHint(USERNAME_HINT);
  if (u.length < 3) return setUsernameHint("At least 3 characters", "no");
  setUsernameHint("Checking…");
  usernameTimer = setTimeout(async () => {                              // debounce: wait for typing to pause
    try {
      const r = await api(`${ENDPOINTS.usernameCheck}?username=${encodeURIComponent(u)}`, { auth: false });
      if ($("authUsername").value !== u) return;                        // user kept typing: ignore stale answer
      setUsernameHint(r.available ? `✅ @${u} is available` : `❌ @${u} is already taken`, r.available ? "ok" : "no");
    } catch (_) { setUsernameHint(USERNAME_HINT); }
  }, 400);
}

async function handleAuth(e) {
  e.preventDefault();
  const btn = $("authSubmit");
  btn.disabled = true;
  hide($("authError"));
  try {
    const password = $("authPassword").value;
    const payload = authMode === "login"
      ? { identifier: $("authIdentifier").value.trim(), password }          // email OR username
      : {
        name: $("authName").value.trim(),
        username: $("authUsername").value.trim(),
        email: $("authEmail").value.trim(),
        password
      };

    const data = await api(authMode === "login" ? ENDPOINTS.login : ENDPOINTS.register,
      { method: "POST", body: payload, auth: false });
    saveSession(data.access_token, data.user);   // Token = {access_token, token_type, user}
    $("authForm").reset();
    setUsernameHint(USERNAME_HINT);
    resetPasswordToggle();
    await enterDashboard();
  } catch (err) {
    $("authError").textContent = err.message;
    show($("authError"));
  } finally {
    btn.disabled = false;
  }
}

function logout() {
  clearSession();
  todayLog = null;
  hide($("dashboardView")); hide($("leaderboardView")); hide($("bottomNav"));
  hide($("logoutBtn")); hide($("whatsappBtn"));
  show($("authView"));
}

/* ---------- 6. DASHBOARD & STATS ---------- */
let todayLog = null; // today's log (if already checked in)

function renderStats(u) {
  $("userName").textContent = u.name || "Athlete";
  countUp($("statStreak"), u.current_streak ?? 0);
  setRing(u.current_streak ?? 0);
  countUp($("statMinutes"), u.total_minutes ?? 0);
  // Personal Day #: today's day_number if checked in, otherwise the upcoming one
  countUp($("statDay"), todayLog ? todayLog.day_number : (u.total_days ?? 0) + 1);
  $("openCheckinBtn").textContent = todayLog && todayLog.is_complete ? "✏️ Update Today's Workout" : "+ Log Today's Workout";
}

// The 5 badge rules (codes/titles match BADGES in main.py)
const BADGE_CATALOG = [
  { code: "first_step", icon: "🌱", title: "Day 1 Starter", hint: "Complete your first check-in" },
  { code: "early_riser_7", icon: "🐦", title: "7-Day Early Bird", hint: "7-day verified 5–7 AM streak" },
  { code: "five_am_club", icon: "🌅", title: "5 AM Club", hint: "3 check-ins between 5:00 and 5:30 AM" },
  { code: "iron_lungs", icon: "🫁", title: "500-Minute Club", hint: "500+ total workout minutes" },
  { code: "hydration_pro", icon: "💧", title: "Smart Fueler", hint: "5 logs with a fuel note" }
];

function renderBadgeShelf(earned, newCodes = []) {
  const have = new Set(earned.map((b) => b.badge_code));
  $("badgeShelf").replaceChildren(...BADGE_CATALOG.map((b) => {
    const got = have.has(b.code);
    const tile = el("div", "badge-tile" + (got ? "" : " locked") + (newCodes.includes(b.code) ? " new" : ""));
    tile.append(el("div", "badge-medal", got ? b.icon : "🔒"), el("h4", "", b.title));
    if (!got) tile.append(el("small", "", b.hint));
    return tile;
  }));
  countUp($("statBadges"), earned.length);
}

async function refreshBadges(newCodes = []) {
  try {
    renderBadgeShelf(await api(ENDPOINTS.badges), newCodes);
  } catch (_) { /* keep old value */ }
}

async function enterDashboard() {
  hide($("authView")); show($("logoutBtn")); show($("bottomNav"));
  showView("dashboardView");
  if (getUser()) renderStats(getUser());           // instant paint from cache

  // Fresh stats (backend also resets stale streaks here), badges, and today's log
  const [me, today] = await Promise.all([
    api(ENDPOINTS.me).catch(() => null),
    api(ENDPOINTS.logsToday).catch(() => null)     // always 200; today.log is null before any activity
  ]);
  todayLog = today ? today.log : null;
  const user = me || getUser();
  if (user) { saveSession(null, user); renderStats(user); }
  if (today && today.whatsapp_url) setupWhatsApp(today);   // share button survives reloads
  refreshBadges();
  loadWall();
}

/* ---------- 7. CHECK-IN MODAL ---------- */
function updateWindowIndicator() {
  const v = $("wakeupTime").value;                 // "HH:MM" strings compare correctly
  const el = $("windowIndicator");
  el.className = "indicator";
  if (!v) { el.textContent = "Pick your wake-up time"; return; }
  const ok = v >= "05:00" && v <= "07:00";         // same rule as backend
  el.classList.add(ok ? "ok" : "no");
  el.textContent = ok ? "✅ Inside the 5–7 AM verified window" : "⚠️ Outside 5–7 AM — won't count for your streak";
}

function openModal() {
  if (todayLog) {                                  // prefill when updating
    $("wakeupTime").value = todayLog.wakeup_time;
    if (todayLog.is_complete) {                    // partial logs have no workout fields yet
      $("workoutType").value = todayLog.workout_type;
      $("durationMins").value = todayLog.duration_mins;
      $("fuelNote").value = todayLog.fuel_note || "";
    }
  } else {
    const n = new Date();
    $("wakeupTime").value = `${String(n.getHours()).padStart(2, "0")}:${String(n.getMinutes()).padStart(2, "0")}`;
  }
  updateWindowIndicator();
  hide($("checkinError"));
  show($("checkinModal"));
}
const closeModal = () => hide($("checkinModal"));

async function handleCheckin(e) {
  e.preventDefault();
  const btn = $("checkinSubmit");
  btn.disabled = true;
  hide($("checkinError"));
  try {
    const res = await api(ENDPOINTS.checkin, {
      method: "POST",
      body: {
        wakeup_time: $("wakeupTime").value,
        workout_type: $("workoutType").value,
        duration_mins: parseInt($("durationMins").value, 10),
        fuel_note: $("fuelNote").value.trim() || null
      }
    });
    // res = { log, user, new_badges, whatsapp_message, whatsapp_url }
    todayLog = res.log;
    saveSession(null, res.user);
    renderStats(res.user);
    refreshBadges(res.new_badges.map((b) => b.badge_code));
    setupWhatsApp(res);
    if (res.new_badges.length) confetti();
    toast(res.new_badges.length ? `🏅 Badge unlocked: ${res.new_badges[0].badge_title}` : "Check-in saved! 🔥");
    closeModal();
    loadWall();
  } catch (err) {
    $("checkinError").textContent = err.message;
    show($("checkinError"));
  } finally {
    btn.disabled = false;
  }
}

/* ---------- 8. WHATSAPP BRIDGE ---------- */
// Backend already builds the exact group message + wa.me link.
function setupWhatsApp(res) {
  $("whatsappBtn").href = res.whatsapp_url;
  show($("whatsappBtn"));
}

/* ---------- 9. COMMUNITY WALL (built with DOM + textContent) ---------- */
async function loadWall() {
  const wall = $("wall");
  try {
    const feed = await api(ENDPOINTS.feed);
    const today = localToday();
    // /feed returns all recent days, so keep only today's, earliest wake-up first
    const logs = feed.filter((l) => l.log_date === today)
      .sort((a, b) => a.wakeup_time.localeCompare(b.wakeup_time));
    wall.replaceChildren();
    if (!logs.length) { wall.append(el("p", "muted", "No check-ins yet today. Be the first! 🌅")); return; }
    logs.forEach((l, i) => wall.append(buildMemberCard(l, i)));
  } catch (err) {
    wall.replaceChildren(el("p", "error", err.message));
  }
}

function buildMemberCard(l, i) {
  const card = el("article", "member" + (l.is_verified_5_to_7 ? " verified" : ""));
  card.style.animationDelay = `${Math.min(i, 8) * 60}ms`;   // staggered entrance

  const top = el("div", "member-top");
  top.append(makeAvatar(l.user_name), el("span", "member-name", l.user_name), el("span", "member-day", `DAY ${l.day_number}`));

  const meta = el("div", "member-meta");
  meta.append(`⏰ ${l.wakeup_time} `);
  if (l.is_verified_5_to_7) meta.append(el("span", "pill", "5–7 AM Verified"));
  meta.append(document.createElement("br"),
    l.is_complete ? `🏃 ${l.workout_type} · ${l.duration_mins} mins` : "⏳ Woke up — workout coming soon");

  const btn = el("button", "kudos-btn");
  btn.type = "button";
  btn.dataset.id = l.id;
  btn.append("🔥 Kudos ", el("span", "", l.kudos_count));   // first <span> = count (app.js relies on it)

  const bottom = el("div", "member-bottom");
  bottom.append(el("span", "fuel", l.fuel_note ? `⛽ ${l.fuel_note}` : ""), btn);

  card.append(top, meta, bottom);
  return card;
}

async function giveKudos(btn) {
  btn.disabled = true;
  try {
    const res = await api(ENDPOINTS.kudos(btn.dataset.id), { method: "POST" });
    btn.querySelector("span").textContent = res.kudos_count;
    btn.classList.add("pop");
    setTimeout(() => btn.classList.remove("pop"), 500);
  } catch (err) {
    toast(err.message, true);
  } finally {
    btn.disabled = false;
  }
}

/* ---------- 9b. LEADERBOARD (podium + list) ---------- */
async function loadLeaderboard() {
  const podium = $("podium"), list = $("leaderList");
  try {
    const rows = await api(ENDPOINTS.leaderboard);
    const myId = (getUser() || {}).id;
    podium.replaceChildren(); list.replaceChildren();
    if (!rows.length) { list.append(el("p", "empty-state", "No one on the board yet. 🌅")); return; }

    // Visual order: 2nd, 1st, 3rd (the winner stands tallest in the middle)
    [1, 0, 2].forEach((idx) => {
      const r = rows[idx];
      if (!r) { podium.append(el("div")); return; }      // keeps the 3-column layout
      const slot = el("div", `podium-slot p${idx + 1}` + (r.user_id === myId ? " me" : ""));
      slot.append(makeAvatar(r.name, true), el("div", "podium-name", r.name),
        el("div", "podium-score", `${r.current_streak} 🔥`), el("div", "podium-bar", idx + 1));
      podium.append(slot);
    });

    rows.slice(3).forEach((r) => {
      const row = el("div", "leader-row" + (r.user_id === myId ? " me" : ""));
      row.append(el("span", "leader-rank", r.rank), makeAvatar(r.name),
        el("span", "leader-name", r.name), el("span", "leader-streak", `${r.current_streak} 🔥`));
      list.append(row);
    });
  } catch (err) {
    list.replaceChildren(el("p", "error", err.message));
  }
}

/* ---------- 9c. SCREEN SWITCHING (bottom nav) ---------- */
function showView(id) {
  ["dashboardView", "leaderboardView"].forEach((v) => $(v).classList.toggle("hidden", v !== id));
  document.querySelectorAll(".nav-btn[data-view]").forEach((b) => b.classList.toggle("active", b.dataset.view === id));
  window.scrollTo({ top: 0, behavior: prefersReducedMotion ? "auto" : "smooth" });
  if (id === "leaderboardView") loadLeaderboard();
}

/* ---------- 10. INIT & EVENT WIRING ---------- */
document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => setAuthMode(t.dataset.mode)));
$("authForm").addEventListener("submit", handleAuth);
$("authUsername").addEventListener("input", handleUsernameInput);
document.addEventListener("click", (e) => {      // one listener serves every password eye
  const b = e.target.closest(".pw-toggle");
  if (b) togglePassword(b);
});
$("logoutBtn").addEventListener("click", logout);
$("openCheckinBtn").addEventListener("click", openModal);
$("closeCheckinBtn").addEventListener("click", closeModal);
$("checkinModal").addEventListener("click", (e) => { if (e.target.id === "checkinModal") closeModal(); });
$("wakeupTime").addEventListener("input", updateWindowIndicator);
$("checkinForm").addEventListener("submit", handleCheckin);
$("wall").addEventListener("click", (e) => {
  const b = e.target.closest(".kudos-btn");
  if (b) giveKudos(b);
});

document.querySelectorAll(".nav-btn[data-view]").forEach((b) => b.addEventListener("click", () => showView(b.dataset.view)));
$("navLog").addEventListener("click", openModal);

// Stay logged in across visits
setAuthMode("login");
getToken() ? enterDashboard() : show($("authView"));