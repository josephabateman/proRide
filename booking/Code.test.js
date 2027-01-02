// Tests for booking/Code.gs. Run with:  node booking/Code.test.js
// The script normally runs inside Google Apps Script, so this stands in for the Google
// services (Sheet, email, locks) and for Stripe, then runs the real Code.gs against them.
const fs = require("fs");
const vm = require("vm");
const assert = require("assert");

function makeSheet(name, headers) {
  const rows = [headers.slice()];
  const sh = {
    name, rows,
    getLastRow: () => rows.length,
    getDataRange: () => ({ getValues: () => rows.map((r) => r.slice()) }),
    appendRow: (r) => { rows.push(r.map((v) => (typeof v === "string" && v[0] === "'" ? v.slice(1) : v))); },
    getRange: (row, col, nr, nc) => ({
      setValue: (v) => { while (rows.length < row) rows.push([]); rows[row - 1][col - 1] = v; },
      setValues: (vs) => vs.forEach((r, i) => r.forEach((v, j) => { while (rows.length < row + i) rows.push([]); rows[row + i - 1][col + j - 1] = v; })),
      getValues: () => [rows[row - 1].slice(0, nc || headers.length)],
      setFontWeight() { return this; }, setBackground() { return this; }, setNumberFormat() { return this; },
    }),
    setFrozenRows() {},
  };
  return sh;
}

function setup() {
  const code = fs.readFileSync(__dirname + "/Code.gs", "utf8");
  const sent = [];            // every email "sent"
  const stripeCalls = [];
  const state = { failMail: 0, paid: false, mode: "test" };
  const sheets = {};
  const ctx = {
    console, Date, Math, JSON, String, Number, Object, Array, RegExp, isNaN, encodeURIComponent,
    Utilities: {
      getUuid: () => "abcdef12-0000-0000-0000-000000000000",
      formatDate: (d, tz, fmt) => {
        const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short", year: "numeric" })
          .formatToParts(d).reduce((a, x) => ((a[x.type] = x.value), a), {});
        if (fmt === "yyyy-MM-dd") return d.toISOString().slice(0, 10);
        return `${p.weekday} ${p.day} ${p.month} ${p.year}`;
      },
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock() {}, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k === "STRIPE_SECRET_KEY" ? `sk_${state.mode}_abc` : null), setProperty() {} }) },
    ContentService: { MimeType: { JSON: "json" }, createTextOutput: (t) => ({ t, setMimeType() { return this; } }) },
    ScriptApp: {},
    MailApp: { sendEmail: (m) => { if (state.badAddress && m.to === state.badAddress) throw new Error("Invalid email: " + m.to); if (state.failMail > 0) { state.failMail--; throw new Error("Service invoked too many times for one day: email"); } sent.push(m); } },
    UrlFetchApp: {
      fetch: (url, opts) => {
        stripeCalls.push({ url, method: opts.method }); if (state.stripeDown) throw new Error("Address unavailable: api.stripe.com");
        const ok = (o) => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify(o) });
        if (opts.method === "post" && /\/v1\/checkout\/sessions$/.test(url)) { state.form = opts.payload; return ok({ id: "cs_test_abc123", url: "https://checkout.stripe.com/c/pay/cs_test_abc123" }); }
        if (/\/v1\/checkout\/sessions\/cs_test_abc123$/.test(url)) {
          return ok({ id: "cs_test_abc123", status: state.paid ? "complete" : "open", payment_status: state.paid ? "paid" : "unpaid",
            payment_intent: "pi_123", amount_total: Number(state.form["line_items[0][price_data][unit_amount]"]) + (state.form["line_items[1][price_data][unit_amount]"] ? Number(state.form["line_items[1][price_data][unit_amount]"]) : 0),
            metadata: { booking_id: state.form.client_reference_id }, client_reference_id: state.form.client_reference_id });
        }
        if (state.stripeDown) throw new Error("Address unavailable: api.stripe.com");
        if (/\/v1\/events/.test(url)) return ok({ data: [] });
        if (/\/v1\/checkout\/sessions\?/.test(url)) return ok(state.list ? state.list(url) : { data: [], has_more: false });
        throw new Error("unexpected Stripe call " + url);
      },
    },
    SpreadsheetApp: {
      flush() {},
      getActive: () => ({
        getSheetByName: (n) => sheets[n] || null,
        insertSheet: (n) => (sheets[n] = makeSheet(n, [])),
      }),
    },
  };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  const run = (s) => vm.runInContext(s, ctx);

  sheets.Clubs = makeSheet("Clubs", ctx.CLUB_HEADERS);
  sheets.Bookings = makeSheet("Bookings", ctx.BOOKING_HEADERS);
  sheets.Children = makeSheet("Children", ctx.CHILD_HEADERS);
  sheets.Log = makeSheet("Log", ["Time", "What", "Details"]);
  sheets.Settings = makeSheet("Settings", ["Setting", "Value"]);
  ctx.SETTING_ROWS.forEach((r) => sheets.Settings.rows.push(r.slice()));
  const dates = "2027-01-11, 2027-01-18, 2027-01-25, 2027-02-01, 2027-02-08";
  const common = ["c1", "Cottingley", "Cottingley Village Primary School", "Cottingley Moor Road, Bingley BD16 1SY (in the large hall)", "Monday", dates];
  sheets.Clubs.rows.push(common.concat(["S1", "Session 1", "3.30–4.10pm", "For younger riders: Nursery", "Nursery", 15, 8, 7, "yes", "coach@example.com"]));
  sheets.Clubs.rows.push(common.concat(["S2", "Session 2", "4.15–4.55pm", "For older riders: Reception and Year 1", "Reception, Year 1", 15, 8, 7, "yes", "coach@example.com"]));
  return { ctx, run, sheets, sent, state, stripeCalls };
}

