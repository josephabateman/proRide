/**
 * Freewheelerz reminders and feedback app (server side).
 *
 * It sends, by itself:
 *   - a reminder to parents two days before each session,
 *   - after each session, a link to the coach's report (who came, how it went, any accident),
 *   - after each session, a link to one quick question for parents (a fuller form after the last one),
 *   - to parents who say yes to the next block: one email if they haven't booked two days later,
 *   - to Phil: a prompt to ask the school about its next block, three weeks before the last session.
 *
 * It is a SEPARATE Apps Script project from the booking system and the admin app, so nothing here
 * can affect bookings or payments. It only reads the Clubs, Bookings and Children tabs, and only
 * writes to its own tabs.
 *
 * Deploy as a web app:   Execute as: Me      Who has access: Anyone
 * "Anyone" is needed because coaches and parents don't have Google accounts here. Every link carries
 * a code that can't be guessed, and each link opens one club day or one booking only.
 *
 * First-time set-up: run setup() once from the editor. All emails stay OFF until they're turned on in
 * the admin app (Feedback tab). Nothing here goes to the Pro Ride admin inbox: alerts go to the
 * Freewheelerz address in Settings.
 *
 * IMPORTANT: any function whose name doesn't end in "_" can be called by someone with the page open,
 * so each of those checks who is asking before it does anything.
 */

var SHEET_ID = "1XjNM_hzAm9aJA5EVox-aH2Sohfow6nhSncJImuUabc0";
var TZ = "Europe/London";
var TAB = { clubs: "Clubs", bookings: "Bookings", children: "Children", settings: "Settings", log: "Log",
  details: "School details", reports: "Coach reports", parents: "Parent feedback", sent: "Feedback emails" };
var REPORT_HEADERS = ["Sent", "Club ID", "Club", "Date", "Coach", "Came", "Booked", "Absent", "How it went",
  "Support or session change", "Accident or concern", "Accident details", "For next week", "Dealt with"];
var PARENT_HEADERS = ["Sent", "Club ID", "Club", "Booking ID", "Parent", "Session date", "When", "Answer", "Book again", "Comment",
  "Please get in touch", "OK to quote", "Dealt with"];
var SENT_HEADERS = ["Email", "Sent"];
var S_ON = "Feedback emails on (yes/no)";
var S_URL = "Feedback app address";
var S_KEY = "Feedback link key (keep private)";
var S_REMIND = "Reminder emails on (yes/no)";
var S_OFTEN = "Ask parents for feedback (every session / first and last)";
var S_REPLY = "Parents' email (replies go here)";

var REPORT_DAYS = 7;      // the coach's link works on the day and for a week after
var PARENT_DAYS = 21;     // a parent's link works for three weeks after that session
var ASK_DAYS = 21;        // Phil is prompted to ask the school about the next block this long before the last session
var CHASE_DAYS = 7;       // and prompted again if the school hasn't replied a week after he asked
var FOLLOW_DAYS = 2;      // a parent who said "Yes please" but hasn't booked gets one email after this
var REMIND_DAYS = 2;      // the reminder goes two days before (the day before if that was missed)
var FIRST_HOUR = 9, LAST_HOUR = 20; // emails only go between 9am and 9pm
var KEEP_QUOTA = 30;      // leave this many of the day's emails for booking confirmations

var WENT = ["Good", "OK", "Poor"];
var BETTER = "It would be better if…"; // the admin app looks for this wording too
var ANSWERS = ["Loved it", "It was OK", BETTER, "We missed the session"];
var STARS = ["5 stars", "4 stars", "3 stars", "2 stars", "1 star"];
var TELL_ME = "Yes please, tell me when booking opens"; // offered when the next block isn't open yet
var REBOOK = ["Yes please", "Maybe, I'll decide later", "Not this time"];

