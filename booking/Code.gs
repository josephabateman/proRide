/**
 * Freewheelerz booking system (Google Apps Script)
 * ------------------------------------------------
 * Lives inside the private "Freewheelerz bookings" Google Sheet
 * (Extensions → Apps Script). It:
 *   - tells the website how many places are left in each session,
 *   - checks a booking, holds the places for 30 minutes and creates a
 *     Stripe Checkout payment page,
 *   - confirms payments by asking Stripe directly (never trusting the browser),
 *   - sends the parent's confirmation, a copy to Phil and the coach's register,
 *   - releases unpaid holds and marks refunds.
 *
 * Prices, places and dates come ONLY from the "Clubs" tab.
 * The Stripe secret key is kept in Script Properties (STRIPE_SECRET_KEY),
 * typed in by Phil. It is never in this file, the website or the chat.
 *
 * First-time set-up: run setup() once from the editor (see the guide).
 */

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

var TAB = { clubs: "Clubs", bookings: "Bookings", children: "Children", settings: "Settings", log: "Log", checks: "Checks" };
var HOLD_MINUTES = 32;          // places are held while the parent pays: a little longer than
                                // Stripe's payment page (31 min), so a late payment never finds its place gone
var STRIPE_EXPIRY_MINUTES = 31; // Stripe's minimum is 30 minutes from creation
var TZ = "Europe/London";

var CLUB_HEADERS = [
  "Club ID", "Club name", "Venue", "Address", "Day", "Session dates (YYYY-MM-DD, comma separated)",
  "Session ID", "Session name", "Time", "Ages", "Year groups", "Places",
  "Price per session (£)", "Sibling price per session (£)", "Open for booking (yes/no)", "Coach email"
];
var BOOKING_HEADERS = [
  "Booking ID", "Created", "Status", "Hold expires", "Club ID", "Parent name", "Parent email", "Parent mobile",
  "Emergency contact", "Emergency phone", "Children", "Total (£)", "Stripe checkout", "Stripe payment",
  "Paid at", "Refunded (£)", "Terms agreed", "Mode", "Emails sent"
];
var CHILD_HEADERS = [
  "Booking ID", "Child", "Club ID", "Session ID", "First name", "Surname", "Date of birth", "School",
  "Year group", "Medical / additional needs", "Tall for age?", "Photo permission", "Price (£)", "Status"
];
var SETTING_ROWS = [
  ["Website", "https://proridecoaching.co.uk"],
  ["Parents' email (replies go here)", "freewheelerzclub@gmail.com"],
  ["Copy of each booking to", "admin@proridecoaching.co.uk"],
  ["Allow LIVE payments (yes/no)", "no"],
  ["Register email time (hour, 0-23)", "7"]
];

var YEAR_GROUPS = ["Not at school yet", "Nursery", "Reception", "Year 1", "Year 2"];

// ---------------------------------------------------------------------------
// One-off set-up
// ---------------------------------------------------------------------------

/** Run once from the editor. Safe to run again: it never deletes data. */
function setup() {
  var ss = SpreadsheetApp.getActive();
  ensureTab_(ss, TAB.clubs, CLUB_HEADERS);
  ensureTab_(ss, TAB.bookings, BOOKING_HEADERS);
  ensureTab_(ss, TAB.children, CHILD_HEADERS);
  ensureTab_(ss, TAB.log, ["Time", "What", "Details"]);

  var settings = ensureTab_(ss, TAB.settings, ["Setting", "Value"]);
  if (settings.getLastRow() < 2) {
    settings.getRange(2, 1, SETTING_ROWS.length, 2).setValues(SETTING_ROWS);
  }

  var clubs = ss.getSheetByName(TAB.clubs);
  if (clubs.getLastRow() < 2) {
    var dates = "2027-01-11, 2027-01-18, 2027-01-25, 2027-02-01, 2027-02-08";
    var common = ["cottingley-2027-1", "Cottingley", "Cottingley Village Primary School",
      "Cottingley Moor Road, Bingley BD16 1SY (in the large hall)", "Monday", dates];
    clubs.getRange(2, 1, 2, CLUB_HEADERS.length).setValues([
      common.concat(["S1", "Session 1", "3.30–4.10pm", "For younger riders: Nursery",
        "Nursery", 15, 8, 7, "yes", "admin@proridecoaching.co.uk"]),
      common.concat(["S2", "Session 2", "4.15–4.55pm", "For older riders: Reception and Year 1",
        "Reception, Year 1", 15, 8, 7, "yes", "admin@proridecoaching.co.uk"])
    ]);
    clubs.getRange("F:F").setNumberFormat("@"); // keep dates as plain text
  }

  // Timed jobs: tidy up every 5 minutes, registers every morning.
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("everyFiveMinutes").timeBased().everyMinutes(5).create();
  ScriptApp.newTrigger("sendTodaysRegisters").timeBased().atHour(Number(setting_("Register email time (hour, 0-23)")) || 7)
    .everyDays(1).inTimezone(TZ).create();
  ScriptApp.newTrigger("checkPayments").timeBased().everyHours(1).create();

  log_("setup", "Tabs checked and timed jobs created");
  return "Set-up done";
}

function ensureTab_(ss, name, headers) {
  var sh = ss.getSheetByName(name) || ss.insertSheet(name);
  var current = sh.getLastRow() === 0 ? [] : sh.getRange(1, 1, 1, headers.length).getValues()[0];
  // Write the headings if the tab is new, or bring them up to date after a script update.
  // Only row 1 is touched: bookings below it are never changed.
  if (current.join("|") !== headers.join("|")) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight("bold").setBackground("#D3EDF9");
    sh.setFrozenRows(1);
  }
  return sh;
}

// ---------------------------------------------------------------------------
// Web app entry points
// ---------------------------------------------------------------------------

function doGet(e) {
  var p = (e && e.parameter) || {};
  try {
    if (p.action === "sessions") return json_(publicSessions_());
    if (p.action === "confirm") return json_(confirmFromReturn_(p.session_id));
    if (p.action === "cancel") return json_(cancelHold_(p.booking));
    return json_({ ok: true, service: "Freewheelerz bookings" });
  } catch (err) {
    log_("error (GET " + p.action + ")", String(err && err.stack || err));
    return json_({ ok: false, error: "Something went wrong. Please try again, or email us." });
  }
}

