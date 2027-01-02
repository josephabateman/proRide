/**
 * Freewheelerz admin app (server side).
 *
 * A private web page for checking bookings and payments, printing registers and setting up new
 * clubs, from a laptop or a phone. It reads and writes the "Freewheelerz bookings" Google Sheet.
 *
 * It is a SEPARATE Apps Script project from the booking system, so nothing here can affect what
 * parents see. It never touches Stripe: refunds are still made in the Stripe dashboard.
 *
 * Deploy as a web app:   Execute as: User accessing the web app
 *                        Who has access: Anyone with a Google account
 * Only the Sheet's owner (and any emails listed in Settings > "Admin app users") get in, and each
 * person also needs access to the Sheet itself, so there are two locks.
 *
 * The page itself lives in Index.html; build.js puts it into this file as PAGE_HTML.
 */

var SHEET_ID = "1XjNM_hzAm9aJA5EVox-aH2Sohfow6nhSncJImuUabc0";
var TAB = { clubs: "Clubs", bookings: "Bookings", children: "Children", settings: "Settings", log: "Log",
  details: "School details", reports: "Coach reports", parents: "Parent feedback" };
var TZ = "Europe/London";
var SITE = "https://proridecoaching.co.uk";
var ADMIN_USERS_SETTING = "Admin app users (comma separated emails)";
var DEFAULT_COACH_EMAIL = "freewheelerzclub@gmail.com";

var CLUB_HEADERS = [
  "Club ID", "Club name", "Venue", "Address", "Day", "Session dates (YYYY-MM-DD, comma separated)",
  "Session ID", "Session name", "Time", "Ages", "Year groups", "Places",
  "Price per session (£)", "Sibling price per session (£)", "Open for booking (yes/no)", "Coach email"
];
// Kept in their own tab, never read by the booking system or shown to parents.
var DETAIL_HEADERS = ["Club ID", "Contact name", "Contact email", "Contact phone", "Coach name", "Where it runs",
  "School charge per week (£)", "Arrival and collection", "Notes", "Updated"];
var SPACES = ["Indoors", "Outdoors", "Outdoors, indoors if wet"];
// Shared with the feedback app (booking/feedback), which creates the link key and address when it is set up.
var FEEDBACK_ON = "Feedback emails on (yes/no)";
var FEEDBACK_URL = "Feedback app address";
var FEEDBACK_KEY = "Feedback link key (keep private)";
var REMINDERS_ON = "Reminder emails on (yes/no)";
var FEEDBACK_OFTEN = "Ask parents for feedback (every session / first and last)";
var YEAR_GROUPS = ["Nursery", "Reception", "Year 1", "Year 2"];
var DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
var PAID_STATES = ["PAID", "PART REFUNDED", "REFUNDED"];

