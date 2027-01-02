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
  details: "School details", reports: "Coach reports", parents: "Parent feedback", messages: "Messages sent", hosts: "Possible hosts", checks: "Checks" };
var MESSAGE_HEADERS = ["ID", "Sent", "Club ID", "To", "Subject", "Message", "Emails"];
var HOST_HEADERS = ["ID", "School", "Town or postcode", "Contact name", "Contact email", "Contact phone", "Coach nearby", "Stage", "Next step on", "Notes", "Updated", "Hoped-for start"];
var STAGES = ["To contact", "Contacted", "Interested", "Agreed", "Said no", "Set up"]; // "Set up" once it has a club of its own
var REPLY_TO = "Parents' email (replies go here)"; // the Freewheelerz inbox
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
  "School charge per week (£)", "Arrival and collection", "Notes", "Updated",
  "Next block", "Next block changed", "Families continue at", "Coach cost per week (£)", "School's message"];
// What the school has said about its next block. The reminders and feedback app reads these too.
var NEXT_STATES = ["", "Emailed", "Asked", "Yes", "Can't host", "Not running"];
var ASK_DAYS = 21; // ask the school three weeks before the block's last session (same in the feedback app)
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

var PAGE_HTML = "<!DOCTYPE html>\n<html lang=\"en-GB\">\n<head>\n<base target=\"_top\">\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>Freewheelerz admin</title>\n<style>\n  :root { --ink:#1c2733; --muted:#5d6b7a; --line:#dde3ea; --bg:#f4f7fa; --card:#fff; --blue:#1d6fb8; --green:#1f8a4c;\n          --amber:#b86e00; --red:#c0392b; --grey:#7a8794; }\n  * { box-sizing: border-box; }\n  html { -webkit-text-size-adjust: 100%; }\n  body { margin:0; font:16px/1.45 system-ui, -apple-system, \"Segoe UI\", Roboto, sans-serif; color:var(--ink); background:var(--bg); padding-bottom:84px; }\n  header.top { position:sticky; top:0; z-index:5; display:flex; align-items:center; gap:10px; padding:12px 16px; background:var(--blue); color:#fff; }\n  header.top h1 { margin:0; font-size:1.15rem; flex:1; }\n  header.top button { background:rgba(255,255,255,.18); color:#fff; border:0; border-radius:8px; padding:8px 12px; font-size:1rem; }\n  #mode { font-size:.75rem; font-weight:700; padding:3px 8px; border-radius:99px; background:#fff; color:var(--blue); }\n  nav.tabs { position:fixed; left:0; right:0; bottom:0; z-index:5; display:flex; background:#fff; border-top:1px solid var(--line); }\n  nav.tabs button { flex:1; border:0; background:none; padding:12px 4px 14px; font-size:.82rem; color:var(--muted); border-top:3px solid transparent; }\n  nav.tabs button.on { color:var(--blue); font-weight:700; border-top-color:var(--blue); }\n  main { max-width:900px; margin:0 auto; padding:14px; }\n  h2 { font-size:1.1rem; margin:0 0 4px; }\n  h3 { font-size:1rem; margin:16px 0 6px; }\n  .muted { color:var(--muted); font-size:.9rem; }\n  .cards { display:grid; grid-template-columns:repeat(2,1fr); gap:10px; margin-bottom:12px; }\n  .stat { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:12px; }\n  .stat b { display:block; font-size:1.5rem; line-height:1.2; }\n  .stat span { color:var(--muted); font-size:.85rem; }\n  .panel { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:14px; margin-bottom:12px; }\n  .sess { padding:10px 0; border-top:1px solid var(--line); }\n  .sess:first-of-type { border-top:0; }\n  .sess-h { display:flex; gap:8px; align-items:center; flex-wrap:wrap; }\n  .bar { height:10px; border-radius:99px; background:#e8edf2; overflow:hidden; margin:8px 0 4px; }\n  .bar span { display:block; height:100%; background:var(--green); }\n  .bar.full span { background:var(--red); }\n  .chip { display:inline-block; font-size:.72rem; font-weight:700; padding:2px 8px; border-radius:99px; background:#e8edf2; color:var(--grey); letter-spacing:.02em; }\n  .chip.green { background:#dff3e8; color:var(--green); } .chip.amber { background:#fdf0d5; color:var(--amber); }\n  .chip.red { background:#fbe3e0; color:var(--red); } .chip.blue { background:#dcebf8; color:var(--blue); }\n  .row { display:flex; justify-content:space-between; gap:10px; align-items:center; }\n  .item { background:var(--card); border:1px solid var(--line); border-radius:12px; margin-bottom:8px; }\n  .item > .head { padding:12px 14px; cursor:pointer; }\n  .item .body { display:none; padding:0 14px 14px; border-top:1px solid var(--line); }\n  .item.open .body { display:block; }\n  .kid { background:var(--bg); border-radius:10px; padding:10px; margin-top:8px; }\n  .warn { color:var(--red); font-weight:700; }\n  .actions { display:flex; gap:8px; flex-wrap:wrap; margin:10px 0 2px; }\n  .switch { display:flex; border:2px solid var(--blue); border-radius:12px; overflow:hidden; margin-bottom:12px; } .switch button { flex:1; font:inherit; font-weight:600; min-height:44px; border:0; background:#fff; color:var(--blue); cursor:pointer; } .switch button.on { background:var(--blue); color:#fff; }\n  .actions.two { margin-bottom:12px; display:grid; grid-template-columns:repeat(auto-fit,minmax(135px,1fr)); } .actions.two .btn { padding:10px 8px; }\n  .bad { border-left:5px solid var(--red); } .good { background:#dff3e8; color:#14532d; border-radius:10px; padding:8px 12px; margin:0 0 12px; } .good summary { color:inherit; }\n  button.line { display:block; width:100%; text-align:left; font:inherit; color:inherit; background:var(--card); border:1px solid var(--line); border-radius:12px; padding:12px 14px; margin-bottom:8px; cursor:pointer; } button.line > span { display:block; } button.line > span.row { display:flex; } button.line:disabled { opacity:.6; }\n  .panel button.line { margin:8px 0 0; } h2.big { font-size:1.4rem; } .tight { margin:0 0 8px; } .cards.three { grid-template-columns:repeat(3,minmax(0,1fr)); } .cards.three .stat { padding:10px; } .cards.three .stat b { font-size:1.25rem; }\n  .place { display:inline-block; min-width:1.5em; color:var(--blue); } .advice { margin:8px 0 0; padding-left:1.2em; } .advice li { margin:2px 0; }\n  .todo { border-left:5px solid #fcc310; } .todo h2 { overflow-wrap:anywhere; } .letter-text { white-space:pre-wrap; } summary { cursor:pointer; min-height:32px; color:var(--blue); font-weight:600; }\n  a.btn, button.btn { display:inline-block; text-decoration:none; background:var(--blue); color:#fff; border:0; border-radius:10px; padding:10px 14px; font-size:1rem; font-weight:600; cursor:pointer; }\n  a.btn.light, button.btn.light { background:#e6eef7; color:var(--blue); }\n  button.btn.danger { background:var(--red); }\n  button.btn:disabled { opacity:.5; }\n  input, select, textarea { width:100%; font:inherit; padding:10px; border:1px solid #c4ced9; border-radius:10px; background:#fff; color:var(--ink); }\n  textarea { min-height:70px; }\n  label { display:block; font-weight:600; margin:12px 0 4px; }\n  label.check { font-weight:400; display:flex; gap:8px; align-items:flex-start; margin:6px 0; }\n  label.check input { width:auto; margin-top:4px; }\n  .grid2 { display:grid; grid-template-columns:1fr 1fr; gap:10px; }\n  .filters { display:flex; gap:6px; flex-wrap:wrap; margin:10px 0; }\n  .filters button { border:1px solid var(--line); background:#fff; border-radius:99px; padding:7px 14px; font-size:.92rem; color:var(--ink); }\n  .filters button.on { background:var(--blue); color:#fff; border-color:var(--blue); }\n  .banner { border-radius:10px; padding:10px 12px; margin:0 0 12px; }\n  button.look { display:block; width:100%; text-align:left; font:inherit; font-weight:700; border:0; min-height:44px; cursor:pointer; }\n  .banner.err { background:#fbe3e0; color:#7d1f15; } .banner.ok { background:#dff3e8; color:#14532d; } .banner.info { background:#fdf0d5; color:#6b4200; }\n  table.reg { width:100%; border-collapse:collapse; font-size:.9rem; background:#fff; }\n  table.reg th, table.reg td { border:1px solid #9aa6b2; padding:6px 7px; text-align:left; vertical-align:top; }\n  table.reg th { background:#eef2f6; }\n  .box { display:inline-block; width:18px; height:18px; border:2px solid #444; border-radius:3px; }\n  .reg-wrap { overflow-x:auto; }\n  .reg-title { display:none; }\n  .linkbox { word-break:break-all; background:var(--bg); padding:8px; border-radius:8px; font-size:.85rem; }\n  @media (min-width:720px) {\n    .cards { grid-template-columns:repeat(5,1fr); }\n    body { padding-bottom:0; }\n    nav.tabs { position:sticky; top:52px; bottom:auto; border-top:0; border-bottom:1px solid var(--line); justify-content:center; }\n    nav.tabs button { flex:0 0 150px; border-top:0; border-bottom:3px solid transparent; padding:12px 4px; }\n    nav.tabs button.on { border-bottom-color:var(--blue); }\n  }\n  @media print {\n    body { background:#fff; padding:0; font-size:12px; }\n    header.top, nav.tabs, .noprint { display:none !important; }\n    main { max-width:none; padding:0; }\n    .reg-title { display:block; margin:0 0 8px; }\n    .session-block { page-break-after:always; }\n    .session-block:last-child { page-break-after:auto; }\n    .reg-wrap { overflow:visible; }\n  }\n</style>\n</head>\n<body>\n<header class=\"top\">\n  <h1>Freewheelerz admin</h1>\n  <span id=\"mode\" hidden></span>\n  <button id=\"refresh\" type=\"button\" aria-label=\"Refresh\">&#8635; Refresh</button>\n</header>\n<nav class=\"tabs\" id=\"tabs\">\n  <button type=\"button\" data-tab=\"overview\" class=\"on\">Home</button>\n  <button type=\"button\" data-tab=\"registers\">Registers</button>\n  <button type=\"button\" data-tab=\"bookings\">Bookings</button>\n  <button type=\"button\" data-tab=\"feedback\">Feedback</button>\n</nav>\n<main id=\"view\"><p class=\"muted\">Loading…</p></main>\n\n<script>\n(function () {\n  \"use strict\";\n  var MONTHS = [\"Jan\",\"Feb\",\"Mar\",\"Apr\",\"May\",\"Jun\",\"Jul\",\"Aug\",\"Sep\",\"Oct\",\"Nov\",\"Dec\"];\n  var state = { tab: \"overview\", overview: null, bookings: null, clubs: null, feedback: null, register: null, regClub: \"\", regDate: \"\",\n    filter: \"paid\", q: \"\", open: {}, form: null, formStep: \"edit\", message: null, loadedAt: {} };\n\n  // ---- small helpers ------------------------------------------------------------------------\n  function esc(s) {\n    return String(s == null ? \"\" : s).replace(/&/g, \"&amp;\").replace(/</g, \"&lt;\").replace(/>/g, \"&gt;\").replace(/\"/g, \"&quot;\").replace(/'/g, \"&#39;\");\n  }\n  function money(n) { return \"£\" + Number(n || 0).toFixed(2); }\n  function stampText(iso) {\n    var m = /^(\\d{4})-(\\d{2})-(\\d{2})T(\\d{2}):(\\d{2})/.exec(iso || \"\");\n    return m ? Number(m[3]) + \" \" + MONTHS[Number(m[2]) - 1] + \", \" + m[4] + \":\" + m[5] : (iso || \"\");\n  }\n  function dateText(iso) {\n    var d = new Date(iso + \"T12:00:00Z\");\n    if (isNaN(d)) return iso;\n    return d.toLocaleDateString(\"en-GB\", { weekday: \"short\", day: \"numeric\", month: \"short\", year: \"numeric\", timeZone: \"UTC\" });\n  }\n  // \"Mon 11 Jan, 18 Jan, 25 Jan 2027\": short enough for a phone.\n  function shortDate(iso) { return new Date(iso + \"T12:00:00Z\").toLocaleDateString(\"en-GB\", { day: \"numeric\", month: \"short\", timeZone: \"UTC\" }); }\n  /** The school's name, with its start date when it has more than one block, so they can be told apart. */\n  function clubLabel(c, all) {\n    return c.name + (c.dates.length && all.filter(function (x) { return x.name.toLowerCase() === c.name.toLowerCase(); }).length > 1 ? \", from \" + shortDate(c.dates[0]) : \"\");\n  }\n  function finished(c, today) { return c.dates.length > 0 && c.dates[c.dates.length - 1] < today; }\n  function dateList_(list) {\n    return list.map(function (iso, i) {\n      var d = new Date(iso + \"T12:00:00Z\"), last = i === list.length - 1;\n      return isNaN(d) ? iso : d.toLocaleDateString(\"en-GB\", { day: \"numeric\", month: \"short\", year: last ? \"numeric\" : undefined, timeZone: \"UTC\" });\n    }).join(\", \");\n  }\n  function phoneHref(p) { return \"tel:\" + String(p || \"\").replace(/[^\\d+]/g, \"\"); }\n  function emailOk(e) { return /^[^@\\s<>\"']+@[^@\\s<>\"']+\\.[^@\\s<>\"']+$/.test(e || \"\"); }\n  function call(name) {\n    var args = Array.prototype.slice.call(arguments, 1);\n    return new Promise(function (resolve, reject) {\n      var r = google.script.run.withSuccessHandler(resolve).withFailureHandler(reject);\n      r[name].apply(r, args);\n    });\n  }\n  function errText(e) {\n    var m = String((e && e.message) || e || \"Something went wrong\").replace(/^Error:\\s*/, \"\");\n    return /Not allowed/i.test(m) ? \"Sorry, this Google account isn't allowed in.\" : m;\n  }\n  function chip(text, cls) { return '<span class=\"chip ' + (cls || \"\") + '\">' + esc(text) + \"</span>\"; }\n  function statusChip(s) {\n    var map = { \"PAID\": \"green\", \"HELD\": \"amber\", \"REFUNDED\": \"blue\", \"PART REFUNDED\": \"blue\", \"EXPIRED\": \"\", \"CANCELLED\": \"\" };\n    var label = s === \"HELD\" ? \"PAYING NOW\" : s;\n    return chip(label, map[s] || \"\");\n  }\n  function banner() {\n    if (!state.message) return \"\";\n    var m = state.message;\n    return '<div class=\"banner ' + m.kind + '\">' + esc(m.text) + \"</div>\";\n  }\n  function say(kind, text) { state.message = text ? { kind: kind, text: text } : null; }\n\n  // ---- loading ------------------------------------------------------------------------------\n  function load(what, force) {\n    var fn = { overview: \"api_overview\", bookings: \"api_bookings\", clubs: \"api_clubs\", feedback: \"api_feedback\", school: \"api_school\" }[what];\n    if (!force && state[what] && Date.now() - (state.loadedAt[what] || 0) < 20000) return Promise.resolve();\n    return (what === \"school\" ? call(fn, state.schoolId) : call(fn)).then(function (d) { state[what] = d; state.loadedAt[what] = Date.now(); if (what === \"overview\") showMode(d); });\n  }\n  function showMode(d) {\n    var el = document.getElementById(\"mode\");\n    el.hidden = false;\n    el.textContent = d.totals.testBookings > 0 && d.totals.paidBookings === 0 ? \"TEST DATA\" : \"LIVE\";\n  }\n  var visit = 0;\n  function go(tab, force) {\n    var mine = ++visit; // tapping another tab before this one has loaded: only the last one is drawn\n    state.tab = tab;\n    Array.prototype.forEach.call(document.querySelectorAll(\"#tabs button\"), function (b) {\n      b.className = b.getAttribute(\"data-tab\") === (tab === \"school\" || tab === \"clubs\" ? \"overview\" : tab) ? \"on\" : \"\";\n    });\n    var need = tab === \"registers\" ? \"clubs\" : tab;\n    if (tab === \"registers\") state.register = null; // always fetch the latest list\n    document.getElementById(\"view\").innerHTML = banner() + '<p class=\"muted\">Loading…</p>';\n    return load(need, force).then(function () {\n      if (tab === \"registers\" && !state.register) return loadRegister();\n    }).then(function () { if (mine === visit) render(); }).catch(function (e) {\n      if (mine !== visit) return;\n      say(\"err\", errText(e));\n      document.getElementById(\"view\").innerHTML = banner();\n    });\n  }\n  function loadRegister() {\n    if (!state.clubs || !state.clubs.clubs.length) return Promise.resolve();\n    var ids = state.clubs.clubs.map(function (c) { return c.clubId; });\n    if (ids.indexOf(state.regClub) < 0) state.regClub = ids[0];\n    return call(\"api_register\", state.regClub).then(function (r) {\n      state.register = r;\n      if (r.dates.indexOf(state.regDate) < 0) {\n        var today = new Date().toISOString().slice(0, 10);\n        state.regDate = r.dates.filter(function (d) { return d >= today; })[0] || r.dates[0] || \"\";\n      }\n    });\n  }\n\n  // ---- overview -----------------------------------------------------------------------------\n  // ---- is everything working? ----------------------------------------------------------------\n  function healthPanel(x) {\n    if (x.state === \"none\") return '<div class=\"banner info\">The automatic checks haven\\'t been set up yet.</div>';\n    if (x.state === \"stopped\") return '<article class=\"panel bad\"><h2>The automatic checks have stopped</h2><p>They last ran on ' + esc(stampText(x.at)) + ', so reminders may have stopped too. Tell Claude: \"the Freewheelerz checks have stopped\".</p></article>';\n    if (x.state === \"ok\") return '<details class=\"good\"><summary>All checks passed at ' + esc(stampText(x.at)) + \"</summary><p class=\\\"muted\\\">Checked every hour: payments match Stripe, every booking is complete and confirmed, no session is overbooked, reminders and registers have gone, and the booking page is working.</p></details>\";\n    var urgent = x.problems.some(function (p) { return p.urgent; }), n = x.problems.length === 1 ? \"1 thing\" : x.problems.length + \" things\";\n    return '<article class=\"panel ' + (urgent ? \"bad\" : \"todo\") + '\"><h2>' + n + (urgent ? \" to put right\" : \" to look at when you can\") + \"</h2>\" + x.problems.map(function (p) {\n      return '<div class=\"sess\">' + (p.urgent ? chip(\"URGENT\", \"red\") + \" \" : \"\") + \"<b>\" + esc(p.text) + \"</b><p>\" + esc(p.fix) + \"</p></div>\"; }).join(\"\") +\n      '<p class=\"muted\">Checked at ' + esc(stampText(x.at)) + \". Each one clears by itself within an hour of being put right.</p></article>\";\n  }\n\n  // ---- next blocks ---------------------------------------------------------------------------\n  function longDate(iso) {\n    var d = new Date(iso + \"T12:00:00Z\");\n    return isNaN(d) ? iso : d.toLocaleDateString(\"en-GB\", { weekday: \"long\", day: \"numeric\", month: \"long\", timeZone: \"UTC\" }).replace(\",\", \"\");\n  }\n  /** The email to the school, ready to copy or open in the phone's own email app. */\n  function askEmail(n, plain) {\n    var times = n.times.join(\" and \");\n    return { subject: \"Freewheelerz at \" + n.name + \": the next block\", body: \"Hi\" + (n.contactName ? \" \" + n.contactName.split(\",\")[0] : \"\") + \",\\n\\n\" +\n      \"Thank you for hosting Freewheelerz at \" + n.name + \". The last session of this block is on \" + longDate(n.last) + \", and we'd love to carry on if that suits you.\\n\\n\" +\n      \"Could you let me know whether you can host another block, whether \" + n.day + \"s, \" + times + \" still works for you, and any dates we should avoid?\\n\\n\" + (n.canEmail && !plain ? \"[button]\\n\\n\" : \"\") +\n      \"If you could answer by \" + longDate(n.replyBy) + \", we can give parents plenty of notice. If it isn't possible this time, that's no problem. Just let me know, so I can look at other options for the families.\\n\\n\" +\n      \"Thanks again,\\nPhil\\nFreewheelerz\\nwww.proridecoaching.co.uk\" };\n  }\n  function nbButton(n, label, answer, light) {\n    return '<button class=\"btn' + (light ? \" light\" : \"\") + '\" type=\"button\" data-act=\"nextanswer\" data-club=\"' + esc(n.clubId) + '\" data-answer=\"' + esc(answer) + '\">' + label + \"</button>\";\n  }\n  function nextCard(n) {\n    var title = { ask: \"ask about the next block\", waiting: \"waiting to hear about the next block\", setup: \"set up the next block\", open: \"open the next block\", find: \"find a new host\" }[n.step];\n    var h = '<article class=\"panel todo\"><h2>' + esc(n.name) + \": \" + title + \"</h2>\", ends = (n.over ? \"This block ended on \" : \"This block ends on \") + esc(longDate(n.last)) + \".\", no = nbButton(n, \"No next block\", \"Not running\", true);\n    if (n.step === \"ask\") {\n      var m = askEmail(n), ready = n.canEmail && emailOk(n.contactEmail), copy = askEmail(n, true);\n      h += \"<p>\" + ends + \" Ask the school now, so there's time to find another host if you need one.</p>\" + (ready ? \"<p>One tap sends this to <b>\" + esc(n.contactEmail) + \"</b>. They answer with one tap too, and this updates itself.</p>\" : \"\") +\n        \"<details><summary>\" + (ready ? \"Read it first\" : \"See the email to send\") + '</summary><p class=\"muted\">' + esc(m.subject) + '</p><p class=\"letter-text\">' + esc(m.body.replace(\"[button]\", \"( Answer in one tap )\")) + \"</p></details>\" +\n        '<div class=\"actions\">' + (ready ? '<button class=\"btn\" type=\"button\" data-act=\"askschool\" data-club=\"' + esc(n.clubId) + '\">Send it</button>'\n          : emailOk(n.contactEmail) ? '<a class=\"btn\" href=\"mailto:' + esc(n.contactEmail) + \"?subject=\" + encodeURIComponent(copy.subject) + \"&amp;body=\" + encodeURIComponent(copy.body) + '\">Write the email</a>' : \"\") +\n        (ready ? \"\" : '<button class=\"btn light\" type=\"button\" data-act=\"copyemail\" data-club=\"' + esc(n.clubId) + '\">Copy the email</button>') + nbButton(n, \"I've asked them myself\", \"Asked\", true) + no + \"</div>\";\n    } else if (n.step === \"waiting\") {\n      h += \"<p>You asked them on \" + esc(longDate(n.on)) + \". \" + ends + \"</p>\" + (n.days >= 11 ? '<p class=\"warn\">No reply after ' + n.days + \" days. \" + (n.contactPhone ? 'Try ringing: <a href=\"' + esc(phoneHref(n.contactPhone)) + '\">' + esc(n.contactPhone) + \"</a>\" : \"Try ringing them.\") + \"</p>\" : n.emailed ? '<p class=\"muted\">Nothing to do. Their answer will show here by itself, and they\\'ll get one nudge after a week.</p>' : \"\") +\n        '<div class=\"actions\">' + nbButton(n, \"They said yes\", \"Yes\") + nbButton(n, \"They can't host\", \"Can't host\", true) + \"</div>\";\n    } else if (n.step === \"setup\") {\n      h += \"<p>\" + esc(n.name) + \" can host again.\" + (n.said ? \" They said: <b>\" + esc(n.said) + \"</b>\" : \"\") + \"</p><p>The dates are filled in for you to check, then it opens\" + (n.over ? \".\" : \" before \" + esc(longDate(n.last)) + \", when parents are asked if they want to carry on.\") + \"</p>\" +\n        '<div class=\"actions\"><button class=\"btn\" type=\"button\" data-act=\"nextsetup\" data-club=\"' + esc(n.clubId) + '\">Set up the dates</button>' + nbButton(n, \"They can't host after all\", \"Can't host\", true) + \"</div>\";\n    } else if (n.step === \"open\") {\n      h += \"<p>The next block \" + (n.later.name === n.name ? \"\" : \"at \" + esc(n.later.name) + \" \") + \"starts on \" + esc(longDate(n.later.first)) + \". It's set up but still closed, so parents can't book yet.</p>\" +\n        '<div class=\"actions\"><button class=\"btn\" type=\"button\" data-act=\"goschools\" data-club=\"' + esc(n.later.clubId) + '\">Look at it and open it</button></div>';\n    } else {\n      h += \"<p>\" + n.children + (n.children === 1 ? \" child needs\" : \" children need\") + \" somewhere to carry on. \" + ends + (n.said ? \" The school said: \" + esc(n.said) : \"\") + \"</p><p class=\\\"muted\\\">When you've agreed a new place, add it as a new school. Then choose it here, and these parents will be offered it. Check the new school is happy to take children from \" + esc(n.name) + \".</p>\";\n      if (n.options.length) h += '<label for=\"goto-' + esc(n.clubId) + '\">Offer these parents</label><select id=\"goto-' + esc(n.clubId) + '\"><option value=\"\">Choose a block…</option>' + n.options.map(function (o) {\n        return '<option value=\"' + esc(o.clubId) + '\">' + esc(o.name) + \", from \" + esc(longDate(o.first)) + \"</option>\"; }).join(\"\") + \"</select>\";\n      h += '<div class=\"actions\">' + (n.options.length ? '<button class=\"btn\" type=\"button\" data-act=\"nextgoto\" data-club=\"' + esc(n.clubId) + '\">Offer it</button>' : \"\") +\n        '<button class=\"btn' + (n.options.length ? \" light\" : \"\") + '\" type=\"button\" data-act=\"nextnew\">Add a new school</button>' + nbButton(n, \"They can host after all\", \"Yes\", true) + no + \"</div>\";\n    }\n    return h + \"</article>\";\n  }\n\n  function viewOverview() {\n    var d = state.overview, t = d.totals, h = banner();\n    h += healthPanel(d.health);\n    if (d.lookAt) h += '<button type=\"button\" class=\"banner err look\" data-act=\"gofeedback\">' + d.lookAt + (d.lookAt === 1 ? \" piece\" : \" pieces\") + \" of feedback to look at ›</button>\";\n    h += d.nextBlocks.map(nextCard).join(\"\");\n    if (d.health.state === \"ok\" && !d.lookAt && !d.hostsDue.length && !d.nextBlocks.some(function (n) { return n.step !== \"waiting\" || n.days >= 11; })) h += '<div class=\"banner ok\"><b>Nothing needs you today.</b></div>';\n    if (d.hostsDue.length) h += '<article class=\"panel todo\"><h2>Time to follow up</h2>' + d.hostsDue.map(function (x) {\n      return '<button class=\"line\" type=\"button\" data-act=\"edithost\" data-id=\"' + esc(x.id) + '\"><span class=\"row\"><b>' + esc(x.school) + \"</b>\" + chip(x.stage.toUpperCase(), \"amber\") + '</span><span class=\"muted\">Due ' + esc(longDate(x.nextOn)) + \"</span></button>\"; }).join(\"\") + \"</article>\";\n    var today = d.now.slice(0, 10), all = d.clubs.filter(function (c) { return c.dates.length; }), left = 0, costs = 0;\n    d.clubs.forEach(function (c) { if (c.net > 0) { left += c.left; costs += c.costs; } }); // a block nobody has booked yet doesn't count against the rest\n    h += '<div class=\"cards three\">' + stat(t.children, \"Children booked\") + stat(short(t.net), \"Income received\") + stat(costs ? (left < 0 ? \"−\" : \"\") + short(Math.abs(left)) : \"–\", \"Left after costs\") + '</div><p class=\"muted tight\">All clubs so far, before Stripe fees</p>';\n    if (d.league.length) {\n      var well = d.league.filter(function (r) { return r.state === \"well\"; }).length, push = d.league.filter(function (r) { return r.state === \"push\"; }).length;\n      h += '<button class=\"line\" type=\"button\" data-act=\"league\"><b>League table ›</b><span class=\"muted\" style=\"display:block\">How each school is doing, and where to put your effort</span><span style=\"display:block;margin-top:6px\">' + (well ? chip(well + \" WORKING WELL\", \"green\") + \" \" : \"\") + (push ? chip(push + (push === 1 ? \" NEEDS\" : \" NEED\") + \" A PUSH\", \"amber\") : \"\") + '</span></button>';\n    }\n    if (t.testBookings) h += '<div class=\"banner info\">' + t.testBookings + \" test booking\" + (t.testBookings === 1 ? \" is\" : \"s are\") + \" in the Sheet and not counted in the money above.</div>\";\n    function isOpen(c) { return c.sessions.some(function (s) { return s.open; }); }\n    var now = all.filter(function (c) { return !finished(c, today) && (isOpen(c) || c.dates[0] <= today); }), ready = d.clubs.filter(function (c) { return now.indexOf(c) < 0 && !finished(c, today); }), past = d.clubs.filter(function (c) { return finished(c, today); });\n    var agreed = d.hosts.filter(function (x) { return x.stage === \"Agreed\"; }), no = d.hosts.filter(function (x) { return x.stage === \"Said no\"; }), order = [\"Interested\", \"Contacted\", \"To contact\"];\n    var talking = d.hosts.filter(function (x) { return order.indexOf(x.stage) >= 0; }).sort(function (a, z) { return order.indexOf(a.stage) - order.indexOf(z.stage) || ((a.nextOn || \"9\") < (z.nextOn || \"9\") ? -1 : 1); });\n    function section(title, hint, rows, empty, add) { return \"<h3>\" + title + (rows.length ? \" (\" + rows.length + \")\" : \"\") + '</h3><p class=\"muted tight\">' + hint + \"</p>\" + (rows.join(\"\") || '<p class=\"muted\">' + empty + \"</p>\") + (add || \"\"); }\n    h += section(\"Running now\", \"Open for booking, or already started\", now.map(clubLine), d.clubs.length ? \"None at the moment.\" : \"No schools yet.\");\n    h += section(\"Ready to open\", \"Agreed or set up, but parents can't book yet\", ready.map(clubLine).concat(agreed.map(hostLine)), \"None at the moment.\", '<button class=\"btn light\" type=\"button\" data-act=\"newclub\">+ Add a new school</button>');\n    h += section(\"Talking to\", \"Schools you hope to start with later\", talking.map(hostLine), \"Add schools here to keep track of who to contact and when.\", '<button class=\"btn light\" type=\"button\" data-act=\"addhost\">+ Add a school to approach</button>');\n    if (past.length) h += \"<details><summary>Finished blocks (\" + past.length + \")</summary>\" + past.map(clubLine).join(\"\") + \"</details>\";\n    if (no.length) h += \"<details><summary>Said no for now (\" + no.length + \")</summary>\" + no.map(hostLine).join(\"\") + \"</details>\";\n    return h + '<p class=\"muted\">Updated ' + esc(stampText(d.now)) + \"</p>\";\n\n    function clubLine(c) {\n      var places = 0, used = 0; c.sessions.forEach(function (s) { places += s.places; used += s.children; });\n      var at = c.dates.filter(function (x) { return x <= today; }).length, full = c.sessions.every(function (s) { return s.left === 0; }), next = c.dates.filter(function (x) { return x >= today; })[0];\n      var tag = finished(c, today) ? chip(\"FINISHED\") : at ? chip(\"WEEK \" + at + \" OF \" + c.dates.length, \"green\") : c.dates[0] ? chip(\"STARTS \" + shortDate(c.dates[0]).toUpperCase(), \"blue\") : chip(\"NO DATES\", \"red\");\n      return '<button class=\"line\" type=\"button\" data-act=\"openschool\" data-club=\"' + esc(c.clubId) + '\"><span class=\"row\"><b>' + esc(clubLabel(c, d.clubs)) + \"</b><span>\" + (full && places ? chip(\"FULL\", \"red\") + \" \" : \"\") + tag + \"</span></span>\" +\n        '<span class=\"bar' + (full ? \" full\" : \"\") + '\"><span style=\"width:' + (places ? Math.min(100, Math.round(used / places * 100)) : 0) + '%\"></span></span>' +\n        '<span class=\"row\"><span><b>' + used + \"</b> of \" + places + \" children</span><span><b>\" + short(c.net) + \"</b> received</span></span>\" + (next && !finished(c, today) ? '<span class=\"muted\">Next session: ' + esc(longDate(next)) + \"</span>\" : \"\") + \"</button>\";\n    }\n    function hostLine(x) {\n      return '<button class=\"line\" type=\"button\" data-act=\"edithost\" data-id=\"' + esc(x.id) + '\"><span class=\"row\"><b>' + esc(x.school) + \"</b>\" + chip(x.stage.toUpperCase(), x.stage === \"Agreed\" ? \"green\" : x.stage === \"Interested\" ? \"blue\" : x.stage === \"Said no\" ? \"\" : \"amber\") + \"</span>\" +\n        '<span class=\"muted\">' + esc([x.start ? \"Hoping to start: \" + x.start : \"\", x.town, x.nextOn && x.stage !== \"Said no\" ? \"follow up \" + shortDate(x.nextOn) : \"\"].filter(Boolean).join(\" · \") || \"Tap to add details\") + \"</span></button>\";\n    }\n  }\n  // ---- league table --------------------------------------------------------------------------\n  var STATE = { well: [\"WORKING WELL\", \"green\"], ok: [\"DOING OK\", \"blue\"], push: [\"NEEDS A PUSH\", \"amber\"], early: [\"EARLY DAYS\", \"\"] };\n  var RANK = [[\"children\", \"Children\"], [\"profit\", \"Profit\"], [\"rating\", \"Rating\"]];\n  function pounds(n) { return (n < 0 ? \"−\" : \"\") + short(Math.round(Math.abs(n))); }\n  function rating(r) { return r.stars && r.score >= 0 ? r.stars + \" ★\" : r.score >= 0 ? Math.round(r.loved / r.weekly * 100) + \"% loved it\" : \"Too few answers\"; }\n  function viewLeague() {\n    var d = state.overview, by = state.rank || \"children\", none = -1e9;\n    var value = { children: function (r) { return r.children + r.children / (r.places || 1) / 100; }, profit: function (r) { return r.costs ? r.week : none; }, rating: function (r) { return r.score < 0 ? none : r.score; } }[by];\n    var list = d.league.slice().sort(function (a, z) { return value(z) - value(a) || (a.name < z.name ? -1 : 1); });\n    var h = '<button class=\"btn light\" type=\"button\" data-act=\"home\">‹ All schools</button>' + banner() + '<h2 class=\"big\" style=\"margin-top:12px\">League table</h2><p class=\"muted tight\">Each school\\'s current block, or its last one. Profit is per week, before Stripe fees, so long and short blocks compare fairly.</p>';\n    h += '<div class=\"filters\">' + RANK.map(function (x) { return '<button type=\"button\" data-act=\"rank\" data-v=\"' + x[0] + '\" class=\"' + (x[0] === by ? \"on\" : \"\") + '\">' + x[1] + \"</button>\"; }).join(\"\") + \"</div>\";\n    return h + list.map(function (r, i) {\n      var out = value(r) === none, fact = function (key, text) { return key === by ? \"<b>\" + text + \"</b>\" : text; };\n      return '<article class=\"panel\"><div class=\"row\"><h2><span class=\"place\">' + (out ? \"–\" : i + 1) + \"</span>\" + esc(r.name) + \"</h2>\" + chip(STATE[r.state][0], STATE[r.state][1]) + \"</div>\" +\n        '<div class=\"bar' + (r.full ? \" full\" : \"\") + '\"><span style=\"width:' + (r.places ? Math.min(100, Math.round(r.children / r.places * 100)) : 0) + '%\"></span></div>' +\n        \"<div>\" + fact(\"children\", r.children + \" of \" + r.places + \" children\") + \" · \" + fact(\"profit\", r.costs ? pounds(r.week) + \" a week\" : \"no costs yet\") + \" · \" + fact(\"rating\", esc(rating(r))) + \"</div>\" +\n        (r.before ? '<div class=\"muted\">' + r.stayed + \" of \" + r.before + \" families came back from the last block</div>\" : \"\") +\n        (r.advice.length ? '<ul class=\"advice\">' + r.advice.map(function (a) { return \"<li>\" + esc(a.text) + \"</li>\"; }).join(\"\") + \"</ul>\" : \"\") +\n        '<div class=\"actions\">' + (r.advice.some(function (a) { return a.do === \"fill\"; }) ? '<button class=\"btn\" type=\"button\" data-act=\"nudge\" data-club=\"' + esc(r.clubId) + '\">Ask the school to share it again</button>' : \"\") +\n        '<button class=\"btn light\" type=\"button\" data-act=\"openschool\" data-club=\"' + esc(r.clubId) + '\">Open</button></div></article>';\n    }).join(\"\") + (list.length < 3 ? '<p class=\"muted\">This gets more useful once you have three or more schools to compare.</p>' : \"\");\n  }\n  /** The ready-written email asking a school to put the booking link out again. */\n  function nudgeEmail(r) {\n    var spare = r.places - r.children, started = r.first <= state.overview.now.slice(0, 10), who = r.groups.length > 1 ? r.groups.slice(0, -1).join(\", \") + \" and \" + r.groups[r.groups.length - 1] : r.groups[0] || \"\";\n    return { subject: \"Freewheelerz at \" + r.name + \": places still available\", message: \"Hi\" + (r.contactName ? \" \" + r.contactName.split(\",\")[0] : \"\") + \",\\n\\n\" +\n      \"We still have \" + spare + (spare === 1 ? \" place\" : \" places\") + \" at Freewheelerz at \" + r.name + (started ? \".\" : \", which starts on \" + longDate(r.first) + \".\") + \" Could you share the booking link with \" + (who ? who + \" \" : \"\") + \"parents again, perhaps in your newsletter or parent app?\\n\\n\" + bookingLink(r.clubId) +\n      \"\\n\\nA reminder from school makes a real difference, so thank you for your help.\\n\\nPhil\\nFreewheelerz\\nwww.proridecoaching.co.uk\" };\n  }\n  function viewNudge() {\n    var f = state.form;\n    return banner() + \"<h2>Ask \" + esc(f.name) + \" to share it again</h2>\" + (f.to ? '<p class=\"muted\">Goes to ' + esc(f.to) + \". Change anything you like first.</p>\" : '<p class=\"warn\">There\\'s no email saved for this school. Add one under Contact, notes on its page, or copy this.</p>') +\n      field(\"Subject\", \"subject\", f.subject) + '<label for=\"f-message\">Email</label><textarea id=\"f-message\" data-f=\"message\" rows=\"14\">' + esc(f.message) + '</textarea><div class=\"actions\">' + (f.to ? '<button class=\"btn\" type=\"button\" data-act=\"sendnudge\">Send it</button>' : \"\") +\n      '<button class=\"btn light\" type=\"button\" data-act=\"copynudge\">Copy it</button><button class=\"btn light\" type=\"button\" data-act=\"backtoclubs\">Cancel</button></div>';\n  }\n  function sendNudge(el) {\n    var f = state.form;\n    if (!window.confirm(\"Send this to \" + f.to + \" now?\")) return;\n    el.disabled = true; el.textContent = \"Sending…\";\n    call(\"api_mailSchool\", { id: f.id, clubId: f.clubId, subject: f.subject, message: f.message }).then(function (r) { say(\"ok\", r.already ? \"That's already been sent.\" : \"Sent to \" + f.name + \".\"); return done_(); })\n      .catch(function (e) { say(\"err\", errText(e)); render(); window.scrollTo(0, 0); });\n  }\n\n  /** Whole pounds without the pence, so they fit on one line. */\n  function short(n) { return money(n).replace(\".00\", \"\"); }\n  function stat(v, label) { return '<div class=\"stat\"><b>' + esc(v) + \"</b><span>\" + esc(label) + \"</span></div>\"; }\n\n  // ---- one school: numbers, money, who's coming, feedback, and everything you can change --------\n  var ANSWER = { \"Loved it\": [\"LOVED IT\", \"green\"], \"It was OK\": [\"OK\", \"blue\"], \"We missed the session\": [\"MISSED\", \"\"], \"It would be better if…\": [\"SUGGESTION\", \"amber\"] };\n  function answerChip(a) { var s = /^(\\d) star/.exec(a); return s ? chip(s[1] + \" ★\", Number(s[1]) >= 4 ? \"green\" : Number(s[1]) <= 2 ? \"red\" : \"blue\") : ANSWER[a] ? chip(ANSWER[a][0], ANSWER[a][1]) : \"\"; }\n  function viewSchool() {\n    var d = state.school, c = d.club, f = d.figures, today = d.today, id = ' data-club=\"' + esc(c.clubId) + '\">', light = '<button class=\"btn light\" type=\"button\" data-act=\"';\n    var anyOpen = c.sessions.some(function (s) { return s.open; }), places = 0, used = 0, next = c.dates.filter(function (x) { return x >= today; })[0], at = c.dates.filter(function (x) { return x <= today; }).length;\n    f.sessions.forEach(function (s) { places += s.places; used += s.children; });\n    var paid = d.bookings.filter(function (b) { return b.mode === \"live\" && (b.status === \"PAID\" || b.status === \"PART REFUNDED\"); });\n    var stars = d.parents.map(function (p) { return Number((/^(\\d) star/.exec(p.answer) || [])[1]) || 0; }).filter(Boolean), weekly = d.parents.filter(function (p) { return !/star/.test(p.answer) && p.answer !== \"We missed the session\"; }), loved = weekly.filter(function (p) { return p.answer === \"Loved it\"; }).length;\n    var h = '<button class=\"btn light\" type=\"button\" data-act=\"home\">‹ ' + (state.league ? \"League table\" : \"All schools\") + \"</button>\" + banner() + '<div class=\"row\" style=\"margin-top:12px\"><h2 class=\"big\">' + esc(c.name) + \"</h2>\" + (finished(c, today) ? chip(\"FINISHED\") : anyOpen ? chip(\"OPEN FOR BOOKING\", \"green\") : chip(\"CLOSED\")) + \"</div>\" +\n      '<p class=\"muted tight\">' + esc(c.venue) + \"<br>\" + esc(c.day) + \"s: \" + esc(dateList_(c.dates)) + (next ? \"<br>Next session: <b>\" + esc(longDate(next)) + \"</b>\" + (at ? \" (week \" + Math.min(c.dates.length, c.dates.indexOf(next) + 1) + \" of \" + c.dates.length + \")\" : \"\") : \"\") + \"</p>\";\n    if (d.next) h += nextCard(d.next);\n    h += '<div class=\"cards\">' + stat(used + \" of \" + places, \"Children booked\") + stat(short(f.net), \"Income received\" + (f.refunded ? \" (after \" + short(f.refunded) + \" refunded)\" : \"\")) +\n      stat(f.costs ? (f.left < 0 ? \"−\" : \"\") + short(Math.abs(f.left)) : \"–\", f.costs ? \"Left after costs\" : \"Left after costs: add costs under Contact, notes\") +\n      stat(stars.length ? (Math.round(stars.reduce(function (a, b) { return a + b; }, 0) / stars.length * 10) / 10) + \" ★\" : weekly.length ? loved + \" of \" + weekly.length : \"–\", stars.length ? \"Parents' rating\" : weekly.length ? \"Loved it\" : \"No feedback yet\") + \"</div>\";\n    h += '<div class=\"actions two\">' + light + 'message\"' + id + \"Message parents</button>\" + light + 'openregister\"' + id + \"Register</button></div>\";\n    h += \"<h3>Who's coming</h3>\";\n    c.sessions.forEach(function (s) {\n      var kids = [], g = f.sessions.filter(function (x) { return x.sessionId === s.sessionId; })[0];\n      paid.forEach(function (b) { b.kids.forEach(function (k) { if (k.sessionId === s.sessionId) kids.push({ b: b, k: k }); }); });\n      kids.sort(function (a, z) { return a.k.name < z.k.name ? -1 : 1; });\n      h += '<div class=\"row sess-h\"><b>' + esc(s.time) + '</b><span class=\"muted\">' + kids.length + \" of \" + s.places + (g.held ? \", \" + g.held + \" paying now\" : \"\") + \" · \" + short(g.money) + '</span></div><div class=\"muted tight\">' + esc(s.ages) + \"</div>\" + (kids.map(function (x) { return attendee(x.b, x.k, d); }).join(\"\") || '<p class=\"muted\">Nobody booked yet.</p>');\n    });\n    var other = d.bookings.length - paid.length;\n    if (other) h += '<p class=\"muted\">' + other + (other === 1 ? \" other booking\" : \" other bookings\") + \" (refunded, unpaid or test) on the Bookings tab.</p>\";\n    h += \"<h3>Feedback</h3>\";\n    if (d.missing.length) h += '<p class=\"muted\">No coach report yet for ' + esc(d.missing.map(function (m) { return shortDate(m.date); }).join(\", \")) + \".</p>\";\n    var words = d.parents.filter(function (p) { return p.comment || p.look; });\n    h += words.slice(0, 3).map(parentCard).join(\"\") + (words.length > 3 ? \"<details><summary>More from parents (\" + (words.length - 3) + \")</summary>\" + words.slice(3).map(parentCard).join(\"\") + \"</details>\" : \"\");\n    if (!d.parents.length) h += '<p class=\"muted\">Parents\\' answers will show here after the first session.</p>'; else if (!words.length) h += '<p class=\"muted\">No comments yet. Tap a child to see their family\\'s answers.</p>';\n    if (d.reports.length) h += \"<details><summary>Coach reports (\" + d.reports.length + \")</summary>\" + d.reports.map(reportCard).join(\"\") + \"</details>\";\n    h += '<h3>Change something</h3><div class=\"actions two\">' + light + 'dates\"' + id + \"Change a date</button>\" + light + 'editclub\"' + id + \"Times, prices</button>\" + light + 'editdetails\"' + id + \"Contact, notes</button>\" + light + 'nextblock\"' + id + \"Next block</button></div>\";\n    h += c.sessions.map(function (s) {\n      return '<div class=\"sess\"><div class=\"row\"><span><b>' + esc(s.sessionName) + \"</b> \" + esc(s.time) + '<br><span class=\"muted\">' + s.places + \" places · \" + money(s.price) + \" (siblings \" + money(s.siblingPrice) + ')</span></span><button class=\"btn ' + (s.open ? \"light\" : \"\") + '\" type=\"button\" data-act=\"setopen\" data-session=\"' + esc(s.sessionId) + '\" data-open=\"' + (s.open ? \"0\" : \"1\") + '\"' + id + (s.open ? \"Close\" : \"Open\") + \"</button></div></div>\"; }).join(\"\");\n    h += '<div class=\"actions\">' + light.replace(\" light\", anyOpen ? \" light\" : \"\") + 'setopen\" data-session=\"\" data-open=\"' + (anyOpen ? \"0\" : \"1\") + '\"' + id + (anyOpen ? \"Close all sessions\" : \"Open all sessions\") + \"</button></div>\";\n    h += '<div class=\"muted\" style=\"margin-top:6px\">Booking link for parents:</div><div class=\"linkbox\">' + esc(bookingLink(c.clubId)) + '</div><div class=\"actions\">' + light + 'copy\" data-text=\"' + esc(bookingLink(c.clubId)) + '\">Copy link</button></div>';\n    return h + (c.details ? '<article class=\"panel\">' + detailsHtml(c.details) + \"</article>\" : \"\");\n  }\n  function birthday(iso) { var d = new Date(iso + \"T12:00:00Z\"); return isNaN(d) ? iso : d.toLocaleDateString(\"en-GB\", { day: \"numeric\", month: \"long\", year: \"numeric\", timeZone: \"UTC\" }); }\n  function attendee(b, k, d) {\n    var key = \"k-\" + b.id + \"-\" + k.child, open = state.open[key], said = d.parents.filter(function (p) { return p.ref === b.id; }), latest = said.slice().sort(function (a, z) { return a.date < z.date ? 1 : -1; })[0];\n    var days = d.reports.length, missed = d.reports.filter(function (r) { return r.absent.split(\", \").indexOf(k.label) >= 0; }).length;\n    return '<div class=\"item' + (open ? \" open\" : \"\") + '\"><div class=\"head\" data-act=\"toggle\" data-id=\"' + esc(key) + '\"><div class=\"row\"><b>' + esc(k.name) + \"</b><span>\" + (k.needs ? chip(\"MEDICAL\", \"red\") + \" \" : \"\") + (latest ? answerChip(latest.answer) : \"\") + \"</span></div>\" +\n      '<div class=\"muted\">' + esc(k.year) + (days ? \" · came to \" + (days - missed) + \" of \" + days : \"\") + '</div></div><div class=\"body\">' +\n      (k.needs ? '<p><span class=\"warn\">Medical / needs:</span> ' + esc(k.needs) + \"</p>\" : \"<p>No medical or additional needs given.</p>\") +\n      \"<p><b>Parent:</b> \" + esc(b.parent) + ' · <a href=\"' + esc(phoneHref(b.mobile)) + '\">' + esc(b.mobile) + \"</a><br><b>Emergency:</b> \" + esc(b.emergency) + ' · <a href=\"' + esc(phoneHref(b.emergencyPhone)) + '\">' + esc(b.emergencyPhone) + \"</a></p>\" +\n      '<p class=\"muted\">Born ' + esc(birthday(k.dob)) + \" · photos OK: \" + esc(k.photos || \"No\") + (k.tall ? \" · tall for age\" : \"\") + \"<br>Paid \" + money(k.price) + \" · booking \" + esc(b.id) + \"</p>\" +\n      (said.length ? \"<p><b>What the family said</b></p>\" + said.map(function (p) { return '<div class=\"kid\">' + answerChip(p.answer) + ' <span class=\"muted\">' + esc(p.which) + (p.again ? \" · next block: \" + esc(p.again) : \"\") + \"</span>\" + (p.comment ? \"<br>\" + esc(p.comment) : \"\") + \"</div>\"; }).join(\"\") : '<p class=\"muted\">No feedback from this family yet.</p>') +\n      '<div class=\"actions\"><button class=\"btn light\" type=\"button\" data-act=\"message\" data-club=\"' + esc(b.clubId) + '\" data-booking=\"' + esc(b.id) + '\" data-name=\"' + esc(b.parent) + '\">Email</button>' + k.moves.map(function (m) {\n        return m.left ? '<button class=\"btn light\" type=\"button\" data-act=\"movechild\" data-id=\"' + esc(b.id) + '\" data-child=\"' + esc(k.child) + '\" data-session=\"' + esc(m.sessionId) + '\">Move to ' + esc(m.label) + \"</button>\" : \"\"; }).join(\"\") +\n      (b.payment ? '<a class=\"btn light\" target=\"_blank\" rel=\"noopener\" href=\"https://dashboard.stripe.com/payments/' + esc(b.payment) + '\">Refund in Stripe</a>' : \"\") + \"</div></div></div>\";\n  }\n\n  // ---- bookings -----------------------------------------------------------------------------\n  var FILTERS = [[\"paid\", \"Paid\"], [\"paying\", \"Paying now\"], [\"refunded\", \"Refunded\"], [\"all\", \"All\"]];\n  function matchesFilter(b) {\n    if (state.filter === \"paid\") return b.status === \"PAID\" || b.status === \"PART REFUNDED\";\n    if (state.filter === \"paying\") return b.status === \"HELD\";\n    if (state.filter === \"refunded\") return b.status === \"REFUNDED\" || b.status === \"PART REFUNDED\";\n    return true;\n  }\n  function matchesQuery(b) {\n    var q = state.q.trim().toLowerCase();\n    if (!q) return true;\n    var hay = [b.id, b.parent, b.email, b.mobile, b.club].concat(b.kids.map(function (k) { return k.name; })).join(\" \").toLowerCase();\n    return q.split(/\\s+/).every(function (w) { return hay.indexOf(w) >= 0 || hay.replace(/\\s/g, \"\").indexOf(w.replace(/\\s/g, \"\")) >= 0; });\n  }\n  function viewBookings() {\n    var h = banner() + '<input id=\"q\" type=\"search\" placeholder=\"Search name, email, phone, child or booking ref\" value=\"' + esc(state.q) + '\" autocomplete=\"off\">';\n    h += '<div class=\"filters\">' + FILTERS.map(function (f) {\n      return '<button type=\"button\" data-act=\"filter\" data-v=\"' + f[0] + '\" class=\"' + (state.filter === f[0] ? \"on\" : \"\") + '\">' + f[1] + \"</button>\";\n    }).join(\"\") + \"</div>\";\n    return h + '<div id=\"list\">' + bookingList() + \"</div>\";\n  }\n  function bookingList() {\n    var list = state.bookings.bookings.filter(function (b) { return matchesFilter(b) && matchesQuery(b); });\n    if (!list.length) return '<p class=\"muted\">Nothing found.</p>';\n    return list.map(bookingItem).join(\"\") + '<p class=\"muted\">' + list.length + \" shown</p>\";\n  }\n  function bookingItem(b) {\n    var open = state.open[b.id];\n    var h = '<div class=\"item' + (open ? \" open\" : \"\") + '\" data-id=\"' + esc(b.id) + '\"><div class=\"head\" data-act=\"toggle\" data-id=\"' + esc(b.id) + '\">' +\n      '<div class=\"row\"><b>' + esc(b.parent) + \"</b><span>\" + (b.mode && b.mode !== \"live\" ? chip(\"TEST\") + \" \" : \"\") + statusChip(b.status) + \"</span></div>\" +\n      '<div class=\"muted\">' + esc(b.kids.map(function (k) { return k.name; }).join(\", \")) + \" · \" + esc(b.club) + \" · \" + money(b.total) +\n      (b.refunded ? \" (refunded \" + money(b.refunded) + \")\" : \"\") + \" · \" + esc(stampText(b.created)) + \"</div></div>\";\n    h += '<div class=\"body\"><div class=\"actions\">';\n    if (b.mobile) h += '<a class=\"btn\" href=\"' + esc(phoneHref(b.mobile)) + '\">Call ' + esc(b.mobile) + \"</a>\";\n    if (emailOk(b.email)) h += b.mode === \"live\" && /PAID|PART/.test(b.status) ? '<button class=\"btn light\" type=\"button\" data-act=\"message\" data-club=\"' + esc(b.clubId) + '\" data-booking=\"' + esc(b.id) + '\" data-name=\"' + esc(b.parent) + '\">Email</button>'\n      : '<a class=\"btn light\" href=\"mailto:' + esc(b.email) + '\">Email</a>';\n    if (b.payment) h += '<a class=\"btn light\" target=\"_blank\" rel=\"noopener\" href=\"https://dashboard.stripe.com/' + (b.mode === \"test\" ? \"test/\" : \"\") + \"payments/\" + esc(b.payment) + '\">Open in Stripe</a>';\n    h += \"</div>\";\n    h += '<p class=\"muted\">' + (emailOk(b.email) ? '<a href=\"mailto:' + esc(b.email) + '\">' + esc(b.email) + \"</a>\" : esc(b.email)) + \"<br>Booking ref \" + esc(b.id) + (b.paidAt ? \" · paid \" + esc(stampText(b.paidAt)) : \"\") + \"</p>\";\n    h += \"<p><b>Emergency contact:</b> \" + esc(b.emergency) + (b.emergencyPhone ? ' · <a href=\"' + esc(phoneHref(b.emergencyPhone)) + '\">' + esc(b.emergencyPhone) + \"</a>\" : \"\") + \"</p>\";\n    b.kids.forEach(function (k) {\n      h += '<div class=\"kid\"><b>' + esc(k.name) + \"</b> · \" + esc(k.year) + \" · born \" + esc(k.dob) + \"<br>\" + esc(k.session) + \" · \" + money(k.price) +\n        \"<br>School: \" + esc(k.school) + \"<br>\" +\n        (k.needs ? '<span class=\"warn\">Medical / needs:</span> ' + esc(k.needs) : \"No medical or additional needs given\") +\n        \"<br>Photos OK: \" + esc(k.photos || \"No\") + (k.tall ? \" · tall for age\" : \"\") + (k.moves || []).map(function (m) {\n          return '<div class=\"actions\">' + (m.left ? '<button class=\"btn light\" type=\"button\" data-act=\"movechild\" data-id=\"' + esc(b.id) + '\" data-child=\"' + esc(k.child) + '\" data-session=\"' + esc(m.sessionId) + '\">Move to ' + esc(m.label) + \"</button>\" : '<span class=\"muted\">' + esc(m.label) + \" is full</span>\") + \"</div>\"; }).join(\"\") + \"</div>\";\n    });\n    return h + \"</div></div>\";\n  }\n\n  // ---- registers ----------------------------------------------------------------------------\n  function viewRegisters() {\n    if (!state.clubs.clubs.length) return banner() + '<div class=\"panel\">No clubs yet.</div>';\n    var r = state.register;\n    var h = banner() + '<div class=\"noprint\"><div class=\"grid2\"><div><label for=\"regclub\">Club</label><select id=\"regclub\">' +\n      state.clubs.clubs.map(function (c) { return '<option value=\"' + esc(c.clubId) + '\"' + (c.clubId === state.regClub ? \" selected\" : \"\") + \">\" + esc(clubLabel(c, state.clubs.clubs)) + \"</option>\"; }).join(\"\") +\n      '</select></div><div><label for=\"regdate\">Date</label><select id=\"regdate\">' +\n      (r ? r.dates.map(function (d) { return '<option value=\"' + esc(d) + '\"' + (d === state.regDate ? \" selected\" : \"\") + \">\" + esc(dateText(d)) + \"</option>\"; }).join(\"\") : \"\") +\n      '</select></div></div><div class=\"actions\"><button class=\"btn\" type=\"button\" data-act=\"print\">Print / save as PDF</button></div>' +\n      '<p class=\"muted\">Lists children with a paid booking. Medical notes are in red.</p></div>';\n    if (!r) return h;\n    r.sessions.forEach(function (s) {\n      h += '<section class=\"session-block\"><h2 class=\"reg-title\">Freewheelerz · ' + esc(r.name) + \" · \" + esc(dateText(state.regDate)) + \"</h2>\" +\n        \"<h3>\" + esc(s.name) + \", \" + esc(s.time) + \" · \" + s.children.length + \" of \" + s.places + \" places</h3>\" +\n        '<div class=\"muted\">' + esc(r.venue) + \"</div>\";\n      if (!s.children.length) { h += '<p class=\"muted\">No children booked yet.</p></section>'; return; }\n      h += '<div class=\"reg-wrap\"><table class=\"reg\"><thead><tr><th>Here</th><th>Child</th><th>Year</th><th>Medical / needs</th><th>Photos</th><th>Parent</th><th>Emergency contact</th></tr></thead><tbody>';\n      s.children.forEach(function (c) {\n        h += '<tr><td><span class=\"box\"></span></td><td><b>' + esc(c.first + \" \" + c.surname) + \"</b></td><td>\" + esc(c.year) + \"</td><td>\" +\n          (c.needs ? '<span class=\"warn\">' + esc(c.needs) + \"</span>\" : \"\") + \"</td><td>\" + esc(c.photos || \"No\") + \"</td><td>\" + esc(c.parent) + \"<br>\" + esc(c.mobile) +\n          \"</td><td>\" + esc(c.emergency) + \"<br>\" + esc(c.emergencyPhone) + \"</td></tr>\";\n      });\n      h += \"</tbody></table></div></section>\";\n    });\n    return h;\n  }\n\n  // ---- clubs --------------------------------------------------------------------------------\n  function bookingLink(id) { return \"https://proridecoaching.co.uk/freewheelerz/book/?club=\" + encodeURIComponent(id); }\n  function viewClubs() {\n    var step = { details: viewDetailsForm, message: viewMessage, dates: viewDates, editclub: viewEditClub, host: viewHost, nudge: viewNudge }[state.formStep];\n    if (step) return step();\n    if (state.formStep !== \"list\") return viewForm();\n    return \"\";\n  }\n\n  // ---- running a school: messages, dates, corrections ------------------------------------------\n  function newMessage(c, extra) {\n    var f = { id: \"m\" + Date.now() + Math.random().toString(36).slice(2, 8), clubId: c.clubId, name: c.name, to: \"\", bookingId: \"\", who: \"\", subject: \"\", message: \"\", coach: false };\n    Object.keys(extra || {}).forEach(function (k) { f[k] = extra[k]; });\n    return f;\n  }\n  function viewMessage() {\n    var f = state.form, c = clubById(f.clubId), n = f.bookingId ? 1 : f.to ? c.families[f.to] : c.families.all;\n    var h = banner() + \"<h2>\" + esc(f.bookingId ? \"Email \" + f.who : \"Message \" + c.name + \" parents\") + \"</h2>\" + (f.note ? '<p class=\"banner ok\">' + esc(f.note) + \"</p>\" : \"\");\n    if (!f.bookingId) h += '<label for=\"f-to\">Send to</label><select id=\"f-to\" data-f=\"to\"><option value=\"\">Everyone (' + c.families.all + \")</option>\" + c.sessions.map(function (s) {\n      return '<option value=\"' + esc(s.sessionId) + '\"' + (f.to === s.sessionId ? \" selected\" : \"\") + \">\" + esc(s.sessionName + \", \" + s.time) + \" (\" + c.families[s.sessionId] + \")</option>\"; }).join(\"\") + \"</select>\";\n    h += field(\"Subject\", \"subject\", f.subject) + '<label for=\"f-message\">Message</label><textarea id=\"f-message\" data-f=\"message\" rows=\"11\">' + esc(f.message) + \"</textarea>\" +\n      '<p class=\"muted\">It starts \"Hi\" and their first name, and ends \"Thanks, Freewheelerz\". Each parent gets their own email, and replies go to the Freewheelerz inbox. Keep it to sessions they\\'ve booked: your privacy notice promises no marketing emails.</p>';\n    if (!f.bookingId) h += '<label class=\"check\"><input type=\"checkbox\" data-f=\"coach\"' + (f.coach ? \" checked\" : \"\") + \"> Send a copy to the coach</label>\" +\n      (f.schoolNote ? (c.details && c.details.contactEmail ? '<label class=\"check\"><input type=\"checkbox\" data-f=\"tellSchool\"' + (f.tellSchool ? \" checked\" : \"\") + \"> Tell the school too: \" + esc(f.schoolNote) + \"</label>\"\n        : '<p class=\"warn\">There\\'s no email saved for the school, so please ring them as well.</p>') : \"\");\n    return h + '<div class=\"actions\"><button class=\"btn\" type=\"button\" data-act=\"sendmessage\"' + (n ? \"\" : \" disabled\") + \">Send to \" + n + (n === 1 ? \" parent\" : \" parents\") + '</button><button class=\"btn light\" type=\"button\" data-act=\"testmessage\">Send it to me first</button><button class=\"btn light\" type=\"button\" data-act=\"backtoclubs\">' + (f.note ? \"Don't send\" : \"Cancel\") + \"</button></div>\";\n  }\n  function sendMessage(el, test) {\n    var f = state.form, c = clubById(f.clubId), n = f.bookingId ? 1 : f.to ? c.families[f.to] : c.families.all;\n    if (!test && !window.confirm(\"Send this to \" + n + (n === 1 ? \" parent\" : \" parents\") + \" now?\")) return;\n    el.disabled = true; el.textContent = \"Sending…\";\n    call(\"api_message\", { id: f.id, clubId: f.clubId, sessionId: f.to, bookingId: f.bookingId, subject: f.subject, message: f.message, coach: f.coach === true, school: f.schoolNote && f.tellSchool ? f.schoolNote : \"\", test: !!test }).then(function (r) {\n      if (test) { say(\"ok\", \"Sent to the Freewheelerz inbox. Parents haven't had it yet.\"); render(); }\n      else {\n        say(r.failed && r.failed.length ? \"err\" : \"ok\", r.already ? \"That message has already been sent.\" : \"Sent: \" + r.sent + (r.sent === 1 ? \" email.\" : \" emails.\") + (r.failed && r.failed.length ? \" These didn't go: \" + r.failed.join(\", \") : \"\"));\n        done_(); return;\n      }\n      window.scrollTo(0, 0);\n    }).catch(function (e) { say(\"err\", errText(e)); render(); window.scrollTo(0, 0); });\n  }\n  function viewDates() {\n    var f = state.form, c = clubById(f.clubId), today = state.clubs.today, left = c.dates.filter(function (d) { return d >= today; });\n    var h = banner() + \"<h2>\" + esc(c.name) + ': change or cancel a date</h2><p class=\"muted\">Registers, reminders and feedback follow the dates here. You can tell parents on the next screen.</p>';\n    h += '<label for=\"f-from\">Which session?</label><select id=\"f-from\" data-f=\"from\"><option value=\"\">Choose…</option>' + left.map(function (d) { return '<option value=\"' + d + '\"' + (f.from === d ? \" selected\" : \"\") + \">\" + esc(longDate(d)) + \"</option>\"; }).join(\"\") +\n      '<option value=\"extra\"' + (f.from === \"extra\" ? \" selected\" : \"\") + \">Add an extra session</option></select>\" + field(\"New date\", \"date\", f.date, \"date\");\n    return h + '<div class=\"actions\"><button class=\"btn\" type=\"button\" data-act=\"movedate\">Use the new date</button><button class=\"btn light\" type=\"button\" data-act=\"canceldate\">Cancel this session</button><button class=\"btn light\" type=\"button\" data-act=\"backtoclubs\">Go back</button></div>';\n  }\n  function changeDate(el, cancel) {\n    var f = state.form, c = clubById(f.clubId), from = f.from, extra = from === \"extra\", to = cancel ? \"\" : f.date, s0 = c.sessions[0];\n    if (!from || (cancel && extra)) { say(\"err\", \"Choose which session first.\"); render(); return; }\n    if (!cancel && !to) { say(\"err\", \"Choose the new date first.\"); render(); return; }\n    if (!window.confirm(cancel ? \"Cancel \" + c.name + \" on \" + longDate(from) + \"?\" : extra ? \"Add a session at \" + c.name + \" on \" + longDate(to) + \"?\" : \"Move \" + c.name + \" from \" + longDate(from) + \" to \" + longDate(to) + \"?\")) return;\n    el.disabled = true;\n    call(\"api_changeDate\", f.clubId, extra ? \"\" : from, to).then(function (r) {\n      var next = r.dates.filter(function (d) { return d > from; })[0], price = money(s0.price).replace(\".00\", \"\"), sib = money(s0.siblingPrice).replace(\".00\", \"\");\n      state.overview = null; state.register = null;\n      state.form = newMessage(c, { coach: true, tellSchool: true,\n        schoolNote: (cancel ? \"There's no Freewheelerz at \" + c.name + \" on \" + longDate(from) + \".\" : extra ? \"There's an extra Freewheelerz session at \" + c.name + \" on \" + longDate(to) + \".\" : \"Freewheelerz at \" + c.name + \" has moved from \" + longDate(from) + \" to \" + longDate(to) + \".\") + \" We've let the parents and the coach know.\", note: cancel ? \"Cancelled. Now tell the parents.\" : \"Date saved. Now tell the parents.\",\n        subject: cancel ? \"No Freewheelerz on \" + longDate(from) : extra ? \"Extra Freewheelerz session on \" + longDate(to) : \"Freewheelerz on \" + longDate(from) + \" has moved\",\n        message: cancel ? \"I'm sorry, but there's no Freewheelerz at \" + c.name + \" on \" + longDate(from) + \".\" + (next ? \" The next session is on \" + longDate(next) + \".\" : \"\") + \"\\n\\nYou can choose either an extra session at the end of the block, or a refund for that session (\" + price + (sib !== price ? \", or \" + sib + \" for a brother or sister\" : \"\") + \"). Please reply to this email to tell us which you'd like.\"\n          : extra ? \"We've added an extra Freewheelerz session at \" + c.name + \" on \" + longDate(to) + \", at the usual time and place.\\n\\nIf your child can't make it, just reply to this email.\"\n          : \"We've had to move the Freewheelerz session at \" + c.name + \" on \" + longDate(from) + \". It will now be on \" + longDate(to) + \", at the usual time and place.\\n\\nIf your child can't make the new date, just reply to this email and we'll sort it out.\" });\n      state.formStep = \"message\"; say(null); return load(\"clubs\", true);\n    }).then(render).then(function () { window.scrollTo(0, 0); }).catch(function (e) { say(\"err\", errText(e)); render(); window.scrollTo(0, 0); });\n  }\n  function viewEditClub() {\n    var f = state.form, h = banner() + \"<h2>\" + esc(f.name) + \": times, places and prices</h2><p class=\\\"muted\\\">New prices are for new bookings only. To tell parents about a changed time, send them a message afterwards.</p>\";\n    h += field(\"Venue (full name of the school)\", \"venue\", f.venue) + field(\"Address, and where in the school (e.g. in the hall)\", \"address\", f.address) + f.sessions.map(function (s, i) { return sessionFields(s, i, false); }).join(\"\");\n    return h + '<div class=\"grid2\"><div>' + field(\"Price per session (£)\", \"price\", f.price, \"number\") + \"</div><div>\" + field(\"Brother/sister price (£)\", \"siblingPrice\", f.siblingPrice, \"number\") + \"</div></div>\" +\n      '<div class=\"actions\"><button class=\"btn\" type=\"button\" data-act=\"saveedit\">Save</button><button class=\"btn light\" type=\"button\" data-act=\"backtoclubs\">Cancel</button></div>';\n  }\n  function saveEdit(el) {\n    el.disabled = true; el.textContent = \"Saving…\";\n    call(\"api_editClub\", state.form.clubId, state.form).then(function () { say(\"ok\", \"Saved.\"); return done_(); })\n      .catch(function (e) { say(\"err\", errText(e)); render(); }).then(function () { window.scrollTo(0, 0); });\n  }\n  function moveChild(el) {\n    var b = (state.tab === \"school\" ? state.school : state.bookings).bookings.filter(function (x) { return x.id === el.getAttribute(\"data-id\"); })[0], k = b.kids.filter(function (x) { return x.child === el.getAttribute(\"data-child\"); })[0];\n    var to = k.moves.filter(function (m) { return m.sessionId === el.getAttribute(\"data-session\"); })[0];\n    if (!window.confirm(\"Move \" + k.name + \" to \" + to.label + \"?\")) return;\n    el.disabled = true;\n    call(\"api_moveChild\", b.id, k.child, to.sessionId).then(function () {\n      if (state.tab !== \"clubs\") state.back = state.tab;\n      return load(\"clubs\", true);\n    }).then(function () {\n      state.form = newMessage(clubById(b.clubId), { bookingId: b.id, who: b.parent, note: k.name + \" is now in \" + to.label + \". Now tell \" + b.parent + \".\", subject: \"Freewheelerz: a new session time for \" + k.name.split(\" \")[0],\n        message: k.name + \" is now in \" + to.label + \" at \" + b.club + \". Everything else stays the same.\\n\\nIf that doesn't suit you, just reply to this email.\" });\n      state.formStep = \"message\"; say(null); return go(\"clubs\");\n    }).then(function () { window.scrollTo(0, 0); }).catch(function (e) { say(\"err\", errText(e)); again_(); });\n  }\n\n  // ---- possible hosts -------------------------------------------------------------------------\n  function viewHost() {\n    var f = state.form;\n    return banner() + \"<h2>\" + esc(f.id ? f.school : \"Add a school to approach\") + \"</h2>\" + (f.id && f.stage === \"Agreed\" ? '<div class=\"banner ok\"><b>Agreed.</b> Ready to put in the dates and times?</div><div class=\"actions\"><button class=\"btn\" type=\"button\" data-act=\"hosttoclub\" data-id=\"' + esc(f.id) + '\">Set up this school</button></div>' : \"\") +\n      (f.contactPhone ? '<div class=\"actions\"><a class=\"btn light\" href=\"' + esc(phoneHref(f.contactPhone)) + '\">Call ' + esc(f.contactPhone) + \"</a></div>\" : \"\") + field(\"School\", \"school\", f.school) + field(\"Town or postcode\", \"town\", f.town) + field(\"Hoping to start (e.g. after Easter)\", \"start\", f.start) +\n      '<label for=\"f-stage\">Where it\\'s up to</label><select id=\"f-stage\" data-f=\"stage\">' + state.clubs.stages.filter(function (s) { return s !== \"Set up\"; }).map(function (s) { return \"<option\" + (s === f.stage ? \" selected\" : \"\") + \">\" + esc(s) + \"</option>\"; }).join(\"\") + \"</select>\" +\n      field(\"Follow up on\", \"nextOn\", f.nextOn, \"date\") + field(\"Contact name\", \"contactName\", f.contactName) + '<div class=\"grid2\"><div>' + field(\"Phone\", \"contactPhone\", f.contactPhone, \"tel\") + \"</div><div>\" + field(\"Email\", \"contactEmail\", f.contactEmail, \"email\") + \"</div></div>\" +\n      field(\"Coach nearby\", \"coach\", f.coach) + '<label for=\"f-notes\">Notes</label><textarea id=\"f-notes\" data-f=\"notes\">' + esc(f.notes) + \"</textarea>\" +\n      '<div class=\"actions\"><button class=\"btn\" type=\"button\" data-act=\"savehost\">Save</button><button class=\"btn light\" type=\"button\" data-act=\"backtoclubs\">Cancel</button></div>';\n  }\n  function hostById(id) { return state.clubs.hosts.filter(function (x) { return x.id === id; })[0]; }\n  function saveHost(el) {\n    el.disabled = true; el.textContent = \"Saving…\";\n    call(\"api_saveHost\", state.form).then(function () { say(\"ok\", \"Saved.\"); return done_(); })\n      .catch(function (e) { say(\"err\", errText(e)); render(); }).then(function () { window.scrollTo(0, 0); });\n  }\n  function formFromHost(x) {\n    var f = blankForm(); f.hostId = x.id; f.clubName = x.school; f.venue = x.school; f.address = x.town;\n    f.details = copyDetails({ contactName: x.contactName, contactEmail: x.contactEmail, contactPhone: x.contactPhone, coachName: x.coach, notes: x.notes });\n    return f;\n  }\n\n  function detailsHtml(d) {\n    if (!d) return \"\";\n    var h = '<h3>Only you see this</h3><div class=\"muted\">';\n    var out = [];\n    if (d.contactName || d.contactEmail || d.contactPhone) out.push(\"<b>School contact:</b> \" + [esc(d.contactName),\n      d.contactPhone ? '<a href=\"' + esc(phoneHref(d.contactPhone)) + '\">' + esc(d.contactPhone) + \"</a>\" : \"\",\n      emailOk(d.contactEmail) ? '<a href=\"mailto:' + esc(d.contactEmail) + '\">' + esc(d.contactEmail) + \"</a>\" : \"\"].filter(Boolean).join(\", \"));\n    if (d.coachName || Number(d.coachCost)) out.push(\"<b>Coach:</b> \" + [esc(d.coachName), Number(d.coachCost) ? money(d.coachCost) + \" a week\" : \"\"].filter(Boolean).join(\", \"));\n    if (d.space) out.push(\"<b>Where:</b> \" + esc(d.space));\n    out.push(\"<b>School's charge:</b> \" + (d.charge ? money(d.charge) + \" a week\" : \"none\"));\n    if (d.arrival) out.push(\"<b>Arrival and collection:</b> \" + esc(d.arrival));\n    if (d.notes) out.push(\"<b>Notes:</b> \" + esc(d.notes));\n    return h + out.join(\"<br>\") + \"</div>\";\n  }\n  function blankDetails() { return { contactName: \"\", contactEmail: \"\", contactPhone: \"\", coachName: \"\", space: \"\", charge: \"0\", coachCost: \"\", arrival: \"\", notes: \"\" }; }\n  function copyDetails(d) { var o = blankDetails(); if (d) Object.keys(o).forEach(function (k) { o[k] = d[k] == null ? o[k] : String(d[k]); }); return o; }\n  function dField(label, key, val, type) {\n    return '<label for=\"d-' + key + '\">' + esc(label) + '</label><input id=\"d-' + key + '\" data-d=\"' + key + '\" type=\"' + (type || \"text\") + '\" value=\"' + esc(val) + '\">';\n  }\n  function detailFields(d) {\n    return dField(\"School contact's name\", \"contactName\", d.contactName) +\n      '<div class=\"grid2\"><div>' + dField(\"Their phone\", \"contactPhone\", d.contactPhone, \"tel\") + \"</div><div>\" + dField(\"Their email\", \"contactEmail\", d.contactEmail, \"email\") + \"</div></div>\" +\n      dField(\"Coach's name\", \"coachName\", d.coachName) + (d.coachEmail == null ? \"\" : dField(\"Coach's email (gets the register and the report link)\", \"coachEmail\", d.coachEmail, \"email\")) +\n      '<div class=\"grid2\"><div><label for=\"d-space\">Where it runs</label><select id=\"d-space\" data-d=\"space\"><option value=\"\">Choose…</option>' +\n      state.clubs.spaces.map(function (s) { return \"<option\" + (s === d.space ? \" selected\" : \"\") + \">\" + esc(s) + \"</option>\"; }).join(\"\") + \"</select></div><div>\" +\n      dField(\"School's charge a week (£)\", \"charge\", d.charge, \"number\") + \"</div></div>\" +\n      '<div class=\"grid2\"><div>' + dField(\"Coach's pay and travel a week (£)\", \"coachCost\", d.coachCost, \"number\") + \"</div></div>\" +\n      '<label for=\"d-arrival\">Arrival, handover and collection</label><textarea id=\"d-arrival\" data-d=\"arrival\" placeholder=\"Which gate, who brings the children over, where parents collect\">' + esc(d.arrival) + \"</textarea>\" +\n      '<label for=\"d-notes\">Anything else</label><textarea id=\"d-notes\" data-d=\"notes\">' + esc(d.notes) + \"</textarea>\";\n  }\n  function viewDetailsForm() {\n    return banner() + \"<h2>\" + esc(state.form.name) + '</h2><p class=\"muted\">Only you see this. Parents don\\'t.</p>' + detailFields(state.form.details) +\n      '<div class=\"actions\"><button class=\"btn\" type=\"button\" data-act=\"savedetails\">Save</button><button class=\"btn light\" type=\"button\" data-act=\"backtoclubs\">Cancel</button></div>';\n  }\n  // Starts a new form from a school already set up. Dates are always left blank, and it always starts closed.\n  // sameSchool: its next block, so keep the name, address and contacts too.\n  /** The same school's next block, filled in: same everything, starting two weeks after this one ends. */\n  function nextForm(c) {\n    var f = formFrom(c, true), last = c.dates[c.dates.length - 1], out = [];\n    if (last) {\n      for (var i = 0; i < c.dates.length; i++) out.push(new Date(new Date(last + \"T12:00:00Z\").getTime() + (i + 2) * 7 * 864e5).toISOString().slice(0, 10));\n      f.first = out[0]; f.weeks = String(out.length); f.dates = out.join(\", \"); f.day = longDate(out[0]).split(\" \")[0]; f.openNow = true; f.nextOf = c.name;\n    }\n    return f;\n  }\n  function formFrom(c, sameSchool) {\n    var f = blankForm(), s0 = c.sessions[0] || {};\n    f.sessions = c.sessions.map(function (s) {\n      return { time: s.time, ages: s.ages, places: String(s.places), yearGroups: String(s.yearGroups || \"\").split(\",\").map(function (g) { return g.trim(); }).filter(Boolean) };\n    });\n    f.price = String(s0.price == null ? \"8\" : s0.price); f.siblingPrice = String(s0.siblingPrice == null ? \"7\" : s0.siblingPrice);\n    if (sameSchool) {\n      f.clubName = c.name; f.venue = c.venue; f.address = c.address; f.day = c.day; f.coachEmail = c.coachEmail; f.details = copyDetails(c.details);\n    }\n    return f;\n  }\n\n  function blankForm() {\n    return { details: blankDetails(), clubName: \"\", venue: \"\", address: \"\", day: \"Monday\", first: \"\", weeks: \"5\", dates: \"\",\n      sessions: [{ time: \"\", ages: \"\", yearGroups: [], places: \"15\" }], price: \"8\", siblingPrice: \"7\", coachEmail: \"\", openNow: false };\n  }\n  function viewForm() {\n    var f = state.form || (state.form = blankForm()), c = state.clubs;\n    if (state.formStep === \"done\") return banner() + '<div class=\"panel\"><h2>School added</h2><p>It is <b>' + (f.openNow ? \"open\" : \"closed\") + '</b> for booking.</p>' + f._doneHtml + '<div class=\"actions\"><button class=\"btn\" type=\"button\" data-act=\"backtoclubs\">Done</button></div></div>';\n    if (state.formStep === \"check\") return viewCheck();\n    var h = banner() + (f.nextOf ? \"<h2>\" + esc(f.nextOf) + ': the next block</h2><p class=\"banner info\">Everything is filled in from the last block. Check the dates against the school\\'s holidays, then press <b>Check it</b> at the bottom.</p>' : \"<h2>Add a new school</h2><p class=\\\"muted\\\">Fill this in when a school agrees to host. It starts closed, so nothing changes for parents until you open it.</p>\");\n    if (c.clubs.length && !f.clubName) h += '<label for=\"copyfrom\">Save typing: copy the sessions and prices from</label><select id=\"copyfrom\"><option value=\"\">Start from scratch</option>' +\n      c.clubs.map(function (x) { return '<option value=\"' + esc(x.clubId) + '\"' + (f._from === x.clubId ? \" selected\" : \"\") + \">\" + esc(x.name + (x.dates[0] ? \", from \" + dateText(x.dates[0]) : \"\")) + \"</option>\"; }).join(\"\") + \"</select>\";\n    h += \"<h3>What parents see</h3>\";\n    h += field(\"Short name (e.g. the school's name)\", \"clubName\", f.clubName) + field(\"Venue (full name of the school)\", \"venue\", f.venue) +\n      field(\"Address, and where in the school (e.g. in the hall)\", \"address\", f.address);\n    h += '<div class=\"grid2\"><div><label for=\"f-day\">Day of the week</label><select id=\"f-day\" data-f=\"day\">' + c.days.slice(1).concat(c.days.slice(0, 1)).map(function (d) {\n      return \"<option\" + (d === f.day ? \" selected\" : \"\") + \">\" + esc(d) + \"</option>\"; }).join(\"\") + \"</select></div></div>\";\n    h += '<div class=\"grid2\"><div>' + field(\"First session date\", \"first\", f.first, \"date\") + \"</div><div>\" + field(\"Number of weeks\", \"weeks\", f.weeks, \"number\") + \"</div></div>\";\n    h += '<div class=\"actions\"><button class=\"btn light\" type=\"button\" data-act=\"filldates\">Fill in the dates</button></div>';\n    h += '<label for=\"f-dates\">Session dates, year-month-day, one for each week (take out any half-term week)</label><textarea id=\"f-dates\" data-f=\"dates\" placeholder=\"2027-03-03, 2027-03-10, …\">' + esc(f.dates) + \"</textarea>\";\n    f.sessions.forEach(function (s, i) { h += sessionFields(s, i, f.sessions.length > 1); });\n    if (f.sessions.length < 4) h += '<div class=\"actions\"><button class=\"btn light\" type=\"button\" data-act=\"addsession\">+ Add another session</button></div>';\n    h += '<div class=\"grid2\"><div>' + field(\"Price per session (£)\", \"price\", f.price, \"number\") + \"</div><div>\" + field(\"Brother/sister price (£)\", \"siblingPrice\", f.siblingPrice, \"number\") + \"</div></div>\";\n    h += field(\"Coach's email (gets the register and the report link; blank = \" + c.defaultCoachEmail + \")\", \"coachEmail\", f.coachEmail, \"email\");\n    h += '<h3>Only you see this</h3><p class=\"muted\">You can leave any of it blank and add it later.</p>' + detailFields(f.details);\n    h += '<label class=\"check\"><input type=\"checkbox\" data-f=\"openNow\"' + (f.openNow ? \" checked\" : \"\") + \"> Open for booking straight away (leave unticked until the website page is ready)</label>\";\n    h += '<div class=\"actions\"><button class=\"btn\" type=\"button\" data-act=\"checkform\">Check it</button><button class=\"btn light\" type=\"button\" data-act=\"backtoclubs\">Cancel</button></div>';\n    return h;\n  }\n  function sessionFields(s, i, canRemove) {\n    return '<div class=\"panel\" style=\"margin-top:14px\"><div class=\"row\"><h3 style=\"margin:0\">Session ' + (i + 1) + \"</h3>\" +\n        (canRemove ? '<button class=\"btn light\" type=\"button\" data-act=\"rmsession\" data-i=\"' + i + '\">Remove</button>' : \"\") + \"</div>\" +\n        '<div class=\"grid2\"><div><label>Time (e.g. 3.30–4.10pm)</label><input data-s=\"' + i + '\" data-k=\"time\" value=\"' + esc(s.time) + '\"></div>' +\n        '<div><label>Places</label><input type=\"number\" min=\"1\" max=\"60\" data-s=\"' + i + '\" data-k=\"places\" value=\"' + esc(s.places) + '\"></div></div>' +\n        '<label>Who it\\'s for (shown to parents)</label><input data-s=\"' + i + '\" data-k=\"ages\" placeholder=\"For older riders: Reception and Year 1\" value=\"' + esc(s.ages) + '\">' +\n        \"<label>Year groups allowed</label>\" + state.clubs.yearGroups.map(function (g) {\n          return '<label class=\"check\"><input type=\"checkbox\" data-s=\"' + i + '\" data-g=\"' + esc(g) + '\"' + (s.yearGroups.indexOf(g) >= 0 ? \" checked\" : \"\") + \"> \" + esc(g) + \"</label>\"; }).join(\"\") + \"</div>\";\n  }\n  function field(label, key, val, type) {\n    return '<label for=\"f-' + key + '\">' + esc(label) + '</label><input id=\"f-' + key + '\" data-f=\"' + key + '\" type=\"' + (type || \"text\") + '\" value=\"' + esc(val) + '\">';\n  }\n  function dateList(text) { return String(text || \"\").split(/[\\s,;]+/).filter(Boolean); }\n  function payload() {\n    var f = state.form;\n    return { clubName: f.clubName, venue: f.venue, address: f.address, day: f.day, dates: dateList(f.dates),\n      sessions: f.sessions.map(function (s) { return { time: s.time, ages: s.ages, yearGroups: s.yearGroups, places: s.places }; }),\n      price: f.price, siblingPrice: f.siblingPrice, coachEmail: f.coachEmail, openNow: f.openNow, details: f.details, hostId: f.hostId || \"\" };\n  }\n  function viewCheck() {\n    var f = state.form, p = payload();\n    var h = banner() + \"<h2>Check the details</h2><div class=\\\"panel\\\"><b>\" + esc(p.clubName) + \"</b><br>\" + esc(p.venue) + \"<br>\" + esc(p.address) + \"<br>\" +\n      esc(p.day) + \"s: \" + esc(dateList_(p.dates)) + \"<br>\" + money(p.price) + \" a session, siblings \" + money(p.siblingPrice) + \"<br>Register goes to: \" + esc(p.coachEmail || state.clubs.defaultCoachEmail) + \"</div>\";\n    p.sessions.forEach(function (s, i) {\n      h += '<div class=\"panel\"><b>Session ' + (i + 1) + \"</b>, \" + esc(s.time) + \"<br>\" + esc(s.ages) + \"<br>\" + esc(s.yearGroups.join(\", \")) + \" · \" + esc(s.places) + \" places</div>\";\n    });\n    h += '<div class=\"panel\">' + detailsHtml(p.details) + \"</div>\";\n    h += '<p class=\"' + (f.openNow ? \"warn\" : \"muted\") + '\">' + (f.openNow ? \"It will be OPEN for booking straight away.\" : \"It will start CLOSED for booking.\") + \"</p>\";\n    return h + '<div class=\"actions\"><button class=\"btn\" type=\"button\" data-act=\"saveclub\" id=\"saveclub\">Looks right: add this school</button><button class=\"btn light\" type=\"button\" data-act=\"editform\">Go back and change</button></div>';\n  }\n\n  // ---- feedback -----------------------------------------------------------------------------\n  function emailRow(title, text, on, what) {\n    return '<div class=\"sess\"><div class=\"row\"><b>' + title + \"</b>\" + (on ? chip(\"ON\", \"green\") : chip(\"OFF\")) + '</div><p class=\"muted\">' + text + \"</p>\" +\n      '<button class=\"btn ' + (on ? \"light\" : \"\") + '\" type=\"button\" data-act=\"setemails\" data-what=\"' + what + '\" data-on=\"' + (on ? \"0\" : \"1\") + '\">Turn ' + title.toLowerCase() + (on ? \" off\" : \" on\") + \"</button></div>\";\n  }\n  function dealtButton(kind, x) {\n    return x.look ? '<button class=\"btn light\" type=\"button\" data-act=\"dealt\" data-kind=\"' + kind + '\" data-key=\"' + esc(x.key) + '\" data-on=\"' + (x.dealt ? \"0\" : \"1\") + '\">' + (x.dealt ? \"Not dealt with\" : \"Mark as dealt with\") + \"</button>\" : \"\";\n  }\n  function reportCard(r) {\n    return '<article class=\"panel\"><div class=\"row\"><h2>' + esc(r.club) + \"</h2>\" + chip(r.went.toUpperCase(), r.went === \"Good\" ? \"green\" : r.went === \"Poor\" ? \"red\" : \"amber\") + \"</div>\" +\n      '<div class=\"muted\">Coach report · ' + esc(dateText(r.date)) + \" · \" + esc(r.coach) + \" · \" + r.came + \" of \" + r.booked + \" came</div>\" +\n      (r.accident ? '<p class=\"warn\">Accident or concern: ' + esc(r.accidentNotes) + \"</p>\" : \"\") +\n      (r.absent ? \"<p><b>Didn't come:</b> \" + esc(r.absent) + \"</p>\" : \"\") + (r.support ? \"<p><b>Support or session change:</b> \" + esc(r.support) + \"</p>\" : \"\") +\n      (r.next ? \"<p><b>For next week:</b> \" + esc(r.next) + \"</p>\" : \"\") + (r.look ? '<div class=\"actions\">' + dealtButton(\"report\", r) + \"</div>\" : \"\") + \"</article>\";\n  }\n  function parentCard(p) {\n    return '<article class=\"panel\"><div class=\"row\"><h2>' + esc(p.answer) + \"</h2>\" + (p.dealt ? chip(\"DEALT WITH\", \"green\") : p.contact ? chip(\"WANTS A REPLY\", \"red\") : /stars?$/.test(p.answer) && p.look ? chip(\"LOW RATING\", \"red\") : p.look ? chip(\"SUGGESTION\", \"amber\") : p.quote ? chip(\"OK TO QUOTE\", \"green\") : \"\") + \"</div>\" +\n      '<div class=\"muted\">' + esc(p.parent) + \" · \" + esc(p.club) + \" · \" + esc(p.which) + (p.date ? \", \" + esc(dateText(p.date)) : \"\") + (p.again ? \" · next block: \" + esc(p.again) : \"\") + \"</div>\" +\n      (p.comment ? \"<p>\" + esc(p.comment) + \"</p>\" : \"\") +\n      '<div class=\"actions\"><button class=\"btn light\" type=\"button\" data-act=\"gobooking\" data-id=\"' + esc(p.ref) + '\">See their booking</button>' + dealtButton(\"parent\", p) + \"</div></article>\";\n  }\n  function viewFeedback() {\n    var d = state.feedback, h = banner();\n    function todo(x) { return x.look && !x.dealt; }\n    function rest(x) { return !todo(x); }\n    var reports = d.reports.filter(todo), parents = d.parents.filter(todo), n = reports.length + parents.length;\n    if (n) h += \"<h3>To look at (\" + n + \")</h3>\" + reports.map(reportCard).join(\"\") + parents.map(parentCard).join(\"\");\n    if (d.missing.length) {\n      h += \"<h3>No coach report yet</h3>\";\n      d.missing.forEach(function (m) {\n        h += '<div class=\"panel\"><div class=\"row\"><div><b>' + esc(m.club) + '</b><div class=\"muted\">' + esc(dateText(m.date)) + \"</div></div>\" +\n          (m.link ? '<button class=\"btn light\" type=\"button\" data-act=\"copy\" data-text=\"' + esc(m.link) + '\">Copy the coach\\'s link</button>' : \"\") + \"</div></div>\";\n      });\n    }\n    reports = d.reports.filter(rest); parents = d.parents.filter(rest);\n    h += \"<h3>What parents said</h3>\" + (parents.length ? parents.map(parentCard).join(\"\") : '<p class=\"muted\">Nothing ' + (d.parents.length ? \"else\" : \"yet\") + \".</p>\");\n    h += \"<h3>Coach reports</h3>\" + (reports.length ? reports.map(reportCard).join(\"\") : '<p class=\"muted\">Nothing ' + (d.reports.length ? \"else\" : \"yet\") + \".</p>\");\n    h += \"<h3>Automatic emails</h3><div class=\\\"panel\\\">\";\n    if (!d.ready) return h + '<p class=\"muted\">These still need setting up before they can be turned on.</p></div>';\n    return h + emailRow(\"Reminders\", \"Parents get one two days before each session. If you change or cancel a date on the school's page, these follow it.\", d.reminders, \"reminders\") +\n      emailRow(\"Feedback\", \"After each session ends, the coach gets a short report to fill in and parents get one quick question.\", d.on, \"feedback\") +\n      '<div class=\"sess\"><b>How often to ask parents</b><p class=\"muted\">' + (d.endsOnly ? \"After the first and last session only.\" : \"After every session.\") + \"</p>\" +\n      '<button class=\"btn light\" type=\"button\" data-act=\"setemails\" data-what=\"endsOnly\" data-on=\"' + (d.endsOnly ? \"0\" : \"1\") + '\">' + (d.endsOnly ? \"Ask after every session\" : \"Ask after the first and last only\") + \"</button></div></div>\";\n  }\n\n  // ---- rendering and events -----------------------------------------------------------------\n  function render() {\n    var v = document.getElementById(\"view\");\n    if (state.tab === \"overview\") v.innerHTML = state.league ? viewLeague() : viewOverview();\n    else if (state.tab === \"school\") v.innerHTML = viewSchool();\n    else if (state.tab === \"bookings\") v.innerHTML = viewBookings();\n    else if (state.tab === \"registers\") v.innerHTML = viewRegisters();\n    else if (state.tab === \"feedback\") v.innerHTML = viewFeedback();\n    else v.innerHTML = viewClubs();\n  }\n  function refreshList() { var el = document.getElementById(\"list\"); if (el) el.innerHTML = bookingList(); }\n  function copyText(text, what) {\n    function fallback() { window.prompt(\"Copy this:\", text); }\n    try { navigator.clipboard.writeText(text).then(function () { say(\"ok\", (what || \"Link\") + \" copied.\"); render(); }, fallback); } catch (e) { fallback(); }\n  }\n\n  document.getElementById(\"tabs\").addEventListener(\"click\", function (e) {\n    var b = e.target.closest(\"button\"); if (!b) return;\n    say(null); if (b.getAttribute(\"data-tab\") === \"overview\") { state.schoolId = \"\"; state.league = false; } state.back = \"\"; state.formStep = \"list\"; state.form = null;\n    go(b.getAttribute(\"data-tab\"));\n  });\n  document.getElementById(\"refresh\").addEventListener(\"click\", function () {\n    say(null); state.register = null; go(state.tab, true);\n  });\n\n  var view = document.getElementById(\"view\");\n  view.addEventListener(\"input\", function (e) {\n    var t = e.target;\n    if (t.id === \"q\") { state.q = t.value; refreshList(); return; }\n    if (!state.form) return;\n    if (t.hasAttribute(\"data-d\")) { state.form.details[t.getAttribute(\"data-d\")] = t.value; return; }\n    if (t.hasAttribute(\"data-f\") && t.type !== \"checkbox\") state.form[t.getAttribute(\"data-f\")] = t.value;\n    if (t.hasAttribute(\"data-k\")) state.form.sessions[Number(t.getAttribute(\"data-s\"))][t.getAttribute(\"data-k\")] = t.value;\n  });\n  view.addEventListener(\"change\", function (e) {\n    var t = e.target;\n    if (t.id === \"regclub\") { state.regClub = t.value; state.register = null; go(\"registers\"); return; }\n    if (t.id === \"regdate\") { state.regDate = t.value; render(); return; }\n    if (!state.form) return;\n    if (t.id === \"copyfrom\") {\n      var from = state.clubs.clubs.filter(function (c) { return c.clubId === t.value; })[0], keep = state.form.details;\n      state.form = from ? formFrom(from, false) : blankForm(); state.form._from = t.value; state.form.details = keep; render(); return;\n    }\n    if (t.tagName === \"SELECT\" && t.hasAttribute(\"data-d\")) { state.form.details[t.getAttribute(\"data-d\")] = t.value; return; }\n    if (t.type === \"checkbox\" && t.hasAttribute(\"data-g\")) {\n      var s = state.form.sessions[Number(t.getAttribute(\"data-s\"))], g = t.getAttribute(\"data-g\"), at = s.yearGroups.indexOf(g);\n      if (t.checked && at < 0) s.yearGroups.push(g); if (!t.checked && at >= 0) s.yearGroups.splice(at, 1);\n    } else if (t.type === \"checkbox\" && t.hasAttribute(\"data-f\")) {\n      state.form[t.getAttribute(\"data-f\")] = t.checked;\n    } else if (t.tagName === \"SELECT\" && t.hasAttribute(\"data-f\")) {\n      state.form[t.getAttribute(\"data-f\")] = t.value;\n      if (t.id === \"f-to\") render();\n    }\n  });\n  view.addEventListener(\"click\", function (e) {\n    var el = e.target.closest(\"[data-act]\"); if (!el) return;\n    var act = el.getAttribute(\"data-act\");\n    if (act === \"toggle\") { var id = el.getAttribute(\"data-id\"); state.open[id] = !state.open[id]; el.parentNode.className = \"item\" + (state.open[id] ? \" open\" : \"\"); }\n    else if (act === \"gobooking\") { state.filter = \"all\"; state.q = el.getAttribute(\"data-id\"); state.open[state.q] = true; go(\"bookings\"); }\n    else if (act === \"filter\") { state.filter = el.getAttribute(\"data-v\"); render(); }\n    else if (act === \"print\") { window.print(); }\n    else if (act === \"copy\") { copyText(el.getAttribute(\"data-text\")); }\n    else if (act === \"newclub\") { openPanel_(el, \"edit\", blankForm); }\n    else if (act === \"nextblock\" || act === \"nextsetup\") { openPanel_(el, \"edit\", nextForm); }\n    else if (act === \"editdetails\") { openPanel_(el, \"details\", function (c) { var f = { clubId: c.clubId, name: c.name, details: copyDetails(c.details) }; f.details.coachEmail = c.coachEmail || \"\"; return f; }); }\n    else if (act === \"savedetails\") { saveDetails(el); }\n    else if (act === \"setemails\") { setEmails(el); }\n    else if (act === \"dealt\") { setDealt(el); }\n    else if (act === \"gofeedback\") { say(null); go(\"feedback\", true); window.scrollTo(0, 0); }\n    else if (act === \"league\") { state.league = true; say(null); render(); window.scrollTo(0, 0); }\n    else if (act === \"rank\") { state.rank = el.getAttribute(\"data-v\"); render(); }\n    else if (act === \"nudge\") { var low = state.overview.league.filter(function (r) { return r.clubId === el.getAttribute(\"data-club\"); })[0], mailText = nudgeEmail(low);\n      openPanel_(el, \"nudge\", function () { return { id: \"n\" + Date.now() + Math.random().toString(36).slice(2, 8), clubId: low.clubId, name: low.name, to: emailOk(low.contactEmail) ? low.contactEmail : \"\", subject: mailText.subject, message: mailText.message }; }); }\n    else if (act === \"sendnudge\") { sendNudge(el); }\n    else if (act === \"copynudge\") { copyText(state.form.subject + \"\\n\\n\" + state.form.message, \"Email\"); }\n    else if (act === \"home\") { state.league = state.tab === \"school\" && state.league; state.schoolId = \"\"; say(null); go(\"overview\"); window.scrollTo(0, 0); }\n    else if (act === \"openschool\") { state.schoolId = el.getAttribute(\"data-club\"); say(null); go(\"school\", true); window.scrollTo(0, 0); }\n    else if (act === \"openregister\") { state.regClub = el.getAttribute(\"data-club\"); state.regDate = \"\"; say(null); go(\"registers\"); window.scrollTo(0, 0); }\n    else if (act === \"message\") { openPanel_(el, \"message\", function (c) { var b = el.getAttribute(\"data-booking\"); return newMessage(c, b ? { bookingId: b, who: el.getAttribute(\"data-name\") } : null); }); }\n    else if (act === \"sendmessage\" || act === \"testmessage\") { sendMessage(el, act === \"testmessage\"); }\n    else if (act === \"dates\") { openPanel_(el, \"dates\", function (c) { return { clubId: c.clubId, from: \"\", date: \"\" }; }); }\n    else if (act === \"movedate\" || act === \"canceldate\") { changeDate(el, act === \"canceldate\"); }\n    else if (act === \"editclub\") { openPanel_(el, \"editclub\", function (c) { var f = formFrom(c, true); f.clubId = c.clubId; f.name = c.name; return f; }); }\n    else if (act === \"saveedit\") { saveEdit(el); }\n    else if (act === \"movechild\") { moveChild(el); }\n    else if (act === \"addhost\" || act === \"edithost\") { openPanel_(el, \"host\", function () {\n      return JSON.parse(JSON.stringify(hostById(el.getAttribute(\"data-id\")) || { id: \"\", school: \"\", town: \"\", start: \"\", stage: state.clubs.stages[0], nextOn: \"\", contactName: \"\", contactPhone: \"\", contactEmail: \"\", coach: \"\", notes: \"\" })); }); }\n    else if (act === \"savehost\") { saveHost(el); }\n    else if (act === \"hosttoclub\") { openPanel_(el, \"edit\", function () { return formFromHost(hostById(el.getAttribute(\"data-id\"))); }); }\n    else if (act === \"goschools\") { state.schoolId = el.getAttribute(\"data-club\"); say(null); go(\"school\", true); window.scrollTo(0, 0); }\n    else if (act === \"askschool\") {\n      var q = nextById(el.getAttribute(\"data-club\")), ask = askEmail(q);\n      if (!window.confirm(\"Send this to \" + q.contactEmail + \" now?\")) return;\n      el.disabled = true; el.textContent = \"Sending…\";\n      call(\"api_askSchool\", q.clubId, ask.subject, ask.body).then(function () { say(\"ok\", \"Sent to \" + q.name + \".\"); return again_(); }).catch(function (e) { say(\"err\", errText(e)); render(); }).then(function () { window.scrollTo(0, 0); });\n    }\n    else if (act === \"copyemail\") { var mail = askEmail(nextById(el.getAttribute(\"data-club\")), true); copyText(mail.subject + \"\\n\\n\" + mail.body, \"Email\"); }\n    else if (act === \"nextanswer\") { setNext(el, el.getAttribute(\"data-club\"), el.getAttribute(\"data-answer\"), \"\"); }\n    else if (act === \"nextgoto\") { setNext(el, el.getAttribute(\"data-club\"), \"Can't host\", document.getElementById(\"goto-\" + el.getAttribute(\"data-club\")).value); }\n    else if (act === \"nextnew\") { openPanel_(el, \"edit\", blankForm); }\n    else if (act === \"backtoclubs\") { say(null); done_(); }\n    else if (act === \"addsession\") { state.form.sessions.push({ time: \"\", ages: \"\", yearGroups: [], places: \"15\" }); render(); }\n    else if (act === \"rmsession\") { state.form.sessions.splice(Number(el.getAttribute(\"data-i\")), 1); render(); }\n    else if (act === \"filldates\") { fillDates(); }\n    else if (act === \"checkform\") { say(null); state.formStep = \"check\"; render(); window.scrollTo(0, 0); }\n    else if (act === \"editform\") { say(null); state.formStep = \"edit\"; render(); }\n    else if (act === \"saveclub\") { saveClub(el); }\n    else if (act === \"setopen\") { setOpen(el); }\n  });\n\n  function nextById(id) { return state.tab === \"school\" ? state.school.next : state.overview.nextBlocks.filter(function (n) { return n.clubId === id; })[0]; }\n  function again_() { state.overview = null; return go(state.tab, true); }\n  /** Opens a form from wherever you are, and remembers where that was. */\n  function openPanel_(el, step, make) {\n    el.disabled = true;\n    load(\"clubs\", true).then(function () {\n      if (state.tab !== \"clubs\") state.back = state.tab;\n      state.form = make(clubById(el.getAttribute(\"data-club\"))); state.formStep = step; say(null); return go(\"clubs\");\n    }).then(function () { window.scrollTo(0, 0); }).catch(function (e) { say(\"err\", errText(e)); render(); });\n  }\n  /** Back to where you were, with fresh figures. */\n  function done_() {\n    state.form = null; state.formStep = \"list\"; state.overview = state.school = state.register = state.bookings = null;\n    return go(state.back === \"school\" && state.schoolId ? \"school\" : state.back || \"overview\", true).then(function () { window.scrollTo(0, 0); });\n  }\n  function setNext(el, club, answer, goTo) {\n    var n = nextById(club);\n    if (el.getAttribute(\"data-act\") === \"nextgoto\" && !goTo) { say(\"err\", \"Choose a block first.\"); render(); window.scrollTo(0, 0); return; }\n    if (answer === \"Not running\" && !window.confirm(\"No next block for \" + n.name + \"? You won't be reminded again, and parents won't be asked about one.\")) return;\n    el.disabled = true;\n    call(\"api_setNextBlock\", club, answer, goTo).then(function () { say(\"ok\", \"Saved.\"); return again_(); })\n      .then(function () { window.scrollTo(0, 0); }).catch(function (e) { say(\"err\", errText(e)); render(); window.scrollTo(0, 0); });\n  }\n  function clubById(id) { return state.clubs.clubs.filter(function (c) { return c.clubId === id; })[0]; }\n  function saveDetails(btn) {\n    btn.disabled = true; btn.textContent = \"Saving…\";\n    call(\"api_saveDetails\", state.form.clubId, state.form.details).then(function () {\n      say(\"ok\", \"Saved.\"); return done_();\n    }).catch(function (e) { say(\"err\", errText(e)); render(); window.scrollTo(0, 0); });\n  }\n  function setEmails(el) {\n    var what = el.getAttribute(\"data-what\"), on = el.getAttribute(\"data-on\") === \"1\";\n    var ask = { reminders: \"Turn on reminders? Parents will start getting them automatically.\", feedback: \"Turn on feedback? Coaches and parents will start getting the emails automatically.\" }[what];\n    if (on && ask && !window.confirm(ask)) return;\n    el.disabled = true;\n    call(\"api_setEmails\", what, on).then(function () {\n      say(\"ok\", what === \"reminders\" ? \"Reminders are \" + (on ? \"on.\" : \"off.\") : what === \"feedback\" ? \"Feedback is \" + (on ? \"on.\" : \"off.\") : \"Parents will be asked after \" + (on ? \"the first and last session only.\" : \"every session.\"));\n      return load(\"feedback\", true);\n    }).then(render).then(function () { window.scrollTo(0, 0); }).catch(function (e) { say(\"err\", errText(e)); render(); });\n  }\n  function setDealt(el) {\n    var on = el.getAttribute(\"data-on\") === \"1\";\n    el.disabled = true;\n    call(\"api_setDealt\", el.getAttribute(\"data-kind\"), el.getAttribute(\"data-key\"), on).then(function () {\n      say(\"ok\", on ? \"Marked as dealt with.\" : \"Moved back to the top.\"); state.overview = null; return load(\"feedback\", true);\n    }).then(render).catch(function (e) { say(\"err\", errText(e)); render(); });\n  }\n  function fillDates() {\n    var f = state.form, n = Math.max(1, Math.min(12, Number(f.weeks) || 0));\n    var m = /^(\\d{4})-(\\d{2})-(\\d{2})$/.exec(f.first || \"\");\n    if (!m) { say(\"err\", \"Please choose the first session date first.\"); render(); return; }\n    var out = [], d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));\n    for (var i = 0; i < n; i++) { out.push(d.toISOString().slice(0, 10)); d = new Date(d.getTime() + 7 * 864e5); }\n    f.dates = out.join(\", \");\n    var names = [\"Sunday\",\"Monday\",\"Tuesday\",\"Wednesday\",\"Thursday\",\"Friday\",\"Saturday\"];\n    f.day = names[new Date(out[0] + \"T12:00:00Z\").getUTCDay()];\n    say(null); render();\n  }\n  function saveClub(btn) {\n    btn.disabled = true; btn.textContent = \"Adding…\";\n    call(\"api_newClub\", payload()).then(function (r) {\n      state.clubs = null; state.overview = null; state.register = null;\n      state.form._doneHtml = '<p>Club ID: <b>' + esc(r.clubId) + \"</b></p><p><b>Next:</b></p><ol><li>Press <b>Open all sessions</b> on its page when you want parents to book.</li><li>Send the school this link:</li></ol>\" +\n        '<div class=\"linkbox\">' + esc(bookingLink(r.clubId)) + '</div><p class=\"muted\">To change its \"Coming soon\" card on the website, tell Claude \"add the website page for ' + esc(state.form.clubName) + '\" and give the club ID above.</p>';\n      state.formStep = \"done\"; say(null); return load(\"clubs\", true);\n    }).then(render).catch(function (e) {\n      say(\"err\", errText(e)); state.formStep = \"edit\"; render(); window.scrollTo(0, 0);\n    });\n  }\n  function setOpen(el) {\n    var open = el.getAttribute(\"data-open\") === \"1\", club = el.getAttribute(\"data-club\"), session = el.getAttribute(\"data-session\");\n    var c = state.school.club;\n    var what = (session ? \"Session \" + session.replace(/^S/, \"\") + \" at \" : \"all sessions at \") + (c ? c.name : club);\n    var q = open ? \"Open booking for \" + what + \"? Parents will be able to book and pay.\" : \"Close booking for \" + what + \"? Parents won't be able to book it. Existing bookings are not affected.\";\n    if (!window.confirm(q)) return;\n    el.disabled = true;\n    call(\"api_setOpen\", club, session, open).then(function () {\n      say(\"ok\", (open ? \"Opened: \" : \"Closed: \") + what); return again_();\n    }).catch(function (e) { say(\"err\", errText(e)); render(); });\n  }\n\n  document.addEventListener(\"visibilitychange\", function () {\n    if (!document.hidden && state.tab === \"overview\" && Date.now() - (state.loadedAt.overview || 0) > 60000) go(\"overview\", true);\n  });\n  go(\"overview\", true);\n})();\n</script>\n</body>\n</html>\n";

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

