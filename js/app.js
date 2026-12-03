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
  feed: "/feed?limit=100&today_only=true",                 // GET  -> [FeedItem]
  kudos: (id) => `/feed/${id}/kudos`        // POST -> {kudos_count}
};

// v2 endpoints
Object.assign(ENDPOINTS, {
  wakeUp: "/logs/wake-up",                  // POST -> {log, user}
  proof: (id) => `/logs/${id}/proof`,       // POST multipart file -> LogOut
  deleteLog: (id) => `/logs/${id}`,         // DELETE -> {deleted, user}
  avatar: "/users/me/avatar",               // POST multipart file / DELETE -> UserOut
  deleteMe: "/users/me"                     // DELETE {confirm_username} -> 204
});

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
  toast._t = setTimeout(() => hide(t), isError ? 4500 : 2800);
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
function makeAvatar(name, large = false, imgPath = null) {
  const words = String(name || "?").trim().split(/\s+/);
  const initials = ((words[0] || "?")[0] + (words.length > 1 ? words[words.length - 1][0] : "")).toUpperCase();
  let h = 0;
  for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) % 360;
  const a = el("div", "avatar" + (large ? " lg" : ""), initials);
  a.style.setProperty("--h", h);
  if (imgPath) {                                   // photo sits on top; if it fails, initials show through
    const img = document.createElement("img");
    img.alt = "";
    img.loading = "lazy";
    img.decoding = "async";
    img.src = API_BASE_URL + imgPath;
    img.addEventListener("error", () => img.remove());
    a.append(img);
  }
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

/* ---------- 2c. IMAGE COMPRESSOR (canvas -> JPEG, so mobile uploads are instant) ---------- */
async function loadBitmap(file) {
  if (window.createImageBitmap) {
    try { return await createImageBitmap(file, { imageOrientation: "from-image" }); } catch (_) { /* fall back */ }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Couldn't read that image. Try a JPEG or PNG.")); };
    img.src = url;
  });
}