function doPost(e) {
  var body;
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
  } catch (err) {
    return json_({ ok: false, error: "Bad request" });
  }
  try {
    // Stripe webhook (optional extra; the timed job does the same work).
    // Its contents are NOT trusted: only the event ID is used, and the event
    // is fetched from Stripe with the secret key.
    if (body.object === "event" && /^evt_/.test(body.id || "")) {
      handleStripeEvent_(stripe_("get", "/v1/events/" + encodeURIComponent(body.id)));
      return ContentService.createTextOutput("ok");
    }
    if (body.action === "book") return json_(createBooking_(body));
    return json_({ ok: false, error: "Unknown request" });
  } catch (err) {
    log_("error (POST)", String(err && err.stack || err));
    var msg = err && err.userMessage ? err.userMessage : "Something went wrong and you have not been charged. Please try again, or email us.";
    return json_({ ok: false, error: msg });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function userError_(msg) {
  var e = new Error(msg);
  e.userMessage = msg;
  return e;
}

// ---------------------------------------------------------------------------
// Reading the Sheet
// ---------------------------------------------------------------------------

function rows_(tabName) {
  var sh = SpreadsheetApp.getActive().getSheetByName(tabName);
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

function yes_(v) { return String(v).trim().toLowerCase() === "yes"; }

function clubSessions_() {
  return rows_(TAB.clubs).filter(function (r) { return r["Club ID"] && r["Session ID"]; }).map(function (r) {
    var dates = String(r["Session dates (YYYY-MM-DD, comma separated)"]).split(",")
      .map(function (s) { return s.trim(); }).filter(Boolean);
    return {
      clubId: String(r["Club ID"]).trim(), clubName: r["Club name"], venue: r["Venue"], address: r["Address"],
      day: r["Day"], dates: dates, sessionId: String(r["Session ID"]).trim(), sessionName: r["Session name"],
      time: r["Time"], ages: r["Ages"],
      yearGroups: String(r["Year groups"]).split(",").map(function (s) { return s.trim(); }).filter(Boolean),
      places: Number(r["Places"]) || 0, price: Number(r["Price per session (£)"]) || 0,
      siblingPrice: Number(r["Sibling price per session (£)"]) || 0,
      open: yes_(r["Open for booking (yes/no)"]), coachEmail: String(r["Coach email"]).trim()
    };
  });
}

/** Places taken = paid children + children in holds that haven't expired. */
function placesTaken_() {
  var now = new Date();
  var bookings = {};
  rows_(TAB.bookings).forEach(function (b) { bookings[b["Booking ID"]] = b; });
  var taken = {};
  rows_(TAB.children).forEach(function (c) {
    var b = bookings[c["Booking ID"]];
    if (!b) return;
    var counts = b["Status"] === "PAID" || b["Status"] === "PART REFUNDED" ||
      (b["Status"] === "HELD" && new Date(b["Hold expires"]) > now);
    if (!counts) return;
    var key = c["Club ID"] + "|" + c["Session ID"];
    taken[key] = (taken[key] || 0) + 1;
  });
  return taken;
}

function publicSessions_() {
  var taken = placesTaken_();
  var clubs = {};
  clubSessions_().forEach(function (s) {
    if (!clubs[s.clubId]) {
      clubs[s.clubId] = { clubId: s.clubId, clubName: s.clubName, venue: s.venue, address: s.address,
        day: s.day, dates: s.dates, sessions: [] };
    }
    var left = Math.max(0, s.places - (taken[s.clubId + "|" + s.sessionId] || 0));
    clubs[s.clubId].sessions.push({ sessionId: s.sessionId, name: s.sessionName, time: s.time, ages: s.ages,
      yearGroups: s.yearGroups, placesLeft: left, open: s.open && left > 0, closed: !s.open,
      pricePerSession: s.price, siblingPricePerSession: s.siblingPrice, sessions: s.dates.length });
  });
  return { ok: true, mode: stripeMode_(), yearGroups: YEAR_GROUPS,
    clubs: Object.keys(clubs).map(function (k) { return clubs[k]; }) };
}

// ---------------------------------------------------------------------------
// Making a booking
// ---------------------------------------------------------------------------

function clean_(v, max) { return String(v == null ? "" : v).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max || 200); }

function validate_(body) {
  var p = body.parent || {}, em = body.emergency || {};
  var parent = { name: clean_(p.name, 100), email: clean_(p.email, 200).toLowerCase(), mobile: clean_(p.mobile, 30) };
  var emergency = { name: clean_(em.name, 100), phone: clean_(em.phone, 30) };
  if (!parent.name) throw userError_("Please enter your name.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(parent.email)) throw userError_("Please enter a valid email address.");
  if (parent.mobile.replace(/\D/g, "").length < 10) throw userError_("Please enter your mobile number.");
  if (!emergency.name || emergency.phone.replace(/\D/g, "").length < 10)
    throw userError_("Please enter an emergency contact name and phone number.");
  if (emergency.phone.replace(/\D/g, "") === parent.mobile.replace(/\D/g, ""))
    throw userError_("The emergency contact needs to be someone who won't be at the session, with a different phone number.");
  if (body.agreeTerms !== true) throw userError_("Please tick the box to agree to the booking terms and privacy notice.");

  var kids = Array.isArray(body.children) ? body.children.slice(0, 6) : [];
  if (!kids.length) throw userError_("Please add at least one child.");
  var children = kids.map(function (c, i) {
    var k = {
      firstName: clean_(c.firstName, 50), surname: clean_(c.surname, 50), dob: clean_(c.dob, 10),
      school: clean_(c.school, 100), yearGroup: clean_(c.yearGroup, 30), sessionId: clean_(c.sessionId, 20),
      needs: clean_(c.needs, 1000), tall: c.tall === true, photos: c.photos === true
    };
    var label = "child " + (i + 1);
    if (!k.firstName || !k.surname) throw userError_("Please enter the first name and surname for " + label + ".");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(k.dob) || isNaN(new Date(k.dob))) throw userError_("Please enter a date of birth for " + k.firstName + ".");
    if (YEAR_GROUPS.indexOf(k.yearGroup) < 0) throw userError_("Please choose a year group for " + k.firstName + ".");
    if (k.yearGroup !== "Not at school yet" && !k.school) throw userError_("Please enter " + k.firstName + "'s school or nursery.");
    return k;
  });
  return { clubId: clean_(body.clubId, 50), parent: parent, emergency: emergency, children: children };
}

function createBooking_(body) {
  var b = validate_(body);
  var sessions = clubSessions_().filter(function (s) { return s.clubId === b.clubId; });
  if (!sessions.length) throw userError_("Sorry, that club isn't available.");
  var byId = {};
  sessions.forEach(function (s) { byId[s.sessionId] = s; });

  // Only the year groups this club's sessions are for (set in the Clubs tab) can book,
  // so the rules can't be got round by calling the booking system directly.
  var allowedYears = [];
  sessions.forEach(function (s) { s.yearGroups.forEach(function (y) { if (allowedYears.indexOf(y) < 0) allowedYears.push(y); }); });
  b.children.forEach(function (k) {
    if (allowedYears.indexOf(k.yearGroup) < 0)
      throw userError_("Sorry, " + k.firstName + " isn't in a year group this club is for (" + allowedYears.join(", ") + ").");
  });

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw userError_("Lots of people are booking right now. Please try again in a minute.");
  var bookingId, checkout;
  try {
    releaseExpiredHolds_();
    var taken = placesTaken_();
    var need = {};
    b.children.forEach(function (k) {
      var s = byId[k.sessionId];
      if (!s) throw userError_("Please choose a session for " + k.firstName + ".");
      if (!s.open) throw userError_(s.sessionName + " isn't open for booking.");
      need[k.sessionId] = (need[k.sessionId] || 0) + 1;
    });
    Object.keys(need).forEach(function (sid) {
      var s = byId[sid];
      var left = s.places - (taken[b.clubId + "|" + sid] || 0);
      if (need[sid] > left) {
        throw userError_(left <= 0
          ? "Sorry, " + s.sessionName + " is now full. Email us to join the waiting list."
          : "Sorry, " + s.sessionName + " only has " + left + " place" + (left === 1 ? "" : "s") + " left.");
      }
    });

    // Prices come only from the Sheet. First child full price, brothers and sisters the sibling price.
    var lineItems = b.children.map(function (k, i) {
      var s = byId[k.sessionId];
      var perSession = i === 0 ? s.price : s.siblingPrice;
      return { child: k, session: s, pence: Math.round(perSession * 100) * s.dates.length };
    });
    var totalPence = lineItems.reduce(function (t, li) { return t + li.pence; }, 0);
    if (totalPence <= 0) throw userError_("Sorry, that club isn't available.");

    bookingId = "FW-" + Utilities.getUuid().slice(0, 8).toUpperCase();
    var now = new Date();
    var holdUntil = new Date(now.getTime() + HOLD_MINUTES * 60000);
    var site = setting_("Website").replace(/\/+$/, "");
    var first = sessions[0];

    var form = {
      mode: "payment",
      client_reference_id: bookingId,
      customer_email: b.parent.email,
      expires_at: String(Math.floor(now.getTime() / 1000) + STRIPE_EXPIRY_MINUTES * 60),
      success_url: site + "/freewheelerz/booked/?session_id={CHECKOUT_SESSION_ID}",
      cancel_url: site + "/freewheelerz/book/?cancelled=" + bookingId,
      "metadata[booking_id]": bookingId,
      "payment_intent_data[metadata][booking_id]": bookingId,
      "payment_intent_data[statement_descriptor_suffix]": "FREEWHEELERZ",
      "payment_intent_data[description]": "Freewheelerz " + first.clubName + " " + bookingId
    };
    lineItems.forEach(function (li, i) {
      var p = "line_items[" + i + "]";
      form[p + "[quantity]"] = "1";
      form[p + "[price_data][currency]"] = "gbp";
      form[p + "[price_data][unit_amount]"] = String(li.pence);
      form[p + "[price_data][product_data][name]"] =
        "Freewheelerz " + li.session.clubName + ", " + li.session.sessionName + ": " + li.child.firstName;
      form[p + "[price_data][product_data][description]"] =
        li.session.dates.length + " sessions, " + li.session.day + "s " + li.session.time +
        (i === 0 ? "" : " (brother/sister price)");
    });
    checkout = stripe_("post", "/v1/checkout/sessions", form);

    var ss = SpreadsheetApp.getActive();
    ss.getSheetByName(TAB.bookings).appendRow([
      bookingId, now, "HELD", holdUntil, b.clubId, b.parent.name, b.parent.email, "'" + b.parent.mobile,
      b.emergency.name, "'" + b.emergency.phone, b.children.length, totalPence / 100, checkout.id, "",
      "", "", now, stripeMode_(), ""
    ]);
    var kidsSheet = ss.getSheetByName(TAB.children);
    lineItems.forEach(function (li, i) {
      var k = li.child;
      kidsSheet.appendRow([bookingId, i + 1, b.clubId, k.sessionId, k.firstName, k.surname, "'" + k.dob, k.school,
        k.yearGroup, k.needs, k.tall ? "Yes" : "", k.photos ? "Yes" : "No", li.pence / 100, "HELD"]);
    });
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  log_("held " + bookingId, b.children.length + " child(ren)");
  return { ok: true, bookingId: bookingId, url: checkout.url };
}

// ---------------------------------------------------------------------------
// Payment results (always checked with Stripe)
// ---------------------------------------------------------------------------

/** Called by the "You're booked" page. Only the Stripe session ID is used. */
function confirmFromReturn_(sessionId) {
  if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(String(sessionId || ""))) return { ok: false, error: "Missing payment reference." };
  var s = stripe_("get", "/v1/checkout/sessions/" + encodeURIComponent(sessionId));
  var booking = applyCheckoutSession_(s);
  if (!booking) return { ok: false, error: "We couldn't find that booking. Please email us." };
  var out = { ok: true, status: booking.status, bookingId: booking.id, email: maskEmail_(booking.email),
    emailSent: booking.emailSent };
  if (booking.status === "PAID") {
    // What the "You're booked" pop-up shows: first names, sessions and when. Only reachable with
    // the long, unguessable Stripe payment reference.
    var d = bookingSummary_(booking.id);
    Object.keys(d).forEach(function (k) { out[k] = d[k]; });
  }
  return out;
}

/** Children, sessions and dates for one booking, for the "You're booked" pop-up. */
function bookingSummary_(bookingId) {
  var sessions = {};
  clubSessions_().forEach(function (s) { sessions[s.clubId + "|" + s.sessionId] = s; });
  var first = null;
  var children = rows_(TAB.children).filter(function (k) { return k["Booking ID"] === bookingId; }).map(function (k) {
    var s = sessions[k["Club ID"] + "|" + k["Session ID"]];
    if (s && !first) first = s;
    return { name: String(k["First name"]), session: s ? s.sessionName : "", time: s ? s.time : "" };
  });
  var dates = first ? first.dates : [];
  return {
    children: children,
    venue: first ? first.venue : "",
    day: first ? first.day : "",
    firstDate: dates.length ? longDate_(dates[0]) : "",
    lastDate: dates.length ? longDate_(dates[dates.length - 1]) : "",
    sessionCount: dates.length
  };
}

function maskEmail_(e) {
  var parts = String(e).split("@");
  return parts[0].slice(0, 2) + "…@" + (parts[1] || "");
}

/** Cancel button on Stripe's page: release the hold and close the payment page. */
function cancelHold_(bookingId) {
  if (!/^FW-[A-Z0-9]{8}$/.test(String(bookingId || ""))) return { ok: false };
  var b = findBooking_("Booking ID", bookingId);
  if (!b || b.data["Status"] !== "HELD") return { ok: true };
  try {
    var s = stripe_("get", "/v1/checkout/sessions/" + encodeURIComponent(b.data["Stripe checkout"]));
    if (s.status === "open") s = stripe_("post", "/v1/checkout/sessions/" + encodeURIComponent(s.id) + "/expire", {});
    applyCheckoutSession_(s);
  } catch (err) {
    log_("cancel " + bookingId, String(err));
  }
  return { ok: true };
}

/** Bring the Sheet in line with a Checkout Session fetched from Stripe. */
function applyCheckoutSession_(s) {
  var bookingId = (s.metadata && s.metadata.booking_id) || s.client_reference_id;
  if (!bookingId) return null;
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var b = findBooking_("Booking ID", bookingId);
    if (!b) return null;
    var status = b.data["Status"];
    if ((status === "HELD" || status === "EXPIRED" || status === "CANCELLED") && s.payment_status === "paid") {
      if (status !== "HELD") log_("late payment " + bookingId, "Paid after the hold ended: check places");
      setBooking_(b, { "Status": "PAID", "Stripe payment": s.payment_intent || "", "Paid at": new Date(),
        "Total (£)": (s.amount_total || 0) / 100 });
      setChildrenStatus_(bookingId, "PAID");
      status = "PAID";
    } else if (status === "HELD" && s.status === "expired") {
      setBooking_(b, { "Status": "EXPIRED" });
      setChildrenStatus_(bookingId, "EXPIRED");
      status = "EXPIRED";
    }
    SpreadsheetApp.flush();
    if (status === "PAID" && !b.data["Emails sent"]) {
      // Stamp first so two callers at once can't both send it...
      setBooking_(b, { "Emails sent": new Date() });
      SpreadsheetApp.flush();
      try {
        sendConfirmation_(bookingId);
      } catch (err) {
        // ...but if the parent's email didn't go, take the stamp off so the 5-minute job tries again.
        setBooking_(b, { "Emails sent": "" });
        SpreadsheetApp.flush();
        log_("confirmation email FAILED " + bookingId, String(err && err.message || err));
      }
    }
    return { id: bookingId, status: status, email: b.data["Parent email"], emailSent: !!b.data["Emails sent"] };
  } finally {
    lock.releaseLock();
  }
}

