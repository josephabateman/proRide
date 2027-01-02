// Test stand-in for Google Apps Script: a fake Sheet, sign-in and page service, running the real
// AdminApp.gs (built from Code.gs + Index.html). Used by Code.test.js and Page.test.js.
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const crypto = require("crypto");
const { execFileSync } = require("child_process");

execFileSync("node", [path.join(__dirname, "build.js")], { stdio: "pipe" });
const code = fs.readFileSync(path.join(__dirname, "AdminApp.gs"), "utf8");

const CLUB_HEADERS = ["Club ID", "Club name", "Venue", "Address", "Day", "Session dates (YYYY-MM-DD, comma separated)",
  "Session ID", "Session name", "Time", "Ages", "Year groups", "Places", "Price per session (£)",
  "Sibling price per session (£)", "Open for booking (yes/no)", "Coach email"];
const BOOKING_HEADERS = ["Booking ID", "Created", "Status", "Hold expires", "Club ID", "Parent name", "Parent email", "Parent mobile",
  "Emergency contact", "Emergency phone", "Children", "Total (£)", "Stripe checkout", "Stripe payment",
  "Paid at", "Refunded (£)", "Terms agreed", "Mode", "Emails sent"];
const CHILD_HEADERS = ["Booking ID", "Child", "Club ID", "Session ID", "First name", "Surname", "Date of birth", "School",
  "Year group", "Medical / additional needs", "Tall for age?", "Photo permission", "Price (£)", "Status"];

function makeSheet(headers) {
  const rows = [headers.slice()];
  const formats = [];
  return {
    rows, formats,
    getLastRow: () => rows.length,
    getDataRange: () => ({ getValues: () => rows.map((r) => r.slice()) }),
    appendRow: (r) => { rows.push(r.slice()); },
    getRange: (row, col, nr, nc) => ({
      setValue: (v) => { while (rows.length < row) rows.push([]); rows[row - 1][col - 1] = v; },
      setValues: (vs) => vs.forEach((r, i) => r.forEach((v, j) => { while (rows.length < row + i) rows.push([]); rows[row + i - 1][col + j - 1] = v; })),
      setNumberFormat: (f) => { formats.push({ row, col, nr, nc, f }); },
    }),
  };
}

function emptySheet() { const s = makeSheet([]); s.rows.length = 0; return s; }

function boot(opts = {}) {
  const sheets = {
    Clubs: makeSheet(CLUB_HEADERS), Bookings: makeSheet(BOOKING_HEADERS), Children: makeSheet(CHILD_HEADERS),
    Settings: makeSheet(["Setting", "Value"]), Log: makeSheet(["Time", "What", "Details"]),
  };
  const sent = [], mail = { quota: 90 };
  const state = { sent, mail, email: opts.email === undefined ? "owner@example.com" : opts.email, output: null };
  const ctx = {
    console, Date, Math, JSON, String, Number, Object, Array, RegExp, isNaN,
    Utilities: {
      // Apps Script returns signed bytes, so this does too.
      computeHmacSha256Signature: (v, k) => Array.from(crypto.createHmac("sha256", k).update(v).digest()).map((b) => (b > 127 ? b - 256 : b)),
      formatDate: (d, tz, fmt) => {
        const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit",
          hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(d).reduce((a, x) => ((a[x.type] = x.value), a), {});
        if (fmt === "yyyy-MM-dd") return `${p.year}-${p.month}-${p.day}`;
        return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
      },
    },
    Session: { getActiveUser: () => ({ getEmail: () => state.email }) },
    MailApp: { getRemainingDailyQuota: () => mail.quota, sendEmail: (m) => { if (/^bounce@/.test(m.to)) throw new Error("no"); sent.push(JSON.parse(JSON.stringify(m))); } },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    SpreadsheetApp: { openById: () => ({ getSheetByName: (n) => sheets[n] || null, insertSheet: (n) => (sheets[n] = emptySheet()), getOwner: () => ({ getEmail: () => "Owner@Example.com" }) }) },
    HtmlService: {
      createHtmlOutput: (html) => {
        const o = { html, title: "", meta: {}, setTitle(t) { o.title = t; return o; }, addMetaTag(k, v) { o.meta[k] = v; return o; }, setFaviconUrl() { return o; } };
        state.output = o; return o;
      },
    },
  };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  return { ctx, sheets, state, api: (name, ...a) => ctx[name](...a) };
}

const iso = (s) => new Date(s);
const now = Date.now();
const DAY = 864e5;