// Resizes to maxW (or a centred square when `square` is set) and re-encodes as JPEG (~100–150 KB).
async function compressImage(file, { maxW = 800, quality = 0.7, square = 0 } = {}) {
  if (!file.type.startsWith("image/")) throw new Error("Please choose an image file");
  const src = await loadBitmap(file);
  const sw0 = src.naturalWidth || src.width, sh0 = src.naturalHeight || src.height;
  let sx = 0, sy = 0, sw = sw0, sh = sh0, w, h;
  if (square) {
    const s = Math.min(sw0, sh0);
    sx = (sw0 - s) / 2; sy = (sh0 - s) / 2; sw = sh = s;
    w = h = Math.min(square, s);
  } else {
    const k = Math.min(1, maxW / sw0);
    w = Math.round(sw0 * k); h = Math.round(sh0 * k);
  }
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";                          // JPEG has no transparency
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(src, sx, sy, sw, sh, 0, 0, w, h);
  if (src.close) src.close();
  const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", quality));
  if (!blob) throw new Error("Couldn't process that image");
  return blob;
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
  const isForm = body instanceof FormData;       // photo uploads: let the browser set the multipart header
  const headers = isForm ? {} : { "Content-Type": "application/json" };
  if (auth && getToken()) headers.Authorization = `Bearer ${getToken()}`;

  let res;
  try {
    res = await fetch(API_BASE_URL + path, { method, headers, body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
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
  hide($("logoutBtn")); hide($("profileBtn")); hide($("whatsappBtn"));
  show($("authView"));
}

/* ---------- 6. DASHBOARD & STATS ---------- */
let todayLog = null; // today's log (if already checked in)

function renderStats(u) {
  renderHeader(u);
  $("userName").textContent = u.name || "Athlete";
  countUp($("statStreak"), u.current_streak ?? 0);
  setRing(u.current_streak ?? 0);
  countUp($("statMinutes"), u.total_minutes ?? 0);
  // Personal Day #: today's day_number if checked in, otherwise the upcoming one
  countUp($("statDay"), todayLog ? todayLog.day_number : (u.total_days ?? 0) + 1);
  $("openCheckinBtn").textContent = todayLog && todayLog.is_complete ? "✏️ Update Today's Workout" : "+ Log Today's Workout";
}

/* ---------- 6b. HEADER AVATAR + LIVE WAKE-UP ---------- */
function renderHeader(u) {
  $("profileBtn").replaceChildren(makeAvatar(u.name, false, u.avatar_path));
}

// "I'm Awake!" card: a button until you tap, then a Live-Verified status line.
function renderAwake() {
  const live = !!(todayLog && todayLog.wakeup_verified_live);
  const manual = !!(todayLog && !todayLog.wakeup_verified_live);
  $("awakeCard").classList.toggle("hidden", manual);       // manual check-in today: nothing to tap
  $("awakeBtn").classList.toggle("hidden", live);
  $("awakeHint").classList.toggle("hidden", live);
  $("awakeStatus").classList.toggle("hidden", !live);
  if (live) {
    $("awakeStatus").textContent = `⚡ Awake at ${todayLog.wakeup_time} · Live-Verified` +
      (todayLog.is_complete ? "" : " — now log your workout 👇");
  }
}

async function handleAwake() {
  const btn = $("awakeBtn");
  btn.disabled = true;
  try {
    const res = await api(ENDPOINTS.wakeUp, { method: "POST" });   // server checks its own IST clock
    todayLog = res.log;
    saveSession(null, res.user);
    renderStats(res.user);
    renderAwake();
    confetti(40);
    toast(`⚡ Live-verified at ${res.log.wakeup_time}! Now go move.`);
    loadWall();
  } catch (err) {
    toast(err.message, true);                                      // e.g. "only counts between 5:00 and 7:00 AM"
  } finally {
    btn.disabled = false;
  }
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
  hide($("authView")); show($("logoutBtn")); show($("profileBtn")); show($("bottomNav"));
  showView("dashboardView");
  if (getUser()) renderStats(getUser());           // instant paint from cache

  // Fresh stats (backend also resets stale streaks here), badges, and today's log
  const [me, today] = await Promise.all([
    api(ENDPOINTS.me).catch(() => null),
    api(ENDPOINTS.logsToday).catch(() => null)     // always 200; today.log is null before any activity
  ]);
  todayLog = today ? today.log : null;
  renderAwake();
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

let proofObjectUrl = null;                         // preview URL of the photo just picked

function setProofPreview(src) {
  const img = $("proofPreview");
  if (src) { img.src = src; show(img); } else { img.removeAttribute("src"); hide(img); }
}

function onProofChosen() {
  if (proofObjectUrl) URL.revokeObjectURL(proofObjectUrl);
  const f = $("proofInput").files[0];
  proofObjectUrl = f ? URL.createObjectURL(f) : null;
  setProofPreview(proofObjectUrl);
}

function openModal() {
  $("checkinForm").reset();
  if (proofObjectUrl) { URL.revokeObjectURL(proofObjectUrl); proofObjectUrl = null; }

  // A live "I'm Awake!" wake-up is locked in; only manual entries pick a time.
  const live = !!(todayLog && todayLog.wakeup_verified_live);
  $("wakeupField").classList.toggle("hidden", live);
  $("wakeupTime").required = !live;
  $("liveWakeNote").classList.toggle("hidden", !live);
  if (live) $("liveWakeNote").textContent = `⚡ Live-verified wake-up at ${todayLog.wakeup_time}`;

  if (todayLog) {                                  // prefill when updating
    if (!live) $("wakeupTime").value = todayLog.wakeup_time;
    if (todayLog.is_complete) {                    // partial logs have no workout fields yet
      $("workoutType").value = todayLog.workout_type;
      $("durationMins").value = todayLog.duration_mins;
      $("fuelNote").value = todayLog.fuel_note || "";
      $("extraActivity").value = todayLog.extra_activity || "None";
      $("workoutDesc").value = todayLog.description || "";
    }
  } else {
    const n = new Date();
    $("wakeupTime").value = `${String(n.getHours()).padStart(2, "0")}:${String(n.getMinutes()).padStart(2, "0")}`;
  }
  setProofPreview(todayLog && todayLog.proof_path ? API_BASE_URL + todayLog.proof_path : null);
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
    const live = !!(todayLog && todayLog.wakeup_verified_live);
    const body = {
      workout_type: $("workoutType").value,
      duration_mins: parseInt($("durationMins").value, 10),
      fuel_note: $("fuelNote").value.trim() || null,
      extra_activity: $("extraActivity").value,
      description: $("workoutDesc").value.trim() || null
    };
    if (!live) body.wakeup_time = $("wakeupTime").value;   // live wake-ups keep the server's time

    const res = await api(ENDPOINTS.checkin, { method: "POST", body });
    // res = { log, user, new_badges, whatsapp_message, whatsapp_url }
    todayLog = res.log;

    // Optional proof photo: compress in the browser, then upload to this log
    let photoError = "";
    const file = $("proofInput").files[0];
    if (file) {
      try {
        const fd = new FormData();
        fd.append("file", await compressImage(file), "proof.jpg");
        todayLog = await api(ENDPOINTS.proof(res.log.id), { method: "POST", body: fd });
      } catch (err) { photoError = err.message; }
    }

    saveSession(null, res.user);
    renderStats(res.user);
    renderAwake();
    refreshBadges(res.new_badges.map((b) => b.badge_code));
    setupWhatsApp(res);
    if (res.new_badges.length) confetti();
    if (photoError) toast(`Check-in saved, but the photo failed: ${photoError}`, true);
    else toast(res.new_badges.length ? `🏅 Badge unlocked: ${res.new_badges[0].badge_title}` : "Check-in saved! 🔥");
    closeModal();
    loadWall();
  } catch (err) {
    $("checkinError").textContent = err.message;
    show($("checkinError"));
  } finally {
    btn.disabled = false;
  }
}

/* ---------- 7b. DELETE A WORKOUT ---------- */
async function deleteLog(btn) {
  if (!confirm("Delete this workout? Your stats and streak will be recalculated.")) return;
  btn.disabled = true;
  try {
    const res = await api(ENDPOINTS.deleteLog(btn.dataset.id), { method: "DELETE" });
    if (todayLog && String(todayLog.id) === btn.dataset.id) { todayLog = null; hide($("whatsappBtn")); }
    saveSession(null, res.user);
    renderStats(res.user);
    renderAwake();
    toast("Workout deleted 🗑️");
    loadWall();
  } catch (err) {
    toast(err.message, true);
    btn.disabled = false;
  }
}

/* ---------- 7c. PROFILE & SETTINGS (photo, delete account) ---------- */
const normalizeHandle = (s) => s.trim().toLowerCase().replace(/^@/, "");

function renderProfile(u) {
  $("profileAvatar").replaceChildren(makeAvatar(u.name, true, u.avatar_path));
  $("profileName").textContent = u.name;
  $("profileHandle").textContent = `@${u.username}`;
  $("profileEmail").textContent = u.email;
  $("removeAvatarBtn").classList.toggle("hidden", !u.avatar_path);
}

function openProfile() {
  const u = getUser();
  if (!u) return;
  renderProfile(u);
  hide($("profileError")); hide($("deleteBox")); show($("showDeleteBtn"));
  $("confirmUsername").value = "";
  $("deleteAccountBtn").disabled = true;
  show($("profileModal"));
}
const closeProfile = () => hide($("profileModal"));

function profileError(msg) { $("profileError").textContent = msg; show($("profileError")); }

// A new/removed photo comes back as a fresh UserOut: refresh the header, profile and wall
function afterProfileChange(user, msg) {
  saveSession(null, user);
  renderStats(user);
  renderProfile(user);
  loadWall();
  toast(msg);
}

async function handleAvatarPick() {
  const file = $("avatarInput").files[0];
  $("avatarInput").value = "";                     // lets you pick the same file again later
  if (!file) return;
  hide($("profileError"));
  $("changeAvatarBtn").disabled = true;
  try {
    const fd = new FormData();
    fd.append("file", await compressImage(file, { square: 320, quality: 0.8 }), "avatar.jpg");
    afterProfileChange(await api(ENDPOINTS.avatar, { method: "POST", body: fd }), "Profile photo updated 📸");
  } catch (err) {
    profileError(err.message);
  } finally {
    $("changeAvatarBtn").disabled = false;
  }
}

async function handleRemoveAvatar() {
  hide($("profileError"));
  try {
    afterProfileChange(await api(ENDPOINTS.avatar, { method: "DELETE" }), "Profile photo removed");
  } catch (err) { profileError(err.message); }
}

async function handleDeleteAccount() {
  const u = getUser();
  if (!u) return;
  if (!confirm("This permanently deletes your account, workouts and badges. Continue?")) return;
  const btn = $("deleteAccountBtn");
  btn.disabled = true;
  try {
    await api(ENDPOINTS.deleteMe, { method: "DELETE", body: { confirm_username: normalizeHandle($("confirmUsername").value) } });
    closeProfile();
    logout();                                      // clears localStorage and returns to the login screen
    toast("Your account was deleted. Take care! 👋");
  } catch (err) {
    profileError(err.message);
    btn.disabled = false;
  }
}

/* ---------- 7d. PHOTO LIGHTBOX ---------- */
function openPhoto(src) { $("photoFull").src = src; show($("photoModal")); }
function closePhoto() { hide($("photoModal")); $("photoFull").removeAttribute("src"); }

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
    // The SERVER decides what "today" is (IST), so phone clocks/timezones never hide a card.
    const feed = await api(ENDPOINTS.feed);
    const logs = feed.slice().sort((a, b) => a.wakeup_time.localeCompare(b.wakeup_time));   // earliest wake-up first
    wall.replaceChildren();
    if (!logs.length) { wall.append(el("p", "muted", "No check-ins yet today. Be the first! 🌅")); return; }
    logs.forEach((l, i) => wall.append(buildMemberCard(l, i)));
  } catch (err) {
    wall.replaceChildren(el("p", "error", err.message));
  }
}

function buildMemberCard(l, i) {
  const mine = l.user_id === (getUser() || {}).id;
  const card = el("article", "member" + (l.is_verified_5_to_7 ? " verified" : ""));
  card.style.animationDelay = `${Math.min(i, 8) * 60}ms`;   // staggered entrance

  const top = el("div", "member-top");
  top.append(makeAvatar(l.user_name, false, l.avatar_path), el("span", "member-name", l.user_name),
    el("span", "member-day", `DAY ${l.day_number}`));
  if (mine) {                                               // only your own cards get a delete button
    const trash = el("button", "trash-btn", "🗑️");
    trash.type = "button";
    trash.dataset.id = l.id;
    trash.setAttribute("aria-label", "Delete this workout");
    top.append(trash);
  }

  const meta = el("div", "member-meta");
  meta.append(`⏰ ${l.wakeup_time} `);
  meta.append(l.wakeup_verified_live
    ? el("span", "pill", "⚡ Live-Verified")
    : el("span", "pill pill-manual", l.is_verified_5_to_7 ? "Manual Log · 5–7 AM" : "Manual Log"));
  meta.append(document.createElement("br"),
    l.is_complete ? `🏃 ${l.workout_type} · ${l.duration_mins} mins` : "⏳ Woke up — workout coming soon");
  if (l.extra_activity) meta.append(document.createElement("br"), `✨ ${l.extra_activity}`);

  card.append(top, meta);
  if (l.description) card.append(el("p", "member-desc", l.description));
  if (l.proof_path) {                                       // tap the thumbnail to enlarge
    const src = API_BASE_URL + l.proof_path;
    const thumb = el("button", "proof-thumb");
    thumb.type = "button";
    thumb.dataset.src = src;
    thumb.setAttribute("aria-label", "View workout photo");
    const img = document.createElement("img");
    img.src = src; img.alt = "Workout photo"; img.loading = "lazy";
    thumb.append(img);
    card.append(thumb);
  }

  const btn = el("button", "kudos-btn");
  btn.type = "button";
  btn.dataset.id = l.id;
  btn.append("🔥 Kudos ", el("span", "", l.kudos_count));   // first <span> = count (app.js relies on it)

  const bottom = el("div", "member-bottom");
  bottom.append(el("span", "fuel", l.fuel_note ? `⛽ ${l.fuel_note}` : ""), btn);

  card.append(bottom);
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
      slot.append(makeAvatar(r.name, true, r.avatar_path), el("div", "podium-name", r.name),
        el("div", "podium-score", `${r.current_streak} 🔥`), el("div", "podium-bar", idx + 1));
      podium.append(slot);
    });

    rows.slice(3).forEach((r) => {
      const row = el("div", "leader-row" + (r.user_id === myId ? " me" : ""));
      row.append(el("span", "leader-rank", r.rank), makeAvatar(r.name, false, r.avatar_path),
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
  const k = e.target.closest(".kudos-btn");
  if (k) return giveKudos(k);
  const t = e.target.closest(".trash-btn");
  if (t) return deleteLog(t);
  const p = e.target.closest(".proof-thumb");
  if (p) openPhoto(p.dataset.src);
});

// v2: live wake-up, photos, profile & settings
$("awakeBtn").addEventListener("click", handleAwake);
$("proofInput").addEventListener("change", onProofChosen);
$("profileBtn").addEventListener("click", openProfile);
$("closeProfileBtn").addEventListener("click", closeProfile);
$("profileModal").addEventListener("click", (e) => { if (e.target.id === "profileModal") closeProfile(); });
$("changeAvatarBtn").addEventListener("click", () => $("avatarInput").click());
$("avatarInput").addEventListener("change", handleAvatarPick);
$("removeAvatarBtn").addEventListener("click", handleRemoveAvatar);
$("showDeleteBtn").addEventListener("click", () => { hide($("showDeleteBtn")); show($("deleteBox")); $("confirmUsername").focus(); });
$("confirmUsername").addEventListener("input", () => {       // button unlocks only when the username matches
  const u = getUser();
  $("deleteAccountBtn").disabled = !u || normalizeHandle($("confirmUsername").value) !== u.username;
});
$("deleteAccountBtn").addEventListener("click", handleDeleteAccount);
$("photoModal").addEventListener("click", closePhoto);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { closeModal(); closeProfile(); closePhoto(); }
});

document.querySelectorAll(".nav-btn[data-view]").forEach((b) => b.addEventListener("click", () => showView(b.dataset.view)));
$("navLog").addEventListener("click", openModal);

// Stay logged in across visits
setAuthMode("login");
getToken() ? enterDashboard() : show($("authView"));