var PAGE_HTML = "<!DOCTYPE html>\n<html lang=\"en-GB\">\n<head>\n<base target=\"_top\">\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>Freewheelerz admin</title>\n<style>\n  :root { --ink:#1c2733; --muted:#5d6b7a; --line:#dde3ea; --bg:#f4f7fa; --card:#fff; --blue:#1d6fb8; --green:#1f8a4c;\n          --amber:#b86e00; --red:#c0392b; --grey:#7a8794; }\n  * { box-sizing: border-box; }\n  html { -webkit-text-size-adjust: 100%; }\n  body { margin:0; font:16px/1.45 system-ui, -apple-system, \"Segoe UI\", Roboto, sans-serif; color:var(--ink); background:var(--bg); padding-bottom:84px; }\n  header.top { position:sticky; top:0; z-index:5; display:flex; align-items:center; gap:10px; padding:12px 16px; background:var(--blue); color:#fff; }\n  header.top h1 { margin:0; font-size:1.15rem; flex:1; }\n  header.top button { background:rgba(255,255,255,.18); color:#fff; border:0; border-radius:8px; padding:8px 12px; font-size:1rem; }\n  #mode { font-size:.75rem; font-weight:700; padding:3px 8px; border-radius:99px; background:#fff; color:var(--blue); }\n  nav.tabs { position:fixed; left:0; right:0; bottom:0; z-index:5; display:flex; background:#fff; border-top:1px solid var(--line); }\n  nav.tabs button { flex:1; border:0; background:none; padding:12px 4px 14px; font-size:.82rem; color:var(--muted); border-top:3px solid transparent; }\n  nav.tabs button.on { color:var(--blue); font-weight:700; border-top-color:var(--blue); }\n  main { max-width:900px; margin:0 auto; padding:14px; }\n  h2 { font-size:1.1rem; margin:0 0 4px; }\n  h3 { font-size:1rem; margin:16px 0 6px; }\n  .muted { color:var(--muted); font-size:.9rem; }\n  .cards { display:grid; grid-template-columns:repeat(2,1fr); gap:10px; margin-bottom:12px; }\n  .stat { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:12px; }\n  .stat b { display:block; font-size:1.5rem; line-height:1.2; }\n  .stat span { color:var(--muted); font-size:.85rem; }\n  .panel { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:14px; margin-bottom:12px; }\n  .sess { padding:10px 0; border-top:1px solid var(--line); }\n  .sess:first-of-type { border-top:0; }\n  .sess-h { display:flex; gap:8px; align-items:center; flex-wrap:wrap; }\n  .bar { height:10px; border-radius:99px; background:#e8edf2; overflow:hidden; margin:8px 0 4px; }\n  .bar span { display:block; height:100%; background:var(--green); }\n  .bar.full span { background:var(--red); }\n  .chip { display:inline-block; font-size:.72rem; font-weight:700; padding:2px 8px; border-radius:99px; background:#e8edf2; color:var(--grey); letter-spacing:.02em; }\n  .chip.green { background:#dff3e8; color:var(--green); } .chip.amber { background:#fdf0d5; color:var(--amber); }\n  .chip.red { background:#fbe3e0; color:var(--red); } .chip.blue { background:#dcebf8; color:var(--blue); }\n  .row { display:flex; justify-content:space-between; gap:10px; align-items:center; }\n  .item { background:var(--card); border:1px solid var(--line); border-radius:12px; margin-bottom:8px; }\n  .item > .head { padding:12px 14px; cursor:pointer; }\n  .item .body { display:none; padding:0 14px 14px; border-top:1px solid var(--line); }\n  .item.open .body { display:block; }\n  .kid { background:var(--bg); border-radius:10px; padding:10px; margin-top:8px; }\n  .warn { color:var(--red); font-weight:700; }\n  .actions { display:flex; gap:8px; flex-wrap:wrap; margin:10px 0 2px; }\n  a.btn, button.btn { display:inline-block; text-decoration:none; background:var(--blue); color:#fff; border:0; border-radius:10px; padding:10px 14px; font-size:1rem; font-weight:600; cursor:pointer; }\n  a.btn.light, button.btn.light { background:#e6eef7; color:var(--blue); }\n  button.btn.danger { background:var(--red); }\n  button.btn:disabled { opacity:.5; }\n  input, select, textarea { width:100%; font:inherit; padding:10px; border:1px solid #c4ced9; border-radius:10px; background:#fff; color:var(--ink); }\n  textarea { min-height:70px; }\n  label { display:block; font-weight:600; margin:12px 0 4px; }\n  label.check { font-weight:400; display:flex; gap:8px; align-items:flex-start; margin:6px 0; }\n  label.check input { width:auto; margin-top:4px; }\n  .grid2 { display:grid; grid-template-columns:1fr 1fr; gap:10px; }\n  .filters { display:flex; gap:6px; flex-wrap:wrap; margin:10px 0; }\n  .filters button { border:1px solid var(--line); background:#fff; border-radius:99px; padding:7px 14px; font-size:.92rem; color:var(--ink); }\n  .filters button.on { background:var(--blue); color:#fff; border-color:var(--blue); }\n  .banner { border-radius:10px; padding:10px 12px; margin:0 0 12px; }\n  button.look { display:block; width:100%; text-align:left; font:inherit; font-weight:700; border:0; min-height:44px; cursor:pointer; }\n  .banner.err { background:#fbe3e0; color:#7d1f15; } .banner.ok { background:#dff3e8; color:#14532d; } .banner.info { background:#fdf0d5; color:#6b4200; }\n  table.reg { width:100%; border-collapse:collapse; font-size:.9rem; background:#fff; }\n  table.reg th, table.reg td { border:1px solid #9aa6b2; padding:6px 7px; text-align:left; vertical-align:top; }\n  table.reg th { background:#eef2f6; }\n  .box { display:inline-block; width:18px; height:18px; border:2px solid #444; border-radius:3px; }\n  .reg-wrap { overflow-x:auto; }\n  .reg-title { display:none; }\n  .linkbox { word-break:break-all; background:var(--bg); padding:8px; border-radius:8px; font-size:.85rem; }\n  @media (min-width:720px) {\n    .cards { grid-template-columns:repeat(5,1fr); }\n    body { padding-bottom:0; }\n    nav.tabs { position:sticky; top:52px; bottom:auto; border-top:0; border-bottom:1px solid var(--line); justify-content:center; }\n    nav.tabs button { flex:0 0 150px; border-top:0; border-bottom:3px solid transparent; padding:12px 4px; }\n    nav.tabs button.on { border-bottom-color:var(--blue); }\n  }\n  @media print {\n    body { background:#fff; padding:0; font-size:12px; }\n    header.top, nav.tabs, .noprint { display:none !important; }\n    main { max-width:none; padding:0; }\n    .reg-title { display:block; margin:0 0 8px; }\n    .session-block { page-break-after:always; }\n    .session-block:last-child { page-break-after:auto; }\n    .reg-wrap { overflow:visible; }\n  }\n</style>\n</head>\n<body>\n<header class=\"top\">\n  <h1>Freewheelerz admin</h1>\n  <span id=\"mode\" hidden></span>\n  <button id=\"refresh\" type=\"button\" aria-label=\"Refresh\">&#8635; Refresh</button>\n</header>\n<nav class=\"tabs\" id=\"tabs\">\n  <button type=\"button\" data-tab=\"overview\" class=\"on\">Overview</button>\n  <button type=\"button\" data-tab=\"bookings\">Bookings</button>\n  <button type=\"button\" data-tab=\"registers\">Registers</button>\n  <button type=\"button\" data-tab=\"clubs\">Schools</button>\n  <button type=\"button\" data-tab=\"feedback\">Feedback</button>\n</nav>\n<main id=\"view\"><p class=\"muted\">Loading…</p></main>\n\n<script>\n(function () {\n  \"use strict\";\n  var MONTHS = [\"Jan\",\"Feb\",\"Mar\",\"Apr\",\"May\",\"Jun\",\"Jul\",\"Aug\",\"Sep\",\"Oct\",\"Nov\",\"Dec\"];\n  var state = { tab: \"overview\", overview: null, bookings: null, clubs: null, feedback: null, register: null, regClub: \"\", regDate: \"\",\n    filter: \"paid\", q: \"\", open: {}, form: null, formStep: \"edit\", message: null, loadedAt: {} };\n\n  // ---- small helpers ------------------------------------------------------------------------\n  function esc(s) {\n    return String(s == null ? \"\" : s).replace(/&/g, \"&amp;\").replace(/</g, \"&lt;\").replace(/>/g, \"&gt;\").replace(/\"/g, \"&quot;\").replace(/'/g, \"&#39;\");\n  }\n  function money(n) { return \"£\" + Number(n || 0).toFixed(2); }\n  function stampText(iso) {\n    var m = /^(\\d{4})-(\\d{2})-(\\d{2})T(\\d{2}):(\\d{2})/.exec(iso || \"\");\n    return m ? Number(m[3]) + \" \" + MONTHS[Number(m[2]) - 1] + \", \" + m[4] + \":\" + m[5] : (iso || \"\");\n  }\n  function dateText(iso) {\n    var d = new Date(iso + \"T12:00:00Z\");\n    if (isNaN(d)) return iso;\n    return d.toLocaleDateString(\"en-GB\", { weekday: \"short\", day: \"numeric\", month: \"short\", year: \"numeric\", timeZone: \"UTC\" });\n  }\n  // \"Mon 11 Jan, 18 Jan, 25 Jan 2027\": short enough for a phone.\n  function dateList_(list) {\n    return list.map(function (iso, i) {\n      var d = new Date(iso + \"T12:00:00Z\"), last = i === list.length - 1;\n      return isNaN(d) ? iso : d.toLocaleDateString(\"en-GB\", { day: \"numeric\", month: \"short\", year: last ? \"numeric\" : undefined, timeZone: \"UTC\" });\n    }).join(\", \");\n  }\n  function phoneHref(p) { return \"tel:\" + String(p || \"\").replace(/[^\\d+]/g, \"\"); }\n  function emailOk(e) { return /^[^@\\s<>\"']+@[^@\\s<>\"']+\\.[^@\\s<>\"']+$/.test(e || \"\"); }\n  function call(name) {\n    var args = Array.prototype.slice.call(arguments, 1);\n    return new Promise(function (resolve, reject) {\n      var r = google.script.run.withSuccessHandler(resolve).withFailureHandler(reject);\n      r[name].apply(r, args);\n    });\n  }\n  function errText(e) {\n    var m = String((e && e.message) || e || \"Something went wrong\").replace(/^Error:\\s*/, \"\");\n    return /Not allowed/i.test(m) ? \"Sorry, this Google account isn't allowed in.\" : m;\n  }\n  function chip(text, cls) { return '<span class=\"chip ' + (cls || \"\") + '\">' + esc(text) + \"</span>\"; }\n  function statusChip(s) {\n    var map = { \"PAID\": \"green\", \"HELD\": \"amber\", \"REFUNDED\": \"blue\", \"PART REFUNDED\": \"blue\", \"EXPIRED\": \"\", \"CANCELLED\": \"\" };\n    var label = s === \"HELD\" ? \"PAYING NOW\" : s;\n    return chip(label, map[s] || \"\");\n  }\n  function banner() {\n    if (!state.message) return \"\";\n    var m = state.message;\n    return '<div class=\"banner ' + m.kind + '\">' + esc(m.text) + \"</div>\";\n  }\n  function say(kind, text) { state.message = text ? { kind: kind, text: text } : null; }\n\n  // ---- loading ------------------------------------------------------------------------------\n  function load(what, force) {\n    var fn = { overview: \"api_overview\", bookings: \"api_bookings\", clubs: \"api_clubs\", feedback: \"api_feedback\" }[what];\n    if (!force && state[what] && Date.now() - (state.loadedAt[what] || 0) < 20000) return Promise.resolve();\n    return call(fn).then(function (d) { state[what] = d; state.loadedAt[what] = Date.now(); if (what === \"overview\") showMode(d); });\n  }\n  function showMode(d) {\n    var el = document.getElementById(\"mode\");\n    el.hidden = false;\n    el.textContent = d.totals.testBookings > 0 && d.totals.paidBookings === 0 ? \"TEST DATA\" : \"LIVE\";\n  }\n  var visit = 0;\n  function go(tab, force) {\n    var mine = ++visit; // tapping another tab before this one has loaded: only the last one is drawn\n    state.tab = tab;\n    Array.prototype.forEach.call(document.querySelectorAll(\"#tabs button\"), function (b) {\n      b.className = b.getAttribute(\"data-tab\") === tab ? \"on\" : \"\";\n    });\n    var need = tab === \"registers\" ? \"clubs\" : tab;\n    if (tab === \"registers\") state.register = null; // always fetch the latest list\n    document.getElementById(\"view\").innerHTML = banner() + '<p class=\"muted\">Loading…</p>';\n    return load(need, force).then(function () {\n      if (tab === \"registers\" && !state.register) return loadRegister();\n    }).then(function () { if (mine === visit) render(); }).catch(function (e) {\n      if (mine !== visit) return;\n      say(\"err\", errText(e));\n      document.getElementById(\"view\").innerHTML = banner();\n    });\n  }\n  function loadRegister() {\n    if (!state.clubs || !state.clubs.clubs.length) return Promise.resolve();\n    var ids = state.clubs.clubs.map(function (c) { return c.clubId; });\n    if (ids.indexOf(state.regClub) < 0) state.regClub = ids[0];\n    return call(\"api_register\", state.regClub).then(function (r) {\n      state.register = r;\n      if (r.dates.indexOf(state.regDate) < 0) {\n        var today = new Date().toISOString().slice(0, 10);\n        state.regDate = r.dates.filter(function (d) { return d >= today; })[0] || r.dates[0] || \"\";\n      }\n    });\n  }\n\n  // ---- overview -----------------------------------------------------------------------------\n  function viewOverview() {\n    var d = state.overview, t = d.totals, h = banner();\n    if (d.lookAt) h += '<button type=\"button\" class=\"banner err look\" data-act=\"gofeedback\">' + d.lookAt + (d.lookAt === 1 ? \" piece\" : \" pieces\") + \" of feedback to look at ›</button>\";\n    h += '<div class=\"cards\">' +\n      stat(t.children, \"Children booked\") + stat(t.paidBookings, \"Paid bookings\") +\n      stat(money(t.taken), \"Money taken\") + stat(money(t.refunded), \"Refunded\") + stat(money(t.net), \"Kept (before Stripe fees)\") + \"</div>\";\n    if (t.testBookings) h += '<div class=\"banner info\">' + t.testBookings + \" test booking\" + (t.testBookings === 1 ? \" is\" : \"s are\") + \" in the Sheet and not counted in the money above.</div>\";\n    if (!d.clubs.length) h += '<div class=\"panel\">No schools yet. Add one on the Schools tab.</div>';\n    d.clubs.forEach(function (c) {\n      h += '<article class=\"panel\"><h2>' + esc(c.name) + \"</h2><div class=\\\"muted\\\">\" + esc(c.venue) + \" · \" + esc(c.day) + \"s\" +\n        (c.dates.length ? \" · \" + esc(dateText(c.dates[0])) + \" to \" + esc(dateText(c.dates[c.dates.length - 1])) : \"\") + \"</div>\";\n      c.sessions.forEach(function (s) {\n        var used = s.booked + s.held, pct = s.places ? Math.min(100, Math.round(used / s.places * 100)) : 0;\n        var tag = !s.open ? chip(\"CLOSED\") : (s.left === 0 ? chip(\"FULL\", \"red\") : chip(\"OPEN\", \"green\"));\n        h += '<div class=\"sess\"><div class=\"sess-h\"><b>' + esc(s.name) + \"</b> \" + esc(s.time) + \" \" + tag + \"</div>\" +\n          '<div class=\"muted\">' + esc(s.ages) + \"</div>\" +\n          '<div class=\"bar' + (s.left === 0 ? \" full\" : \"\") + '\"><span style=\"width:' + pct + '%\"></span></div>' +\n          \"<div><b>\" + s.booked + \"</b> booked\" + (s.held ? \", \" + s.held + \" paying now\" : \"\") + \" · <b>\" + s.left + \"</b> left of \" + s.places +\n          \" · \" + money(s.money) + \"</div></div>\";\n      });\n      h += '<div class=\"muted\" style=\"margin-top:8px\">Taken ' + money(c.taken) + \" · refunded \" + money(c.refunded) + \" · kept \" + money(c.net) + \"</div></article>\";\n    });\n    h += \"<h3>Latest bookings</h3>\";\n    if (!d.recent.length) h += '<p class=\"muted\">No bookings yet.</p>';\n    d.recent.forEach(function (b) {\n      h += '<div class=\"item\"><div class=\"head\" data-act=\"gobooking\" data-id=\"' + esc(b.id) + '\"><div class=\"row\"><b>' + esc(b.parent) + \"</b>\" + statusChip(b.status) + \"</div>\" +\n        '<div class=\"muted\">' + esc(b.kids.join(\", \")) + \" · \" + esc(b.club) + \" · \" + money(b.total) + \" · \" + esc(stampText(b.created)) + \"</div></div></div>\";\n    });\n    h += '<p class=\"muted\">Updated ' + esc(stampText(d.now)) + \"</p>\";\n    return h;\n  }\n  function stat(v, label) { return '<div class=\"stat\"><b>' + esc(v) + \"</b><span>\" + esc(label) + \"</span></div>\"; }\n\n  // ---- bookings -----------------------------------------------------------------------------\n  var FILTERS = [[\"paid\", \"Paid\"], [\"paying\", \"Paying now\"], [\"refunded\", \"Refunded\"], [\"all\", \"All\"]];\n  function matchesFilter(b) {\n    if (state.filter === \"paid\") return b.status === \"PAID\" || b.status === \"PART REFUNDED\";\n    if (state.filter === \"paying\") return b.status === \"HELD\";\n    if (state.filter === \"refunded\") return b.status === \"REFUNDED\" || b.status === \"PART REFUNDED\";\n    return true;\n  }\n  function matchesQuery(b) {\n    var q = state.q.trim().toLowerCase();\n    if (!q) return true;\n    var hay = [b.id, b.parent, b.email, b.mobile, b.club].concat(b.kids.map(function (k) { return k.name; })).join(\" \").toLowerCase();\n    return q.split(/\\s+/).every(function (w) { return hay.indexOf(w) >= 0 || hay.replace(/\\s/g, \"\").indexOf(w.replace(/\\s/g, \"\")) >= 0; });\n  }\n  function viewBookings() {\n    var h = banner() + '<input id=\"q\" type=\"search\" placeholder=\"Search name, email, phone, child or booking ref\" value=\"' + esc(state.q) + '\" autocomplete=\"off\">';\n    h += '<div class=\"filters\">' + FILTERS.map(function (f) {\n      return '<button type=\"button\" data-act=\"filter\" data-v=\"' + f[0] + '\" class=\"' + (state.filter === f[0] ? \"on\" : \"\") + '\">' + f[1] + \"</button>\";\n    }).join(\"\") + \"</div>\";\n    return h + '<div id=\"list\">' + bookingList() + \"</div>\";\n  }\n  function bookingList() {\n    var list = state.bookings.bookings.filter(function (b) { return matchesFilter(b) && matchesQuery(b); });\n    if (!list.length) return '<p class=\"muted\">Nothing found.</p>';\n    return list.map(bookingItem).join(\"\") + '<p class=\"muted\">' + list.length + \" shown</p>\";\n  }\n  function bookingItem(b) {\n    var open = state.open[b.id];\n    var h = '<div class=\"item' + (open ? \" open\" : \"\") + '\" data-id=\"' + esc(b.id) + '\"><div class=\"head\" data-act=\"toggle\" data-id=\"' + esc(b.id) + '\">' +\n      '<div class=\"row\"><b>' + esc(b.parent) + \"</b><span>\" + (b.mode && b.mode !== \"live\" ? chip(\"TEST\") + \" \" : \"\") + statusChip(b.status) + \"</span></div>\" +\n      '<div class=\"muted\">' + esc(b.kids.map(function (k) { return k.name; }).join(\", \")) + \" · \" + esc(b.club) + \" · \" + money(b.total) +\n      (b.refunded ? \" (refunded \" + money(b.refunded) + \")\" : \"\") + \" · \" + esc(stampText(b.created)) + \"</div></div>\";\n    h += '<div class=\"body\"><div class=\"actions\">';\n    if (b.mobile) h += '<a class=\"btn\" href=\"' + esc(phoneHref(b.mobile)) + '\">Call ' + esc(b.mobile) + \"</a>\";\n    if (emailOk(b.email)) h += '<a class=\"btn light\" href=\"mailto:' + esc(b.email) + '\">Email</a>';\n    if (b.payment) h += '<a class=\"btn light\" target=\"_blank\" rel=\"noopener\" href=\"https://dashboard.stripe.com/' + (b.mode === \"test\" ? \"test/\" : \"\") + \"payments/\" + esc(b.payment) + '\">Open in Stripe</a>';\n    h += \"</div>\";\n    h += '<p class=\"muted\">' + esc(b.email) + \"<br>Booking ref \" + esc(b.id) + (b.paidAt ? \" · paid \" + esc(stampText(b.paidAt)) : \"\") + \"</p>\";\n    h += \"<p><b>Emergency contact:</b> \" + esc(b.emergency) + (b.emergencyPhone ? ' · <a href=\"' + esc(phoneHref(b.emergencyPhone)) + '\">' + esc(b.emergencyPhone) + \"</a>\" : \"\") + \"</p>\";\n    b.kids.forEach(function (k) {\n      h += '<div class=\"kid\"><b>' + esc(k.name) + \"</b> · \" + esc(k.year) + \" · born \" + esc(k.dob) + \"<br>\" + esc(k.session) + \" · \" + money(k.price) +\n        \"<br>School: \" + esc(k.school) + \"<br>\" +\n        (k.needs ? '<span class=\"warn\">Medical / needs:</span> ' + esc(k.needs) : \"No medical or additional needs given\") +\n        \"<br>Photos OK: \" + esc(k.photos || \"No\") + (k.tall ? \" · tall for age\" : \"\") + \"</div>\";\n    });\n    return h + \"</div></div>\";\n  }\n\n  // ---- registers ----------------------------------------------------------------------------\n  function viewRegisters() {\n    if (!state.clubs.clubs.length) return banner() + '<div class=\"panel\">No clubs yet.</div>';\n    var r = state.register;\n    var h = banner() + '<div class=\"noprint\"><div class=\"grid2\"><div><label for=\"regclub\">Club</label><select id=\"regclub\">' +\n      state.clubs.clubs.map(function (c) { return '<option value=\"' + esc(c.clubId) + '\"' + (c.clubId === state.regClub ? \" selected\" : \"\") + \">\" + esc(c.name) + \"</option>\"; }).join(\"\") +\n      '</select></div><div><label for=\"regdate\">Date</label><select id=\"regdate\">' +\n      (r ? r.dates.map(function (d) { return '<option value=\"' + esc(d) + '\"' + (d === state.regDate ? \" selected\" : \"\") + \">\" + esc(dateText(d)) + \"</option>\"; }).join(\"\") : \"\") +\n      '</select></div></div><div class=\"actions\"><button class=\"btn\" type=\"button\" data-act=\"print\">Print / save as PDF</button></div>' +\n      '<p class=\"muted\">Lists children with a paid booking. Medical notes are in red.</p></div>';\n    if (!r) return h;\n    r.sessions.forEach(function (s) {\n      h += '<section class=\"session-block\"><h2 class=\"reg-title\">Freewheelerz · ' + esc(r.name) + \" · \" + esc(dateText(state.regDate)) + \"</h2>\" +\n        \"<h3>\" + esc(s.name) + \", \" + esc(s.time) + \" · \" + s.children.length + \" of \" + s.places + \" places</h3>\" +\n        '<div class=\"muted\">' + esc(r.venue) + \"</div>\";\n      if (!s.children.length) { h += '<p class=\"muted\">No children booked yet.</p></section>'; return; }\n      h += '<div class=\"reg-wrap\"><table class=\"reg\"><thead><tr><th>Here</th><th>Child</th><th>Year</th><th>Medical / needs</th><th>Photos</th><th>Parent</th><th>Emergency contact</th></tr></thead><tbody>';\n      s.children.forEach(function (c) {\n        h += '<tr><td><span class=\"box\"></span></td><td><b>' + esc(c.first + \" \" + c.surname) + \"</b></td><td>\" + esc(c.year) + \"</td><td>\" +\n          (c.needs ? '<span class=\"warn\">' + esc(c.needs) + \"</span>\" : \"\") + \"</td><td>\" + esc(c.photos || \"No\") + \"</td><td>\" + esc(c.parent) + \"<br>\" + esc(c.mobile) +\n          \"</td><td>\" + esc(c.emergency) + \"<br>\" + esc(c.emergencyPhone) + \"</td></tr>\";\n      });\n      h += \"</tbody></table></div></section>\";\n    });\n    return h;\n  }\n\n  // ---- clubs --------------------------------------------------------------------------------\n  function bookingLink(id) { return \"https://proridecoaching.co.uk/freewheelerz/book/?club=\" + encodeURIComponent(id); }\n  function viewClubs() {\n    if (state.formStep === \"details\") return viewDetailsForm();\n    if (state.formStep !== \"list\") return viewForm();\n    var h = banner() + '<div class=\"actions\"><button class=\"btn\" type=\"button\" data-act=\"newclub\">+ Add a new school</button></div>';\n    state.clubs.clubs.forEach(function (c) {\n      var anyOpen = c.sessions.some(function (s) { return s.open; });\n      h += '<article class=\"panel\"><div class=\"row\"><h2>' + esc(c.name) + \"</h2>\" + (anyOpen ? chip(\"OPEN\", \"green\") : chip(\"CLOSED\")) + \"</div>\" +\n        '<div class=\"muted\">' + esc(c.venue) + \"<br>\" + esc(c.address) + \"<br>\" + esc(c.day) + \"s: \" + esc(dateList_(c.dates)) + \"</div>\";\n      c.sessions.forEach(function (s) {\n        h += '<div class=\"sess\"><div class=\"row\"><div><b>' + esc(s.sessionName) + \"</b> \" + esc(s.time) + '<div class=\"muted\">' + esc(s.ages) + \" · \" + s.places + \" places · \" + money(s.price) + \" (siblings \" + money(s.siblingPrice) + \")</div></div>\" +\n          '<button class=\"btn ' + (s.open ? \"light\" : \"\") + '\" type=\"button\" data-act=\"setopen\" data-club=\"' + esc(c.clubId) + '\" data-session=\"' + esc(s.sessionId) + '\" data-open=\"' + (s.open ? \"0\" : \"1\") + '\">' + (s.open ? \"Close\" : \"Open\") + \"</button></div></div>\";\n      });\n      h += '<div class=\"muted\" style=\"margin-top:6px\">Booking link for parents (shows only this club):</div><div class=\"linkbox\">' + esc(bookingLink(c.clubId)) + \"</div>\" +\n        '<div class=\"actions\"><button class=\"btn light\" type=\"button\" data-act=\"copy\" data-text=\"' + esc(bookingLink(c.clubId)) + '\">Copy link</button>' +\n        '<button class=\"btn light\" type=\"button\" data-act=\"setopen\" data-club=\"' + esc(c.clubId) + '\" data-session=\"\" data-open=\"' + (anyOpen ? \"0\" : \"1\") + '\">' + (anyOpen ? \"Close all sessions\" : \"Open all sessions\") + \"</button></div>\" +\n        detailsHtml(c.details) + '<div class=\"actions\"><button class=\"btn light\" type=\"button\" data-act=\"editdetails\" data-club=\"' + esc(c.clubId) + '\">' + (c.details ? \"Change these details\" : \"Add contact, coach and notes\") + \"</button>\" +\n        '<button class=\"btn light\" type=\"button\" data-act=\"nextblock\" data-club=\"' + esc(c.clubId) + '\">Set up its next block</button></div></article>';\n    });\n    return h;\n  }\n\n  function detailsHtml(d) {\n    if (!d) return \"\";\n    var h = '<h3>Only you see this</h3><div class=\"muted\">';\n    var out = [];\n    if (d.contactName || d.contactEmail || d.contactPhone) out.push(\"<b>School contact:</b> \" + [esc(d.contactName),\n      d.contactPhone ? '<a href=\"' + esc(phoneHref(d.contactPhone)) + '\">' + esc(d.contactPhone) + \"</a>\" : \"\",\n      emailOk(d.contactEmail) ? '<a href=\"mailto:' + esc(d.contactEmail) + '\">' + esc(d.contactEmail) + \"</a>\" : \"\"].filter(Boolean).join(\", \"));\n    if (d.coachName) out.push(\"<b>Coach:</b> \" + esc(d.coachName));\n    if (d.space) out.push(\"<b>Where:</b> \" + esc(d.space));\n    out.push(\"<b>School's charge:</b> \" + (d.charge ? money(d.charge) + \" a week\" : \"none\"));\n    if (d.arrival) out.push(\"<b>Arrival and collection:</b> \" + esc(d.arrival));\n    if (d.notes) out.push(\"<b>Notes:</b> \" + esc(d.notes));\n    return h + out.join(\"<br>\") + \"</div>\";\n  }\n  function blankDetails() { return { contactName: \"\", contactEmail: \"\", contactPhone: \"\", coachName: \"\", space: \"\", charge: \"0\", arrival: \"\", notes: \"\" }; }\n  function copyDetails(d) { var o = blankDetails(); if (d) Object.keys(o).forEach(function (k) { o[k] = d[k] == null ? o[k] : String(d[k]); }); return o; }\n  function dField(label, key, val, type) {\n    return '<label for=\"d-' + key + '\">' + esc(label) + '</label><input id=\"d-' + key + '\" data-d=\"' + key + '\" type=\"' + (type || \"text\") + '\" value=\"' + esc(val) + '\">';\n  }\n  function detailFields(d) {\n    return dField(\"School contact's name\", \"contactName\", d.contactName) +\n      '<div class=\"grid2\"><div>' + dField(\"Their phone\", \"contactPhone\", d.contactPhone, \"tel\") + \"</div><div>\" + dField(\"Their email\", \"contactEmail\", d.contactEmail, \"email\") + \"</div></div>\" +\n      dField(\"Coach's name\", \"coachName\", d.coachName) + (d.coachEmail == null ? \"\" : dField(\"Coach's email (gets the register and the report link)\", \"coachEmail\", d.coachEmail, \"email\")) +\n      '<div class=\"grid2\"><div><label for=\"d-space\">Where it runs</label><select id=\"d-space\" data-d=\"space\"><option value=\"\">Choose…</option>' +\n      state.clubs.spaces.map(function (s) { return \"<option\" + (s === d.space ? \" selected\" : \"\") + \">\" + esc(s) + \"</option>\"; }).join(\"\") + \"</select></div><div>\" +\n      dField(\"School's charge a week (£)\", \"charge\", d.charge, \"number\") + \"</div></div>\" +\n      '<label for=\"d-arrival\">Arrival, handover and collection</label><textarea id=\"d-arrival\" data-d=\"arrival\" placeholder=\"Which gate, who brings the children over, where parents collect\">' + esc(d.arrival) + \"</textarea>\" +\n      '<label for=\"d-notes\">Anything else</label><textarea id=\"d-notes\" data-d=\"notes\">' + esc(d.notes) + \"</textarea>\";\n  }\n  function viewDetailsForm() {\n    return banner() + \"<h2>\" + esc(state.form.name) + '</h2><p class=\"muted\">Only you see this. Parents don\\'t.</p>' + detailFields(state.form.details) +\n      '<div class=\"actions\"><button class=\"btn\" type=\"button\" data-act=\"savedetails\">Save</button><button class=\"btn light\" type=\"button\" data-act=\"backtoclubs\">Cancel</button></div>';\n  }\n  // Starts a new form from a school already set up. Dates are always left blank, and it always starts closed.\n  // sameSchool: its next block, so keep the name, address and contacts too.\n  function formFrom(c, sameSchool) {\n    var f = blankForm(), s0 = c.sessions[0] || {};\n    f.sessions = c.sessions.map(function (s) {\n      return { time: s.time, ages: s.ages, places: String(s.places), yearGroups: String(s.yearGroups || \"\").split(\",\").map(function (g) { return g.trim(); }).filter(Boolean) };\n    });\n    f.price = String(s0.price == null ? \"8\" : s0.price); f.siblingPrice = String(s0.siblingPrice == null ? \"7\" : s0.siblingPrice);\n    if (sameSchool) {\n      f.clubName = c.name; f.venue = c.venue; f.address = c.address; f.day = c.day; f.coachEmail = c.coachEmail; f.details = copyDetails(c.details);\n    }\n    return f;\n  }\n\n  function blankForm() {\n    return { details: blankDetails(), clubName: \"\", venue: \"\", address: \"\", day: \"Monday\", first: \"\", weeks: \"5\", dates: \"\",\n      sessions: [{ time: \"\", ages: \"\", yearGroups: [], places: \"15\" }], price: \"8\", siblingPrice: \"7\", coachEmail: \"\", openNow: false };\n  }\n  function viewForm() {\n    var f = state.form || (state.form = blankForm()), c = state.clubs;\n    if (state.formStep === \"done\") return banner() + '<div class=\"panel\"><h2>School added</h2><p>It is <b>' + (f.openNow ? \"open\" : \"closed\") + '</b> for booking.</p>' + f._doneHtml + '<div class=\"actions\"><button class=\"btn\" type=\"button\" data-act=\"backtoclubs\">Back to schools</button></div></div>';\n    if (state.formStep === \"check\") return viewCheck();\n    var h = banner() + \"<h2>Add a new school</h2><p class=\\\"muted\\\">Fill this in when a school agrees to host. It starts closed, so nothing changes for parents until you open it.</p>\";\n    if (c.clubs.length && !f.clubName) h += '<label for=\"copyfrom\">Save typing: copy the sessions and prices from</label><select id=\"copyfrom\"><option value=\"\">Start from scratch</option>' +\n      c.clubs.map(function (x) { return '<option value=\"' + esc(x.clubId) + '\"' + (f._from === x.clubId ? \" selected\" : \"\") + \">\" + esc(x.name + (x.dates[0] ? \", from \" + dateText(x.dates[0]) : \"\")) + \"</option>\"; }).join(\"\") + \"</select>\";\n    h += \"<h3>What parents see</h3>\";\n    h += field(\"Short name (e.g. the school's name)\", \"clubName\", f.clubName) + field(\"Venue (full name of the school)\", \"venue\", f.venue) +\n      field(\"Address, and where in the school (e.g. in the hall)\", \"address\", f.address);\n    h += '<div class=\"grid2\"><div><label for=\"f-day\">Day of the week</label><select id=\"f-day\" data-f=\"day\">' + c.days.slice(1).concat(c.days.slice(0, 1)).map(function (d) {\n      return \"<option\" + (d === f.day ? \" selected\" : \"\") + \">\" + esc(d) + \"</option>\"; }).join(\"\") + \"</select></div></div>\";\n    h += '<div class=\"grid2\"><div>' + field(\"First session date\", \"first\", f.first, \"date\") + \"</div><div>\" + field(\"Number of weeks\", \"weeks\", f.weeks, \"number\") + \"</div></div>\";\n    h += '<div class=\"actions\"><button class=\"btn light\" type=\"button\" data-act=\"filldates\">Fill in the dates</button></div>';\n    h += '<label for=\"f-dates\">Session dates, year-month-day, one for each week (take out any half-term week)</label><textarea id=\"f-dates\" data-f=\"dates\" placeholder=\"2027-03-03, 2027-03-10, …\">' + esc(f.dates) + \"</textarea>\";\n    f.sessions.forEach(function (s, i) {\n      h += '<div class=\"panel\" style=\"margin-top:14px\"><div class=\"row\"><h3 style=\"margin:0\">Session ' + (i + 1) + \"</h3>\" +\n        (f.sessions.length > 1 ? '<button class=\"btn light\" type=\"button\" data-act=\"rmsession\" data-i=\"' + i + '\">Remove</button>' : \"\") + \"</div>\" +\n        '<div class=\"grid2\"><div><label>Time (e.g. 3.30–4.10pm)</label><input data-s=\"' + i + '\" data-k=\"time\" value=\"' + esc(s.time) + '\"></div>' +\n        '<div><label>Places</label><input type=\"number\" min=\"1\" max=\"60\" data-s=\"' + i + '\" data-k=\"places\" value=\"' + esc(s.places) + '\"></div></div>' +\n        '<label>Who it\\'s for (shown to parents)</label><input data-s=\"' + i + '\" data-k=\"ages\" placeholder=\"For older riders: Reception and Year 1\" value=\"' + esc(s.ages) + '\">' +\n        \"<label>Year groups allowed</label>\" + c.yearGroups.map(function (g) {\n          return '<label class=\"check\"><input type=\"checkbox\" data-s=\"' + i + '\" data-g=\"' + esc(g) + '\"' + (s.yearGroups.indexOf(g) >= 0 ? \" checked\" : \"\") + \"> \" + esc(g) + \"</label>\"; }).join(\"\") + \"</div>\";\n    });\n    if (f.sessions.length < 4) h += '<div class=\"actions\"><button class=\"btn light\" type=\"button\" data-act=\"addsession\">+ Add another session</button></div>';\n    h += '<div class=\"grid2\"><div>' + field(\"Price per session (£)\", \"price\", f.price, \"number\") + \"</div><div>\" + field(\"Brother/sister price (£)\", \"siblingPrice\", f.siblingPrice, \"number\") + \"</div></div>\";\n    h += field(\"Coach's email (gets the register and the report link; blank = \" + c.defaultCoachEmail + \")\", \"coachEmail\", f.coachEmail, \"email\");\n    h += '<h3>Only you see this</h3><p class=\"muted\">You can leave any of it blank and add it later.</p>' + detailFields(f.details);\n    h += '<label class=\"check\"><input type=\"checkbox\" data-f=\"openNow\"' + (f.openNow ? \" checked\" : \"\") + \"> Open for booking straight away (leave unticked until the website page is ready)</label>\";\n    h += '<div class=\"actions\"><button class=\"btn\" type=\"button\" data-act=\"checkform\">Check it</button><button class=\"btn light\" type=\"button\" data-act=\"backtoclubs\">Cancel</button></div>';\n    return h;\n  }\n  function field(label, key, val, type) {\n    return '<label for=\"f-' + key + '\">' + esc(label) + '</label><input id=\"f-' + key + '\" data-f=\"' + key + '\" type=\"' + (type || \"text\") + '\" value=\"' + esc(val) + '\">';\n  }\n  function dateList(text) { return String(text || \"\").split(/[\\s,;]+/).filter(Boolean); }\n  function payload() {\n    var f = state.form;\n    return { clubName: f.clubName, venue: f.venue, address: f.address, day: f.day, dates: dateList(f.dates),\n      sessions: f.sessions.map(function (s) { return { time: s.time, ages: s.ages, yearGroups: s.yearGroups, places: s.places }; }),\n      price: f.price, siblingPrice: f.siblingPrice, coachEmail: f.coachEmail, openNow: f.openNow, details: f.details };\n  }\n  function viewCheck() {\n    var f = state.form, p = payload();\n    var h = banner() + \"<h2>Check the details</h2><div class=\\\"panel\\\"><b>\" + esc(p.clubName) + \"</b><br>\" + esc(p.venue) + \"<br>\" + esc(p.address) + \"<br>\" +\n      esc(p.day) + \"s: \" + esc(dateList_(p.dates)) + \"<br>\" + money(p.price) + \" a session, siblings \" + money(p.siblingPrice) + \"<br>Register goes to: \" + esc(p.coachEmail || state.clubs.defaultCoachEmail) + \"</div>\";\n    p.sessions.forEach(function (s, i) {\n      h += '<div class=\"panel\"><b>Session ' + (i + 1) + \"</b>, \" + esc(s.time) + \"<br>\" + esc(s.ages) + \"<br>\" + esc(s.yearGroups.join(\", \")) + \" · \" + esc(s.places) + \" places</div>\";\n    });\n    h += '<div class=\"panel\">' + detailsHtml(p.details) + \"</div>\";\n    h += '<p class=\"' + (f.openNow ? \"warn\" : \"muted\") + '\">' + (f.openNow ? \"It will be OPEN for booking straight away.\" : \"It will start CLOSED for booking.\") + \"</p>\";\n    return h + '<div class=\"actions\"><button class=\"btn\" type=\"button\" data-act=\"saveclub\" id=\"saveclub\">Looks right: add this school</button><button class=\"btn light\" type=\"button\" data-act=\"editform\">Go back and change</button></div>';\n  }\n\n  // ---- feedback -----------------------------------------------------------------------------\n  function emailRow(title, text, on, what) {\n    return '<div class=\"sess\"><div class=\"row\"><b>' + title + \"</b>\" + (on ? chip(\"ON\", \"green\") : chip(\"OFF\")) + '</div><p class=\"muted\">' + text + \"</p>\" +\n      '<button class=\"btn ' + (on ? \"light\" : \"\") + '\" type=\"button\" data-act=\"setemails\" data-what=\"' + what + '\" data-on=\"' + (on ? \"0\" : \"1\") + '\">Turn ' + title.toLowerCase() + (on ? \" off\" : \" on\") + \"</button></div>\";\n  }\n  function dealtButton(kind, x) {\n    return x.look ? '<button class=\"btn light\" type=\"button\" data-act=\"dealt\" data-kind=\"' + kind + '\" data-key=\"' + esc(x.key) + '\" data-on=\"' + (x.dealt ? \"0\" : \"1\") + '\">' + (x.dealt ? \"Not dealt with\" : \"Mark as dealt with\") + \"</button>\" : \"\";\n  }\n  function reportCard(r) {\n    return '<article class=\"panel\"><div class=\"row\"><h2>' + esc(r.club) + \"</h2>\" + chip(r.went.toUpperCase(), r.went === \"Good\" ? \"green\" : r.went === \"Poor\" ? \"red\" : \"amber\") + \"</div>\" +\n      '<div class=\"muted\">Coach report · ' + esc(dateText(r.date)) + \" · \" + esc(r.coach) + \" · \" + r.came + \" of \" + r.booked + \" came</div>\" +\n      (r.accident ? '<p class=\"warn\">Accident or concern: ' + esc(r.accidentNotes) + \"</p>\" : \"\") +\n      (r.absent ? \"<p><b>Didn't come:</b> \" + esc(r.absent) + \"</p>\" : \"\") + (r.support ? \"<p><b>Support or session change:</b> \" + esc(r.support) + \"</p>\" : \"\") +\n      (r.next ? \"<p><b>For next week:</b> \" + esc(r.next) + \"</p>\" : \"\") + (r.look ? '<div class=\"actions\">' + dealtButton(\"report\", r) + \"</div>\" : \"\") + \"</article>\";\n  }\n  function parentCard(p) {\n    return '<article class=\"panel\"><div class=\"row\"><h2>' + esc(p.answer) + \"</h2>\" + (p.dealt ? chip(\"DEALT WITH\", \"green\") : p.contact ? chip(\"WANTS A REPLY\", \"red\") : /stars?$/.test(p.answer) && p.look ? chip(\"LOW RATING\", \"red\") : p.look ? chip(\"SUGGESTION\", \"amber\") : p.quote ? chip(\"OK TO QUOTE\", \"green\") : \"\") + \"</div>\" +\n      '<div class=\"muted\">' + esc(p.parent) + \" · \" + esc(p.club) + \" · \" + esc(p.which) + (p.date ? \", \" + esc(dateText(p.date)) : \"\") + (p.again ? \" · next block: \" + esc(p.again) : \"\") + \"</div>\" +\n      (p.comment ? \"<p>\" + esc(p.comment) + \"</p>\" : \"\") +\n      '<div class=\"actions\"><button class=\"btn light\" type=\"button\" data-act=\"gobooking\" data-id=\"' + esc(p.ref) + '\">See their booking</button>' + dealtButton(\"parent\", p) + \"</div></article>\";\n  }\n  function viewFeedback() {\n    var d = state.feedback, h = banner();\n    function todo(x) { return x.look && !x.dealt; }\n    function rest(x) { return !todo(x); }\n    var reports = d.reports.filter(todo), parents = d.parents.filter(todo), n = reports.length + parents.length;\n    if (n) h += \"<h3>To look at (\" + n + \")</h3>\" + reports.map(reportCard).join(\"\") + parents.map(parentCard).join(\"\");\n    if (d.missing.length) {\n      h += \"<h3>No coach report yet</h3>\";\n      d.missing.forEach(function (m) {\n        h += '<div class=\"panel\"><div class=\"row\"><div><b>' + esc(m.club) + '</b><div class=\"muted\">' + esc(dateText(m.date)) + \"</div></div>\" +\n          (m.link ? '<button class=\"btn light\" type=\"button\" data-act=\"copy\" data-text=\"' + esc(m.link) + '\">Copy the coach\\'s link</button>' : \"\") + \"</div></div>\";\n      });\n    }\n    reports = d.reports.filter(rest); parents = d.parents.filter(rest);\n    h += \"<h3>What parents said</h3>\" + (parents.length ? parents.map(parentCard).join(\"\") : '<p class=\"muted\">Nothing ' + (d.parents.length ? \"else\" : \"yet\") + \".</p>\");\n    h += \"<h3>Coach reports</h3>\" + (reports.length ? reports.map(reportCard).join(\"\") : '<p class=\"muted\">Nothing ' + (d.reports.length ? \"else\" : \"yet\") + \".</p>\");\n    h += \"<h3>Automatic emails</h3><div class=\\\"panel\\\">\";\n    if (!d.ready) return h + '<p class=\"muted\">These still need setting up before they can be turned on.</p></div>';\n    return h + emailRow(\"Reminders\", \"Parents get one two days before each session. If you cancel a session, turn these off until that date has passed.\", d.reminders, \"reminders\") +\n      emailRow(\"Feedback\", \"After each session ends, the coach gets a short report to fill in and parents get one quick question.\", d.on, \"feedback\") +\n      '<div class=\"sess\"><b>How often to ask parents</b><p class=\"muted\">' + (d.endsOnly ? \"After the first and last session only.\" : \"After every session.\") + \"</p>\" +\n      '<button class=\"btn light\" type=\"button\" data-act=\"setemails\" data-what=\"endsOnly\" data-on=\"' + (d.endsOnly ? \"0\" : \"1\") + '\">' + (d.endsOnly ? \"Ask after every session\" : \"Ask after the first and last only\") + \"</button></div></div>\";\n  }\n\n  // ---- rendering and events -----------------------------------------------------------------\n  function render() {\n    var v = document.getElementById(\"view\");\n    if (state.tab === \"overview\") v.innerHTML = viewOverview();\n    else if (state.tab === \"bookings\") v.innerHTML = viewBookings();\n    else if (state.tab === \"registers\") v.innerHTML = viewRegisters();\n    else if (state.tab === \"feedback\") v.innerHTML = viewFeedback();\n    else v.innerHTML = viewClubs();\n  }\n  function refreshList() { var el = document.getElementById(\"list\"); if (el) el.innerHTML = bookingList(); }\n  function copyText(text) {\n    function fallback() { window.prompt(\"Copy this link:\", text); }\n    try { navigator.clipboard.writeText(text).then(function () { say(\"ok\", \"Link copied.\"); render(); }, fallback); } catch (e) { fallback(); }\n  }\n\n  document.getElementById(\"tabs\").addEventListener(\"click\", function (e) {\n    var b = e.target.closest(\"button\"); if (!b) return;\n    say(null); if (b.getAttribute(\"data-tab\") === \"clubs\") state.formStep = \"list\";\n    go(b.getAttribute(\"data-tab\"));\n  });\n  document.getElementById(\"refresh\").addEventListener(\"click\", function () {\n    say(null); state.register = null; go(state.tab, true);\n  });\n\n  var view = document.getElementById(\"view\");\n  view.addEventListener(\"input\", function (e) {\n    var t = e.target;\n    if (t.id === \"q\") { state.q = t.value; refreshList(); return; }\n    if (!state.form) return;\n    if (t.hasAttribute(\"data-d\")) { state.form.details[t.getAttribute(\"data-d\")] = t.value; return; }\n    if (t.hasAttribute(\"data-f\") && t.type !== \"checkbox\") state.form[t.getAttribute(\"data-f\")] = t.value;\n    if (t.hasAttribute(\"data-k\")) state.form.sessions[Number(t.getAttribute(\"data-s\"))][t.getAttribute(\"data-k\")] = t.value;\n  });\n  view.addEventListener(\"change\", function (e) {\n    var t = e.target;\n    if (t.id === \"regclub\") { state.regClub = t.value; state.register = null; go(\"registers\"); return; }\n    if (t.id === \"regdate\") { state.regDate = t.value; render(); return; }\n    if (!state.form) return;\n    if (t.id === \"copyfrom\") {\n      var from = state.clubs.clubs.filter(function (c) { return c.clubId === t.value; })[0], keep = state.form.details;\n      state.form = from ? formFrom(from, false) : blankForm(); state.form._from = t.value; state.form.details = keep; render(); return;\n    }\n    if (t.tagName === \"SELECT\" && t.hasAttribute(\"data-d\")) { state.form.details[t.getAttribute(\"data-d\")] = t.value; return; }\n    if (t.type === \"checkbox\" && t.hasAttribute(\"data-g\")) {\n      var s = state.form.sessions[Number(t.getAttribute(\"data-s\"))], g = t.getAttribute(\"data-g\"), at = s.yearGroups.indexOf(g);\n      if (t.checked && at < 0) s.yearGroups.push(g); if (!t.checked && at >= 0) s.yearGroups.splice(at, 1);\n    } else if (t.type === \"checkbox\" && t.hasAttribute(\"data-f\")) {\n      state.form[t.getAttribute(\"data-f\")] = t.checked;\n    } else if (t.tagName === \"SELECT\" && t.hasAttribute(\"data-f\")) {\n      state.form[t.getAttribute(\"data-f\")] = t.value;\n    }\n  });\n  view.addEventListener(\"click\", function (e) {\n    var el = e.target.closest(\"[data-act]\"); if (!el) return;\n    var act = el.getAttribute(\"data-act\");\n    if (act === \"toggle\") { var id = el.getAttribute(\"data-id\"); state.open[id] = !state.open[id]; el.parentNode.className = \"item\" + (state.open[id] ? \" open\" : \"\"); }\n    else if (act === \"gobooking\") { state.filter = \"all\"; state.q = el.getAttribute(\"data-id\"); state.open[state.q] = true; go(\"bookings\"); }\n    else if (act === \"filter\") { state.filter = el.getAttribute(\"data-v\"); render(); }\n    else if (act === \"print\") { window.print(); }\n    else if (act === \"copy\") { copyText(el.getAttribute(\"data-text\")); }\n    else if (act === \"newclub\") { state.form = blankForm(); state.formStep = \"edit\"; say(null); render(); }\n    else if (act === \"nextblock\") { state.form = formFrom(clubById(el.getAttribute(\"data-club\")), true); state.formStep = \"edit\"; say(null); render(); window.scrollTo(0, 0); }\n    else if (act === \"editdetails\") { var c = clubById(el.getAttribute(\"data-club\")); state.form = { clubId: c.clubId, name: c.name, details: copyDetails(c.details) }; state.form.details.coachEmail = c.coachEmail || \"\"; state.formStep = \"details\"; say(null); render(); window.scrollTo(0, 0); }\n    else if (act === \"savedetails\") { saveDetails(el); }\n    else if (act === \"setemails\") { setEmails(el); }\n    else if (act === \"dealt\") { setDealt(el); }\n    else if (act === \"gofeedback\") { say(null); go(\"feedback\", true); window.scrollTo(0, 0); }\n    else if (act === \"backtoclubs\") { state.formStep = \"list\"; state.form = null; say(null); render(); }\n    else if (act === \"addsession\") { state.form.sessions.push({ time: \"\", ages: \"\", yearGroups: [], places: \"15\" }); render(); }\n    else if (act === \"rmsession\") { state.form.sessions.splice(Number(el.getAttribute(\"data-i\")), 1); render(); }\n    else if (act === \"filldates\") { fillDates(); }\n    else if (act === \"checkform\") { say(null); state.formStep = \"check\"; render(); window.scrollTo(0, 0); }\n    else if (act === \"editform\") { say(null); state.formStep = \"edit\"; render(); }\n    else if (act === \"saveclub\") { saveClub(el); }\n    else if (act === \"setopen\") { setOpen(el); }\n  });\n\n  function clubById(id) { return state.clubs.clubs.filter(function (c) { return c.clubId === id; })[0]; }\n  function saveDetails(btn) {\n    btn.disabled = true; btn.textContent = \"Saving…\";\n    call(\"api_saveDetails\", state.form.clubId, state.form.details).then(function () {\n      say(\"ok\", \"Saved.\"); state.form = null; state.formStep = \"list\"; return load(\"clubs\", true);\n    }).then(render).catch(function (e) { say(\"err\", errText(e)); render(); window.scrollTo(0, 0); });\n  }\n  function setEmails(el) {\n    var what = el.getAttribute(\"data-what\"), on = el.getAttribute(\"data-on\") === \"1\";\n    var ask = { reminders: \"Turn on reminders? Parents will start getting them automatically.\", feedback: \"Turn on feedback? Coaches and parents will start getting the emails automatically.\" }[what];\n    if (on && ask && !window.confirm(ask)) return;\n    el.disabled = true;\n    call(\"api_setEmails\", what, on).then(function () {\n      say(\"ok\", what === \"reminders\" ? \"Reminders are \" + (on ? \"on.\" : \"off.\") : what === \"feedback\" ? \"Feedback is \" + (on ? \"on.\" : \"off.\") : \"Parents will be asked after \" + (on ? \"the first and last session only.\" : \"every session.\"));\n      return load(\"feedback\", true);\n    }).then(render).then(function () { window.scrollTo(0, 0); }).catch(function (e) { say(\"err\", errText(e)); render(); });\n  }\n  function setDealt(el) {\n    var on = el.getAttribute(\"data-on\") === \"1\";\n    el.disabled = true;\n    call(\"api_setDealt\", el.getAttribute(\"data-kind\"), el.getAttribute(\"data-key\"), on).then(function () {\n      say(\"ok\", on ? \"Marked as dealt with.\" : \"Moved back to the top.\"); state.overview = null; return load(\"feedback\", true);\n    }).then(render).catch(function (e) { say(\"err\", errText(e)); render(); });\n  }\n  function fillDates() {\n    var f = state.form, n = Math.max(1, Math.min(12, Number(f.weeks) || 0));\n    var m = /^(\\d{4})-(\\d{2})-(\\d{2})$/.exec(f.first || \"\");\n    if (!m) { say(\"err\", \"Please choose the first session date first.\"); render(); return; }\n    var out = [], d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));\n    for (var i = 0; i < n; i++) { out.push(d.toISOString().slice(0, 10)); d = new Date(d.getTime() + 7 * 864e5); }\n    f.dates = out.join(\", \");\n    var names = [\"Sunday\",\"Monday\",\"Tuesday\",\"Wednesday\",\"Thursday\",\"Friday\",\"Saturday\"];\n    f.day = names[new Date(out[0] + \"T12:00:00Z\").getUTCDay()];\n    say(null); render();\n  }\n  function saveClub(btn) {\n    btn.disabled = true; btn.textContent = \"Adding…\";\n    call(\"api_newClub\", payload()).then(function (r) {\n      state.clubs = null; state.overview = null; state.register = null;\n      state.form._doneHtml = '<p>Club ID: <b>' + esc(r.clubId) + \"</b></p><p><b>Next:</b></p><ol><li>Press <b>Open all sessions</b> on its card when you want parents to book.</li><li>Send the school this link:</li></ol>\" +\n        '<div class=\"linkbox\">' + esc(bookingLink(r.clubId)) + '</div><p class=\"muted\">To change its \"Coming soon\" card on the website, tell Claude \"add the website page for ' + esc(state.form.clubName) + '\" and give the club ID above.</p>';\n      state.formStep = \"done\"; say(null); return load(\"clubs\", true);\n    }).then(render).catch(function (e) {\n      say(\"err\", errText(e)); state.formStep = \"edit\"; render(); window.scrollTo(0, 0);\n    });\n  }\n  function setOpen(el) {\n    var open = el.getAttribute(\"data-open\") === \"1\", club = el.getAttribute(\"data-club\"), session = el.getAttribute(\"data-session\");\n    var c = state.clubs.clubs.filter(function (x) { return x.clubId === club; })[0];\n    var what = (session ? \"Session \" + session.replace(/^S/, \"\") + \" at \" : \"all sessions at \") + (c ? c.name : club);\n    var q = open ? \"Open booking for \" + what + \"? Parents will be able to book and pay.\" : \"Close booking for \" + what + \"? Parents won't be able to book it. Existing bookings are not affected.\";\n    if (!window.confirm(q)) return;\n    el.disabled = true;\n    call(\"api_setOpen\", club, session, open).then(function () {\n      say(\"ok\", (open ? \"Opened: \" : \"Closed: \") + what); state.overview = null; return load(\"clubs\", true);\n    }).then(render).catch(function (e) { say(\"err\", errText(e)); render(); });\n  }\n\n  document.addEventListener(\"visibilitychange\", function () {\n    if (!document.hidden && state.tab === \"overview\" && Date.now() - (state.loadedAt.overview || 0) > 60000) go(\"overview\", true);\n  });\n  go(\"overview\", true);\n})();\n</script>\n</body>\n</html>\n";