function seed(t) {
  const clubs = t.sheets.Clubs.rows, bookings = t.sheets.Bookings.rows, kids = t.sheets.Children.rows;
  const dates = "2027-01-11, 2027-01-18, 2027-01-25, 2027-02-01, 2027-02-08";
  const common = ["cot-2027-1", "Cottingley", "Cottingley Village Primary School", "Cottingley Moor Road", "Monday", dates];
  clubs.push(common.concat(["S1", "Session 1", "3.30–4.10pm", "For younger riders: Nursery", "Nursery", 15, 8, 7, "yes", "coach@example.com"]));
  clubs.push(common.concat(["S2", "Session 2", "4.15–4.55pm", "For older riders", "Reception, Year 1", 2, 8, 7, "yes", "coach@example.com"]));

  const B = (id, created, status, club, parent, extra = {}) => {
    const r = Object.assign({ "Booking ID": id, "Created": created, "Status": status, "Hold expires": iso(now + 10 * 60000), "Club ID": club,
      "Parent name": parent, "Parent email": parent.split(" ")[0].toLowerCase() + "@example.com", "Parent mobile": "07700 900111",
      "Emergency contact": "Gran", "Emergency phone": "07700 900222", "Children": 1, "Total (£)": 40, "Stripe payment": "pi_abc123",
      "Paid at": created, "Refunded (£)": "", "Mode": "live" }, extra);
    bookings.push(BOOKING_HEADERS.map((h) => (r[h] === undefined ? "" : r[h])));
  };
  const K = (id, club, sess, first, surname, price, extra = {}) => {
    const r = Object.assign({ "Booking ID": id, "Child": 1, "Club ID": club, "Session ID": sess, "First name": first, "Surname": surname,
      "Date of birth": "2022-05-01", "School": "Cottingley", "Year group": "Nursery", "Medical / additional needs": "", "Photo permission": "Yes", "Price (£)": price }, extra);
    kids.push(CHILD_HEADERS.map((h) => (r[h] === undefined ? "" : r[h])));
  };
  // A: live, paid, one child in S1
  B("FW-A", iso(now - 5 * DAY), "PAID", "cot-2027-1", "Alice Smith");                 K("FW-A", "cot-2027-1", "S1", "Ella", "Smith", 40);
  // B: live, paid, siblings £40 + £35 (S1 + S2), medical need on the S2 child
  B("FW-B", iso(now - 4 * DAY), "PAID", "cot-2027-1", "Bob Jones", { "Total (£)": 75, "Children": 2 });
  K("FW-B", "cot-2027-1", "S1", "Zed", "Jones", 40);  K("FW-B", "cot-2027-1", "S2", "Amy", "Jones", 35, { "Medical / additional needs": "Asthma <b>inhaler</b>", "Year group": "Reception" });
  // C: live, fully refunded
  B("FW-C", iso(now - 3 * DAY), "REFUNDED", "cot-2027-1", "Cara Lee", { "Refunded (£)": 40 });  K("FW-C", "cot-2027-1", "S1", "Max", "Lee", 40);
  // D: held, hold still running
  B("FW-D", iso(now - 1 * 60000), "HELD", "cot-2027-1", "Dan Fox", { "Stripe payment": "" });  K("FW-D", "cot-2027-1", "S2", "Ivy", "Fox", 40);
  // E: held, hold ran out
  B("FW-E", iso(now - 2 * DAY), "HELD", "cot-2027-1", "Eve Ray", { "Hold expires": iso(now - DAY), "Stripe payment": "" });  K("FW-E", "cot-2027-1", "S2", "Leo", "Ray", 40);
  // F: expired
  B("FW-F", iso(now - 2 * DAY), "EXPIRED", "cot-2027-1", "Fay Ode", { "Stripe payment": "" });  K("FW-F", "cot-2027-1", "S2", "Kit", "Ode", 40);
  // G: test-mode payment
  B("FW-G", iso(now - 6 * DAY), "PAID", "cot-2027-1", "Gus Test", { "Mode": "test" });  K("FW-G", "cot-2027-1", "S1", "Tess", "Test", 40);
  // H: part refunded, live
  B("FW-H", iso(now - 2 * 60000 - DAY), "PART REFUNDED", "cot-2027-1", "Hal Pine", { "Total (£)": 75, "Refunded (£)": 35, "Stripe payment": "pi_Part9" });
  K("FW-H", "cot-2027-1", "S1", "Joe", "Pine", 40);  K("FW-H", "cot-2027-1", "S1", "Jen", "Pine", 35);
}


module.exports = { boot, seed, makeSheet, emptySheet, BOOKING_HEADERS, CHILD_HEADERS, CLUB_HEADERS, DAY, now };