function handleStripeEvent_(ev) {
  if (!ev || !ev.type) return;
  var obj = ev.data && ev.data.object;
  if (/^checkout\.session\./.test(ev.type)) {
    applyCheckoutSession_(stripe_("get", "/v1/checkout/sessions/" + encodeURIComponent(obj.id)));
  } else if (ev.type === "charge.refunded" || ev.type === "charge.refund.updated") {
    applyRefund_(obj.payment_intent);
  }
}

function applyRefund_(paymentIntentId) {
  if (!paymentIntentId) return;
  var b = findBooking_("Stripe payment", paymentIntentId);
  if (!b) return;
  var pi = stripe_("get", "/v1/payment_intents/" + encodeURIComponent(paymentIntentId) + "?expand[]=latest_charge");
  var charge = pi.latest_charge || {};
  var refunded = (charge.amount_refunded || 0) / 100;
  if (refunded <= 0 || Number(b.data["Refunded (£)"]) === refunded) return;
  var full = charge.refunded === true || refunded >= Number(b.data["Total (£)"]);
  setBooking_(b, { "Refunded (£)": refunded, "Status": full ? "REFUNDED" : "PART REFUNDED" });
  if (full) setChildrenStatus_(b.data["Booking ID"], "REFUNDED");
  log_("refund " + b.data["Booking ID"], "£" + refunded + (full ? " (full: places released)" : " (part: places kept)"));
}