// ---------------------------------------------------------------------------
// Entry point and the two locks
// ---------------------------------------------------------------------------

function doGet() {
  var me = userEmail_();
  var allowed = false;
  try { requireAdmin_(); allowed = true; } catch (err) { allowed = false; }
  if (!allowed) {
    return HtmlService.createHtmlOutput(
      "<!DOCTYPE html><html><head><meta name='viewport' content='width=device-width, initial-scale=1'></head>" +
      "<body style='font-family:sans-serif;max-width:32em;margin:3em auto;padding:0 1em'>" +
      "<h1>Freewheelerz admin</h1><p>Sorry, this page is private" +
      (me ? " and <b>" + esc_(me) + "</b> isn't on the list." : ". Please sign in with the Freewheelerz Google account.") +
      "</p></body></html>").setTitle("Freewheelerz admin");
  }
  return HtmlService.createHtmlOutput(PAGE_HTML)
    .setTitle("Freewheelerz admin")
    .addMetaTag("viewport", "width=device-width, initial-scale=1")
    .setFaviconUrl(SITE + "/favicon.ico");
}

function userEmail_() {
  try { return String(Session.getActiveUser().getEmail() || "").trim().toLowerCase(); } catch (e) { return ""; }
}

function allowedEmails_() {
  var list = [];
  try {
    var owner = ss_().getOwner();
    if (owner && owner.getEmail()) list.push(String(owner.getEmail()).trim().toLowerCase());
  } catch (e) { /* e.g. a shared drive has no owner: only the Settings list applies */ }
  setting_(ADMIN_USERS_SETTING).split(/[\s,;]+/).forEach(function (m) {
    m = m.trim().toLowerCase();
    if (m && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m) && list.indexOf(m) < 0) list.push(m);
  });
  return list;
}