const goodBody = (over = {}) => Object.assign({
  action: "book", clubId: "c1", agreeTerms: true,
  parent: { name: "Pat Parent", email: "pat@example.com", mobile: "07700 900123" },
  emergency: { name: "Nan Parent", phone: "07700 900456" },
  children: [{ firstName: "Ella", surname: "Parent", dob: "2022-06-01", school: "Cottingley Village Primary School", yearGroup: "Nursery", sessionId: "S1", needs: "", tall: false, photos: true }],
}, over);

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log("  ok  " + name); }
  catch (e) { console.error("FAIL  " + name + "\n      " + e.message); process.exitCode = 1; }
}
const throwsUser = (fn, re) => { try { fn(); } catch (e) { assert(e.userMessage, "expected a user-facing error, got: " + e); assert(re.test(e.userMessage), e.userMessage); return; } assert.fail("expected an error"); };

test("a Nursery child can book Session 1: places held, Stripe page created, price £40", () => {
  const t = setup();
  const res = t.ctx.createBooking_(goodBody());
  assert(res.ok && /^https:\/\/checkout\.stripe\.com/.test(res.url));
  assert.strictEqual(t.sheets.Bookings.rows[1][2], "HELD");
  assert.strictEqual(t.sheets.Bookings.rows[1][11], 40);
  assert.strictEqual(t.state.form["line_items[0][price_data][unit_amount]"], "4000");
});

test("a sibling pays the sibling price (£40 + £35 = £75)", () => {
  const t = setup();
  const b = goodBody(); b.children.push({ ...b.children[0], firstName: "Sam", yearGroup: "Year 1", sessionId: "S2" });
  t.ctx.createBooking_(b);
  assert.strictEqual(t.sheets.Bookings.rows[1][11], 75);
});