// ---------------------------------------------------------------------------
// Timed jobs
// ---------------------------------------------------------------------------

/** Every 5 minutes: catch payments if a parent closed the page, release old holds, pick up refunds. */
function everyFiveMinutes() {
  if (!PropertiesService.getScriptProperties().getProperty("STRIPE_SECRET_KEY")) return;
  // 0. Paid in the last day but the confirmation email didn't go: try again.
  var dayAgo = new Date(Date.now() - 24 * 3600 * 1000);
  rows_(TAB.bookings).filter(function (r) {
    return r["Status"] === "PAID" && !r["Emails sent"] && r["Stripe checkout"] && new Date(r["Paid at"]) > dayAgo;
  }).forEach(function (r) {
    try {
      applyCheckoutSession_(stripe_("get", "/v1/checkout/sessions/" + encodeURIComponent(r["Stripe checkout"])));
    } catch (err) { log_("email retry " + r["Booking ID"], String(err)); }
  });
  // 1. Any booking still HELD: ask Stripe how its payment page ended.
  rows_(TAB.bookings).filter(function (r) { return r["Status"] === "HELD" && r["Stripe checkout"]; })
    .forEach(function (r) {
      try {
        applyCheckoutSession_(stripe_("get", "/v1/checkout/sessions/" + encodeURIComponent(r["Stripe checkout"])));
      } catch (err) { log_("check " + r["Booking ID"], String(err)); }
    });
  // 2. Holds past 30 minutes that Stripe hasn't closed yet.
  var lock = LockService.getScriptLock();
  if (lock.tryLock(20000)) {
    try { releaseExpiredHolds_(); } finally { lock.releaseLock(); }
  }
  // 3. Refunds made in the Stripe dashboard since the last check.
  checkRefunds_();
  // 4. Tell the health check this job got to the end. If it stops, the Freewheelerz app says so.
  check_("Bookings job", true, "");
}