var PAGE_HTML = "<!DOCTYPE html>\n<html lang=\"en-GB\">\n<head>\n<base target=\"_top\">\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>Freewheelerz</title>\n<style>\n  * { box-sizing:border-box; }\n  body { margin:0; background:#f4f7fa; }\n  .fb { max-width:560px; margin:0 auto; padding:16px 16px 48px; font:17px/1.5 system-ui, -apple-system, \"Segoe UI\", Roboto, sans-serif; color:#1c2733; }\n  .fb h1 { font-size:1.4rem; margin:8px 0 2px; } .fb p { margin:6px 0; }\n  .fb .muted { color:#5d6b7a; font-size:.95rem; }\n  .fb fieldset { border:1px solid #dde3ea; border-radius:12px; background:#fff; padding:12px 14px 14px; margin:14px 0 0; min-width:0; }\n  .fb legend { float:left; width:100%; font-weight:700; padding:0 0 2px; } .fb legend + * { clear:both; }\n  .fb label.pick { display:flex; gap:12px; align-items:center; min-height:46px; padding:6px 10px; border:1px solid #dde3ea; border-radius:10px; margin-top:8px; }\n  .fb label.pick input { width:22px; height:22px; margin:0; flex:none; }\n  .fb label.text { display:block; font-weight:600; margin:10px 0 4px; }\n  .fb input[type=text], .fb textarea { width:100%; font:inherit; padding:10px; border:1px solid #8d9aa8; border-radius:10px; background:#fff; color:inherit; }\n  .fb textarea { min-height:84px; }\n  .fb button { width:100%; margin-top:18px; font:inherit; font-weight:700; color:#fff; background:#1d6fb8; border:0; border-radius:12px; padding:14px; cursor:pointer; }\n  .fb a.go { display:block; margin-top:12px; text-align:center; text-decoration:none; font-weight:700; color:#fff; background:#1d6fb8; border-radius:12px; padding:14px; }\n  .fb button:disabled { opacity:.5; }\n  .fb .err { background:#fbe3e0; color:#7d1f15; border-radius:10px; padding:10px 12px; margin-top:14px; }\n  .fb .ok { background:#dff3e8; color:#14532d; border-radius:12px; padding:18px; }\n</style>\n</head>\n<body>\n<main class=\"fb\" id=\"fb\"></main>\n<script>\n(function () {\n  \"use strict\";\n  var D = __DATA__;\n  var root = document.getElementById(\"fb\");\n  function esc(s) { return String(s == null ? \"\" : s).replace(/&/g, \"&amp;\").replace(/</g, \"&lt;\").replace(/>/g, \"&gt;\").replace(/\"/g, \"&quot;\").replace(/'/g, \"&#39;\"); }\n  function radios(name, list) { return list.map(function (v) { return '<label class=\"pick\"><input type=\"radio\" name=\"' + name + '\" value=\"' + esc(v) + '\"> ' + esc(v) + \"</label>\"; }).join(\"\"); }\n  function area(id, label, hint) { return '<label class=\"text\" for=\"' + id + '\">' + esc(label) + '</label><textarea id=\"' + id + '\" placeholder=\"' + esc(hint || \"\") + '\"></textarea>'; }\n  function picked(name) { var el = root.querySelector('input[name=\"' + name + '\"]:checked'); return el ? el.value : \"\"; }\n  function ticked(id) { var el = root.querySelector(\"#\" + id); return !!(el && el.checked); }\n  function val(id) { var el = root.querySelector(\"#\" + id); return el ? el.value : \"\"; }\n\n  function coach() {\n    var h = \"<h1>How did today go?</h1><p class=\\\"muted\\\">\" + esc(D.club) + \", \" + esc(D.date) + \"</p>\";\n    if (D.again) h += '<p class=\"muted\">You\\'ve already sent a report for this day. Sending this one replaces it.</p>';\n    h += '<fieldset><legend>Who came?</legend><p class=\"muted\">Untick anyone who didn\\'t come.</p>';\n    D.sessions.forEach(function (s) {\n      h += \"<p><b>\" + esc(s.name) + \"</b></p>\" + (s.kids.length ? s.kids.map(function (k) {\n        return '<label class=\"pick\"><input type=\"checkbox\" name=\"here\" value=\"' + esc(k.id) + '\" checked> ' + esc(k.name) + \"</label>\"; }).join(\"\") : '<p class=\"muted\">Nobody booked.</p>');\n    });\n    h += \"</fieldset><fieldset><legend>How did it go?</legend>\" + radios(\"went\", D.went) + \"</fieldset>\";\n    h += \"<fieldset><legend>Any accident, injury or concern?</legend>\" + radios(\"accident\", [\"No\", \"Yes\"]) +\n      '<div id=\"acc\" hidden>' + area(\"accnotes\", \"What happened, and who was told?\", \"\") + '<p class=\"muted\">Please ring Phil too, and make sure the school knows.</p></div></fieldset>';\n    h += \"<fieldset><legend>Anything else?</legend>\" + area(\"support\", \"Any child who needs extra support, or a different session?\") + area(\"next\", \"Anything to change next week?\") +\n      '<label class=\"text\" for=\"coach\">Your name</label><input type=\"text\" id=\"coach\" value=\"' + esc(D.coach) + '\"></fieldset>';\n    return h + foot(\"Send report\");\n  }\n  function names() { return D.kids.length > 1 ? D.kids.slice(0, -1).join(\", \") + \" and \" + D.kids[D.kids.length - 1] : D.kids[0] || \"Your child\"; }\n  function parent() {\n    var who = D.kids.length ? names() : \"your child\";\n    var h = \"<h1>\" + (D.last ? \"How was Freewheelerz this term?\" : \"How did Freewheelerz go today?\") + \"</h1><p class=\\\"muted\\\">\" + esc(D.club) + (D.last ? \"\" : \", \" + esc(D.date)) + \"</p>\";\n    h += \"<fieldset><legend>\" + esc(D.last ? \"How would you rate the club?\" : \"How did \" + who + \" find it?\") + \"</legend>\" + radios(\"answer\", D.answers) + \"</fieldset>\";\n    if (D.askNext) h += \"<fieldset><legend>Can we book \" + esc(who) + \" onto the next block?</legend><p>Each block builds on the last. Children keep learning new skills, grow in confidence, and enjoy being active and making friends.</p>\" +\n      (D.next ? \"<p><b>The next block starts on \" + esc(D.next.starts) + (D.next.place ? \" at \" + esc(D.next.place) : \"\") + \".</b></p>\" : D.moving ? \"<p>We're finding a new place to run it.</p>\" : \"\") + radios(\"again\", D.again) + \"</fieldset>\";\n    h += \"<fieldset><legend>Anything to add?</legend>\" + area(\"comment\", D.last ? \"What did you like, and what could be better?\" : \"Anything we should know or change?\") +\n      '<label class=\"pick\"><input type=\"checkbox\" id=\"contact\"> Please get in touch with me</label>' +\n      (D.last ? '<label class=\"pick\"><input type=\"checkbox\" id=\"quote\"> You can use my comment in publicity, without my name or my child\\'s</label>'\n        : '<label class=\"pick\"><input type=\"checkbox\" id=\"stop\"> Please don\\'t ask me for feedback again</label>') + \"</fieldset>\";\n    return h + foot(\"Send\");\n  }\n  function foot(label) { return '<div id=\"err\" role=\"alert\"></div><button type=\"button\" id=\"send\">' + label + \"</button>\"; }\n  function fail(m) { root.querySelector(\"#err\").innerHTML = '<p class=\"err\">' + esc(m) + \"</p>\"; }\n\n  function send() {\n    var fn, p;\n    if (D.kind === \"coach\") {\n      var a = picked(\"accident\");\n      fn = \"sendCoachReport\";\n      p = { c: D.c, d: D.d, k: D.k, coach: val(\"coach\"), went: picked(\"went\"), accident: a === \"Yes\" ? true : a === \"No\" ? false : null, accidentNotes: val(\"accnotes\"),\n        support: val(\"support\"), next: val(\"next\"), here: Array.prototype.map.call(root.querySelectorAll('input[name=\"here\"]:checked'), function (x) { return x.value; }) };\n    } else {\n      fn = \"sendParentFeedback\";\n      p = { b: D.b, s: D.s, k: D.k, answer: picked(\"answer\"), again: picked(\"again\"), comment: val(\"comment\"), contact: ticked(\"contact\"), quote: ticked(\"quote\"), stop: ticked(\"stop\") };\n    }\n    var b = root.querySelector(\"#send\");\n    b.disabled = true; root.querySelector(\"#err\").innerHTML = \"\";\n    google.script.run.withSuccessHandler(function (r) {\n      var next = r && r.next, yes = /^Yes/.test(p.again || \"\");\n      root.innerHTML = '<div class=\"ok\"><h1>Thank you</h1><p>' + (D.kind === \"coach\" ? \"Your report has been sent.\" : \"Your feedback has been sent. It really helps.\") + \"</p></div>\" +\n        (next ? \"<fieldset><legend>\" + (yes ? \"One last step\" : \"Whenever you're ready\") + \"</legend>\" + (yes ? \"<p><b>\" + esc(names()) + (D.kids.length > 1 ? \" aren't\" : \" isn't\") + \" booked in yet.</b> Tap below to book and pay.</p>\" : \"\") +\n          \"<p>The next block starts on \" + esc(next.starts) + (next.place ? \" at \" + esc(next.place) : \"\") + \". Places go to whoever books first.</p>\" +\n          '<a class=\"go\" href=\"' + esc(next.url) + '\">Book the next block</a></fieldset>'\n          : yes ? '<p>We\\'ll email you as soon as booking opens for the next block.</p>' : \"\");\n      window.scrollTo(0, 0);\n    }).withFailureHandler(function (e) {\n      b.disabled = false; fail(String((e && e.message) || e).replace(/^(Uncaught )?Error:\\s*/, \"\"));\n    })[fn](p);\n  }\n\n  if (D.kind === \"coach\") root.innerHTML = coach();\n  else if (D.kind === \"parent\") root.innerHTML = parent();\n  else { root.innerHTML = '<h1>This link isn\\'t working</h1><p>It may have expired. Please email <a href=\"mailto:freewheelerzclub@gmail.com\">freewheelerzclub@gmail.com</a>.</p>'; return; }\n  root.querySelector(\"#send\").addEventListener(\"click\", send);\n  root.addEventListener(\"change\", function (e) {\n    if (e.target.name === \"accident\") root.querySelector(\"#acc\").hidden = e.target.value !== \"Yes\";\n    if (e.target.name === \"answer\" && !D.last) { // \"It would be better if…\" turns the box below into the rest of the sentence\n      var better = e.target.value === D.better;\n      root.querySelector('label[for=\"comment\"]').textContent = better ? D.better : \"Anything we should know or change?\";\n      if (better) root.querySelector(\"#comment\").focus();\n    }\n    if (e.target.name === \"again\") root.querySelector(\"#send\").textContent = D.next && /^Yes/.test(e.target.value) ? \"Send, then book\" : \"Send\";\n  });\n})();\n</script>\n</body>\n</html>\n";