// Screens that only read remember each tab, so they stay quick with lots of schools.
var READ_ = null;
function reading_(fn) { READ_ = {}; try { return fn(); } finally { READ_ = null; } }
function rows_(name) { return READ_ ? READ_[name] || (READ_[name] = readRows_(name)) : readRows_(name); }
function readRows_(tabName) {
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

function api_overview() { return reading_(function () { var d = overviewRead_(); d.league = league_(d); return d; }); }
function overviewRead_() {
  var me = requireAdmin_();
  var now = new Date();
  var bookings = rows_(TAB.bookings), children = rows_(TAB.children);
  var byId = {};
  bookings.forEach(function (b) { byId[b["Booking ID"]] = b; });

  var booked = {}, held = {}, money = {}, real = {};
  children.forEach(function (c) {
    var b = byId[c["Booking ID"]];
    if (!b) return;
    var status = b["Status"], key = c["Club ID"] + "|" + c["Session ID"];
    if (status === "PAID" || status === "PART REFUNDED") {
      booked[key] = (booked[key] || 0) + 1;
      if (b["Mode"] === "live") { money[key] = (money[key] || 0) + num_(c["Price (£)"]); real[key] = (real[key] || 0) + 1; }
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

  var details = details_();
  var clubs = groupClubs_().map(function (c) {
    var d = details[c.clubId] || { charge: 0, coachCost: 0 }, costs = (d.charge + d.coachCost) * c.dates.length;
    var t = perClub[c.clubId] || { taken: 0, refunded: 0 };
    return {
      clubId: c.clubId, name: c.name, venue: c.venue, day: c.day, dates: c.dates,
      taken: pounds_(t.taken), refunded: pounds_(t.refunded), net: pounds_(t.taken - t.refunded),
      costs: pounds_(costs), left: pounds_(t.taken - t.refunded - costs),
      sessions: c.sessions.map(function (s) {
        var key = s.clubId + "|" + s.sessionId;
        var b = booked[key] || 0, h = held[key] || 0;
        return { sessionId: s.sessionId, name: s.sessionName, time: s.time, ages: s.ages, places: s.places,
          booked: b, children: real[key] || 0, held: h, left: Math.max(0, s.places - b - h), open: s.open, money: pounds_(money[key] || 0) };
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
    lookAt: toLookAt_(), health: health_(), nextBlocks: nextBlocks_(), hostsDue: hostsDue_(), hosts: hosts_(), clubs: clubs, recent: recent };
}

// ---------------------------------------------------------------------------
// Bookings
// ---------------------------------------------------------------------------

function api_bookings() { return reading_(function () { return bookingsRead_(""); }); }
function bookingsRead_(onlyClub) {
  requireAdmin_();
  var kidsBy = {};
  rows_(TAB.children).forEach(function (c) {
    var id = c["Booking ID"];
    (kidsBy[id] = kidsBy[id] || []).push({
      // First name and initial: how the coach's report lists anyone who didn't come.
      label: str_(c["First name"]) + (str_(c["Surname"]) ? " " + str_(c["Surname"]).charAt(0).toUpperCase() : ""), child: str_(c["Child"]), name: (str_(c["First name"]) + " " + str_(c["Surname"])).trim(), dob: str_(c["Date of birth"]),
      school: str_(c["School"]), year: str_(c["Year group"]), needs: str_(c["Medical / additional needs"]),
      tall: str_(c["Tall for age?"]), photos: str_(c["Photo permission"]), price: num_(c["Price (£)"]),
      sessionId: str_(c["Session ID"]), status: str_(c["Status"])
    });
  });
  var clubName = {}, sessionName = {}, taken = taken_(), sessions = {};
  clubRows_().forEach(function (s) { (sessions[s.clubId] = sessions[s.clubId] || []).push(s); clubName[s.clubId] = s.clubName; sessionName[s.clubId + "|" + s.sessionId] = s.sessionName + ", " + s.time; });

  var list = rows_(TAB.bookings).filter(function (b) { return b["Booking ID"] && (!onlyClub || str_(b["Club ID"]) === onlyClub); })
    .sort(function (a, z) { return new Date(z["Created"]) - new Date(a["Created"]); }).slice(0, onlyClub ? 5000 : 500)
    .map(function (b) {
      var club = str_(b["Club ID"]);
      var kids = (kidsBy[b["Booking ID"]] || []).map(function (k) {
        k.session = sessionName[club + "|" + k.sessionId] || k.sessionId;
        // The other sessions this child could move to, for paid bookings only.
        k.moves = b["Status"] !== "PAID" && b["Status"] !== "PART REFUNDED" ? [] : (sessions[club] || []).filter(function (s) { return s.sessionId !== k.sessionId; }).map(function (s) {
          return { sessionId: s.sessionId, label: s.sessionName + ", " + s.time, left: Math.max(0, s.places - (taken[club + "|" + s.sessionId] || 0)) }; });
        return k;
      });
      var pay = str_(b["Stripe payment"]);
      return {
        id: str_(b["Booking ID"]), created: stamp_(b["Created"]), status: str_(b["Status"]), mode: str_(b["Mode"]),
        clubId: club, club: clubName[club] || club, parent: str_(b["Parent name"]), email: str_(b["Parent email"]),
        mobile: str_(b["Parent mobile"]), emergency: str_(b["Emergency contact"]), emergencyPhone: str_(b["Emergency phone"]),
        total: num_(b["Total (£)"]), refunded: num_(b["Refunded (£)"]), paidAt: stamp_(b["Paid at"]),
        payment: /^pi_[A-Za-z0-9]+$/.test(pay) ? pay : "", kids: kids
      };
    });
  return { ok: true, bookings: list };
}

// ---------------------------------------------------------------------------
// League table: how each school is doing, and what would help it most
// ---------------------------------------------------------------------------

/**
 * One line per school, for its current block (or its last one, if none is running). Money is per week, so a
 * five-week block and a seven-week block can be compared fairly.
 */
function league_(home) {
  var today = isoToday_(), said = feedbackRead_(), details = details_(), by = {}, order = [], emails = {}, price = {}, groups = {};
  clubRows_().forEach(function (s) {
    if (price[s.clubId] == null) price[s.clubId] = s.price;
    s.yearGroups.split(",").forEach(function (g) { g = g.trim(); var l = groups[s.clubId] = groups[s.clubId] || []; if (g && l.indexOf(g) < 0) l.push(g); });
  });
  rows_(TAB.bookings).forEach(function (b) {
    if (b["Mode"] !== "live" || (b["Status"] !== "PAID" && b["Status"] !== "PART REFUNDED")) return;
    var id = str_(b["Club ID"]); (emails[id] = emails[id] || {})[str_(b["Parent email"]).toLowerCase()] = true;
  });
  home.clubs.forEach(function (c) { if (!c.dates.length) return; var k = c.name.toLowerCase(); if (!by[k]) { by[k] = []; order.push(k); } by[k].push(c); });
  return order.map(function (k) {
    var blocks = by[k].slice().sort(function (a, z) { return a.dates[0] < z.dates[0] ? -1 : 1; });
    var live = blocks.filter(function (c) { return c.dates[0] <= today || c.sessions.some(function (s) { return s.open; }) || c.sessions.some(function (s) { return s.children > 0; }); });
    if (!live.length) return null; // set up but never opened: nothing to judge yet
    var c = live.filter(function (x) { return x.dates[x.dates.length - 1] >= today; })[0] || live[live.length - 1], i = blocks.indexOf(c), weeks = c.dates.length;
    var r = { clubId: c.clubId, name: c.name, first: c.dates[0], last: c.dates[weeks - 1], weeks: weeks, children: 0, places: 0, full: true, groups: groups[c.clubId] || [], price: price[c.clubId] || 0,
      net: c.net, costs: c.costs, left: c.left, week: pounds_(c.left / weeks), blocks: blocks.length, contactEmail: (details[c.clubId] || {}).contactEmail || "", contactName: (details[c.clubId] || {}).contactName || "" };
    c.sessions.forEach(function (s) { r.children += s.children; r.places += s.places; if (s.left > 0) r.full = false; });
    var stars = [], loved = 0, weekly = 0, came = 0, due = 0;
    said.parents.forEach(function (p) {
      if (p.clubId !== c.clubId) return;
      var n = Number((/^(\d) star/.exec(p.answer) || [])[1]);
      if (n) stars.push(n); else if (p.answer !== "We missed the session") { weekly++; if (p.answer === "Loved it") loved++; }
    });
    said.reports.forEach(function (x) { if (x.clubId === c.clubId) { came += x.came; due += x.booked; } });
    r.stars = stars.length ? Math.round(stars.reduce(function (a, b) { return a + b; }, 0) / stars.length * 10) / 10 : 0; r.loved = loved; r.weekly = weekly;
    r.score = stars.length >= 3 ? r.stars / 5 : weekly >= 3 ? loved / weekly : -1; // too few answers to compare fairly
    r.came = due ? Math.round(came / due * 100) : -1;
    var before = i > 0 ? emails[blocks[i - 1].clubId] || {} : {}, was = Object.keys(before);
    r.stayed = was.filter(function (e) { return (emails[c.clubId] || {})[e]; }).length; r.before = was.length;
    return advise_(r, today);
  }).filter(Boolean);
}

/** A plain verdict and the one or two things that would help most, in order. */
function advise_(r, today) {
  var out = [], over = r.last < today, toGo = daysBetween_(today, r.first), share = r.places ? r.children / r.places : 0, spare = r.places - r.children;
  var short = r.costs > 0 && r.left < 0, need = short && r.price ? Math.ceil(-r.left / (r.price * r.weeks)) : 0, low = r.score >= 0 && r.score < 0.6;
  if (low) out.push({ do: "read", text: "Parents are lukewarm. Read what they said, and have a word with the coach." });
  if (r.full) out.push({ do: "grow", text: "It's full, so there may be demand for more. Ask the school and coach about more places or another session." });
  if (need && !over) out.push({ do: "fill", text: need + " more " + (need === 1 ? "child" : "children") + " would cover its costs." });
  else if (need) out.push({ do: "", text: "It was " + need + (need === 1 ? " child" : " children") + " short of covering its costs." });
  else if (share < 0.5 && !over && !r.full) out.push({ do: "fill", text: spare + " places are still free." });
  if (r.came >= 0 && r.came < 70) out.push({ do: "", text: "Only " + r.came + "% are turning up. Ask the coach why." });
  if (r.before >= 5 && r.stayed / r.before < 0.4) out.push({ do: "", text: "Only " + r.stayed + " of " + r.before + " families came back from the last block. A friendly message might bring some back." });
  if (!r.costs) out.push({ do: "costs", text: "Add the coach's pay and the school's charge to see whether it makes money." });
  r.state = r.full || (share >= 0.6 && !short && !low) ? "well" : toGo > 21 ? "early" : short || low || share < 0.4 ? "push" : "ok";
  if (r.state === "well" && !out.length) out.push({ do: "", text: "Keep doing what you're doing." });
  r.advice = out.slice(0, 3);
  return r;
}

/** An email to the school's contact (for example, asking them to share the booking link again). m.id stops a double tap sending it twice. */
function api_mailSchool(m) {
  var me = requireAdmin_();
  m = m || {};
  var id = String(m.id || "").slice(0, 40), subject = cell_(m.subject, 120).replace(/^'/, ""), text = String(m.message || "").replace(/\r/g, "").trim().slice(0, 3000), reply = setting_(REPLY_TO);
  if (!id || subject.length < 3 || text.length < 20) throw new Error("The email is empty.");
  if (!reply) throw new Error("The Freewheelerz email address is missing from the Settings tab.");
  return locked_(function () {
    var d = details_()[m.clubId];
    if (!d || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.contactEmail)) throw new Error("Add the school contact's email first, under Contact, notes on the school's page.");
    if (rows_(TAB.messages).some(function (r) { return str_(r["ID"]) === id; })) return { ok: true, already: true };
    newRow_(TAB.messages, MESSAGE_HEADERS, [id, new Date(), m.clubId, "The school", cell_(subject, 120), cell_(text, 3000), 1]);
    MailApp.sendEmail({ to: d.contactEmail, name: "Phil at Freewheelerz", replyTo: reply, subject: subject, htmlBody: text.split(/\n{2,}/).map(function (p) {
      return "<p>" + esc_(p).replace(/\n/g, "<br>").replace(/https:\/\/\S+/g, function (u) { return '<a href="' + u + '">' + u + "</a>"; }) + "</p>"; }).join("") });
    log_("admin: school emailed", m.clubId + ": " + subject + " by " + me);
    return { ok: true, to: d.contactEmail };
  });
}

// ---------------------------------------------------------------------------
// One school: who's coming, the money and the feedback, all on one page
// ---------------------------------------------------------------------------

function api_school(clubId) { return reading_(function () { return schoolRead_(String(clubId || "")); }); }
function schoolRead_(clubId) {
  requireAdmin_();
  var mine = function (x) { return x.clubId === clubId; };
  var club = clubsRead_().clubs.filter(mine)[0];
  if (!club) throw new Error("That school isn't in the list any more. Press Refresh.");
  var home = overviewRead_(), said = feedbackRead_(); // the same figures as the home screen and the Feedback tab
  return { ok: true, today: isoToday_(), club: club, figures: home.clubs.filter(mine)[0], next: home.nextBlocks.filter(mine)[0] || null, names: home.clubs.map(function (c) { return c.name; }),
    bookings: bookingsRead_(clubId).bookings, reports: said.reports.filter(mine), parents: said.parents.filter(mine), missing: said.missing.filter(mine) };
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

function api_clubs() { return reading_(clubsRead_); }
function clubsRead_() {
  requireAdmin_();
  var details = details_();
  return { ok: true, today: Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd"), yearGroups: YEAR_GROUPS, days: DAYS,
    spaces: SPACES, defaultCoachEmail: DEFAULT_COACH_EMAIL,
    stages: STAGES, hosts: hosts_(), ready: !!setting_(REPLY_TO),
    clubs: groupClubs_().map(function (c) {
      c.details = details[c.clubId] || null;
      c.families = { all: recipients_(c.clubId, "", "").length };
      c.sessions.forEach(function (s) { c.families[s.sessionId] = recipients_(c.clubId, s.sessionId, "").length; });
      return c;
    }) };
}

/** Places taken in every session: paid, or being paid for right now. */
function taken_() {
  var on = {}, n = {}, now = new Date();
  rows_(TAB.bookings).forEach(function (b) {
    if (b["Status"] === "PAID" || b["Status"] === "PART REFUNDED" || (b["Status"] === "HELD" && new Date(b["Hold expires"]) > now)) on[b["Booking ID"]] = true;
  });
  rows_(TAB.children).forEach(function (k) { if (on[k["Booking ID"]]) { var id = str_(k["Club ID"]) + "|" + str_(k["Session ID"]); n[id] = (n[id] || 0) + 1; } });
  return n;
}

// ---------------------------------------------------------------------------
// Running a club: message the parents, change a date, move a child, correct a school
// ---------------------------------------------------------------------------

function locked_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

/** One address per family, for real paid bookings: a whole club, one session, or one booking. */
function recipients_(clubId, sessionId, bookingId) {
  var inSession = {}, seen = {}, out = [];
  if (sessionId) rows_(TAB.children).forEach(function (k) { if (str_(k["Session ID"]) === sessionId) inSession[k["Booking ID"]] = true; });
  rows_(TAB.bookings).forEach(function (b) {
    if (b["Mode"] !== "live" || (b["Status"] !== "PAID" && b["Status"] !== "PART REFUNDED") || str_(b["Club ID"]) !== clubId) return;
    if ((sessionId && !inSession[b["Booking ID"]]) || (bookingId && str_(b["Booking ID"]) !== bookingId)) return;
    var email = str_(b["Parent email"]), key = email.toLowerCase();
    if (!email || seen[key]) return;
    seen[key] = true;
    out.push({ email: email, first: str_(b["Parent name"]).split(" ")[0] });
  });
  return out;
}

/**
 * Emails parents one by one (nobody sees anyone else's address), from Freewheelerz, with replies to the
 * Freewheelerz inbox. m.test sends it to that inbox only. m.id stops a double tap sending it twice.
 */
function api_message(m) {
  var me = requireAdmin_();
  m = m || {};
  var id = String(m.id || "").slice(0, 40), subject = cell_(m.subject, 120).replace(/^'/, ""), reply = setting_(REPLY_TO);
  var text = String(m.message || "").replace(/\r/g, "").replace(/[\u0000-\u0009\u000b-\u001f]/g, " ").trim().slice(0, 4000);
  if (!id) throw new Error("Please close this message and start again.");
  if (subject.length < 3) throw new Error("Please give it a subject.");
  if (text.length < 10) throw new Error("Please write the message.");
  if (!reply) throw new Error("The Freewheelerz email address is missing from the Settings tab.");
  return locked_(function () {
    var club = groupClubs_().filter(function (c) { return c.clubId === m.clubId; })[0];
    if (!club) throw new Error("Club not found");
    if (!m.test && rows_(TAB.messages).some(function (r) { return str_(r["ID"]) === id; })) return { ok: true, sent: 0, already: true };
    var to = m.test ? [{ email: reply, first: "Phil" }] : recipients_(club.clubId, String(m.sessionId || ""), String(m.bookingId || ""));
    if (!to.length) throw new Error("There's nobody to send it to yet.");
    if (!m.test && m.coach === true && club.coachEmail) to.push({ email: club.coachEmail, first: ((details_()[club.clubId] || {}).coachName || "").split(" ")[0] });
    // The school gets its own short note (not the parents' wording), so it hears about changes at the same time.
    var d = details_()[club.clubId], school = String(m.school || "").trim().slice(0, 1000);
    if (!m.test && school && d && d.contactEmail) to.push({ email: d.contactEmail, first: d.contactName.split(",")[0], text: school });
    var left = MailApp.getRemainingDailyQuota() - 10; // always leave some for booking confirmations
    if (to.length > left) throw new Error("Google will only let " + Math.max(0, left) + " more emails go out today, and this needs " + to.length + ". Please try again tomorrow, or ring them.");
    var html = function (t) { return t.split(/\n{2,}/).map(function (p) { return "<p>" + esc_(p).replace(/\n/g, "<br>") + "</p>"; }).join(""); };
    if (!m.test) newRow_(TAB.messages, MESSAGE_HEADERS, [id, new Date(), club.clubId, m.bookingId ? "Booking " + cell_(m.bookingId, 20) : m.sessionId ? cell_(m.sessionId, 10) : "Everyone", cell_(subject, 120), cell_(text, 4000), to.length]);
    var failed = [];
    to.forEach(function (t) {
      try {
        MailApp.sendEmail({ to: t.email, name: "Freewheelerz", replyTo: reply, subject: (m.test ? "TEST: " : "") + subject,
          htmlBody: "<p>Hi" + (t.first ? " " + esc_(t.first) : "") + ",</p>" + html(t.text || text) + "<p>Thanks,<br>Freewheelerz</p>" });
      } catch (e) { failed.push(t.email); }
    });
    log_("admin: message " + (m.test ? "tested" : "sent"), club.clubId + ": " + subject + " (" + (to.length - failed.length) + " emails) by " + me);
    return { ok: true, sent: to.length - failed.length, failed: failed };
  });
}
function esc_(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
/** Adds a row to one of this app's own tabs, making the tab the first time. */
function newRow_(name, headers, row) {
  var book = ss_(), sh = book.getSheetByName(name);
  if (!sh) { sh = book.insertSheet(name); sh.getRange(1, 1, 1, headers.length).setValues([headers]); }
  sh.getRange(sh.getLastRow() + 1, 1, 1, headers.length).setValues([row]);
}

/** Moves a session to another date (from, to), cancels one (from, "") or adds one ("", to). Parents aren't told by this. */
function api_changeDate(clubId, from, to) {
  var me = requireAdmin_(), today = isoToday_();
  from = String(from || ""); to = String(to || "");
  return locked_(function () {
    var club = groupClubs_().filter(function (c) { return c.clubId === clubId; })[0];
    if (!club) throw new Error("Club not found");
    var dates = club.dates.slice();
    if (!from && !to) throw new Error("Please choose a date.");
    if (from && dates.indexOf(from) < 0) throw new Error("That date isn't in this block any more. Press Refresh.");
    if (from && from < today) throw new Error("That session has already been.");
    if (to && !isoOk_(to)) throw new Error("Please choose the new date.");
    if (to && to < today) throw new Error("The new date is in the past.");
    if (to && dates.indexOf(to) >= 0) throw new Error("There's already a session on that date.");
    dates = dates.filter(function (d) { return d !== from; }).concat(to ? [to] : []).sort();
    if (!dates.length) throw new Error("That's the only session in this block, so it can't be cancelled here.");
    var col = CLUB_HEADERS.indexOf("Session dates (YYYY-MM-DD, comma separated)") + 1, sh = ss_().getSheetByName(TAB.clubs);
    club.sessions.forEach(function (s) { var cell = sh.getRange(s._row, col); cell.setNumberFormat("@"); cell.setValue(dates.join(", ")); });
    log_("admin: session date", clubId + ": " + (from || "extra session") + " -> " + (to || "cancelled") + " by " + me);
    return { ok: true, dates: dates };
  });
}

/** Moves one child to the other session on the same day. */
function api_moveChild(bookingId, child, sessionId) {
  var me = requireAdmin_();
  return locked_(function () {
    var b = rows_(TAB.bookings).filter(function (r) { return str_(r["Booking ID"]) === bookingId; })[0];
    if (!b || (b["Status"] !== "PAID" && b["Status"] !== "PART REFUNDED")) throw new Error("That booking isn't a paid one.");
    var k = rows_(TAB.children).filter(function (r) { return str_(r["Booking ID"]) === bookingId && str_(r["Child"]) === String(child); })[0];
    var s = k && clubRows_().filter(function (r) { return r.clubId === str_(k["Club ID"]) && r.sessionId === sessionId; })[0];
    if (!s) throw new Error("Child or session not found. Press Refresh.");
    if (str_(k["Session ID"]) === sessionId) return { ok: true, session: s.sessionName + ", " + s.time };
    if ((taken_()[s.clubId + "|" + sessionId] || 0) >= s.places) throw new Error(s.sessionName + " is full.");
    var sh = ss_().getSheetByName(TAB.children);
    sh.getRange(k._row, sh.getDataRange().getValues()[0].indexOf("Session ID") + 1).setValue(sessionId);
    log_("admin: child moved", bookingId + " child " + child + ": " + str_(k["Session ID"]) + " -> " + sessionId + " by " + me);
    return { ok: true, session: s.sessionName + ", " + s.time };
  });
}

/** Corrects a school's times, places, ages, prices or address. Dates and the club's name stay as they are. */
function api_editClub(clubId, f) {
  var me = requireAdmin_();
  f = f || {};
  return locked_(function () {
    var club = groupClubs_().filter(function (c) { return c.clubId === clubId; })[0];
    if (!club) throw new Error("Club not found");
    var venue = cell_(f.venue, 80), address = cell_(f.address, 160), list = checkSessions_(f.sessions), price = checkPrices_(f), taken = taken_();
    if (venue.length < 2 || address.length < 5) throw new Error("Please give the venue and its address.");
    if (list.length !== club.sessions.length) throw new Error("Sessions can't be added or removed here.");
    list.forEach(function (s, i) {
      var used = taken[clubId + "|" + club.sessions[i].sessionId] || 0;
      if (s.places < used) throw new Error(club.sessions[i].sessionName + " already has " + used + " children, so it can't have fewer places than that.");
    });
    var sh = ss_().getSheetByName(TAB.clubs), at = function (h) { return CLUB_HEADERS.indexOf(h) + 1; };
    club.sessions.forEach(function (old, i) {
      var s = list[i];
      sh.getRange(old._row, at("Time"), 1, 3).setNumberFormat("@");
      sh.getRange(old._row, at("Venue"), 1, 2).setValues([[venue, address]]);
      sh.getRange(old._row, at("Time"), 1, 6).setValues([[s.time, s.ages, s.yearGroups.join(", "), s.places, price.price, price.sibling]]);
    });
    log_("admin: school changed", clubId + " by " + me);
    return { ok: true };
  });
}

// ---------------------------------------------------------------------------
// Possible hosts: schools to approach, and where each one is up to
// ---------------------------------------------------------------------------

function hosts_() {
  return rows_(TAB.hosts).filter(function (r) { return r["ID"]; }).map(function (r) {
    return { id: str_(r["ID"]), school: str_(r["School"]), town: str_(r["Town or postcode"]), contactName: str_(r["Contact name"]), contactEmail: str_(r["Contact email"]),
      contactPhone: str_(r["Contact phone"]), coach: str_(r["Coach nearby"]), stage: str_(r["Stage"]), nextOn: str_(r["Next step on"]), notes: str_(r["Notes"]), start: str_(r["Hoped-for start"]), _row: r._row };
  });
}
function hostsDue_() {
  var today = isoToday_();
  return hosts_().filter(function (h) { return h.nextOn && h.nextOn <= today && h.stage !== "Said no" && h.stage !== "Set up"; }).map(function (h) { return { id: h.id, school: h.school, stage: h.stage, nextOn: h.nextOn }; });
}
function api_saveHost(h) {
  var me = requireAdmin_();
  h = h || {};
  var school = cell_(h.school, 80), email = String(h.contactEmail || "").trim(), stage = String(h.stage || STAGES[0]), nextOn = String(h.nextOn || "").trim();
  if (school.length < 2) throw new Error("Please give the school's name.");
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("That email doesn't look right.");
  if (STAGES.indexOf(stage) < 0) throw new Error("Please choose where it's up to.");
  if (nextOn && !isoOk_(nextOn)) throw new Error("That date doesn't look right.");
  return locked_(function () {
    var all = hosts_(), old = h.id ? all.filter(function (x) { return x.id === h.id; })[0] : null;
    if (h.id && !old) throw new Error("That school isn't on the list any more. Press Refresh.");
    if (!old && all.some(function (x) { return x.school.toLowerCase() === school.replace(/^'/, "").toLowerCase(); })) throw new Error(school + " is already on the list.");
    var id = old ? old.id : "H" + (1 + all.reduce(function (n, x) { return Math.max(n, Number(x.id.slice(1)) || 0); }, 0));
    var row = [id, school, cell_(h.town, 60), cell_(h.contactName, 80), cell_(email, 120), cell_(h.contactPhone, 30), cell_(h.coach, 60), stage, nextOn, cell_(h.notes, 1000), new Date(), cell_(h.start, 60)];
    if (!old) newRow_(TAB.hosts, HOST_HEADERS, HOST_HEADERS.map(function () { return ""; }).fill(id, 0, 1));
    var sh = ss_().getSheetByName(TAB.hosts), at = old ? old._row : sh.getLastRow();
    sh.getRange(at, 1, 1, 10).setNumberFormat("@"); sh.getRange(at, 12).setNumberFormat("@"); // so the Sheet can't change phone numbers or dates
    sh.getRange(at, 1, 1, row.length).setValues([row]);
    log_("admin: possible host " + (old ? "changed" : "added"), id + " by " + me);
    return { ok: true, id: id };
  });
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
      charge: num_(r["School charge per week (£)"]), arrival: str_(r["Arrival and collection"]), notes: str_(r["Notes"]),
      next: str_(r["Next block"]), nextOn: str_(r["Next block changed"]), goTo: str_(r["Families continue at"]), coachCost: num_(r["Coach cost per week (£)"]), said: str_(r["School's message"]), _row: r._row };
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
  var coachCost = String(d.coachCost == null ? "" : d.coachCost).trim() === "" ? 0 : Number(d.coachCost);
  if (!(coachCost >= 0 && coachCost <= 1000)) throw new Error("The coach's pay and travel must be between £0 and £1,000 a week.");
  return { coachCost: coachCost, contactName: cell_(d.contactName, 80), contactEmail: cell_(email, 120), contactPhone: cell_(d.contactPhone, 30),
    coachName: cell_(d.coachName, 60), space: space, charge: charge, arrival: cell_(d.arrival, 500), notes: cell_(d.notes, 1000) };
}

/** Writes a school's row. The next-block answer is kept unless a new one is given. */
function writeDetails_(clubId, d, next) {
  var book = ss_(), sh = book.getSheetByName(TAB.details);
  if (!sh) {
    sh = book.insertSheet(TAB.details);
    sh.getRange(1, 1, 1, DETAIL_HEADERS.length).setValues([DETAIL_HEADERS]);
  }
  var old = details_()[clubId];
  var row = old ? old._row : sh.getLastRow() + 1;
  // Plain text, so the Sheet can't drop the 0 from a phone number. The charge stays a number.
  sh.getRange(row, 1, 1, 6).setNumberFormat("@");
  sh.getRange(row, 11, 1, 3).setNumberFormat("@");
  next = next || old || { next: "", nextOn: "", goTo: "", said: "" };
  sh.getRange(row, 1, 1, DETAIL_HEADERS.length).setValues([[clubId, d.contactName, d.contactEmail, d.contactPhone,
    d.coachName, d.space, d.charge, d.arrival, d.notes, new Date(),
    next.next, next.nextOn, next.goTo, d.coachCost, cell_(next.said, 1000)]]);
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
// The next block: ask the school in good time, then set it up, or find the families a new host
// ---------------------------------------------------------------------------

function isoToday_() { return Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd"); }
function addDays_(iso, n) { return new Date(new Date(iso + "T12:00:00Z").getTime() + n * 864e5).toISOString().slice(0, 10); }

/** What's left to do about each school's next block. Nothing is listed once the next block is open. */
function nextBlocks_() {
  var today = isoToday_(), details = details_(), paid = {}, kids = {};
  rows_(TAB.bookings).forEach(function (b) { if (b["Mode"] === "live" && (b["Status"] === "PAID" || b["Status"] === "PART REFUNDED")) paid[b["Booking ID"]] = true; });
  rows_(TAB.children).forEach(function (k) { if (paid[k["Booking ID"]]) kids[str_(k["Club ID"])] = (kids[str_(k["Club ID"])] || 0) + 1; });
  var clubs = groupClubs_().filter(function (c) { return c.dates.length; }).map(function (c) {
    var dates = c.dates.slice().sort();
    return { c: c, first: dates[0], last: dates[dates.length - 1], open: c.sessions.some(function (s) { return s.open; }) };
  });
  return clubs.map(function (x) {
    var d = details[x.c.clubId] || { next: "", nextOn: "", goTo: "" }, after = clubs.filter(function (y) { return y.c.clubId !== x.c.clubId && y.first > x.last; });
    var later = after.filter(function (y) { return d.goTo ? y.c.clubId === d.goTo : y.c.name.toLowerCase() === x.c.name.toLowerCase(); })
      .sort(function (a, z) { return a.first < z.first ? -1 : 1; })[0];
    var from = addDays_(x.last, -ASK_DAYS);
    if (from < x.first) from = x.first;
    if (d.next === "Not running" || today > addDays_(x.last, 28) || (later && (later.open || later.first <= today))) return null;
    if (!later && !d.next && today < from) return null;
    return { clubId: x.c.clubId, name: x.c.name, venue: x.c.venue, day: x.c.day, last: x.last, children: kids[x.c.clubId] || 0, times: x.c.sessions.map(function (s) { return s.time; }),
      step: later ? "open" : d.next === "Yes" ? "setup" : d.next === "Can't host" ? "find" : d.next === "Asked" || d.next === "Emailed" ? "waiting" : "ask",
      said: d.said || "", emailed: d.next === "Emailed", canEmail: !!(setting_(FEEDBACK_KEY) && setting_(FEEDBACK_URL) && setting_(REPLY_TO)), on: d.nextOn, days: d.nextOn ? daysBetween_(d.nextOn, today) : 0, over: today > x.last,
      contactName: d.contactName || "", contactEmail: d.contactEmail || "", contactPhone: d.contactPhone || "",
      replyBy: [addDays_(today, 7), addDays_(x.last, -14)].sort()[1],
      later: later ? { clubId: later.c.clubId, name: later.c.name, first: later.first } : null,
      options: after.map(function (y) { return { clubId: y.c.clubId, name: y.c.name, venue: y.c.venue, first: y.first }; }) };
  }).filter(Boolean);
}

/**
 * Sends the school the next-block question, with a button to answer it. Their answer updates this app by itself.
 * The wording is the page's own (Phil sees it before he sends it), so what he reads is what goes.
 */
function api_askSchool(clubId, subject, message) {
  var me = requireAdmin_(), key = setting_(FEEDBACK_KEY), url = setting_(FEEDBACK_URL), reply = setting_(REPLY_TO);
  var text = String(message || "").replace(/\r/g, "").trim().slice(0, 3000), title = cell_(subject, 120);
  if (!key || !url || !reply) throw new Error("The automatic emails haven't been set up yet. Use Copy the email instead.");
  if (text.length < 20 || title.length < 3) throw new Error("The email is empty.");
  var d = details_()[clubId];
  if (!d || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.contactEmail)) throw new Error("Add the school contact's email first, under Contact, notes on the school's page.");
  if (d.next === "Emailed" && d.nextOn === isoToday_()) return { ok: true, already: true };
  var link = url + "?h=" + encodeURIComponent(clubId) + "&k=" + feedbackToken_("school|" + clubId, key), parts = text.split("[button]");
  var html = function (t) { return t.trim().split(/\n{2,}/).filter(Boolean).map(function (p) { return "<p>" + esc_(p).replace(/\n/g, "<br>") + "</p>"; }).join(""); };
  MailApp.sendEmail({ to: d.contactEmail, name: "Phil at Freewheelerz", replyTo: reply, subject: title, htmlBody: html(parts[0]) +
    '<p><a href="' + esc_(link) + '" style="display:inline-block;background:#1d6fb8;color:#fff;text-decoration:none;padding:12px 18px;border-radius:8px;font-weight:bold">Answer in one tap</a></p>' + html(parts.slice(1).join(" ")) });
  log_("admin: school asked", clubId + " " + d.contactEmail + " by " + me);
  return api_setNextBlock(clubId, "Emailed", "");
}

/** Records what the school said. goTo is the block its families are offered instead, when it can't host. */
function api_setNextBlock(clubId, answer, goTo) {
  var me = requireAdmin_();
  answer = String(answer || ""); goTo = String(goTo || "");
  if (NEXT_STATES.indexOf(answer) < 0) throw new Error("Please choose one of the answers.");
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var clubs = groupClubs_(), club = clubs.filter(function (c) { return c.clubId === clubId; })[0];
    if (!club) throw new Error("Club not found");
    if (goTo) {
      var to = clubs.filter(function (c) { return c.clubId === goTo; })[0];
      if (answer !== "Can't host" || !to || goTo === clubId || to.dates.slice().sort()[0] <= club.dates.slice().sort().pop()) throw new Error("Please choose a block that starts after this one ends.");
    }
    var d = details_()[clubId];
    writeDetails_(clubId, d ? { coachCost: d.coachCost, contactName: cell_(d.contactName, 80), contactEmail: cell_(d.contactEmail, 120), contactPhone: cell_(d.contactPhone, 30), coachName: cell_(d.coachName, 60),
      space: d.space, charge: d.charge, arrival: cell_(d.arrival, 500), notes: cell_(d.notes, 1000) } : checkDetails_({}), { next: answer, nextOn: isoToday_(), goTo: goTo, said: d ? d.said : "" });
    log_("admin: next block", clubId + ": " + (answer || "not asked") + (goTo ? ", families to " + goTo : "") + " by " + me);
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

function api_feedback() { return reading_(feedbackRead_); }
function feedbackRead_() {
  requireAdmin_();
  var key = setting_(FEEDBACK_KEY), url = setting_(FEEDBACK_URL), today = Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd");
  var reports = rows_(TAB.reports).filter(function (r) { return r["Club ID"]; }).map(function (r) {
    return { clubId: str_(r["Club ID"]), club: str_(r["Club"]), date: str_(r["Date"]), coach: str_(r["Coach"]), came: num_(r["Came"]),
      booked: num_(r["Booked"]), absent: str_(r["Absent"]), went: str_(r["How it went"]), support: str_(r["Support or session change"]),
      accident: yes_(r["Accident or concern"]), accidentNotes: str_(r["Accident details"]), next: str_(r["For next week"]), sent: stamp_(r["Sent"]),
      key: str_(r["Club ID"]) + "|" + str_(r["Date"]), look: reportNeedsLook_(r), dealt: yes_(r["Dealt with"]) };
  }).sort(function (a, z) { return a.date < z.date ? 1 : a.date > z.date ? -1 : 0; });
  var parents = rows_(TAB.parents).filter(function (r) { return r["Booking ID"]; }).map(function (r) {
    return { clubId: str_(r["Club ID"]), club: str_(r["Club"]), parent: str_(r["Parent"]), ref: str_(r["Booking ID"]), which: str_(r["When"]), date: str_(r["Session date"]), answer: str_(r["Answer"]),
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

/**
 * The hourly health check's last result, for the top of the app. If the check itself has stopped, that is
 * the first thing shown, so silence never looks like good news.
 */
function health_() {
  var r = rows_(TAB.checks).filter(function (x) { return x["Check"] === "Health check"; })[0], at = r && new Date(r["Last run"]);
  if (!r || isNaN(at)) return { state: "none", at: "", problems: [] };
  if (new Date() - at > 3 * 36e5) return { state: "stopped", at: stamp_(at), problems: [] };
  var found = [];
  try { found = JSON.parse(String(r["Details"] || "[]")); } catch (e) { return { state: "stopped", at: stamp_(at), problems: [] }; }
  return { state: found.length ? "problems" : "ok", at: stamp_(at), problems: found.map(function (p) { return { urgent: p.urgent === true, text: str_(p.text), fix: str_(p.fix) }; }) };
}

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

function checkSessions_(list) {
  var sessionsIn = Array.isArray(list) ? list : [];
  if (!sessionsIn.length || sessionsIn.length > 4) throw new Error("Please add between 1 and 4 sessions.");
  return sessionsIn.map(function (s, i) {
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
}
function checkPrices_(f) {
  var price = Number(f.price), sibling = Number(f.siblingPrice);
  if (!(price >= 0 && price <= 50)) throw new Error("The price per session must be between £0 and £50.");
  if (!(sibling >= 0 && sibling <= price)) throw new Error("The brother/sister price can't be more than the normal price.");
  return { price: price, sibling: sibling };
}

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

  var sessions = checkSessions_(f.sessions), prices = checkPrices_(f), price = prices.price, sibling = prices.sibling;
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
    var host = f && f.hostId ? hosts_().filter(function (x) { return x.id === f.hostId; })[0] : null;
    if (host) ss_().getSheetByName(TAB.hosts).getRange(host._row, HOST_HEADERS.indexOf("Stage") + 1).setValue("Set up"); // it's a club now, so it leaves the list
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
