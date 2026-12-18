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
var TAB = { clubs: "Clubs", bookings: "Bookings", children: "Children", settings: "Settings", log: "Log" };
var TZ = "Europe/London";
var SITE = "https://proridecoaching.co.uk";
var ADMIN_USERS_SETTING = "Admin app users (comma separated emails)";
var DEFAULT_COACH_EMAIL = "admin@proridecoaching.co.uk";

var CLUB_HEADERS = [
  "Club ID", "Club name", "Venue", "Address", "Day", "Session dates (YYYY-MM-DD, comma separated)",
  "Session ID", "Session name", "Time", "Ages", "Year groups", "Places",
  "Price per session (£)", "Sibling price per session (£)", "Open for booking (yes/no)", "Coach email"
];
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
    clubs: clubs, recent: recent };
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
  return { ok: true, today: Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd"), yearGroups: YEAR_GROUPS, days: DAYS,
    defaultCoachEmail: DEFAULT_COACH_EMAIL, clubs: groupClubs_() };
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
