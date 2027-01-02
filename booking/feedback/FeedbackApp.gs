/**
 * Freewheelerz reminders and feedback app (server side).
 *
 * It sends, by itself:
 *   - a reminder to parents two days before each session,
 *   - after each session, a link to the coach's report (who came, how it went, any accident),
 *   - after each session, a link to one quick question for parents (a fuller form after the last one),
 *   - to parents who say yes to the next block: one email if they haven't booked two days later,
 *   - to Phil: a prompt to ask the school about its next block, three weeks before the last session,
 *   - to the school: a note two days before the block starts, with the numbers.
 *
 * Schools can answer the next-block question from a button in the email, which updates the admin app.
 * It also checks the whole system every hour (see "Health check") and emails Phil if something needs him.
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
  details: "School details", reports: "Coach reports", parents: "Parent feedback", sent: "Feedback emails", checks: "Checks" };
var REPORT_HEADERS = ["Sent", "Club ID", "Club", "Date", "Coach", "Came", "Booked", "Absent", "How it went",
  "Support or session change", "Accident or concern", "Accident details", "For next week", "Dealt with"];
var PARENT_HEADERS = ["Sent", "Club ID", "Club", "Booking ID", "Parent", "Session date", "When", "Answer", "Book again", "Comment",
  "Please get in touch", "OK to quote", "Dealt with"];
var SENT_HEADERS = ["Email", "Sent", "Result", "Tries"];
var CHECK_HEADERS = ["Check", "Last run", "OK", "Details"];
var SITE = "https://proridecoaching.co.uk";
var BOOKING_API = "https://script.google.com/macros/s/AKfycbwmHbPZ5VkTXqdIsG_4oJ460IzSwxcuqDA0E_94v77JymXlrb5HTuqENpJ8R5CwmUFl/exec"; // the live booking system
var MAX_TRIES = 3;        // an email that fails is tried again in each of the next two hours
var S_ON = "Feedback emails on (yes/no)";
var S_URL = "Feedback app address";
var S_KEY = "Feedback link key (keep private)";
var S_REMIND = "Reminder emails on (yes/no)";
var S_OFTEN = "Ask parents for feedback (every session / first and last)";
var S_REPLY = "Parents' email (replies go here)";

var REPORT_DAYS = 7;      // the coach's link works on the day and for a week after
var PARENT_DAYS = 21;     // a parent's link works for three weeks after that session
var ASK_DAYS = 21;        // Phil is prompted to ask the school about the next block this long before the last session
var CHASE_DAYS = 7;       // a school that hasn't answered his email gets one friendly nudge after this
var RING_DAYS = 11;       // and Phil is asked to ring them after this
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

var SCHOOL = ["Yes, same again please", "Yes, but something needs to change", "Sorry, not this time"];

var PAGE_HTML = "<!DOCTYPE html>\n<html lang=\"en-GB\">\n<head>\n<base target=\"_top\">\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>Freewheelerz</title>\n<style>\n  * { box-sizing:border-box; }\n  body { margin:0; background:#f4f7fa; }\n  .fb { max-width:560px; margin:0 auto; padding:16px 16px 48px; font:17px/1.5 system-ui, -apple-system, \"Segoe UI\", Roboto, sans-serif; color:#1c2733; }\n  .fb h1 { font-size:1.4rem; margin:8px 0 2px; } .fb p { margin:6px 0; }\n  .fb .muted { color:#5d6b7a; font-size:.95rem; }\n  .fb fieldset { border:1px solid #dde3ea; border-radius:12px; background:#fff; padding:12px 14px 14px; margin:14px 0 0; min-width:0; }\n  .fb legend { float:left; width:100%; font-weight:700; padding:0 0 2px; } .fb legend + * { clear:both; }\n  .fb label.pick { display:flex; gap:12px; align-items:center; min-height:46px; padding:6px 10px; border:1px solid #dde3ea; border-radius:10px; margin-top:8px; }\n  .fb label.pick input { width:22px; height:22px; margin:0; flex:none; }\n  .fb label.text { display:block; font-weight:600; margin:10px 0 4px; }\n  .fb input[type=text], .fb textarea { width:100%; font:inherit; padding:10px; border:1px solid #8d9aa8; border-radius:10px; background:#fff; color:inherit; }\n  .fb textarea { min-height:84px; }\n  .fb button { width:100%; margin-top:18px; font:inherit; font-weight:700; color:#fff; background:#1d6fb8; border:0; border-radius:12px; padding:14px; cursor:pointer; }\n  .fb a.go { display:block; margin-top:12px; text-align:center; text-decoration:none; font-weight:700; color:#fff; background:#1d6fb8; border-radius:12px; padding:14px; }\n  .fb button:disabled { opacity:.5; }\n  .fb .err { background:#fbe3e0; color:#7d1f15; border-radius:10px; padding:10px 12px; margin-top:14px; }\n  .fb .ok { background:#dff3e8; color:#14532d; border-radius:12px; padding:18px; }\n</style>\n</head>\n<body>\n<main class=\"fb\" id=\"fb\"></main>\n<script>\n(function () {\n  \"use strict\";\n  var D = __DATA__;\n  var root = document.getElementById(\"fb\");\n  function esc(s) { return String(s == null ? \"\" : s).replace(/&/g, \"&amp;\").replace(/</g, \"&lt;\").replace(/>/g, \"&gt;\").replace(/\"/g, \"&quot;\").replace(/'/g, \"&#39;\"); }\n  function radios(name, list) { return list.map(function (v) { return '<label class=\"pick\"><input type=\"radio\" name=\"' + name + '\" value=\"' + esc(v) + '\"> ' + esc(v) + \"</label>\"; }).join(\"\"); }\n  function area(id, label, hint) { return '<label class=\"text\" for=\"' + id + '\">' + esc(label) + '</label><textarea id=\"' + id + '\" placeholder=\"' + esc(hint || \"\") + '\"></textarea>'; }\n  function picked(name) { var el = root.querySelector('input[name=\"' + name + '\"]:checked'); return el ? el.value : \"\"; }\n  function ticked(id) { var el = root.querySelector(\"#\" + id); return !!(el && el.checked); }\n  function val(id) { var el = root.querySelector(\"#\" + id); return el ? el.value : \"\"; }\n\n  function coach() {\n    var h = \"<h1>How did today go?</h1><p class=\\\"muted\\\">\" + esc(D.club) + \", \" + esc(D.date) + \"</p>\";\n    if (D.again) h += '<p class=\"muted\">You\\'ve already sent a report for this day. Sending this one replaces it.</p>';\n    h += '<fieldset><legend>Who came?</legend><p class=\"muted\">Untick anyone who didn\\'t come.</p>';\n    D.sessions.forEach(function (s) {\n      h += \"<p><b>\" + esc(s.name) + \"</b></p>\" + (s.kids.length ? s.kids.map(function (k) {\n        return '<label class=\"pick\"><input type=\"checkbox\" name=\"here\" value=\"' + esc(k.id) + '\" checked> ' + esc(k.name) + \"</label>\"; }).join(\"\") : '<p class=\"muted\">Nobody booked.</p>');\n    });\n    h += \"</fieldset><fieldset><legend>How did it go?</legend>\" + radios(\"went\", D.went) + \"</fieldset>\";\n    h += \"<fieldset><legend>Any accident, injury or concern?</legend>\" + radios(\"accident\", [\"No\", \"Yes\"]) +\n      '<div id=\"acc\" hidden>' + area(\"accnotes\", \"What happened, and who was told?\", \"\") + '<p class=\"muted\">Please ring Phil too, and make sure the school knows.</p></div></fieldset>';\n    h += \"<fieldset><legend>Anything else?</legend>\" + area(\"support\", \"Any child who needs extra support, or a different session?\") + area(\"next\", \"Anything to change next week?\") +\n      '<label class=\"text\" for=\"coach\">Your name</label><input type=\"text\" id=\"coach\" value=\"' + esc(D.coach) + '\"></fieldset>';\n    return h + foot(\"Send report\");\n  }\n  function names() { return D.kids.length > 1 ? D.kids.slice(0, -1).join(\", \") + \" and \" + D.kids[D.kids.length - 1] : D.kids[0] || \"Your child\"; }\n  function parent() {\n    var who = D.kids.length ? names() : \"your child\";\n    var h = \"<h1>\" + (D.last ? \"How was Freewheelerz this term?\" : \"How did Freewheelerz go today?\") + \"</h1><p class=\\\"muted\\\">\" + esc(D.club) + (D.last ? \"\" : \", \" + esc(D.date)) + \"</p>\";\n    h += \"<fieldset><legend>\" + esc(D.last ? \"How would you rate the club?\" : \"How did \" + who + \" find it?\") + \"</legend>\" + radios(\"answer\", D.answers) + \"</fieldset>\";\n    if (D.askNext) h += \"<fieldset><legend>Can we book \" + esc(who) + \" onto the next block?</legend><p>Each block builds on the last. Children keep learning new skills, grow in confidence, and enjoy being active and making friends.</p>\" +\n      (D.next ? \"<p><b>The next block starts on \" + esc(D.next.starts) + (D.next.place ? \" at \" + esc(D.next.place) : \"\") + \".</b></p>\" : D.moving ? \"<p>We're finding a new place to run it.</p>\" : \"\") + radios(\"again\", D.again) + \"</fieldset>\";\n    h += \"<fieldset><legend>Anything to add?</legend>\" + area(\"comment\", D.last ? \"What did you like, and what could be better?\" : \"Anything we should know or change?\") +\n      '<label class=\"pick\"><input type=\"checkbox\" id=\"contact\"> Please get in touch with me</label>' +\n      (D.last ? '<label class=\"pick\"><input type=\"checkbox\" id=\"quote\"> You can use my comment in publicity, without my name or my child\\'s</label>'\n        : '<label class=\"pick\"><input type=\"checkbox\" id=\"stop\"> Please don\\'t ask me for feedback again</label>') + \"</fieldset>\";\n    return h + foot(\"Send\");\n  }\n  function school() {\n    if (D.done) return \"<h1>Thank you</h1><p>The next block at \" + esc(D.club) + \" is already set up. If something has changed, please reply to our email.</p>\";\n    return \"<h1>Can Freewheelerz carry on at \" + esc(D.club) + \"?</h1><p>This block ends on \" + esc(D.last) + \". It currently runs on \" + esc(D.day) + \"s, \" + esc(D.times) + \".</p>\" +\n      \"<fieldset><legend>Could you host the next block?</legend>\" + radios(\"answer\", D.answers) + \"</fieldset>\" +\n      \"<fieldset><legend>Anything we should know?</legend>\" + area(\"note\", \"Dates to avoid (holidays, INSET days, events), or anything to change\") + \"</fieldset>\" + foot(\"Send\");\n  }\n  function foot(label) { return '<div id=\"err\" role=\"alert\"></div><button type=\"button\" id=\"send\">' + label + \"</button>\"; }\n  function fail(m) { root.querySelector(\"#err\").innerHTML = '<p class=\"err\">' + esc(m) + \"</p>\"; }\n\n  function send() {\n    var fn, p;\n    if (D.kind === \"coach\") {\n      var a = picked(\"accident\");\n      fn = \"sendCoachReport\";\n      p = { c: D.c, d: D.d, k: D.k, coach: val(\"coach\"), went: picked(\"went\"), accident: a === \"Yes\" ? true : a === \"No\" ? false : null, accidentNotes: val(\"accnotes\"),\n        support: val(\"support\"), next: val(\"next\"), here: Array.prototype.map.call(root.querySelectorAll('input[name=\"here\"]:checked'), function (x) { return x.value; }) };\n    } else if (D.kind === \"school\") {\n      fn = \"sendSchoolAnswer\";\n      p = { h: D.h, k: D.k, answer: picked(\"answer\"), note: val(\"note\") };\n    } else {\n      fn = \"sendParentFeedback\";\n      p = { b: D.b, s: D.s, k: D.k, answer: picked(\"answer\"), again: picked(\"again\"), comment: val(\"comment\"), contact: ticked(\"contact\"), quote: ticked(\"quote\"), stop: ticked(\"stop\") };\n    }\n    var b = root.querySelector(\"#send\");\n    b.disabled = true; root.querySelector(\"#err\").innerHTML = \"\";\n    google.script.run.withSuccessHandler(function (r) {\n      var next = r && r.next, yes = /^Yes/.test(p.again || \"\");\n      root.innerHTML = '<div class=\"ok\"><h1>Thank you</h1><p>' + (D.kind === \"coach\" ? \"Your report has been sent.\" : D.kind === \"school\" ? \"We've got your answer, and we'll be in touch with the dates.\" : \"Your feedback has been sent. It really helps.\") + \"</p></div>\" +\n        (next ? \"<fieldset><legend>\" + (yes ? \"One last step\" : \"Whenever you're ready\") + \"</legend>\" + (yes ? \"<p><b>\" + esc(names()) + (D.kids.length > 1 ? \" aren't\" : \" isn't\") + \" booked in yet.</b> Tap below to book and pay.</p>\" : \"\") +\n          \"<p>The next block starts on \" + esc(next.starts) + (next.place ? \" at \" + esc(next.place) : \"\") + \". Places go to whoever books first.</p>\" +\n          '<a class=\"go\" href=\"' + esc(next.url) + '\">Book the next block</a></fieldset>'\n          : yes ? '<p>We\\'ll email you as soon as booking opens for the next block.</p>' : \"\");\n      window.scrollTo(0, 0);\n    }).withFailureHandler(function (e) {\n      b.disabled = false; fail(String((e && e.message) || e).replace(/^(Uncaught )?Error:\\s*/, \"\"));\n    })[fn](p);\n  }\n\n  if (D.kind === \"coach\") root.innerHTML = coach();\n  else if (D.kind === \"parent\") root.innerHTML = parent();\n  else if (D.kind === \"school\") { root.innerHTML = school(); if (D.done) return; }\n  else { root.innerHTML = '<h1>This link isn\\'t working</h1><p>It may have expired. Please email <a href=\"mailto:freewheelerzclub@gmail.com\">freewheelerzclub@gmail.com</a>.</p>'; return; }\n  root.querySelector(\"#send\").addEventListener(\"click\", send);\n  root.addEventListener(\"change\", function (e) {\n    if (e.target.name === \"accident\") root.querySelector(\"#acc\").hidden = e.target.value !== \"Yes\";\n    if (e.target.name === \"answer\" && D.kind === \"parent\" && !D.last) { // \"It would be better if…\" turns the box below into the rest of the sentence\n      var better = e.target.value === D.better;\n      root.querySelector('label[for=\"comment\"]').textContent = better ? D.better : \"Anything we should know or change?\";\n      if (better) root.querySelector(\"#comment\").focus();\n    }\n    if (e.target.name === \"again\") root.querySelector(\"#send\").textContent = D.next && /^Yes/.test(e.target.value) ? \"Send, then book\" : \"Send\";\n  });\n})();\n</script>\n</body>\n</html>\n";

