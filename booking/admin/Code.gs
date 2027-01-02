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

var PAGE_HTML = "__PAGE_HTML__";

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