test("Year 2 is refused (the Sheet says Nursery, Reception and Year 1 only)", () => {
  const t = setup();
  const b = goodBody(); b.children[0].yearGroup = "Year 2"; b.children[0].sessionId = "S2";
  throwsUser(() => t.ctx.createBooking_(b), /isn't in a year group this club is for/);
  assert.strictEqual(t.sheets.Bookings.rows.length, 1, "nothing should be held");
});

test("'Not at school yet' is refused", () => {
  const t = setup();
  const b = goodBody(); b.children[0].yearGroup = "Not at school yet";
  throwsUser(() => t.ctx.createBooking_(b), /isn't in a year group this club is for/);
});

test("emergency contact must be a different phone number from the parent's", () => {
  const t = setup();
  const b = goodBody(); b.emergency.phone = "07700900123";
  throwsUser(() => t.ctx.createBooking_(b), /someone who won't be at the session/);
});

test("the terms box must be ticked", () => {
  const t = setup();
  throwsUser(() => t.ctx.createBooking_(goodBody({ agreeTerms: false })), /agree to the booking terms/);
});

test("a full session can't be booked", () => {
  const t = setup();
  t.sheets.Clubs.rows[1][11] = 0; // Session 1 places
  throwsUser(() => t.ctx.createBooking_(goodBody()), /full/);
});

test("paying: booking goes PAID, two emails sent once, summary has the child and session", () => {
  const t = setup();
  const { bookingId } = t.ctx.createBooking_(goodBody());
  t.state.paid = true;
  const r = t.ctx.confirmFromReturn_("cs_test_abc123");
  assert.strictEqual(r.status, "PAID");
  assert.strictEqual(r.bookingId, bookingId);
  assert.strictEqual(r.emailSent, true);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(r.children)), [{ name: "Ella", session: "Session 1", time: "3.30–4.10pm" }]);
  assert.strictEqual(r.venue, "Cottingley Village Primary School");
  assert.strictEqual(r.firstDate, "Mon 11 Jan 2027");
  assert.strictEqual(r.lastDate, "Mon 8 Feb 2027");
  assert.strictEqual(r.sessionCount, 5);
  assert.strictEqual(r.email, "pa…@example.com");
  assert.strictEqual(t.sent.length, 2);
  assert.strictEqual(t.sent[0].to, "pat@example.com");
  assert.strictEqual(t.sent[1].to, "admin@proridecoaching.co.uk");
  // asking again (page refresh) must not send again
  t.ctx.confirmFromReturn_("cs_test_abc123");
  assert.strictEqual(t.sent.length, 2);
});

test("the parent's email no longer says a parent MUST stay, and matches the booking terms", () => {
  const t = setup();
  t.ctx.createBooking_(goodBody()); t.state.paid = true; t.ctx.confirmFromReturn_("cs_test_abc123");
  const html = t.sent[0].htmlBody;
  assert(!/needs to stay/.test(html), "still says a parent needs to stay");
  assert(/welcome to stay and watch/.test(html));
  assert(/hand your child to the coach/.test(html));
  assert(/\[TEST\]/.test(t.sent[0].subject), "test mode emails are marked");
});

test("if the parent's email fails: the page says so honestly, then the 5-minute job sends it once", () => {
  const t = setup();
  t.ctx.createBooking_(goodBody()); t.state.paid = true;
  t.state.failMail = 1;
  const r = t.ctx.confirmFromReturn_("cs_test_abc123");
  assert.strictEqual(r.status, "PAID");
  assert.strictEqual(r.emailSent, false);
  assert.strictEqual(t.sent.length, 0);
  assert.strictEqual(t.sheets.Bookings.rows[1][18], "", "'Emails sent' must be cleared so it can retry");
  t.ctx.everyFiveMinutes();
  assert.strictEqual(t.sent.filter((m) => m.to === "pat@example.com").length, 1);
  t.ctx.everyFiveMinutes(); // and not again
  assert.strictEqual(t.sent.filter((m) => m.to === "pat@example.com").length, 1);
  assert(t.sheets.Log.rows.some((r) => /email FAILED/.test(r[1])), "failure is logged");
});

test("if only the admin copy fails, the parent is NOT emailed twice", () => {
  const t = setup();
  t.ctx.createBooking_(goodBody()); t.state.paid = true;
  // let the first send (parent) work and the second (copy) fail
  const real = t.ctx.MailApp.sendEmail; let n = 0;
  t.ctx.MailApp.sendEmail = (m) => { if (++n === 2) throw new Error("quota"); return real(m); };
  const r = t.ctx.confirmFromReturn_("cs_test_abc123");
  assert.strictEqual(r.emailSent, true);
  t.ctx.everyFiveMinutes();
  assert.strictEqual(t.sent.filter((m) => m.to === "pat@example.com").length, 1);
});

test("an unpaid booking stays HELD and gets no pop-up details or emails", () => {
  const t = setup();
  t.ctx.createBooking_(goodBody());
  const r = t.ctx.confirmFromReturn_("cs_test_abc123");
  assert.strictEqual(r.status, "HELD");
  assert.strictEqual(r.children, undefined);
  assert.strictEqual(t.sent.length, 0);
});

test("places left drop after a paid booking (so test bookings must be cleared before launch)", () => {
  const t = setup();
  t.ctx.createBooking_(goodBody()); t.state.paid = true; t.ctx.confirmFromReturn_("cs_test_abc123");
  const s1 = t.ctx.publicSessions_().clubs[0].sessions.find((s) => s.sessionId === "S1");
  assert.strictEqual(s1.placesLeft, 14);
});

test("a live Stripe key is blocked until 'Allow LIVE payments' is yes", () => {
  const t = setup(); t.state.mode = "live";
  throwsUser(() => t.ctx.createBooking_(goodBody()), /Booking isn't open yet/);
  t.sheets.Settings.rows.find((r) => r[0] === "Allow LIVE payments (yes/no)")[1] = "yes";
  assert(t.ctx.createBooking_(goodBody()).ok);
});

// ---- several schools --------------------------------------------------------------------------
// Two schools use the same session names (S1, S2), so these check nothing leaks between them.

const addSecondSchool = (t, open = "yes") => {
  const common = ["bravo-1", "Bravo", "Bravo Primary School", "1 High Street (on the playground)", "Wednesday",
    "2027-02-24, 2027-03-03, 2027-03-10, 2027-03-17"];
  t.sheets.Clubs.rows.push(common.concat(["S1", "Session 1", "3.20–4.00pm", "For younger riders: Reception", "Reception", 2, 9, 6, open, "bravo-coach@example.com"]));
  let n = 0;
  t.ctx.Utilities.getUuid = () => `${String(++n).padStart(8, "0")}-0000-0000-0000-000000000000`; // a new booking ID each time
};
const bravoBody = (over = {}) => {
  const b = goodBody({ clubId: "bravo-1", ...over });
  b.children = [{ ...b.children[0], firstName: "Bo", dob: "2022-03-01", yearGroup: "Reception", school: "Bravo Primary School" }];
  return b;
};
const bravoLeft = (t) => t.ctx.publicSessions_().clubs.find((c) => c.clubId === "bravo-1").sessions[0].placesLeft;
const alphaLeft = (t) => t.ctx.publicSessions_().clubs.find((c) => c.clubId === "c1").sessions[0].placesLeft;

test("two schools are listed separately, Cottingley first and unchanged", () => {
  const before = JSON.stringify(setup().ctx.publicSessions_().clubs[0]);
  const t = setup(); addSecondSchool(t);
  const clubs = t.ctx.publicSessions_().clubs;
  assert.strictEqual(clubs.map((c) => c.clubId).join(), "c1,bravo-1");
  assert.strictEqual(JSON.stringify(clubs[0]), before);
});

test("the second school's own price, number of weeks and name go to Stripe (£9 x 4 = £36)", () => {
  const t = setup(); addSecondSchool(t);
  t.ctx.createBooking_(bravoBody());
  assert.strictEqual(t.sheets.Bookings.rows[1][4], "bravo-1");
  assert.strictEqual(t.sheets.Bookings.rows[1][11], 36);
  assert.strictEqual(t.state.form["line_items[0][price_data][unit_amount]"], "3600");
  assert(/Freewheelerz Bravo, Session 1: Bo/.test(t.state.form["line_items[0][price_data][product_data][name]"]));
  assert(/4 sessions, Wednesdays 3\.20–4\.00pm/.test(t.state.form["line_items[0][price_data][product_data][description]"]));
});

test("places are counted for each school on its own, and one school filling up doesn't close the other", () => {
  const t = setup(); addSecondSchool(t);
  t.ctx.createBooking_(bravoBody()); t.ctx.createBooking_(bravoBody());
  assert.strictEqual(bravoLeft(t), 0);
  assert.strictEqual(alphaLeft(t), 15);
  throwsUser(() => t.ctx.createBooking_(bravoBody()), /now full/);
  assert(t.ctx.createBooking_(goodBody()).ok);
  assert.strictEqual(alphaLeft(t), 14);
});

test("each school's year groups apply only to it", () => {
  const t = setup(); addSecondSchool(t);
  throwsUser(() => t.ctx.createBooking_(goodBody({ clubId: "bravo-1" })), /isn't in a year group this club is for \(Reception\)/);
});

test("a second school set to 'no' can't be booked, and Cottingley still can", () => {
  const t = setup(); addSecondSchool(t, "no");
  throwsUser(() => t.ctx.createBooking_(bravoBody()), /isn't open for booking/);
  assert(t.ctx.createBooking_(goodBody()).ok);
});

test("the confirmation for the second school names that school, its day and its dates", () => {
  const t = setup(); addSecondSchool(t);
  t.ctx.createBooking_(bravoBody()); t.state.paid = true;
  const r = t.ctx.confirmFromReturn_("cs_test_abc123");
  assert.strictEqual(r.venue, "Bravo Primary School");
  assert.strictEqual(r.day, "Wednesday");
  assert.strictEqual(r.sessionCount, 4);
  const mail = t.sent.find((m) => m.to === "pat@example.com");
  assert(/Bravo Primary School/.test(mail.htmlBody) && /3\.20–4\.00pm/.test(mail.htmlBody) && !/Cottingley/.test(mail.htmlBody), "parent email mixes schools");
});

test("each coach's register has only their own school's children", () => {
  const t = setup(); addSecondSchool(t);
  const today = new Date().toISOString().slice(0, 10);
  t.sheets.Clubs.rows.slice(1).forEach((r) => { r[5] = today; }); // both schools run today
  t.ctx.createBooking_(goodBody()); t.ctx.createBooking_(bravoBody());
  t.sheets.Bookings.rows.slice(1).forEach((r) => { r[2] = "PAID"; });
  t.ctx.sendTodaysRegisters();
  const a = t.sent.find((m) => m.to === "coach@example.com"), b = t.sent.find((m) => m.to === "bravo-coach@example.com");
  assert(a && b, "both coaches should get a register");
  assert(/Ella/.test(a.htmlBody) && !/>Bo /.test(a.htmlBody));
  assert(/>Bo /.test(b.htmlBody) && !/Ella/.test(b.htmlBody));
});

// ---- payments compared with Stripe, and jobs that report in
const check = (t, name) => (t.sheets.Checks ? t.sheets.Checks.rows : []).find((r) => r[0] === name);
const stripeSession = (id, over = {}) => Object.assign({ id: "cs_test_abc123", status: "complete", payment_status: "paid", payment_intent: "pi_123", amount_total: 4000, metadata: { booking_id: id }, client_reference_id: id }, over);

test("a payment missed while Stripe was unreachable is found within the hour: marked paid, place kept, parent emailed once", () => {
  const t = setup(); t.ctx.createBooking_(goodBody()); const id = t.sheets.Bookings.rows[1][0]; t.state.paid = true; t.state.stripeDown = true; t.sheets.Bookings.rows[1][3] = new Date(Date.now() - 60000);
  try { t.ctx.everyFiveMinutes(); } catch (e) { /* Stripe is down */ }
  assert.strictEqual(t.sheets.Bookings.rows[1][2], "EXPIRED", "this is how a payment could be lost"); assert(!check(t, "Bookings job"), "the job doesn't claim to have finished");
  t.state.stripeDown = false; t.ctx.everyFiveMinutes(); assert.strictEqual(t.sheets.Bookings.rows[1][2], "EXPIRED"); assert(check(t, "Bookings job"));
  t.state.list = () => ({ data: [stripeSession(id)], has_more: false }); t.ctx.checkPayments(); t.ctx.checkPayments();
  assert.strictEqual(t.sheets.Bookings.rows[1][2], "PAID"); assert.strictEqual(t.sheets.Children.rows[1][13], "PAID"); assert.strictEqual(t.sent.filter((m) => m.to === "pat@example.com").length, 1); assert.strictEqual(check(t, "Payments check")[2], "Yes"); assert(t.sheets.Log.rows.some((r) => r[1] === "payment recovered " + id));
});
test("the payments check reports money with no booking, a wrong amount, and a booking Stripe never took money for", () => {
  const t = setup(); t.ctx.createBooking_(goodBody()); const id = t.sheets.Bookings.rows[1][0]; t.state.paid = true; t.ctx.everyFiveMinutes(); assert.strictEqual(t.sheets.Bookings.rows[1][2], "PAID");
  t.state.list = () => ({ data: [stripeSession(id)], has_more: false }); t.ctx.checkPayments(); assert.strictEqual(check(t, "Payments check")[2], "Yes");
  t.state.list = () => ({ data: [stripeSession(id), stripeSession("FW-LOST1234")], has_more: false }); t.ctx.checkPayments(); assert.strictEqual(check(t, "Payments check")[2], "No"); assert(/£40\.00 for booking FW-LOST1234, but it isn't in the Bookings tab/.test(check(t, "Payments check")[3]));
  t.state.list = () => ({ data: [stripeSession(id, { amount_total: 3500 })], has_more: false }); t.ctx.checkPayments(); assert(/says £40\.00 but Stripe took £35\.00/.test(check(t, "Payments check")[3]));
  t.state.list = () => ({ data: [], has_more: false }); t.ctx.checkPayments(); assert(/marked as paid, but Stripe has no payment/.test(check(t, "Payments check")[3])); assert.strictEqual(t.sheets.Checks.rows.length, 3, "one line each, not a growing list");
});
test("the payments check reads every page from Stripe, and ignores payments that aren't Freewheelerz", () => {
  const t = setup(); let pages = 0; t.state.list = (url) => { pages++; return /starting_after/.test(url) ? { data: [stripeSession("FW-LOST1234", { id: "cs_test_2" })], has_more: false } : { data: [{ id: "cs_test_1", payment_status: "paid", amount_total: 99900, metadata: {} }, stripeSession("FW-UNPAID12", { id: "cs_test_1b", payment_status: "unpaid" })], has_more: true }; };
  t.ctx.checkPayments(); assert.strictEqual(pages, 2); assert(/FW-LOST1234/.test(check(t, "Payments check")[3]) && !/999|UNPAID/.test(check(t, "Payments check")[3]));
});
test("one coach's register failing doesn't stop the other coaches getting theirs", () => {
  const t = setup(), today = new Date().toISOString().slice(0, 10); t.sheets.Clubs.rows.slice(1).forEach((r) => { r[5] = today; r[15] = "broken@example.com"; }); const other = t.sheets.Clubs.rows[1].slice(); other[0] = "c2"; other[1] = "Second"; other[15] = "coach2@example.com"; t.sheets.Clubs.rows.push(other);
  t.state.badAddress = "broken@example.com"; t.ctx.sendTodaysRegisters(); assert.deepStrictEqual(t.sent.map((m) => m.to), ["coach2@example.com"]); assert(t.sheets.Log.rows.some((r) => r[1] === "register FAILED" && /Cottingley/.test(r[2]))); assert(t.sheets.Log.rows.some((r) => r[1] === "register sent" && r[2].indexOf("Second " + today) === 0), "the health check looks for exactly this line");
});

console.log(`\n${passed} backend checks passed` + (process.exitCode ? ", with failures above" : ""));