/**
 * Every hour: compares a week of Stripe payments with the Bookings tab, both ways round.
 * A payment that was missed is put right here (the parent gets their confirmation); anything else is
 * written to the Checks tab, which the Freewheelerz app and the daily alert email read.
 */
function checkPayments() {
  if (!PropertiesService.getScriptProperties().getProperty("STRIPE_SECRET_KEY")) return;
  var since = Math.floor(Date.now() / 1000) - 7 * 86400, problems = [], fixed = [], paid = {}, after = "", page = 0, res;
  do {
    res = stripe_("get", "/v1/checkout/sessions?limit=100&created[gte]=" + since + (after ? "&starting_after=" + encodeURIComponent(after) : ""));
    (res.data || []).forEach(function (s) {
      after = s.id;
      var id = (s.metadata && s.metadata.booking_id) || s.client_reference_id;
      if (!/^FW-/.test(String(id || "")) || s.payment_status !== "paid") return; // not a Freewheelerz payment, or not paid
      paid[id] = true;
      var b = findBooking_("Booking ID", id), amount = (s.amount_total || 0) / 100;
      if (!b) { problems.push("Stripe has taken £" + amount.toFixed(2) + " for booking " + id + ", but it isn't in the Bookings tab."); return; }
      if (["HELD", "EXPIRED", "CANCELLED"].indexOf(b.data["Status"]) >= 0) {
        var now = applyCheckoutSession_(s);
        if (now && now.status === "PAID") fixed.push(id); else problems.push("Booking " + id + " is paid in Stripe but not marked as paid.");
      } else if (Math.abs(Number(b.data["Total (£)"]) - amount) > 0.004) {
        problems.push("Booking " + id + " says £" + Number(b.data["Total (£)"]).toFixed(2) + " but Stripe took £" + amount.toFixed(2) + ".");
      }
    });
  } while (res.has_more && after && ++page < 20);
  var from = Date.now() - 6 * 86400000, mode = stripeMode_();
  rows_(TAB.bookings).forEach(function (r) {
    if ((r["Status"] === "PAID" || r["Status"] === "PART REFUNDED") && r["Mode"] === mode && r["Stripe checkout"] && new Date(r["Paid at"]).getTime() > from && !paid[r["Booking ID"]])
      problems.push("Booking " + r["Booking ID"] + " is marked as paid, but Stripe has no payment for it.");
  });
  fixed.forEach(function (id) { log_("payment recovered " + id, "Paid in Stripe but missed at the time. Now marked as paid and confirmed."); });
  check_("Payments check", !problems.length, problems.join(" "));
}

/** Writes one line on the Checks tab: what ran, when, and whether all was well. */
function check_(name, ok, details) {
  var ss = SpreadsheetApp.getActive(), sh = ss.getSheetByName(TAB.checks);
  if (!sh) { sh = ss.insertSheet(TAB.checks); sh.getRange(1, 1, 1, 4).setValues([["Check", "Last run", "OK", "Details"]]); }
  var old = rows_(TAB.checks).filter(function (r) { return r["Check"] === name; })[0];
  sh.getRange(old ? old._row : sh.getLastRow() + 1, 1, 1, 4).setValues([[name, new Date(), ok ? "Yes" : "No", String(details || "").slice(0, 5000)]]);
}

function releaseExpiredHolds_() {
  var now = new Date();
  rows_(TAB.bookings).forEach(function (r) {
    if (r["Status"] === "HELD" && new Date(r["Hold expires"]) <= now) {
      var b = { row: r._row, data: r };
      setBooking_(b, { "Status": "EXPIRED" });
      setChildrenStatus_(r["Booking ID"], "EXPIRED");
    }
  });
}

function checkRefunds_() {
  var props = PropertiesService.getScriptProperties();
  var since = Number(props.getProperty("REFUNDS_CHECKED_TO")) || Math.floor(Date.now() / 1000) - 86400;
  var now = Math.floor(Date.now() / 1000);
  var res = stripe_("get", "/v1/events?type=charge.refunded&limit=100&created[gte]=" + (since - 600));
  (res.data || []).forEach(function (ev) {
    try { applyRefund_(ev.data.object.payment_intent); } catch (err) { log_("refund check", String(err)); }
  });
  props.setProperty("REFUNDS_CHECKED_TO", String(now));
}