// ---------------------------------------------------------------------------
// Set-up
// ---------------------------------------------------------------------------

/** Run once from the editor. Safe to run again. Only the Sheet's owner can run it. */
function setup() {
  if (!isOwner_()) throw new Error("Not allowed");
  tab_(TAB.reports, REPORT_HEADERS);
  tab_(TAB.parents, PARENT_HEADERS);
  tab_(TAB.sent, SENT_HEADERS);
  if (!setting_(S_KEY)) saveSetting_(S_KEY, (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ""));
  if (!setting_(S_ON)) saveSetting_(S_ON, "no");
  if (!setting_(S_REMIND)) saveSetting_(S_REMIND, "no");
  if (!setting_(S_OFTEN)) saveSetting_(S_OFTEN, "every session");
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("everyHour").timeBased().everyHours(1).create();
  log_("feedback: set-up", "Tabs checked and the hourly job created. Reminders are " + (yes_(setting_(S_REMIND)) ? "on" : "off") + ", feedback is " + (yes_(setting_(S_ON)) ? "on" : "off"));
  return "Set-up done";
}

function isOwner_() {
  try {
    var me = String(Session.getActiveUser().getEmail() || "").toLowerCase(), owner = ss_().getOwner();
    return !!me && !!owner && me === String(owner.getEmail()).toLowerCase();
  } catch (e) { return false; }
}