// ---------------------------------------------------------------------------
// Set-up
// ---------------------------------------------------------------------------

/** Run once from the editor. Safe to run again. Only the Sheet's owner can run it. */
function setup() {
  if (!isOwner_()) throw new Error("Not allowed");
  tab_(TAB.reports, REPORT_HEADERS);
  tab_(TAB.parents, PARENT_HEADERS);
  tab_(TAB.sent, SENT_HEADERS);
  tab_(TAB.checks, CHECK_HEADERS);
  // A warning (not a block) if someone types over these by hand in the Sheet. The apps aren't affected.
  [TAB.clubs, TAB.bookings, TAB.children].forEach(function (name) {
    var sh = ss_().getSheetByName(name);
    if (sh && !sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).length) sh.protect().setDescription("Filled in by the Freewheelerz apps").setWarningOnly(true);
  });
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

// During the hourly job each tab is read once and remembered. Without this, a few schools would mean hundreds
// of reads and the job would run out of time. Only tabs the job doesn't write to are remembered.
var READ_ = null;
function reading_(fn) { READ_ = {}; try { return fn(); } finally { READ_ = null; } }
function ss_() {
  if (!READ_) return SpreadsheetApp.openById(SHEET_ID);
  return READ_.book || (READ_.book = SpreadsheetApp.openById(SHEET_ID));
}
function rows_(name) {
  var keep = READ_ && [TAB.sent, TAB.log, TAB.checks].indexOf(name) < 0;
  if (!keep) return readRows_(name);
  return READ_[name] || (READ_[name] = readRows_(name));
}
function readRows_(name) {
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
  var order = [], by = {}, coach = {}, none = { name: "", space: "", contact: "", contactEmail: "", arrival: "", next: "", nextOn: "", goTo: "" };
  rows_(TAB.details).forEach(function (r) { coach[str_(r["Club ID"])] = { name: str_(r["Coach name"]), space: str_(r["Where it runs"]),
    contact: str_(r["Contact name"]), contactEmail: str_(r["Contact email"]), arrival: str_(r["Arrival and collection"]),
    next: str_(r["Next block"]), nextOn: str_(r["Next block changed"]), goTo: str_(r["Families continue at"]) }; });
  rows_(TAB.clubs).forEach(function (r) {
    var id = str_(r["Club ID"]);
    if (!id || !r["Session ID"]) return;
    if (!by[id]) {
      by[id] = { clubId: id, name: str_(r["Club name"]), venue: str_(r["Venue"]), address: str_(r["Address"]), coachEmail: str_(r["Coach email"]),
        coachName: (coach[id] || none).name, space: (coach[id] || none).space,
        contact: (coach[id] || none).contact, contactEmail: (coach[id] || none).contactEmail, arrival: (coach[id] || none).arrival,
        next: (coach[id] || none).next, nextOn: (coach[id] || none).nextOn, goTo: (coach[id] || none).goTo,
        dates: str_(r["Session dates (YYYY-MM-DD, comma separated)"]).split(",").map(function (d) { return d.trim(); }).filter(function (d) { return /^\d{4}-\d{2}-\d{2}$/.test(d); }).sort(), sessions: [] };
      order.push(id);
    }
    by[id].sessions.push({ id: str_(r["Session ID"]), name: str_(r["Session name"]), time: str_(r["Time"]), places: Number(r["Places"]) || 0, open: yes_(r["Open for booking (yes/no)"]) });
  });
  // A school with no usable dates yet is left out, so it can't stop the emails for the others.
  return order.map(function (id) { return by[id]; }).filter(function (c) { return c.dates.length > 0; });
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
  try { data = p.c ? coachPage_(p) : p.b ? parentPage_(p) : p.h ? schoolPage_(p) : { kind: "bad" }; } catch (err) { data = { kind: "bad" }; log_("feedback: error", String(err)); }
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

/** A school's link: can they host the next block? Works until four weeks after this block ends. */
function schoolLink_(p) {
  var id = String(p.h || "");
  if (!tokenOk_("school|" + id, p.k)) return null;
  var c = club_(id);
  return c && today_() <= addDays_(c.dates[c.dates.length - 1], 28) ? c : null;
}
function schoolPage_(p) {
  var c = schoolLink_(p);
  if (!c) return { kind: "bad" };
  return { kind: "school", h: c.clubId, k: p.k, club: c.name, last: niceDate_(c.dates[c.dates.length - 1]), times: c.sessions.map(function (s) { return s.time; }).join(" and "),
    day: niceDate_(c.dates[0]).split(" ")[0], answers: SCHOOL, done: laterBlocks_(clubs_(), c).length > 0 };
}
/** Saves the school's answer where the admin app looks for it, and tells Phil. */
function sendSchoolAnswer(p) {
  p = p || {};
  var c = schoolLink_(p), answer = String(p.answer || ""), note = cell_(p.note, 1000);
  if (!c) throw new Error("This link has expired. Please email us instead.");
  if (SCHOOL.indexOf(answer) < 0) throw new Error("Please choose one of the answers.");
  if (answer === SCHOOL[1] && note.length < 3) throw new Error("Please tell us what needs to change.");
  if (laterBlocks_(clubs_(), c).length) throw new Error("The next block is already set up. Please email us if something has changed.");
  var yes = answer !== SCHOOL[2];
  withLock_(function () {
    var sh = ss_().getSheetByName(TAB.details), heads = sh.getDataRange().getValues()[0], row = rows_(TAB.details).filter(function (r) { return str_(r["Club ID"]) === c.clubId; })[0];
    if (!row) throw new Error("Please email us instead.");
    var put = function (head, value) { var at = heads.indexOf(head) + 1; if (at) { var cell = sh.getRange(row._row, at); cell.setNumberFormat("@"); cell.setValue(value); } };
    put("Next block", yes ? "Yes" : "Can't host"); put("Next block changed", today_()); put("School's message", (answer === SCHOOL[1] ? "Something needs to change: " : "") + note.replace(/^'/, ""));
  });
  log_("feedback: school answered", c.clubId + ": " + answer);
  alert_(c.name + (yes ? " can host the next block" : " can't host the next block"), "<p><b>" + esc_(c.name) + "</b> answered: <b>" + esc_(answer) + "</b></p>" + (note ? "<p>" + esc_(note) + "</p>" : "") +
    "<p>" + (yes ? "Open the Freewheelerz app and tap Set up the dates. Everything is filled in, ready for you to check." : "Open the Freewheelerz app to find these families a new place.") + "</p>");
  return { ok: true };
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
  try { closeFinished_(today_()); } catch (err) { log_("error (closing finished blocks)", String(err && err.stack || err)); }
  // Kept apart, so a fault in the emails can't stop the health check that would report it.
  try { sendDue_(today_(), hour_()); } catch (err) { log_("error (hourly emails)", String(err && err.stack || err)); }
  try { health_(today_(), hour_()); } catch (err) { log_("error (health check)", String(err && err.stack || err)); }
}

/** A block whose last session has been can't be booked any more, so nobody can pay for one that's over. */
function closeFinished_(today) {
  var sh = ss_().getSheetByName(TAB.clubs), rows = rows_(TAB.clubs);
  if (!rows.length) return;
  var at = sh.getDataRange().getValues()[0].indexOf("Open for booking (yes/no)") + 1;
  rows.forEach(function (r) {
    var dates = str_(r["Session dates (YYYY-MM-DD, comma separated)"]).match(/\d{4}-\d{2}-\d{2}/g);
    if (!dates || dates.sort().pop() >= today || !yes_(r["Open for booking (yes/no)"])) return;
    sh.getRange(r._row, at).setValue("no");
    log_("finished: booking closed", str_(r["Club ID"]) + " " + str_(r["Session ID"]));
  });
}

/** Every email already dealt with: sent, or failed as many times as we try. */
function sentKeys_() {
  var done = {};
  rows_(TAB.sent).forEach(function (r) { if (r["Result"] !== "FAILED" || Number(r["Tries"]) >= MAX_TRIES) done[str_(r["Email"])] = true; });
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

function sendDue_(today, hour) { return reading_(function () { return sendDueNow_(today, hour); }); }
function sendDueNow_(today, hour) {
  var url = setting_(S_URL), key = setting_(S_KEY), reminders = yes_(setting_(S_REMIND)), feedback = yes_(setting_(S_ON)) && !!url && !!key;
  if ((!reminders && !feedback) || hour < FIRST_HOUR || hour > LAST_HOUR) return 0;
  var endsOnly = /first/i.test(setting_(S_OFTEN)), done = sentKeys_(), reply = setting_(S_REPLY), queue = [];
  // Everything due is listed first, then sent in order of importance, so if the day's allowance runs short
  // it's the feedback question that waits, never a reminder or a coach's form.
  function add(priority, id, mail) { if (!done[id] && mail.to) { done[id] = true; queue.push({ p: priority, n: queue.length, id: id, mail: mail }); } }
  // A fault with one school is logged and the others carry on.
  function each(list, fn) { list.forEach(function (c) { try { fn(c); } catch (err) { log_("error (emails for " + c.name + ")", String(err && err.stack || err)); } }); }
  var paid = paid_(), all = clubs_();
  var reported = {};
  rows_(TAB.reports).forEach(function (r) { reported[str_(r["Club ID"]) + "|" + str_(r["Date"])] = true; });
  each(all, function (c) {
    var mine = paid.filter(function (b) { return str_(b["Club ID"]) === c.clubId; }), n = c.dates.length;
    c.dates.forEach(function (d, i) {
      // Two days before, or the day before if that run was missed.
      if (reminders && today < d && today >= addDays_(d, -REMIND_DAYS)) mine.forEach(function (b) {
        if (new Date() - new Date(b["Paid at"] || b["Created"]) < 864e5) return; // they've only just had their confirmation
        add(1, "reminder " + d + " " + str_(b["Booking ID"]), reminder_(c, b, d, i, n));
      });
      if (reminders && i === 0 && today < d && today >= addDays_(d, -REMIND_DAYS)) add(1, "school " + c.clubId, schoolNote_(c, mine));
      if (!feedback) return;
      var again = today === addDays_(d, 1) && hour >= 10 && !reported[c.clubId + "|" + d]; // no report by the next morning: one nudge
      if (!again && (today !== d || hour < endHour_(c))) return;
      var link = url + "?c=" + encodeURIComponent(c.clubId) + "&d=" + d + "&k=" + token_("coach|" + c.clubId + "|" + d);
      if (again) {
        add(2, "coachagain " + c.clubId + " " + d, { to: c.coachEmail, subject: "Yesterday's report for " + c.name,
          htmlBody: "<p>Hi" + (c.coachName ? " " + esc_(c.coachName.split(" ")[0]) : "") + ",</p><p>We haven't had your report for Freewheelerz at " + esc_(c.name) + " yesterday yet. It only takes a minute, and we need it in case a parent or the school asks us anything.</p>" + button_(link, "Fill in the report") + "<p>Thanks,<br>Freewheelerz</p>" });
        return;
      }
      add(2, "coach " + c.clubId + " " + d, { to: c.coachEmail, subject: "How did " + c.name + " go today?",
        htmlBody: "<p>Hi" + (c.coachName ? " " + esc_(c.coachName.split(" ")[0]) : "") + ",</p><p>Thanks for running Freewheelerz at " + esc_(c.name) +
          " today. Please fill in this short form. It takes about a minute.</p>" + button_(link, "Fill in today's report") +
          "<p>If a child was hurt or you're worried about one, please ring Phil as well, and tell the school.</p><p>The link works for " + REPORT_DAYS + " days. Please don't forward it, as it shows children's first names.</p>" });
      if (endsOnly && i !== 0 && i !== n - 1) return;
      mine.forEach(function (b) {
        var id = str_(b["Booking ID"]);
        if (done["stop " + id]) return;
        add(4, "parent " + d + " " + id, ask_(c, b, d, i === n - 1, url));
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
    add(3, (tell ? "nextblock " : "followup ") + next.clubId + " " + str_(b["Booking ID"]), { to: str_(b["Parent email"]),
      subject: tell ? "Booking is open for the next Freewheelerz block" : who + (kidsOf_(b).length > 1 ? " aren't" : " isn't") + " booked in for the next block yet",
      htmlBody: "<p>Hi " + firstName_(b) + ",</p><p>" + (tell ? "You asked us to tell you when booking opened for the next block. It's open now."
          : "Thanks for your feedback. You said you'd like " + esc_(who) + " to carry on with Freewheelerz, but we can't see a booking yet, so there isn't a place saved.") +
        "</p><p>The next block starts on <b>" + esc_(niceDate_(next.dates[0])) + "</b> at " + esc_(place) + ".</p>" + button_(bookingUrl_(next), "Book the next block") +
        "<p>" + (tell ? "Any questions, just reply to this email." : "If you've changed your mind or have already booked, there's nothing you need to do. We won't ask again.") + "</p><p>Thanks,<br>Freewheelerz</p>" });
  });
  // Prompts to Phil about each school's next block. The app's first screen shows the same thing, with the email to send.
  each(all, function (c) {
    var last = c.dates[c.dates.length - 1], from = addDays_(last, -ASK_DAYS);
    if (from < c.dates[0]) from = c.dates[0];
    if (today > last || laterBlocks_(all, c).length) return;
    if (!c.next && today >= from) add(0, "ask " + c.clubId, { to: reply, subject: "Time to ask " + c.name + " about the next block",
      htmlBody: "<p>The last session at <b>" + esc_(c.name) + "</b> is on " + esc_(niceDate_(last)) + ". Please ask the school now if it can host another block and which dates suit.</p>" +
        "<p>Open the Freewheelerz app: the email to send is ready on the first screen. If they can't host, this leaves time to find the families somewhere else.</p>" });
    if (c.next === "Emailed" && c.nextOn && key && url && today >= addDays_(c.nextOn, CHASE_DAYS)) add(1, "askagain " + c.clubId, { to: c.contactEmail, subject: "Freewheelerz at " + c.name + ": can we carry on?",
      htmlBody: "<p>Hi" + (c.contact ? " " + esc_(c.contact.split(",")[0]) : "") + ",</p><p>I know how busy school is, so this is just a quick nudge. Would you be happy to host another block of Freewheelerz after " + esc_(niceDate_(last)) + "? One tap is all we need, so we can let parents know.</p>" +
        button_(url + "?h=" + encodeURIComponent(c.clubId) + "&k=" + token_("school|" + c.clubId), "Answer in one tap") + "<p>Thanks,<br>Phil<br>Freewheelerz</p>" });
    if ((c.next === "Emailed" || c.next === "Asked") && c.nextOn && today >= addDays_(c.nextOn, RING_DAYS)) add(0, "chase " + c.clubId, { to: reply, subject: "No reply yet from " + c.name + " about the next block",
      htmlBody: "<p>You asked <b>" + esc_(c.name) + "</b> about the next block on " + esc_(niceDate_(c.nextOn)) + " and there's no answer yet. It's worth ringing them, as the last session is on " + esc_(niceDate_(last)) + ". Their number is in the Freewheelerz app.</p>" });
  });
  return sendQueue_(queue, reply, today);
}

/** Sends what's due, most important first. Each one is noted BEFORE it goes, so nobody can get it twice. */
function sendQueue_(queue, reply, today) {
  var sh = tab_(TAB.sent, SENT_HEADERS), old = {}, count = 0, next = sh.getLastRow() + 1;
  rows_(TAB.sent).forEach(function (r) { old[str_(r["Email"])] = { row: r._row, tries: Number(r["Tries"]) || 0 }; });
  queue.sort(function (a, z) { return a.p - z.p || a.n - z.n; }).forEach(function (q) {
    if (MailApp.getRemainingDailyQuota() <= KEEP_QUOTA) return; // the rest go in the next hour, or tomorrow for a reminder
    var was = old[q.id] || { row: next++, tries: 0 }, tries = was.tries + 1;
    sh.getRange(was.row, 1, 1, 4).setValues([[q.id, new Date(), "", tries]]);
    q.mail.name = "Freewheelerz"; q.mail.replyTo = reply;
    try { MailApp.sendEmail(q.mail); count++; }
    catch (err) { sh.getRange(was.row, 3).setValue("FAILED"); log_("email not sent", q.id + " (try " + tries + "): " + String(err && err.message || err)); }
  });
  if (count) log_("feedback: emails sent", count + " on " + today);
  return count;
}

/** To the school, two days before a block starts: the numbers and how the handover works. No children's names. */
function schoolNote_(c, bookings) {
  var kids = kids_(c.clubId), total = kids.length;
  return { to: c.contactEmail, subject: "Freewheelerz starts on " + niceDate_(c.dates[0]),
    htmlBody: "<p>Hi" + (c.contact ? " " + esc_(c.contact.split(",")[0]) : "") + ",</p><p>Freewheelerz starts at " + esc_(c.name) + " on <b>" + esc_(niceDate_(c.dates[0])) + "</b>. So far " + total + (total === 1 ? " child is" : " children are") + " booked:</p><ul>" +
      c.sessions.map(function (s) { return "<li><b>" + esc_(s.time) + ":</b> " + kids.filter(function (k) { return k.sessionId === s.id; }).length + "</li>"; }).join("") + "</ul>" +
      (c.coachName ? "<p><b>Coach:</b> " + esc_(c.coachName) + "</p>" : "") + (c.arrival ? "<p><b>Arrival and collection:</b> " + esc_(c.arrival) + "</p>" : "") +
      "<p>The last session of this block is on " + esc_(niceDate_(c.dates[c.dates.length - 1])) + ". If anything changes at school, such as the space not being free, please reply to this email as soon as you can so we can tell parents.</p><p>Thank you for hosting us.<br>Freewheelerz</p>" };
}

// ---------------------------------------------------------------------------
// Health check: is everything still working?
// ---------------------------------------------------------------------------

/** Every hour. Lists anything that needs Phil, for the top of the app, and emails him once about each thing. */
function health_(today, hour) {
  var found = reading_(function () { return problems_(today, hour); });
  var urgent = found.some(function (p) { return p.urgent; });
  setCheck_("Health check", !found.length, JSON.stringify(found.slice(0, 40)));
  var reply = setting_(S_REPLY), done = sentKeys_(), queue = [];
  // Urgent things are emailed again each day until they're put right; the rest once.
  var fresh = found.filter(function (p) { p.key = "problem " + (p.urgent ? today + " " : "") + p.text.slice(0, 120); return !done[p.key]; });
  if (reply && fresh.length && hour >= 7 && hour <= 21) {
    try {
      MailApp.sendEmail({ to: reply, replyTo: reply, name: "Freewheelerz", subject: (urgent ? "URGENT: " : "") + "Freewheelerz needs you to check " + (fresh.length === 1 ? "one thing" : fresh.length + " things"),
        htmlBody: "<ul>" + fresh.map(function (p) { return "<li><b>" + esc_(p.text) + "</b><br>" + esc_(p.fix) + "</li>"; }).join("") + "</ul><p>The same list is at the top of the Freewheelerz app. It clears by itself once each thing is put right.</p>" });
      var sh = tab_(TAB.sent, SENT_HEADERS);
      fresh.forEach(function (p) { sh.appendRow([p.key, new Date(), "", 1]); });
    } catch (err) { log_("email not sent", "health check: " + String(err && err.message || err)); }
  }
  if (reply && hour === FIRST_HOUR && new Date(today + "T12:00:00Z").getUTCDay() === 1 && !done["week " + today]) {
    queue.push({ p: 0, n: 0, id: "week " + today, mail: reading_(function () { return weekEmail_(today, found, reply); }) });
    sendQueue_(queue, reply, today);
  }
  return found;
}

function setCheck_(name, ok, details) {
  var sh = tab_(TAB.checks, CHECK_HEADERS), old = rows_(TAB.checks).filter(function (r) { return r["Check"] === name; })[0];
  sh.getRange(old ? old._row : sh.getLastRow() + 1, 1, 1, 4).setValues([[name, new Date(), ok ? "Yes" : "No", details]]);
}

/** Each problem says what's wrong, what to do, and whether it can wait. */
function problems_(today, hour) {
  var out = [], now = new Date(), tomorrow = addDays_(today, 1);
  function add(urgent, text, fix) { out.push({ urgent: urgent, text: text, fix: fix }); }
  function part(name, fn) { try { fn(); } catch (err) { log_("error (health check: " + name + ")", String(err)); add(false, "The " + name + " check couldn't run.", "Tell Claude: the Freewheelerz " + name + " check is failing."); } }
  function hoursSince(v) { return (now - new Date(v)) / 36e5; }
  var all = clubs_(), bookings = rows_(TAB.bookings), children = rows_(TAB.children), paid = paid_(), byId = {}, kidsOf = {};
  bookings.forEach(function (b) { byId[str_(b["Booking ID"])] = b; });
  children.forEach(function (k) { var id = str_(k["Booking ID"]); (kidsOf[id] = kidsOf[id] || []).push(k); });
  function phone(b) { return str_(b["Parent name"]) + " (" + str_(b["Parent mobile"]) + ")"; }

  part("bookings and payments", function () {
    var checks = {};
    rows_(TAB.checks).forEach(function (r) { checks[str_(r["Check"])] = r; });
    var job = checks["Bookings job"], pay = checks["Payments check"];
    if (!job || hoursSince(job["Last run"]) > 1) add(true, "The job that confirms payments " + (job ? "stopped on " + Utilities.formatDate(new Date(job["Last run"]), TZ, "d MMM 'at' HH:mm") : "hasn't reported in") + ".", "New bookings may not be confirmed. Tell Claude: the Freewheelerz bookings job has stopped.");
    if (!pay || hoursSince(pay["Last run"]) > 4) add(false, "Payments haven't been compared with Stripe " + (pay ? "for over 4 hours" : "yet") + ".", "Tell Claude: the Freewheelerz payments check has stopped.");
    else if (!yes_(pay["OK"])) add(true, str_(pay["Details"]), "Look up the booking in the app and in Stripe, and ring the parent if their place isn't confirmed.");
    bookings.forEach(function (b) {
      var id = str_(b["Booking ID"]), s = b["Status"], kids = kidsOf[id] || [];
      if (!id) return;
      if (s === "HELD" && hoursSince(b["Hold expires"]) > 2) add(true, "Booking " + id + " is stuck on 'paying now'.", "Check in Stripe whether " + phone(b) + " has paid.");
      if (s !== "PAID" && s !== "PART REFUNDED") return;
      if (!b["Emails sent"] && hoursSince(b["Paid at"]) > 1) add(true, "The confirmation email hasn't gone to " + phone(b) + ".", "Their place is booked (" + id + "). Ring them, and check their email address.");
      if (kids.length !== Number(b["Children"])) add(true, "Booking " + id + " should have " + b["Children"] + " children but " + kids.length + " are listed.", "Check the Children tab against the booking, and ring " + phone(b) + " if unsure.");
    });
  });
  part("places", function () {
    all.forEach(function (c) {
      if (c.dates[c.dates.length - 1] < today) return;
      var seen = {}, on = children.filter(function (k) { var b = byId[str_(k["Booking ID"])]; return str_(k["Club ID"]) === c.clubId && b && (b["Status"] === "PAID" || b["Status"] === "PART REFUNDED"); });
      c.sessions.forEach(function (s) {
        var n = on.filter(function (k) { return str_(k["Session ID"]) === s.id; }).length;
        if (s.places && n > s.places) add(true, c.name + " " + s.name + " has " + n + " children for " + s.places + " places.", "Move a child to the other session in the app, or add places if the coach has the bikes.");
      });
      on.forEach(function (k) {
        var who = str_(k["First name"]) + " " + str_(k["Surname"]), key = who.toLowerCase() + "|" + str_(k["Date of birth"]);
        if (seen[key]) add(false, who + " is booked twice at " + c.name + ".", "Ring the parent, then refund one booking in Stripe.");
        seen[key] = true;
        if (!c.sessions.some(function (s) { return s.id === str_(k["Session ID"]); })) add(true, who + " isn't in a session that exists at " + c.name + ".", "Open their booking in the app and move them to the right session.");
      });
    });
  });
  part("school set-up", function () {
    var seen = {}, rows = rows_(TAB.clubs);
    rows.forEach(function (r) {
      var id = str_(r["Club ID"]), name = str_(r["Club name"]) || id, key = id + "|" + str_(r["Session ID"]);
      if (!id) return;
      var dates = str_(r["Session dates (YYYY-MM-DD, comma separated)"]).split(",").map(function (d) { return d.trim(); }).filter(Boolean), good = dates.filter(function (d) { return /^\d{4}-\d{2}-\d{2}$/.test(d); });
      if (!good.length || good.length !== dates.length) add(true, name + " has a missing or mistyped date.", "Until it's right, reminders and registers for that date won't go. Correct it on the school's page.");
      if (good.length && good.slice().sort().pop() < today) { if (yes_(r["Open for booking (yes/no)"])) add(true, name + " has finished but is still open for booking.", "Close it on the school's page so nobody pays for it."); return; }
      if (seen[key]) add(true, name + " has two sessions with the same ID.", "Tell Claude: two Freewheelerz sessions share an ID."); seen[key] = true;
      if (!(Number(r["Places"]) > 0) || !(Number(r["Price per session (£)"]) > 0)) add(true, name + " " + str_(r["Session name"]) + " has no places or price.", "Correct it on the school's page, under Times, prices.");
      if (!/(\d{1,2})(?:[.:](\d{2}))?\s*(am|pm)?\s*$/i.test(str_(r["Time"]))) add(false, name + " " + str_(r["Session name"]) + " has a time the app can't read: " + str_(r["Time"]) + ".", "Write it like 3.30–4.10pm.");
    });
    all.forEach(function (c) {
      var first = c.dates[0], last = c.dates[c.dates.length - 1];
      if (last < today || first > addDays_(today, 14)) return;
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.coachEmail)) add(true, c.name + " has no coach's email.", "The register can't be sent. Add it on the school's page, under Contact, notes.");
      if (!c.contactEmail) add(false, c.name + " has no school contact email.", "The school won't be told about the start or any changes. Add it on the school's page, under Contact, notes.");
    });
  });
  part("emails", function () {
    var sent = {}, failed = [];
    rows_(TAB.sent).forEach(function (r) { var id = str_(r["Email"]); if (r["Result"] === "FAILED") { if (Number(r["Tries"]) >= MAX_TRIES && hoursSince(r["Sent"]) < 72) failed.push(id); } else sent[id] = true; });
    failed.forEach(function (id) {
      var b = byId[id.split(" ").pop()];
      add(true, "An email couldn't be sent to " + (b ? phone(b) : id) + ".", b ? "It was tried " + MAX_TRIES + " times (" + id.split(" ")[0] + "). Ring them, and check their email address." : "Tell Claude: a Freewheelerz email keeps failing (" + id + ").");
    });
    if (yes_(setting_(S_REMIND)) && hour >= 12) all.forEach(function (c) {
      if (c.dates.indexOf(tomorrow) < 0) return;
      var missing = paid.filter(function (b) { return str_(b["Club ID"]) === c.clubId && hoursSince(b["Paid at"] || b["Created"]) > 48 && !sent["reminder " + tomorrow + " " + str_(b["Booking ID"])]; });
      if (missing.length) add(true, missing.length + (missing.length === 1 ? " parent hasn't" : " parents haven't") + " had a reminder for tomorrow's session at " + c.name + ".", "Use Message parents on the school's page to remind them.");
    });
    var log = rows_(TAB.log).slice(-400);
    if (hour >= 9) all.forEach(function (c) {
      if (c.dates.indexOf(today) < 0) return;
      if (!log.some(function (r) { return r["What"] === "register sent" && str_(r["Details"]).indexOf(c.name + " " + today) === 0; }))
        add(true, "The coach hasn't been sent today's register for " + c.name + ".", "Open Registers in the app, then print it or show it to " + (c.coachName || "the coach") + ".");
    });
    var errors = log.filter(function (r) { return /^error|FAILED/.test(str_(r["What"])) && hoursSince(r["Time"]) < 24; });
    if (errors.length) add(false, errors.length + (errors.length === 1 ? " error was" : " errors were") + " logged in the last day.", "The system carried on. Tell Claude: check the Freewheelerz log (latest: " + str_(errors[errors.length - 1]["What"]) + ").");
    var need = all.reduce(function (n, c) {
      var mine = paid.filter(function (b) { return str_(b["Club ID"]) === c.clubId; }).length, later = addDays_(tomorrow, REMIND_DAYS);
      return n + (c.dates.indexOf(tomorrow) >= 0 ? mine + 1 : 0) + (c.dates.indexOf(later) >= 0 ? mine : 0);
    }, 0), spare = MailApp.getRemainingDailyQuota();
    if (spare <= 10) add(true, "Google's email allowance for today is nearly used up.", "Confirmations may be delayed until tomorrow. If this happens again, it's time for a paid Google account.");
    if (need > 65 && spare <= 100) add(false, "Tomorrow needs about " + need + " emails, which is close to or over Google's free limit of 100 a day.", "Reminders go first, then feedback. It's time for a paid Google account, which allows far more.");
  });
  part("coach reports", function () {
    if (!yes_(setting_(S_ON))) return;
    var have = {};
    rows_(TAB.reports).forEach(function (r) { have[str_(r["Club ID"]) + "|" + str_(r["Date"])] = true; });
    all.forEach(function (c) { c.dates.forEach(function (d) {
      if (d <= addDays_(today, -3) && d >= addDays_(today, -REPORT_DAYS) && !have[c.clubId + "|" + d]) add(false, "No coach report yet for " + c.name + " on " + niceDate_(d) + ".", "Copy the coach's link from the Feedback tab and send it to " + (c.coachName || "them") + ".");
    }); });
  });
  if (hour % 3 === 0) part("booking page", function () {
    var open = {};
    all.forEach(function (c) { c.sessions.forEach(function (s) { if (s.open) open[c.clubId + "|" + s.id] = true; }); });
    var problem = bookingPage_(open);
    if (problem) add(true, problem, "Parents may not be able to book. Try the booking page yourself, and tell Claude if it doesn't open.");
    setCheck_("Booking page", !problem, problem);
  }); else part("booking page", function () { // between tests, keep showing the last result
    var last = rows_(TAB.checks).filter(function (r) { return r["Check"] === "Booking page"; })[0];
    if (last && !yes_(last["OK"])) add(true, str_(last["Details"]), "Parents may not be able to book. Try the booking page yourself, and tell Claude if it doesn't open.");
  });
  return out.sort(function (a, z) { return (z.urgent ? 1 : 0) - (a.urgent ? 1 : 0); });
}

/** Opens the real booking page and asks the real booking system what's open. Says what's wrong, or "". */
function bookingPage_(open) {
  var get = function (url) { // tried twice, so a moment's blip doesn't raise an alarm
    for (var i = 0; i < 2; i++) { try { var r = UrlFetchApp.fetch(url, { muteHttpExceptions: true }); if (r.getResponseCode() === 200) return r.getContentText(); } catch (err) { /* try once more */ } if (!i) Utilities.sleep(3000); }
    return "";
  };
  if (!get(SITE + "/freewheelerz/book/")) return "The booking page on the website isn't opening.";
  var data;
  try { data = JSON.parse(get(BOOKING_API + "?action=sessions")); } catch (err) { data = null; }
  if (!data || !data.ok) return "The booking system isn't answering.";
  var shown = {};
  (data.clubs || []).forEach(function (c) { (c.sessions || []).forEach(function (s) { if (s.open) shown[c.clubId + "|" + s.sessionId] = true; }); });
  return Object.keys(open).some(function (k) { return !shown[k]; }) ? "A session that should be open for booking isn't showing as open." : "";
}

/** Monday morning: the week ahead on one screen. If it doesn't arrive, that's a sign in itself. */
function weekEmail_(today, found, reply) {
  var end = addDays_(today, 6), lines = [];
  clubs_().forEach(function (c) { c.dates.forEach(function (d) {
    if (d >= today && d <= end) lines.push({ d: d, t: "<li><b>" + esc_(niceDate_(d)) + ":</b> " + esc_(c.name) + ", " + kids_(c.clubId).length + " children" + (c.coachName ? ", coach " + esc_(c.coachName) : "") + "</li>" });
  }); });
  lines.sort(function (a, z) { return a.d < z.d ? -1 : 1; });
  return { to: reply, subject: "Freewheelerz this week: " + (lines.length ? lines.length + (lines.length === 1 ? " session day" : " session days") : "no sessions"),
    htmlBody: (lines.length ? "<ul>" + lines.map(function (l) { return l.t; }).join("") + "</ul>" : "<p>No clubs are running this week.</p>") +
      (found.length ? "<p><b>To check:</b></p><ul>" + found.map(function (p) { return "<li>" + esc_(p.text) + "</li>"; }).join("") + "</ul>" : "<p>All the checks have passed: bookings, payments, emails, registers and the booking page.</p>") +
      "<p>You get this every Monday morning. If it ever doesn't come, open the app to see whether the checks have stopped.</p>" };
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