/** Every morning: email each coach the register for any session happening today. */
function sendTodaysRegisters() {
  var today = Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd");
  var sessions = clubSessions_().filter(function (s) { return s.dates.indexOf(today) >= 0; });
  if (!sessions.length) return;
  var bookings = {};
  rows_(TAB.bookings).forEach(function (b) { bookings[b["Booking ID"]] = b; });
  var kids = rows_(TAB.children);

  // One email per coach per club, listing each of their sessions.
  var groups = {};
  sessions.forEach(function (s) {
    var key = s.coachEmail + "|" + s.clubId;
    (groups[key] = groups[key] || []).push(s);
  });
  Object.keys(groups).forEach(function (key) {
    var list = groups[key], first = list[0];
    if (!first.coachEmail) return;
    var html = "<p>Register for <b>Freewheelerz " + esc_(first.clubName) + "</b>, " +
      esc_(first.venue) + ", " + esc_(longDate_(today)) + ".</p>";
    var total = 0;
    list.forEach(function (s) {
      var rows = kids.filter(function (k) {
        var b = bookings[k["Booking ID"]];
        return b && (b["Status"] === "PAID" || b["Status"] === "PART REFUNDED") &&
          k["Club ID"] === s.clubId && k["Session ID"] === s.sessionId;
      });
      total += rows.length;
      var tall = rows.filter(function (k) { return k["Tall for age?"] === "Yes"; }).length;
      html += "<h3 style='color:#043354'>" + esc_(s.sessionName) + ", " + esc_(s.time) + " (" + rows.length + " of " + s.places + ")</h3>";
      if (rows.length) html += "<p>Tall for their age (may need a bigger bike): <b>" + tall + "</b></p>";
      if (!rows.length) { html += "<p>No children booked.</p>"; return; }
      html += "<table border='1' cellpadding='6' style='border-collapse:collapse;font-family:Arial;font-size:13px'>" +
        "<tr style='background:#D3EDF9'><th>Child</th><th>Age</th><th>Year</th><th>Parent</th><th>Parent phone</th>" +
        "<th>Emergency contact</th><th>Medical / additional needs</th><th>Tall for age?</th><th>Photos OK?</th></tr>";
      rows.forEach(function (k) {
        var b = bookings[k["Booking ID"]];
        html += "<tr><td>" + esc_(k["First name"] + " " + k["Surname"]) + "</td><td>" + ageOn_(k["Date of birth"], today) +
          "</td><td>" + esc_(k["Year group"]) + "</td><td>" + esc_(b["Parent name"]) + "</td><td>" + esc_(b["Parent mobile"]) +
          "</td><td>" + esc_(b["Emergency contact"] + ", " + b["Emergency phone"]) + "</td><td>" +
          (k["Medical / additional needs"] ? "<b>" + esc_(k["Medical / additional needs"]) + "</b>" : "None given") +
          "</td><td>" + (k["Tall for age?"] === "Yes" ? "<b>Yes</b>" : "") + "</td><td>" + esc_(k["Photo permission"]) + "</td></tr>";
      });
      html += "</table>";
    });
    html += "<p style='color:#555;font-size:12px'>This register contains children's personal and medical information. " +
      "Please don't forward it, and delete it after the session.</p>";
    // One coach's email failing mustn't stop the others getting theirs. The health check looks for the
    // "register sent" line and alerts Phil if it's missing.
    for (var attempt = 1; attempt <= 2; attempt++) {
      try {
        MailApp.sendEmail({ to: first.coachEmail, subject: "Freewheelerz register: " + first.clubName + ", " + longDate_(today) +
          " (" + total + " children)", htmlBody: html, name: "Freewheelerz" });
        log_("register sent", first.clubName + " " + today + " to " + first.coachEmail);
        break;
      } catch (err) {
        log_("register FAILED", first.clubName + " " + today + ": " + String(err && err.message || err));
      }
    }
  });
}

// ---------------------------------------------------------------------------
// Emails
// ---------------------------------------------------------------------------

function sendConfirmation_(bookingId) {
  var b = findBooking_("Booking ID", bookingId).data;
  var kids = rows_(TAB.children).filter(function (k) { return k["Booking ID"] === bookingId; });
  var sessions = {};
  clubSessions_().forEach(function (s) { sessions[s.clubId + "|" + s.sessionId] = s; });
  var site = setting_("Website").replace(/\/+$/, "");
  var parentsEmail = setting_("Parents' email (replies go here)");
  var first = sessions[b["Club ID"] + "|" + kids[0]["Session ID"]];
  var datesText = first.dates.map(longDate_).join(", ");
  var test = String(b["Mode"]) === "test";

  var kidLines = kids.map(function (k) {
    var s = sessions[k["Club ID"] + "|" + k["Session ID"]];
    return "<li><b>" + esc_(k["First name"]) + "</b>: " + esc_(s.sessionName) + ", " + esc_(s.time) + "</li>";
  }).join("");

  var html =
    (test ? "<p style='background:#FCC310;padding:8px'><b>TEST BOOKING: no real money has been taken.</b></p>" : "") +
    "<p>Hi " + esc_(String(b["Parent name"]).split(" ")[0]) + ",</p>" +
    "<p>Thank you for booking <b>Freewheelerz</b>. Your place is confirmed.</p>" +
    "<p><b>Where:</b> " + esc_(first.venue) + ", " + esc_(first.address) + "<br>" +
    "<b>When:</b> " + esc_(first.day) + "s: " + esc_(datesText) + "</p>" +
    "<ul>" + kidLines + "</ul>" +
    "<p><b>Amount paid:</b> £" + Number(b["Total (£)"]).toFixed(2) + "<br><b>Booking reference:</b> " + esc_(bookingId) + "</p>" +
    "<p><b>What to bring:</b> comfortable clothes and trainers. Bikes and helmets are provided, so there's nothing to buy.</p>" +
    "<p>Parents and carers are welcome to stay and watch. If you're not staying, please hand your child to the coach " +
    "at the start of the session and collect them promptly at the end.</p>" +
    "<p>Your booking is covered by our <a href='" + site + "/freewheelerz/terms'>booking terms</a>, and our " +
    "<a href='" + site + "/freewheelerz/privacy'>privacy notice</a> explains how we look after your details.</p>" +
    "<p>Any questions, or something we should know before the first session? Just reply to this email or write to " +
    esc_(parentsEmail) + ".</p><p>See you on the bikes!<br>Phil Bateman<br>Pro Ride Coaching</p>";

  MailApp.sendEmail({ to: b["Parent email"], replyTo: parentsEmail, name: "Freewheelerz",
    subject: (test ? "[TEST] " : "") + "Your Freewheelerz booking is confirmed (" + bookingId + ")", htmlBody: html });

  var copyTo = setting_("Copy of each booking to");
  if (copyTo) {
    var copy = "<p>New Freewheelerz booking" + (test ? " (TEST)" : "") + ": <b>" + esc_(bookingId) + "</b>, £" +
      Number(b["Total (£)"]).toFixed(2) + "</p><p>" + esc_(b["Parent name"]) + ", " + esc_(b["Parent email"]) + ", " +
      esc_(b["Parent mobile"]) + "<br>Emergency: " + esc_(b["Emergency contact"]) + ", " + esc_(b["Emergency phone"]) + "</p><ul>" +
      kids.map(function (k) {
        var s = sessions[k["Club ID"] + "|" + k["Session ID"]];
        return "<li>" + esc_(k["First name"] + " " + k["Surname"]) + " (" + esc_(k["Year group"]) + "), " + esc_(s.sessionName) +
          (k["Medical / additional needs"] ? "<br>Needs: " + esc_(k["Medical / additional needs"]) : "") +
          (k["Tall for age?"] === "Yes" ? "<br>Tall for their age" : "") +
          "<br>Photos: " + esc_(k["Photo permission"]) + "</li>";
      }).join("") + "</ul><p>Full details are in the Freewheelerz bookings Sheet.</p>";
    // The parent's email has gone by now. If only this copy fails, log it rather than
    // throwing, or the retry would send the parent a second confirmation.
    try {
      MailApp.sendEmail({ to: copyTo, name: "Freewheelerz bookings",
        subject: (test ? "[TEST] " : "") + "New Freewheelerz booking " + bookingId + " (" + kids.length + " child" + (kids.length > 1 ? "ren" : "") + ")",
        htmlBody: copy });
    } catch (err) {
      log_("copy email FAILED " + bookingId, String(err && err.message || err));
    }
  }
  log_("emails sent " + bookingId, "Confirmation and copy");
}