// ---------------------------------------------------------------------------
// Small helpers (same rules as the admin app)
// ---------------------------------------------------------------------------

function ss_() { return SpreadsheetApp.openById(SHEET_ID); }
function rows_(name) {
  var sh = ss_().getSheetByName(name);
  if (!sh || sh.getLastRow() < 1) return [];
  var values = sh.getDataRange().getValues(), headers = values.shift();
  return values.map(function (r, i) {
    var o = { _row: i + 2 };
    headers.forEach(function (h, j) { o[h] = r[j]; });
    return o;
  });
}
function tab_(name, headers) {
  var ss = ss_(), sh = ss.getSheetByName(name);
  if (!sh) { sh = ss.insertSheet(name); sh.getRange(1, 1, 1, headers.length).setValues([headers]); }
  return sh;
}
function setting_(name) {
  var f = rows_(TAB.settings).filter(function (r) { return String(r["Setting"]).trim() === name; })[0];
  return f ? String(f["Value"]).trim() : "";
}
function saveSetting_(name, value) {
  var sh = ss_().getSheetByName(TAB.settings);
  var f = rows_(TAB.settings).filter(function (r) { return String(r["Setting"]).trim() === name; })[0];
  if (f) sh.getRange(f._row, 2).setValue(value); else sh.appendRow([name, value]);
}
function str_(v) { return v == null ? "" : String(v).replace(/^'/, "").trim(); }
function yes_(v) { return String(v).trim().toLowerCase() === "yes"; }
function esc_(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
/** Anything starting with = + - @ would be run as a formula by the Sheet, so mark it as plain text. */
function cell_(v, max) {
  var s = String(v == null ? "" : v).replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max || 200);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}
function hour_() { return Number(Utilities.formatDate(new Date(), TZ, "H")); }
function today_() { return Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd"); }
function addDays_(iso, n) { return new Date(new Date(iso + "T12:00:00Z").getTime() + n * 864e5).toISOString().slice(0, 10); }
function niceDate_(iso) {
  var D = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  var M = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  var d = new Date(iso + "T12:00:00Z");
  return D[d.getUTCDay()] + " " + d.getUTCDate() + " " + M[d.getUTCMonth()];
}
function log_(what, details) {
  var sh = ss_().getSheetByName(TAB.log);
  if (sh) sh.appendRow([new Date(), what, details || ""]);
}

/** The code on a private link. Worked out from a key only the Sheet holds. */
function token_(what) {
  var key = setting_(S_KEY);
  if (!key) return "";
  return Utilities.computeHmacSha256Signature(what, key).map(function (b) { return ("0" + (b & 255).toString(16)).slice(-2); })
    .join("").slice(0, 32);
}
function tokenOk_(what, given) {
  var right = token_(what), g = String(given || "");
  if (!right || g.length !== right.length) return false;
  var diff = 0;
  for (var i = 0; i < right.length; i++) diff |= right.charCodeAt(i) ^ g.charCodeAt(i);
  return diff === 0;
}

function clubs_() {
  var order = [], by = {}, coach = {}, none = { name: "", space: "", next: "", nextOn: "", goTo: "" };
  rows_(TAB.details).forEach(function (r) { coach[str_(r["Club ID"])] = { name: str_(r["Coach name"]), space: str_(r["Where it runs"]),
    next: str_(r["Next block"]), nextOn: str_(r["Next block changed"]), goTo: str_(r["Families continue at"]) }; });
  rows_(TAB.clubs).forEach(function (r) {
    var id = str_(r["Club ID"]);
    if (!id || !r["Session ID"]) return;
    if (!by[id]) {
      by[id] = { clubId: id, name: str_(r["Club name"]), venue: str_(r["Venue"]), address: str_(r["Address"]), coachEmail: str_(r["Coach email"]),
        coachName: (coach[id] || none).name, space: (coach[id] || none).space,
        next: (coach[id] || none).next, nextOn: (coach[id] || none).nextOn, goTo: (coach[id] || none).goTo,
        dates: str_(r["Session dates (YYYY-MM-DD, comma separated)"]).split(",").map(function (d) { return d.trim(); }).filter(function (d) { return /^\d{4}-\d{2}-\d{2}$/.test(d); }).sort(), sessions: [] };
      order.push(id);
    }
    by[id].sessions.push({ id: str_(r["Session ID"]), name: str_(r["Session name"]), time: str_(r["Time"]), places: Number(r["Places"]) || 0, open: yes_(r["Open for booking (yes/no)"]) });
  });
  return order.map(function (id) { return by[id]; });
}
function club_(id) { return clubs_().filter(function (c) { return c.clubId === id; })[0]; }
/** Real bookings only: paid, and not made in test mode. */
function paid_() {
  return rows_(TAB.bookings).filter(function (b) {
    return (b["Status"] === "PAID" || b["Status"] === "PART REFUNDED") && b["Mode"] === "live";
  });
}
/** Children on the register for one club: first name and the first letter of the surname only. */
function kids_(clubId) {
  var ok = {};
  paid_().forEach(function (b) { ok[b["Booking ID"]] = true; });
  return rows_(TAB.children).filter(function (k) { return ok[k["Booking ID"]] && str_(k["Club ID"]) === clubId; })
    .map(function (k) {
      var s = str_(k["Surname"]);
      return { id: str_(k["Booking ID"]) + "-" + str_(k["Child"]), sessionId: str_(k["Session ID"]),
        name: str_(k["First name"]) + (s ? " " + s.charAt(0).toUpperCase() : "") };
    }).sort(function (a, z) { return a.name < z.name ? -1 : 1; });
}

// ---------------------------------------------------------------------------
// Opening a link
// ---------------------------------------------------------------------------

function doGet(e) {
  var p = (e && e.parameter) || {}, data;
  if (!setting_(S_URL)) {
    try { var u = ScriptApp.getService().getUrl(); if (/\/exec$/.test(u)) saveSetting_(S_URL, u); } catch (err) { /* filled in by hand instead */ }
  }
  try { data = p.c ? coachPage_(p) : p.b ? parentPage_(p) : { kind: "bad" }; } catch (err) { data = { kind: "bad" }; log_("feedback: error", String(err)); }
  // < is written as \u003c so nothing in a name or a club can end the script early.
  var html = PAGE_HTML.replace("__DATA__", function () { return JSON.stringify(data).replace(/</g, "\\u003c"); });
  return HtmlService.createHtmlOutput(html).setTitle("Freewheelerz").addMetaTag("viewport", "width=device-width, initial-scale=1");
}

/** Checks a coach's link. Returns the club, or null if the link is wrong or too old. */
function coachLink_(p) {
  var id = String(p.c || ""), d = String(p.d || ""), t = today_();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !tokenOk_("coach|" + id + "|" + d, p.k)) return null;
  var c = club_(id);
  if (!c || c.dates.indexOf(d) < 0 || t < d || t > addDays_(d, REPORT_DAYS)) return null;
  return c;
}
function coachPage_(p) {
  var c = coachLink_(p);
  if (!c) return { kind: "bad" };
  var kids = kids_(c.clubId);
  return { kind: "coach", c: c.clubId, d: p.d, k: p.k, club: c.name, date: niceDate_(p.d), coach: c.coachName, went: WENT,
    again: rows_(TAB.reports).some(function (r) { return str_(r["Club ID"]) === c.clubId && str_(r["Date"]) === p.d; }),
    sessions: c.sessions.map(function (s) {
      return { name: s.name + ", " + s.time, kids: kids.filter(function (k) { return k.sessionId === s.id; }).map(function (k) { return { id: k.id, name: k.name }; }) };
    }) };
}

/** Checks a parent's link, which is for one booking and one session date. Returns null if it's wrong or too old. */
function parentLink_(p) {
  var id = String(p.b || ""), d = String(p.s || ""), t = today_();
  if (!/^FW-[A-Z0-9]{1,12}$/.test(id) || !/^\d{4}-\d{2}-\d{2}$/.test(d) || !tokenOk_("parent|" + d + "|" + id, p.k)) return null;
  var b = paid_().filter(function (x) { return str_(x["Booking ID"]) === id; })[0];
  var c = b && club_(str_(b["Club ID"])), at = c ? c.dates.indexOf(d) : -1;
  if (at < 0 || t < d || t > addDays_(d, PARENT_DAYS)) return null;
  return { booking: b, club: c, date: d, last: at === c.dates.length - 1, when: at === c.dates.length - 1 ? "Last session" : "Session " + (at + 1) + " of " + c.dates.length };
}
function parentPage_(p) {
  var l = parentLink_(p);
  if (!l) return { kind: "bad" };
  var next = l.last ? nextLink_(l.club) : null;
  return { kind: "parent", b: p.b, s: p.s, k: p.k, last: l.last, club: l.club.name, date: niceDate_(l.date), kids: kidsOf_(l.booking).map(function (k) { return str_(k["First name"]); }),
    answers: l.last ? STARS : ANSWERS, better: BETTER, again: again_(next), next: next,
    askNext: l.last && l.club.next !== "Not running", moving: l.last && l.club.next === "Can't host" && !next };
}
function again_(next) { return [next ? REBOOK[0] : TELL_ME].concat(REBOOK.slice(1)); }
/** Where to book the same school's next block, or null if it isn't open yet. */
function nextLink_(club) {
  var next = nextBlock_(clubs_(), club);
  return next ? { url: bookingUrl_(next), starts: niceDate_(next.dates[0]), place: next.clubId === club.goTo ? next.venue : "" } : null;
}
function bookingUrl_(c) { return "https://proridecoaching.co.uk/freewheelerz/book/?club=" + encodeURIComponent(c.clubId); }
function kidsOf_(booking) {
  return rows_(TAB.children).filter(function (k) { return str_(k["Booking ID"]) === str_(booking["Booking ID"]); });
}

// ---------------------------------------------------------------------------
// Sending a form
// ---------------------------------------------------------------------------

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}
/** Writes a row, replacing an earlier answer from the same link. */
function put_(name, headers, same, row) {
  var sh = tab_(name, headers), old = rows_(name).filter(same)[0];
  var at = old ? old._row : sh.getLastRow() + 1;
  sh.getRange(at, 2, 1, headers.length - 1).setNumberFormat("@"); // keep dates and answers as plain text
  sh.getRange(at, 1, 1, headers.length).setValues([row]);
}

function sendCoachReport(p) {
  p = p || {};
  var c = coachLink_(p);
  if (!c) throw new Error("This link has expired. Please email us instead.");
  var coach = cell_(p.coach, 60), went = String(p.went || ""), accident = p.accident === true, notes = cell_(p.accidentNotes, 2000);
  if (coach.length < 2) throw new Error("Please give your name.");
  if (WENT.indexOf(went) < 0) throw new Error("Please say how it went.");
  if (p.accident !== true && p.accident !== false) throw new Error("Please answer the accident or concern question.");
  if (accident && notes.length < 5) throw new Error("Please say what happened.");
  var kids = kids_(c.clubId), here = Array.isArray(p.here) ? p.here.map(String) : [];
  var absent = kids.filter(function (k) { return here.indexOf(k.id) < 0; }).map(function (k) { return k.name; });
  withLock_(function () {
    put_(TAB.reports, REPORT_HEADERS, function (r) { return str_(r["Club ID"]) === c.clubId && str_(r["Date"]) === p.d; },
      [new Date(), c.clubId, c.name, p.d, coach, String(kids.length - absent.length), String(kids.length), cell_(absent.join(", "), 1000), went,
        cell_(p.support, 1000), accident ? "Yes" : "No", accident ? notes : "", cell_(p.next, 1000), ""]);
  });
  log_("feedback: coach report", c.name + " " + p.d);
  if (accident) alert_("Accident or concern at " + c.name + ", " + niceDate_(p.d),
    "<p><b>" + esc_(coach) + "</b> has reported an accident or concern at <b>" + esc_(c.name) + "</b> on " + esc_(niceDate_(p.d)) + ":</p><p>" + esc_(notes) +
    "</p><p>Please check the school has been told too.</p>");
  return { ok: true };
}

function sendParentFeedback(p) {
  p = p || {};
  var l = parentLink_(p);
  if (!l) throw new Error("This link has expired. Please email us instead.");
  var answer = String(p.answer || ""), asked = l.last && l.club.next !== "Not running", again = asked ? String(p.again || "") : "";
  if ((l.last ? STARS : ANSWERS).indexOf(answer) < 0) throw new Error(l.last ? "Please choose a star rating." : "Please choose one of the answers.");
  // Either "yes" is fine, in case booking opened or closed while they had the form open.
  if (asked && REBOOK.concat(TELL_ME).indexOf(again) < 0) throw new Error("Please tell us about the next block.");
  if (answer === BETTER && cell_(p.comment, 1500).length < 3) throw new Error("Please tell us what would make it better.");
  var id = str_(l.booking["Booking ID"]), parent = str_(l.booking["Parent name"]), comment = cell_(p.comment, 1500);
  withLock_(function () {
    put_(TAB.parents, PARENT_HEADERS, function (r) { return str_(r["Booking ID"]) === id && str_(r["Session date"]) === l.date; },
      [new Date(), l.club.clubId, l.club.name, id, cell_(parent, 100), l.date, l.when, answer, again, comment,
        p.contact === true ? "Yes" : "No", l.last && p.quote === true ? "Yes" : "No", ""]);
    if (p.stop === true && !sentKeys_()["stop " + id]) tab_(TAB.sent, SENT_HEADERS).appendRow(["stop " + id, new Date()]);
  });
  var low = answer === "2 stars" || answer === "1 star";
  if (p.contact === true || low || answer === BETTER) alert_((p.contact === true ? "A parent would like a reply: " : low ? "A parent wasn't happy: " : "A parent has a suggestion: ") + l.club.name,
    "<p><b>" + esc_(parent) + "</b> (" + esc_(str_(l.booking["Parent email"])) + ", " + esc_(str_(l.booking["Parent mobile"])) + ") answered <b>" + esc_(answer) + "</b></p>" +
    (comment ? "<p>" + esc_(comment) + "</p>" : ""));
  return { ok: true, next: asked && again !== "Not this time" ? nextLink_(l.club) : null };
}

/** Alerts go to the Freewheelerz inbox only. They are also shown at the top of the admin app's Feedback tab. */
function alert_(subject, html) {
  var to = setting_(S_REPLY);
  if (to) MailApp.sendEmail({ to: to, name: "Freewheelerz", subject: subject, htmlBody: html });
}

// ---------------------------------------------------------------------------
// The hourly job: sends reminders and links
// ---------------------------------------------------------------------------

/** Runs itself every hour. Anyone calling it from a web page is turned away. */
function everyHour(e) {
  var mine = ScriptApp.getProjectTriggers().some(function (t) { return e && e.triggerUid && t.getUniqueId() === String(e.triggerUid); });
  if (!mine) throw new Error("Not allowed");
  return sendDue_(today_(), hour_());
}

function sentKeys_() {
  var done = {};
  rows_(TAB.sent).forEach(function (r) { done[str_(r["Email"])] = true; });
  return done;
}

/** The first whole hour after a club's last session has finished, read from times like "4.15-4.55pm". */
function endHour_(club) {
  var hours = club.sessions.map(function (s) {
    var m = /(\d{1,2})(?:[.:](\d{2}))?\s*(am|pm)?\s*$/i.exec(s.time);
    if (!m) return 17;
    var h = Number(m[1]), half = (m[3] || "").toLowerCase();
    if (h < 12 && (half === "pm" || (!half && h < 8))) h += 12;
    return Math.min(LAST_HOUR, h + (Number(m[2] || 0) > 0 ? 1 : 0));
  });
  return Math.max.apply(null, hours);
}

function sendDue_(today, hour) {
  var url = setting_(S_URL), key = setting_(S_KEY), reminders = yes_(setting_(S_REMIND)), feedback = yes_(setting_(S_ON)) && !!url && !!key;
  if ((!reminders && !feedback) || hour < FIRST_HOUR || hour > LAST_HOUR) return 0;
  var endsOnly = /first/i.test(setting_(S_OFTEN)), done = sentKeys_(), count = 0, reply = setting_(S_REPLY), log = tab_(TAB.sent, SENT_HEADERS);
  // Noted as sent BEFORE sending: if something breaks half way, nobody gets the same email twice.
  function send(id, mail) {
    if (done[id] || !mail.to || MailApp.getRemainingDailyQuota() <= KEEP_QUOTA) return;
    log.appendRow([id, new Date()]);
    done[id] = true;
    mail.name = "Freewheelerz"; mail.replyTo = reply;
    try { MailApp.sendEmail(mail); count++; } catch (err) { log_("feedback: email not sent", id + " " + err); }
  }
  var paid = paid_(), all = clubs_();
  all.forEach(function (c) {
    var mine = paid.filter(function (b) { return str_(b["Club ID"]) === c.clubId; }), n = c.dates.length;
    c.dates.forEach(function (d, i) {
      // Two days before, or the day before if that run was missed.
      if (reminders && today < d && today >= addDays_(d, -REMIND_DAYS)) mine.forEach(function (b) {
        if (new Date() - new Date(b["Paid at"] || b["Created"]) < 864e5) return; // they've only just had their confirmation
        send("reminder " + d + " " + str_(b["Booking ID"]), reminder_(c, b, d, i, n));
      });
      if (!feedback || today !== d || hour < endHour_(c)) return;
      var link = url + "?c=" + encodeURIComponent(c.clubId) + "&d=" + d + "&k=" + token_("coach|" + c.clubId + "|" + d);
      send("coach " + c.clubId + " " + d, { to: c.coachEmail, subject: "How did " + c.name + " go today?",
        htmlBody: "<p>Hi" + (c.coachName ? " " + esc_(c.coachName.split(" ")[0]) : "") + ",</p><p>Thanks for running Freewheelerz at " + esc_(c.name) +
          " today. Please fill in this short form. It takes about a minute.</p>" + button_(link, "Fill in today's report") +
          "<p>If a child was hurt or you're worried about one, please ring Phil as well, and tell the school.</p><p>The link works for " + REPORT_DAYS + " days. Please don't forward it, as it shows children's first names.</p>" });
      if (endsOnly && i !== 0 && i !== n - 1) return;
      mine.forEach(function (b) {
        var id = str_(b["Booking ID"]);
        if (done["stop " + id]) return;
        send("parent " + d + " " + id, ask_(c, b, d, i === n - 1, url));
      });
    });
  });
  // The next block. Only two kinds of parent are ever emailed about it, because the privacy notice promises
  // no marketing emails: those who asked to be told when booking opens, and those who said yes but haven't booked.
  if (feedback) rows_(TAB.parents).forEach(function (r) {
    var said = str_(r["Book again"]), tell = said === TELL_ME;
    if (!tell && said !== REBOOK[0]) return;
    var c = all.filter(function (x) { return x.clubId === str_(r["Club ID"]); })[0], next = c && nextBlock_(all, c);
    var b = paid.filter(function (x) { return str_(x["Booking ID"]) === str_(r["Booking ID"]); })[0];
    if (!b || !next || next.dates[0] <= today || full_(next)) return;
    if (!tell && today < addDays_(Utilities.formatDate(new Date(r["Sent"]), TZ, "yyyy-MM-dd"), FOLLOW_DAYS)) return;
    var to = str_(b["Parent email"]).toLowerCase(), who = names_(b), place = next.clubId === c.goTo ? next.venue : c.name;
    if (paid.some(function (x) { return str_(x["Club ID"]) === next.clubId && str_(x["Parent email"]).toLowerCase() === to; })) return; // already booked
    send((tell ? "nextblock " : "followup ") + next.clubId + " " + str_(b["Booking ID"]), { to: str_(b["Parent email"]),
      subject: tell ? "Booking is open for the next Freewheelerz block" : who + (kidsOf_(b).length > 1 ? " aren't" : " isn't") + " booked in for the next block yet",
      htmlBody: "<p>Hi " + firstName_(b) + ",</p><p>" + (tell ? "You asked us to tell you when booking opened for the next block. It's open now."
          : "Thanks for your feedback. You said you'd like " + esc_(who) + " to carry on with Freewheelerz, but we can't see a booking yet, so there isn't a place saved.") +
        "</p><p>The next block starts on <b>" + esc_(niceDate_(next.dates[0])) + "</b> at " + esc_(place) + ".</p>" + button_(bookingUrl_(next), "Book the next block") +
        "<p>" + (tell ? "Any questions, just reply to this email." : "If you've changed your mind or have already booked, there's nothing you need to do. We won't ask again.") + "</p><p>Thanks,<br>Freewheelerz</p>" });
  });
  // Prompts to Phil about each school's next block. The app's first screen shows the same thing, with the email to send.
  all.forEach(function (c) {
    var last = c.dates[c.dates.length - 1], from = addDays_(last, -ASK_DAYS);
    if (from < c.dates[0]) from = c.dates[0];
    if (today > last || laterBlocks_(all, c).length) return;
    if (!c.next && today >= from) send("ask " + c.clubId, { to: reply, subject: "Time to ask " + c.name + " about the next block",
      htmlBody: "<p>The last session at <b>" + esc_(c.name) + "</b> is on " + esc_(niceDate_(last)) + ". Please ask the school now if it can host another block and which dates suit.</p>" +
        "<p>Open the Freewheelerz app: the email to send is ready on the first screen. If they can't host, this leaves time to find the families somewhere else.</p>" });
    if (c.next === "Asked" && c.nextOn && today >= addDays_(c.nextOn, CHASE_DAYS)) send("chase " + c.clubId, { to: reply, subject: "No reply yet from " + c.name + " about the next block",
      htmlBody: "<p>You asked <b>" + esc_(c.name) + "</b> about the next block on " + esc_(niceDate_(c.nextOn)) + ". If they've replied, tap their answer in the Freewheelerz app. If not, it's worth ringing them: the last session is on " + esc_(niceDate_(last)) + ".</p>" });
  });
  if (count) log_("feedback: emails sent", count + " on " + today);
  return count;
}

function firstName_(b) { return esc_(str_(b["Parent name"]).split(" ")[0]); }

/** "See you on Monday": who, when, where and what to bring. */
function reminder_(c, b, date, i, n) {
  var day = niceDate_(date), times = {};
  c.sessions.forEach(function (s) { times[s.id] = s.time; });
  return { to: str_(b["Parent email"]), subject: "Freewheelerz reminder: " + day,
    htmlBody: "<p>Hi " + firstName_(b) + ",</p><p>" + (i === 0 ? "We're looking forward to the first Freewheelerz session on " : i === n - 1 ? "Just a reminder that the last session of this block is on " : "Just a reminder that the next Freewheelerz session is on ") +
      "<b>" + esc_(day) + "</b>. Here are the details:</p><ul>" + kidsOf_(b).map(function (k) {
        return "<li><b>" + esc_((str_(k["First name"]) + " " + str_(k["Surname"])).trim()) + ":</b> " + esc_(times[str_(k["Session ID"])] || "") + "</li>"; }).join("") +
      "<li><b>Where:</b> " + esc_([c.venue, c.address].filter(Boolean).join(", ")) + "</li>" +
      "<li><b>What to wear:</b> comfortable clothes and trainers" + (/outdoors/i.test(c.space) ? ", with a warm layer as we'll be outside" : "") + ". We bring the bikes and helmets.</li></ul>" +
      (i === 0 ? "<p>Please stay for this first session, so we can make sure your child settles. After that, it's up to you.</p>" : "") +
      "<p>Can't make it, or has anything changed with your child's health or needs? Just reply to this email.</p><p>See you there,<br>Freewheelerz</p>" };
}

/** Straight after a session: one quick question, or the fuller form after the last one. */
function ask_(c, b, date, last, url) {
  var id = str_(b["Booking ID"]), link = url + "?b=" + encodeURIComponent(id) + "&s=" + date + "&k=" + token_("parent|" + date + "|" + id);
  return { to: str_(b["Parent email"]), subject: last ? "How was Freewheelerz this term?" : "How did Freewheelerz go today?",
    htmlBody: "<p>Hi " + firstName_(b) + ",</p>" + (last
      ? "<p>That was the last session of this block at " + esc_(c.name) + ". Thank you for coming. We'd love to know what you thought. It takes less than a minute.</p>" + button_(link, "Give your feedback")
      : "<p>How did today's session at " + esc_(c.name) + " go? It's one quick question, and it helps us put anything right before next time.</p>" + button_(link, "Tell us how it went")) +
      "<p>If you'd rather talk to us, just reply to this email.</p><p>Thanks,<br>Freewheelerz</p>" +
      "<p style='color:#555;font-size:12px'>Don't want to be asked each week? Tick the box at the bottom of the form.</p>" };
}

/** Blocks these families could carry on to, soonest first: the same school's, or the new host Phil has chosen. */
function laterBlocks_(all, c) {
  return all.filter(function (x) {
    return x.clubId !== c.clubId && x.dates[0] > c.dates[c.dates.length - 1] && (c.goTo ? x.clubId === c.goTo : x.name.toLowerCase() === c.name.toLowerCase());
  }).sort(function (a, z) { return a.dates[0] < z.dates[0] ? -1 : 1; });
}
/** The next block they can book now, or null if there isn't one open. */
function nextBlock_(all, c) {
  return laterBlocks_(all, c).filter(function (x) { return x.sessions.some(function (s) { return s.open; }); })[0] || null;
}
function full_(c) {
  var kids = kids_(c.clubId);
  return !c.sessions.some(function (s) { return s.open && kids.filter(function (k) { return k.sessionId === s.id; }).length < s.places; });
}
/** "Kit", or "Kit and Max". */
function names_(b) {
  var n = kidsOf_(b).map(function (k) { return str_(k["First name"]); });
  return n.length > 1 ? n.slice(0, -1).join(", ") + " and " + n[n.length - 1] : n[0] || "Your child";
}
function button_(href, label) {
  return '<p><a href="' + esc_(href) + '" style="display:inline-block;background:#1d6fb8;color:#fff;text-decoration:none;padding:12px 18px;border-radius:8px;font-weight:bold">' + esc_(label) + "</a></p>";
}