/** Every function the page can call starts with this. */
function requireAdmin_() {
  var me = userEmail_();
  if (!me || allowedEmails_().indexOf(me) < 0) throw new Error("Not allowed");
  return me;
}

// ---------------------------------------------------------------------------
// Reading the Sheet
// ---------------------------------------------------------------------------

function ss_() { return SpreadsheetApp.openById(SHEET_ID); }

function rows_(tabName) {
  var sh = ss_().getSheetByName(tabName);
  if (!sh || sh.getLastRow() < 1) return [];
  var values = sh.getDataRange().getValues();
  var headers = values.shift();
  return values.map(function (r, i) {
    var o = { _row: i + 2 };
    headers.forEach(function (h, j) { o[h] = r[j]; });
    return o;
  });
}

function setting_(name) {
  var found = rows_(TAB.settings).filter(function (r) { return String(r["Setting"]).trim() === name; })[0];
  return found ? String(found["Value"]).trim() : "";
}

function str_(v) { return v == null ? "" : String(v).replace(/^'/, "").trim(); }
function num_(v) { var n = Number(v); return isNaN(n) ? 0 : n; }
function pounds_(n) { return Math.round(n * 100) / 100; }
function stamp_(v) {
  if (v instanceof Date && !isNaN(v)) return Utilities.formatDate(v, TZ, "yyyy-MM-dd'T'HH:mm:ss");
  return str_(v);
}
function yes_(v) { return String(v).trim().toLowerCase() === "yes"; }
function esc_(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function clubRows_() {
  return rows_(TAB.clubs).filter(function (r) { return r["Club ID"] && r["Session ID"]; }).map(function (r) {
    return {
      clubId: str_(r["Club ID"]), clubName: str_(r["Club name"]), venue: str_(r["Venue"]), address: str_(r["Address"]),
      day: str_(r["Day"]),
      dates: str_(r["Session dates (YYYY-MM-DD, comma separated)"]).split(",").map(function (d) { return d.trim(); }).filter(Boolean),
      sessionId: str_(r["Session ID"]), sessionName: str_(r["Session name"]), time: str_(r["Time"]), ages: str_(r["Ages"]),
      yearGroups: str_(r["Year groups"]), places: num_(r["Places"]), price: num_(r["Price per session (£)"]),
      siblingPrice: num_(r["Sibling price per session (£)"]), open: yes_(r["Open for booking (yes/no)"]),
      coachEmail: str_(r["Coach email"]), _row: r._row
    };
  });
}

/** Groups the Clubs tab (one row per session) into clubs, in Sheet order. */
function groupClubs_() {
  var order = [], by = {};
  clubRows_().forEach(function (s) {
    if (!by[s.clubId]) {
      by[s.clubId] = { clubId: s.clubId, name: s.clubName, venue: s.venue, address: s.address, day: s.day,
        dates: s.dates, coachEmail: s.coachEmail, sessions: [] };
      order.push(s.clubId);
    }
    by[s.clubId].sessions.push(s);
  });
  return order.map(function (id) { return by[id]; });
}

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------

function api_overview() {
  var me = requireAdmin_();
  var now = new Date();
  var bookings = rows_(TAB.bookings), children = rows_(TAB.children);
  var byId = {};
  bookings.forEach(function (b) { byId[b["Booking ID"]] = b; });

  var booked = {}, held = {}, money = {};
  children.forEach(function (c) {
    var b = byId[c["Booking ID"]];
    if (!b) return;
    var status = b["Status"], key = c["Club ID"] + "|" + c["Session ID"];
    if (status === "PAID" || status === "PART REFUNDED") {
      booked[key] = (booked[key] || 0) + 1;
      if (b["Mode"] === "live") money[key] = (money[key] || 0) + num_(c["Price (£)"]);
    } else if (status === "HELD" && new Date(b["Hold expires"]) > now) {
      held[key] = (held[key] || 0) + 1;
    }
  });

  var live = bookings.filter(function (b) { return b["Mode"] === "live" && PAID_STATES.indexOf(b["Status"]) >= 0; });
  var test = bookings.filter(function (b) { return b["Mode"] !== "live" && PAID_STATES.indexOf(b["Status"]) >= 0; });
  var perClub = {};
  live.forEach(function (b) {
    var id = str_(b["Club ID"]);
    perClub[id] = perClub[id] || { taken: 0, refunded: 0 };
    perClub[id].taken += num_(b["Total (£)"]);
    perClub[id].refunded += num_(b["Refunded (£)"]);
  });

  var clubs = groupClubs_().map(function (c) {
    var t = perClub[c.clubId] || { taken: 0, refunded: 0 };
    return {
      clubId: c.clubId, name: c.name, venue: c.venue, day: c.day, dates: c.dates,
      taken: pounds_(t.taken), refunded: pounds_(t.refunded), net: pounds_(t.taken - t.refunded),
      sessions: c.sessions.map(function (s) {
        var key = s.clubId + "|" + s.sessionId;
        var b = booked[key] || 0, h = held[key] || 0;
        return { sessionId: s.sessionId, name: s.sessionName, time: s.time, ages: s.ages, places: s.places,
          booked: b, held: h, left: Math.max(0, s.places - b - h), open: s.open, money: pounds_(money[key] || 0) };
      })
    };
  });

  var taken = 0, refunded = 0;
  live.forEach(function (b) { taken += num_(b["Total (£)"]); refunded += num_(b["Refunded (£)"]); });
  var liveChildren = children.filter(function (c) {
    var b = byId[c["Booking ID"]];
    return b && b["Mode"] === "live" && (b["Status"] === "PAID" || b["Status"] === "PART REFUNDED");
  }).length;
  var paidBookings = live.filter(function (b) { return b["Status"] === "PAID" || b["Status"] === "PART REFUNDED"; }).length;

  var clubName = {};
  clubs.forEach(function (c) { clubName[c.clubId] = c.name; });
  var recent = bookings.filter(function (b) { return b["Status"] !== "EXPIRED" && b["Booking ID"]; })
    .sort(function (a, z) { return new Date(z["Created"]) - new Date(a["Created"]); }).slice(0, 8)
    .map(function (b) {
      var kids = children.filter(function (c) { return c["Booking ID"] === b["Booking ID"]; })
        .map(function (c) { return str_(c["First name"]); });
      return { id: str_(b["Booking ID"]), created: stamp_(b["Created"]), status: str_(b["Status"]),
        parent: str_(b["Parent name"]), kids: kids, total: num_(b["Total (£)"]), mode: str_(b["Mode"]),
        club: clubName[str_(b["Club ID"])] || str_(b["Club ID"]) };
    });

  return { ok: true, user: me, now: stamp_(now),
    totals: { paidBookings: paidBookings, children: liveChildren, taken: pounds_(taken), refunded: pounds_(refunded),
      net: pounds_(taken - refunded), testBookings: test.length },
    lookAt: toLookAt_(), clubs: clubs, recent: recent };
}

// ---------------------------------------------------------------------------
// Bookings
// ---------------------------------------------------------------------------

function api_bookings() {
  requireAdmin_();
  var kidsBy = {};
  rows_(TAB.children).forEach(function (c) {
    var id = c["Booking ID"];
    (kidsBy[id] = kidsBy[id] || []).push({
      name: (str_(c["First name"]) + " " + str_(c["Surname"])).trim(), dob: str_(c["Date of birth"]),
      school: str_(c["School"]), year: str_(c["Year group"]), needs: str_(c["Medical / additional needs"]),
      tall: str_(c["Tall for age?"]), photos: str_(c["Photo permission"]), price: num_(c["Price (£)"]),
      sessionId: str_(c["Session ID"]), status: str_(c["Status"])
    });
  });
  var clubName = {}, sessionName = {};
  clubRows_().forEach(function (s) { clubName[s.clubId] = s.clubName; sessionName[s.clubId + "|" + s.sessionId] = s.sessionName + ", " + s.time; });

  var list = rows_(TAB.bookings).filter(function (b) { return b["Booking ID"]; })
    .sort(function (a, z) { return new Date(z["Created"]) - new Date(a["Created"]); }).slice(0, 500)
    .map(function (b) {
      var club = str_(b["Club ID"]);
      var kids = (kidsBy[b["Booking ID"]] || []).map(function (k) {
        k.session = sessionName[club + "|" + k.sessionId] || k.sessionId;
        return k;
      });
      var pay = str_(b["Stripe payment"]);
      return {
        id: str_(b["Booking ID"]), created: stamp_(b["Created"]), status: str_(b["Status"]), mode: str_(b["Mode"]),
        club: clubName[club] || club, parent: str_(b["Parent name"]), email: str_(b["Parent email"]),
        mobile: str_(b["Parent mobile"]), emergency: str_(b["Emergency contact"]), emergencyPhone: str_(b["Emergency phone"]),
        total: num_(b["Total (£)"]), refunded: num_(b["Refunded (£)"]), paidAt: stamp_(b["Paid at"]),
        payment: /^pi_[A-Za-z0-9]+$/.test(pay) ? pay : "", kids: kids
      };
    });
  return { ok: true, bookings: list };
}

// ---------------------------------------------------------------------------
// Registers
// ---------------------------------------------------------------------------

function api_register(clubId) {
  requireAdmin_();
  var club = groupClubs_().filter(function (c) { return c.clubId === clubId; })[0];
  if (!club) throw new Error("Club not found");
  var byId = {};
  rows_(TAB.bookings).forEach(function (b) { byId[b["Booking ID"]] = b; });
  var kids = rows_(TAB.children).filter(function (c) {
    var b = byId[c["Booking ID"]];
    return c["Club ID"] === clubId && b && (b["Status"] === "PAID" || b["Status"] === "PART REFUNDED");
  });
  return {
    ok: true, clubId: club.clubId, name: club.name, venue: club.venue, address: club.address, day: club.day, dates: club.dates,
    sessions: club.sessions.map(function (s) {
      var list = kids.filter(function (c) { return str_(c["Session ID"]) === s.sessionId; }).map(function (c) {
        var b = byId[c["Booking ID"]];
        return { first: str_(c["First name"]), surname: str_(c["Surname"]), year: str_(c["Year group"]),
          needs: str_(c["Medical / additional needs"]), photos: str_(c["Photo permission"]), tall: str_(c["Tall for age?"]),
          parent: str_(b["Parent name"]), mobile: str_(b["Parent mobile"]),
          emergency: str_(b["Emergency contact"]), emergencyPhone: str_(b["Emergency phone"]), ref: str_(b["Booking ID"]) };
      }).sort(function (a, z) { return (a.surname + a.first).toLowerCase() < (z.surname + z.first).toLowerCase() ? -1 : 1; });
      return { sessionId: s.sessionId, name: s.sessionName, time: s.time, ages: s.ages, places: s.places, children: list };
    })
  };
}

// ---------------------------------------------------------------------------
// Clubs: list, open/close, add a new one
// ---------------------------------------------------------------------------

function api_clubs() {
  requireAdmin_();
  var details = details_();
  return { ok: true, today: Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd"), yearGroups: YEAR_GROUPS, days: DAYS,
    spaces: SPACES, defaultCoachEmail: DEFAULT_COACH_EMAIL,
    clubs: groupClubs_().map(function (c) { c.details = details[c.clubId] || null; return c; }) };
}

// ---------------------------------------------------------------------------
// School details: who to ring, which coach, what the school charges. Only for the people allowed into this app.
// ---------------------------------------------------------------------------

function details_() {
  var by = {};
  rows_(TAB.details).forEach(function (r) {
    if (!r["Club ID"]) return;
    by[str_(r["Club ID"])] = { contactName: str_(r["Contact name"]), contactEmail: str_(r["Contact email"]),
      contactPhone: str_(r["Contact phone"]), coachName: str_(r["Coach name"]), space: str_(r["Where it runs"]),
      charge: num_(r["School charge per week (£)"]), arrival: str_(r["Arrival and collection"]), notes: str_(r["Notes"]), _row: r._row };
  });
  return by;
}

/** Checks the "only you see this" part of the form. Everything in it can be left blank. */
function checkDetails_(d) {
  d = d || {};
  var email = String(d.contactEmail || "").trim();
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("The school contact's email doesn't look right.");
  var space = String(d.space || "").trim();
  if (space && SPACES.indexOf(space) < 0) throw new Error("Please choose where it runs from the list.");
  var charge = String(d.charge == null ? "" : d.charge).trim() === "" ? 0 : Number(d.charge);
  if (!(charge >= 0 && charge <= 500)) throw new Error("The school's charge must be between £0 and £500 a week.");
  return { contactName: cell_(d.contactName, 80), contactEmail: cell_(email, 120), contactPhone: cell_(d.contactPhone, 30),
    coachName: cell_(d.coachName, 60), space: space, charge: charge, arrival: cell_(d.arrival, 500), notes: cell_(d.notes, 1000) };
}

function writeDetails_(clubId, d) {
  var book = ss_(), sh = book.getSheetByName(TAB.details);
  if (!sh) {
    sh = book.insertSheet(TAB.details);
    sh.getRange(1, 1, 1, DETAIL_HEADERS.length).setValues([DETAIL_HEADERS]);
  }
  var old = details_()[clubId];
  var row = old ? old._row : sh.getLastRow() + 1;
  // Plain text, so the Sheet can't drop the 0 from a phone number. The charge stays a number.
  sh.getRange(row, 1, 1, 6).setNumberFormat("@");
  sh.getRange(row, 1, 1, DETAIL_HEADERS.length).setValues([[clubId, d.contactName, d.contactEmail, d.contactPhone,
    d.coachName, d.space, d.charge, d.arrival, d.notes, new Date()]]);
}

function api_saveDetails(clubId, d) {
  var me = requireAdmin_();
  var clean = checkDetails_(d), coachEmail = String((d && d.coachEmail) || "").trim();
  if (coachEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(coachEmail)) throw new Error("The coach's email doesn't look right.");
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (!clubRows_().some(function (s) { return s.clubId === clubId; })) throw new Error("Club not found");
    writeDetails_(clubId, clean);
    if (coachEmail) {
      var col = CLUB_HEADERS.indexOf("Coach email") + 1, sh = ss_().getSheetByName(TAB.clubs);
      clubRows_().forEach(function (s) { if (s.clubId === clubId && s.coachEmail !== coachEmail) sh.getRange(s._row, col).setValue(cell_(coachEmail, 120)); });
    }
    log_("admin: school details saved", clubId + " by " + me);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

// ---------------------------------------------------------------------------
// Feedback: coach reports and what parents said (collected by the separate feedback app)
// ---------------------------------------------------------------------------

/** The same private-link check the feedback app makes. Without the key nobody can work a link out. */
function feedbackToken_(what, key) {
  return Utilities.computeHmacSha256Signature(what, key).map(function (b) { return ("0" + (b & 255).toString(16)).slice(-2); })
    .join("").slice(0, 32);
}

function api_feedback() {
  requireAdmin_();
  var key = setting_(FEEDBACK_KEY), url = setting_(FEEDBACK_URL), today = Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd");
  var reports = rows_(TAB.reports).filter(function (r) { return r["Club ID"]; }).map(function (r) {
    return { clubId: str_(r["Club ID"]), club: str_(r["Club"]), date: str_(r["Date"]), coach: str_(r["Coach"]), came: num_(r["Came"]),
      booked: num_(r["Booked"]), absent: str_(r["Absent"]), went: str_(r["How it went"]), support: str_(r["Support or session change"]),
      accident: yes_(r["Accident or concern"]), accidentNotes: str_(r["Accident details"]), next: str_(r["For next week"]), sent: stamp_(r["Sent"]),
      key: str_(r["Club ID"]) + "|" + str_(r["Date"]), look: reportNeedsLook_(r), dealt: yes_(r["Dealt with"]) };
  }).sort(function (a, z) { return a.date < z.date ? 1 : a.date > z.date ? -1 : 0; });
  var parents = rows_(TAB.parents).filter(function (r) { return r["Booking ID"]; }).map(function (r) {
    return { club: str_(r["Club"]), parent: str_(r["Parent"]), ref: str_(r["Booking ID"]), which: str_(r["When"]), date: str_(r["Session date"]), answer: str_(r["Answer"]),
      again: str_(r["Book again"]), comment: str_(r["Comment"]), contact: yes_(r["Please get in touch"]), quote: yes_(r["OK to quote"]), sent: stamp_(r["Sent"]),
      key: str_(r["Booking ID"]) + "|" + str_(r["Session date"]), look: parentNeedsLook_(r), dealt: yes_(r["Dealt with"]) };
  }).sort(function (a, z) { return a.sent < z.sent ? 1 : -1; });
  var done = {};
  reports.forEach(function (r) { done[r.clubId + "|" + r.date] = true; });
  // Club days that have been and have no report yet, newest first, each with the coach's private link.
  var missing = [];
  groupClubs_().forEach(function (c) {
    c.dates.forEach(function (d) {
      if (d > today || done[c.clubId + "|" + d] || daysBetween_(d, today) > 7) return;
      missing.push({ clubId: c.clubId, club: c.name, date: d,
        link: key && url ? url + "?c=" + encodeURIComponent(c.clubId) + "&d=" + d + "&k=" + feedbackToken_("coach|" + c.clubId + "|" + d, key) : "" });
    });
  });
  missing.sort(function (a, z) { return a.date < z.date ? 1 : -1; });
  return { ok: true, ready: !!(key && url), on: yes_(setting_(FEEDBACK_ON)), reminders: yes_(setting_(REMINDERS_ON)),
    endsOnly: /first/i.test(setting_(FEEDBACK_OFTEN)), reports: reports, parents: parents, missing: missing };
}

function daysBetween_(a, b) { return Math.round((new Date(b + "T12:00:00Z") - new Date(a + "T12:00:00Z")) / 864e5); }

/** What needs Phil to look at it: accidents, suggestions, low ratings and parents who asked for a reply. */
function reportNeedsLook_(r) { return yes_(r["Accident or concern"]) || str_(r["How it went"]) === "Poor"; }
function parentNeedsLook_(r) {
  return yes_(r["Please get in touch"]) || ["It would be better if…", "2 stars", "1 star"].indexOf(str_(r["Answer"])) >= 0;
}
function toLookAt_() {
  return rows_(TAB.reports).filter(function (r) { return r["Club ID"] && reportNeedsLook_(r) && !yes_(r["Dealt with"]); }).length +
    rows_(TAB.parents).filter(function (r) { return r["Booking ID"] && parentNeedsLook_(r) && !yes_(r["Dealt with"]); }).length;
}

/** Marks a coach report or a parent's answer as dealt with (or not). */
function api_setDealt(kind, key, done) {
  var me = requireAdmin_();
  var name = kind === "report" ? TAB.reports : kind === "parent" ? TAB.parents : "", found = name && rows_(name).filter(function (r) {
    return (kind === "report" ? str_(r["Club ID"]) + "|" + str_(r["Date"]) : str_(r["Booking ID"]) + "|" + str_(r["Session date"])) === key;
  })[0];
  if (!found) throw new Error("That feedback wasn't found. Press Refresh and try again.");
  var sh = ss_().getSheetByName(name), col = sh.getDataRange().getValues()[0].indexOf("Dealt with") + 1;
  if (!col) throw new Error("The feedback tab is missing its Dealt with column.");
  sh.getRange(found._row, col).setValue(done ? "Yes" : "");
  log_("admin: feedback " + (done ? "dealt with" : "reopened"), key + " by " + me);
  return { ok: true };
}

/** Turns the automatic emails on or off: "reminders", "feedback", or "endsOnly" (ask after the first and last session only). */
function api_setEmails(what, on) {
  var me = requireAdmin_();
  var names = { reminders: REMINDERS_ON, feedback: FEEDBACK_ON, endsOnly: FEEDBACK_OFTEN };
  if (!Object.prototype.hasOwnProperty.call(names, what)) throw new Error("Setting not found");
  if (on && what !== "endsOnly" && !(setting_(FEEDBACK_KEY) && setting_(FEEDBACK_URL))) throw new Error("The automatic emails haven't been set up yet.");
  var name = names[what], value = what === "endsOnly" ? (on ? "first and last" : "every session") : (on ? "yes" : "no");
  var sh = ss_().getSheetByName(TAB.settings);
  var found = rows_(TAB.settings).filter(function (r) { return String(r["Setting"]).trim() === name; })[0];
  if (found) sh.getRange(found._row, 2).setValue(value);
  else sh.appendRow([name, value]);
  log_("admin: " + name, value + " by " + me);
  return { ok: true };
}

/** Opens or closes booking. Leave sessionId empty to do every session of the club. */
function api_setOpen(clubId, sessionId, open) {
  var me = requireAdmin_();
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var col = CLUB_HEADERS.indexOf("Open for booking (yes/no)") + 1;
    var sh = ss_().getSheetByName(TAB.clubs);
    var changed = 0;
    clubRows_().forEach(function (s) {
      if (s.clubId !== clubId || (sessionId && s.sessionId !== sessionId)) return;
      sh.getRange(s._row, col).setValue(open ? "yes" : "no");
      changed++;
    });
    if (!changed) throw new Error("Club or session not found");
    log_("admin: booking " + (open ? "opened" : "closed"), clubId + (sessionId ? " " + sessionId : " (all sessions)") + " by " + me);
    return { ok: true, changed: changed };
  } finally {
    lock.releaseLock();
  }
}

/** Anything starting with = + - @ would be run as a formula by the Sheet, so mark it as plain text. */
function cell_(v, max) {
  var s = String(v == null ? "" : v).replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max || 200);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function slug_(s) {
  return String(s).toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function isoOk_(d) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  var t = new Date(d + "T12:00:00Z");
  return !isNaN(t) && t.toISOString().slice(0, 10) === d;
}

function weekday_(iso) { return DAYS[new Date(iso + "T12:00:00Z").getUTCDay()]; }

/** Checks the new-club form. Returns the cleaned club or throws a message the page shows. */
function checkNewClub_(f, existingIds, todayIso) {
  f = f || {};
  var clubName = cell_(f.clubName, 40), venue = cell_(f.venue, 80), address = cell_(f.address, 160);
  if (clubName.length < 2) throw new Error("Please give the club a short name, e.g. the school's name.");
  if (venue.length < 2) throw new Error("Please give the venue, e.g. the school's full name.");
  if (address.length < 5) throw new Error("Please give the address (and where in the school, e.g. the hall).");
  var day = String(f.day || "");
  if (DAYS.indexOf(day) < 0) throw new Error("Please choose the day of the week.");

  var dates = (Array.isArray(f.dates) ? f.dates : []).map(function (d) { return String(d).trim(); }).filter(Boolean);
  if (!dates.length) throw new Error("Please add the session dates.");
  if (dates.length > 12) throw new Error("That's more than 12 dates. Please check them.");
  dates.forEach(function (d, i) {
    if (!isoOk_(d)) throw new Error("'" + d + "' isn't a date. Please use year-month-day, e.g. 2027-03-03.");
    if (weekday_(d) !== day) throw new Error(d + " is a " + weekday_(d) + ", not a " + day + ".");
    if (i && d <= dates[i - 1]) throw new Error("The dates must go in order, earliest first, with no repeats.");
  });
  if (dates[dates.length - 1] < todayIso) throw new Error("The last date is in the past. Please check the year.");

  var sessionsIn = Array.isArray(f.sessions) ? f.sessions : [];
  if (!sessionsIn.length || sessionsIn.length > 4) throw new Error("Please add between 1 and 4 sessions.");
  var sessions = sessionsIn.map(function (s, i) {
    var time = cell_(s.time, 30), ages = cell_(s.ages, 80);
    var groups = (Array.isArray(s.yearGroups) ? s.yearGroups : []).filter(function (g) { return YEAR_GROUPS.indexOf(g) >= 0; });
    var places = Math.floor(Number(s.places));
    var n = i + 1;
    if (time.length < 3) throw new Error("Session " + n + ": please give the time, e.g. 3.30–4.10pm.");
    if (ages.length < 3) throw new Error("Session " + n + ": please say who it's for, e.g. 'For older riders: Reception and Year 1'.");
    if (!groups.length) throw new Error("Session " + n + ": please tick at least one year group.");
    if (!(places >= 1 && places <= 60)) throw new Error("Session " + n + ": places must be between 1 and 60.");
    return { id: "S" + n, name: "Session " + n, time: time, ages: ages, yearGroups: groups, places: places };
  });

  var price = Number(f.price), sibling = Number(f.siblingPrice);
  if (!(price >= 0 && price <= 50)) throw new Error("The price per session must be between £0 and £50.");
  if (!(sibling >= 0 && sibling <= price)) throw new Error("The brother/sister price can't be more than the normal price.");
  var coach = String(f.coachEmail || "").trim() || DEFAULT_COACH_EMAIL;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(coach)) throw new Error("That coach email doesn't look right.");

  var base = slug_(clubName) + "-" + dates[0].slice(0, 4) + "-";
  var n = 1;
  while (existingIds.indexOf(base + n) >= 0) n++;
  return { clubId: base + n, slug: slug_(clubName), clubName: clubName, venue: venue, address: address, day: day,
    dates: dates, sessions: sessions, price: price, sibling: sibling, coach: coach, open: f.openNow === true };
}

function api_newClub(f) {
  var me = requireAdmin_();
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var existing = clubRows_();
    var today = Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd");
    var c = checkNewClub_(f, existing.map(function (s) { return s.clubId; }), today);
    var details = checkDetails_(f && f.details); // checked before anything is written
    var again = existing.filter(function (s) {
      return s.clubName.toLowerCase() === c.clubName.toLowerCase() && s.dates[0] === c.dates[0];
    })[0];
    if (again) throw new Error("There's already a club called " + c.clubName + " starting on that date.");

    var rows = c.sessions.map(function (s) {
      return [c.clubId, c.clubName, c.venue, c.address, c.day, c.dates.join(", "), s.id, s.name, s.time, s.ages,
        s.yearGroups.join(", "), s.places, c.price, c.sibling, c.open ? "yes" : "no", c.coach];
    });
    var sh = ss_().getSheetByName(TAB.clubs);
    var first = sh.getLastRow() + 1;
    // Keep dates, times and ages as plain text (the Sheet would turn something like "6-7" into a date).
    sh.getRange(first, 1, rows.length, 11).setNumberFormat("@");
    sh.getRange(first, 1, rows.length, CLUB_HEADERS.length).setValues(rows);
    writeDetails_(c.clubId, details);
    log_("admin: new club", c.clubId + " (" + c.clubName + ", " + rows.length + " sessions, " + (c.open ? "open" : "closed") + ") by " + me);
    return { ok: true, clubId: c.clubId, slug: c.slug, sessions: rows.length, open: c.open };
  } finally {
    lock.releaseLock();
  }
}

function log_(what, details) {
  var sh = ss_().getSheetByName(TAB.log);
  if (sh) sh.appendRow([new Date(), what, details || ""]);
}