// ---------------------------------------------------------------------------
// Stripe
// ---------------------------------------------------------------------------

function stripeKey_() {
  var key = PropertiesService.getScriptProperties().getProperty("STRIPE_SECRET_KEY") || "";
  if (!/^(sk|rk)_(test|live)_/.test(key)) throw new Error("Stripe key missing: add STRIPE_SECRET_KEY in Project Settings → Script Properties");
  if (/_live_/.test(key) && !yes_(setting_("Allow LIVE payments (yes/no)")))
    throw userError_("Booking isn't open yet. Please try again soon.");
  return key;
}

function stripeMode_() {
  var key = PropertiesService.getScriptProperties().getProperty("STRIPE_SECRET_KEY") || "";
  return /_live_/.test(key) ? "live" : "test";
}

function stripe_(method, path, form) {
  var opts = { method: method, muteHttpExceptions: true, headers: { Authorization: "Bearer " + stripeKey_() } };
  if (form) opts.payload = form; // sent form-encoded
  var res = UrlFetchApp.fetch("https://api.stripe.com" + path, opts);
  var data = JSON.parse(res.getContentText() || "{}");
  if (res.getResponseCode() >= 300) {
    throw new Error("Stripe " + res.getResponseCode() + ": " + (data.error && data.error.message));
  }
  return data;
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function findBooking_(column, value) {
  var found = rows_(TAB.bookings).filter(function (r) { return String(r[column]) === String(value); })[0];
  return found ? { row: found._row, data: found } : null;
}

function setBooking_(b, changes) {
  var sh = SpreadsheetApp.getActive().getSheetByName(TAB.bookings);
  Object.keys(changes).forEach(function (col) {
    var idx = BOOKING_HEADERS.indexOf(col);
    if (idx >= 0) sh.getRange(b.row, idx + 1).setValue(changes[col]);
    b.data[col] = changes[col];
  });
}

function setChildrenStatus_(bookingId, status) {
  var sh = SpreadsheetApp.getActive().getSheetByName(TAB.children);
  var col = CHILD_HEADERS.indexOf("Status") + 1;
  rows_(TAB.children).forEach(function (k) {
    if (k["Booking ID"] === bookingId) sh.getRange(k._row, col).setValue(status);
  });
}

function log_(what, details) {
  var sh = SpreadsheetApp.getActive().getSheetByName(TAB.log);
  if (sh) sh.appendRow([new Date(), what, details || ""]);
}

function esc_(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function longDate_(iso) {
  var d = new Date(String(iso) + "T12:00:00Z");
  return Utilities.formatDate(d, TZ, "EEE d MMM yyyy");
}

function ageOn_(dob, isoDate) {
  var d = new Date(String(dob).replace(/^'/, "") + "T12:00:00Z"), on = new Date(isoDate + "T12:00:00Z");
  if (isNaN(d)) return "";
  var age = on.getUTCFullYear() - d.getUTCFullYear();
  if (on.getUTCMonth() < d.getUTCMonth() || (on.getUTCMonth() === d.getUTCMonth() && on.getUTCDate() < d.getUTCDate())) age--;
  return age;
}

// ---------------------------------------------------------------------------
// Dashboard tab
// ---------------------------------------------------------------------------

/**
 * Run once from the editor (Run > buildDashboard) to create or rebuild the "Dashboard" tab.
 * Everything on it is a formula, so it keeps itself up to date as bookings come in.
 * Safe to run again: it only ever rewrites the Dashboard tab.
 */
function buildDashboard() {
  return buildDashboard_("Dashboard", "PAID");
}

/** Checks the children list on a throwaway copy built from refunded bookings, logs it, then deletes the copy. */
function dashboardSelfTest() {
  var name = "Dashboard self-test";
  buildDashboard_(name, "REFUNDED");
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(name);
  SpreadsheetApp.flush();
  Utilities.sleep(2000);
  var rows = sh.getRange("A13:J24").getDisplayValues().filter(function (r) { return r.join("") !== ""; });
  ss.deleteSheet(sh);
  ss.setActiveSheet(ss.getSheetByName("Dashboard") || ss.getSheets()[0]);
  Logger.log(JSON.stringify(rows));
  return rows;
}

function buildDashboard_(tabName, st) {
  var ss = SpreadsheetApp.getActive();
  var col = function (tab, header) {
    var sh = ss.getSheetByName(tab);
    var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
    var i = headers.indexOf(header);
    if (i < 0) throw new Error("Dashboard: can't find column '" + header + "' in the " + tab + " tab");
    var letter = "", n = i + 1;
    while (n > 0) { var m = (n - 1) % 26; letter = String.fromCharCode(65 + m) + letter; n = Math.floor((n - 1) / 26); }
    return "'" + tab + "'!" + letter + "2:" + letter;
  };
  var B = function (h) { return col(TAB.bookings, h); };
  var K = function (h) { return col(TAB.children, h); };
  var C = function (h) { return col(TAB.clubs, h); };

  var sh = ss.getSheetByName(tabName) || ss.insertSheet(tabName, 0);
  sh.clear();
  sh.clearConditionalFormatRules();
  sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).forEach(function (p) { p.remove(); });
  ss.setActiveSheet(sh);
  ss.moveActiveSheet(1);
  sh.setTabColor("#2e7d32");

  sh.getRange("A1").setValue("Freewheelerz dashboard").setFontSize(16).setFontWeight("bold");
  sh.getRange("A2").setValue("This tab updates itself from the Bookings, Children and Clubs tabs. Please don't type in it.")
    .setFontColor("#5f6368");

  var live = B("Mode") + ',"live"';
  var paidLike = function (sumCol) {
    return ["PAID", "PART REFUNDED", "REFUNDED"].map(function (s) {
      return "SUMIFS(" + sumCol + "," + live + "," + B("Status") + ',"' + s + '")';
    }).join("+");
  };
  var summary = [
    ["Bookings and money (real payments)", ""],
    ["Paid bookings", "=COUNTIFS(" + live + "," + B("Status") + ',"PAID")+COUNTIFS(' + live + "," + B("Status") + ',"PART REFUNDED")'],
    ["Children booked", "=COUNTIFS(" + K("Status") + ',"PAID")'],
    ["Places held while a parent is paying", "=COUNTIFS(" + K("Status") + ',"HELD")'],
    ["Money taken", "=" + paidLike(B("Total (£)"))],
    ["Refunded", "=SUMIFS(" + B("Refunded (£)") + "," + live + ")"],
    ["Money kept, before Stripe fees", "=B8-B9"]
  ];
  sh.getRange(4, 1, summary.length, 2).setValues(summary);
  sh.getRange("A4").setFontWeight("bold").setFontSize(12);
  sh.getRange("B8:B10").setNumberFormat("£#,##0.00");
  sh.getRange("A10:B10").setFontWeight("bold");
  sh.getRange("A11").setValue("Stripe takes its fee (about 1.5% + 20p a payment) before paying into your bank. The Stripe app shows exact amounts.")
    .setFontColor("#5f6368");

  // Places per session, then every child booked (paid), sorted by club, session and name.
  // Every part is exactly 10 columns wide so the stacked result needs no padding.
  var row10 = function (first) {
    var cells = ['"' + first + '"'];
    for (var i = 1; i < 10; i++) cells.push('""');
    return "{" + cells.join(",") + "}";
  };
  var hasClub = C("Club ID") + '<>""';
  var fc = function (h) { return "FILTER(" + C(h) + "," + hasClub + ")"; };
  var isPaid = K("Status") + '="' + st + '"';
  var fk = function (h) { return "FILTER(" + K(h) + "," + isPaid + ")"; };
  var lookup = function (rangeFn, colName, keyCol, key) {
    return "IFERROR(INDEX(FILTER(" + rangeFn(colName) + "," + rangeFn(keyCol) + "=" + key + "),1),\"\")";
  };
  var f =
    "=LET(" +
    "cid," + fc("Club ID") + "," +
    "sid," + fc("Session ID") + "," +
    "pl," + fc("Places") + "," +
    "booked,MAP(cid,sid,LAMBDA(c,s,COUNTIFS(" + K("Club ID") + ",c," + K("Session ID") + ",s," + K("Status") + ',"' + st + '"))),' +
    "blank,MAP(cid,LAMBDA(x,\"\"))," +
    "places,IF(COUNTIF(" + C("Club ID") + ',"<>")=0,' + row10("No clubs yet") + "," +
    "HSTACK(" + fc("Club name") + "," + fc("Session name") + "," + fc("Time") + "," + fc("Year groups") + "," +
    "booked,pl,MAP(pl,booked,LAMBDA(p,b,p-b))," + fc("Open for booking (yes/no)") + ",blank,blank))," +
    "kc," + fk("Club ID") + "," +
    "ks," + fk("Session ID") + "," +
    "kref," + fk("Booking ID") + "," +
    "kids,IF(COUNTIF(" + K("Status") + ',"' + st + '")=0,' + row10("No children booked yet") + "," +
    "SORT(HSTACK(" +
    "MAP(kc,LAMBDA(c,IFERROR(INDEX(FILTER(" + C("Club name") + "," + C("Club ID") + "=c),1),c)))," +
    "MAP(kc,ks,LAMBDA(c,s,IFERROR(INDEX(FILTER(" + C("Session name") + "," + C("Club ID") + "=c," + C("Session ID") + "=s),1)&\", \"&" +
    "INDEX(FILTER(" + C("Time") + "," + C("Club ID") + "=c," + C("Session ID") + "=s),1),s)))," +
    "MAP(" + fk("First name") + "," + fk("Surname") + ",LAMBDA(a,b,a&\" \"&b))," +
    fk("Year group") + "," + fk("Medical / additional needs") + "," + fk("Photo permission") + "," +
    "MAP(kref,LAMBDA(r," + lookup(B, "Parent name", "Booking ID", "r") + "))," +
    "MAP(kref,LAMBDA(r," + lookup(B, "Parent mobile", "Booking ID", "r") + "))," +
    "MAP(kref,LAMBDA(r,IFERROR(INDEX(FILTER(" + B("Emergency contact") + "," + B("Booking ID") + "=r),1)&\", \"&" +
    "INDEX(FILTER(" + B("Emergency phone") + "," + B("Booking ID") + "=r),1),\"\")))," +
    "kref),1,TRUE,2,TRUE,3,TRUE))," +
    "VSTACK(" +
    row10("Places per session") + "," +
    '{"Club","Session","Time","Year groups","Booked","Places","Left","Booking open","",""},' +
    "places," +
    row10("") + "," +
    row10("Children booked") + "," +
    '{"Club","Session","Child","Year group","Medical / needs","Photos OK","Parent","Mobile","Emergency contact","Booking ref"},' +
    "kids))";
  sh.getRange("A13").setFormula(f);

  var area = sh.getRange("A13:J1000");
  var rules = [
    SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied('=OR($A13="Places per session",$A13="Children booked")')
      .setBold(true).setFontColor("#1b5e20").setBackground("#e6f4ea").setRanges([area]).build(),
    SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied('=$A13="Club"')
      .setBold(true).setBackground("#f1f3f4").setRanges([area]).build(),
    SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied("=AND(ISNUMBER($G13),$G13<=0)")
      .setBold(true).setFontColor("#c5221f").setRanges([sh.getRange("G13:G1000")]).build()
  ];
  sh.setConditionalFormatRules(rules);

  [150, 210, 140, 150, 220, 90, 150, 120, 220, 110].forEach(function (w, i) { sh.setColumnWidth(i + 1, w); });
  sh.setColumnWidth(1, 230);
  sh.getRange("A13:J1000").setVerticalAlignment("top").setWrap(true);
  sh.setHiddenGridlines(true);

  var p = sh.protect().setDescription(tabName + ": formulas only");
  p.setWarningOnly(true);
  SpreadsheetApp.flush();
  return "Dashboard built";
}
