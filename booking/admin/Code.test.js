// Tests for the Freewheelerz admin app. Run with:  node booking/admin/Code.test.js
// The app normally runs inside Google Apps Script, so this stands in for the Sheet, sign-in and
// page service, builds AdminApp.gs from Code.gs + Index.html, and runs the real code against them.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { boot, seed, BOOKING_HEADERS, DAY, now, emptySheet } = require("./harness");

const iso = (s) => new Date(s);
// The nth Wednesday that is at least three weeks away (new clubs must end in the future).
function wed(n) {
  let d = new Date(Date.now() + 21 * 864e5);
  while (d.getUTCDay() !== 3) d = new Date(d.getTime() + 864e5);
  return new Date(d.getTime() + n * 7 * 864e5).toISOString().slice(0, 10);
}
let passed = 0;
function test(name, fn) {
  try { fn(); passed++; } catch (e) { console.error("FAIL: " + name + "\n  " + (e.stack || e)); process.exitCode = 1; }
}

// ---- the two locks ----------------------------------------------------------------------------
test("a signed-out or unknown person is refused by every function", () => {
  for (const email of ["", "stranger@example.com"]) {
    const t = boot({ email }); seed(t);
    for (const [fn, args] of [["api_overview", []], ["api_bookings", []], ["api_clubs", []], ["api_register", ["cot-2027-1"]],
      ["api_setOpen", ["cot-2027-1", "S1", false]], ["api_newClub", [{}]]]) {
      assert.throws(() => t.api(fn, ...args), /Not allowed/, fn + " should refuse " + (email || "nobody"));
    }
    assert.strictEqual(t.sheets.Clubs.rows[1][14], "yes", "nothing may change");
  }
});

test("the Sheet's owner gets in, whatever the letter case", () => {
  const t = boot({ email: "OWNER@example.com" }); seed(t);
  assert.strictEqual(t.api("api_overview").ok, true);
});

test("people listed in Settings get in; junk in that cell is ignored", () => {
  const t = boot({ email: "admin@proridecoaching.co.uk" }); seed(t);
  assert.throws(() => t.api("api_overview"), /Not allowed/);
  t.sheets.Settings.rows.push(["Admin app users (comma separated emails)", "nonsense; Admin@ProRideCoaching.co.uk , <script>"]);
  assert.strictEqual(t.api("api_overview").ok, true);
  const t2 = boot({ email: "<script>" }); t2.sheets.Settings.rows.push(["Admin app users (comma separated emails)", "<script>"]);
  assert.throws(() => t2.api("api_overview"), /Not allowed/);
});

test("the page is only served to people on the list", () => {
  const no = boot({ email: "stranger@example.com" });
  no.ctx.doGet();
  assert.ok(/isn't on the list/.test(no.state.output.html) && !/Overview/.test(no.state.output.html));
  assert.ok(no.state.output.html.includes("stranger@example.com"));
  const odd = boot({ email: "<img src=x onerror=alert(1)>@x.com" });
  odd.ctx.doGet();
  assert.ok(!odd.state.output.html.includes("<img"), "the refused page must escape the email");
  const yes = boot(); yes.ctx.doGet();
  assert.ok(/Freewheelerz admin/.test(yes.state.output.title) && /data-tab="registers"/.test(yes.state.output.html));
  assert.ok(yes.state.output.meta.viewport.includes("width=device-width"));
});

// ---- overview ---------------------------------------------------------------------------------
test("overview: places, money and totals", () => {
  const t = boot(); seed(t);
  const o = t.api("api_overview");
  const c = o.clubs[0], s1 = c.sessions[0], s2 = c.sessions[1];
  // S1 booked: A, B(Zed), H(Joe, Jen), G(test) = 5; S2 booked: B(Amy) = 1; held (running): D in S2
  assert.deepStrictEqual([s1.booked, s1.held, s1.left], [5, 0, 10]);
  assert.deepStrictEqual([s2.booked, s2.held, s2.left, s2.places], [1, 1, 0, 2], "a running hold takes a place; an expired hold and an expired booking do not");
  assert.strictEqual(s1.money, 40 + 40 + 40 + 35, "live money for S1 children only (not the test booking, not the refunded booking)");
  // live paid: A 40, B 75, C 40 (refunded 40), H 75 (refunded 35)
  assert.deepStrictEqual([o.totals.taken, o.totals.refunded, o.totals.net], [230, 75, 155]);
  assert.strictEqual(o.totals.paidBookings, 3, "A, B, H are paid; C is refunded");
  assert.strictEqual(o.totals.children, 5, "Ella, Zed, Amy, Joe, Jen");
  assert.strictEqual(o.totals.testBookings, 1);
  assert.deepStrictEqual([c.taken, c.refunded, c.net], [230, 75, 155]);
  assert.strictEqual(s2.open, true);
});

test("overview: the latest bookings leave out expired ones, newest first, with times as text", () => {
  const t = boot(); seed(t);
  const r = t.api("api_overview").recent;
  assert.ok(!r.some((b) => b.status === "EXPIRED"));
  assert.strictEqual(r[0].id, "FW-D");
  assert.ok(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(r[0].created), "dates must be sent as text, the page cannot receive Date objects");
  assert.deepStrictEqual(Array.from(r.find((b) => b.id === "FW-B").kids).sort(), ["Amy", "Zed"]);
});

test("overview works on an empty Sheet", () => {
  const t = boot();
  const o = t.api("api_overview");
  assert.deepStrictEqual([o.clubs.length, o.totals.taken, o.recent.length], [0, 0, 0]);
});

// ---- bookings ---------------------------------------------------------------------------------
test("bookings: contact details, children, and a Stripe link only for a proper payment id", () => {
  const t = boot(); seed(t);
  t.sheets.Bookings.rows[1][BOOKING_HEADERS.indexOf("Stripe payment")] = "pi_x'><script>";
  const list = t.api("api_bookings").bookings;
  assert.strictEqual(list[list.length - 1].id, "FW-G", "oldest last");
  const a = list.find((b) => b.id === "FW-A"), b = list.find((b) => b.id === "FW-B");
  assert.strictEqual(a.payment, "", "a malformed payment id is dropped");
  assert.strictEqual(b.payment, "pi_abc123");
  assert.strictEqual(b.kids.length, 2);
  assert.ok(b.kids[0].session.includes("Session"), "children show their session name and time");
  assert.strictEqual(b.mobile, "07700 900111");
  assert.strictEqual(list.find((x) => x.id === "FW-H").payment, "pi_Part9");
});

test("bookings: a leading apostrophe on a mobile number (Sheet text marker) is removed", () => {
  const t = boot(); seed(t);
  t.sheets.Bookings.rows[1][BOOKING_HEADERS.indexOf("Parent mobile")] = "'07123 456789";
  assert.strictEqual(t.api("api_bookings").bookings.find((x) => x.id === "FW-A").mobile, "07123 456789");
});

// ---- registers --------------------------------------------------------------------------------
test("register: only children with a paid booking, in surname order, with medical notes", () => {
  const t = boot(); seed(t);
  const r = t.api("api_register", "cot-2027-1");
  const s1 = r.sessions[0].children.map((c) => c.first + " " + c.surname);
  assert.deepStrictEqual(s1, ["Zed Jones", "Jen Pine", "Joe Pine", "Ella Smith", "Tess Test"], "surname order, then first name");
  // test-mode booking G is paid, so it appears too (the register is about who is booked); refunded C, held D/E, expired F do not
  assert.ok(!/Max|Ivy|Leo|Kit/.test(s1.join(" ")));
  const s2 = r.sessions[1].children;
  assert.deepStrictEqual(s2.map((c) => c.first), ["Amy"]);
  assert.strictEqual(s2[0].needs, "Asthma <b>inhaler</b>");
  assert.strictEqual(s2[0].parent, "Bob Jones");
  assert.deepStrictEqual(Array.from(r.dates), ["2027-01-11", "2027-01-18", "2027-01-25", "2027-02-01", "2027-02-08"]);
  assert.throws(() => t.api("api_register", "nope"), /Club not found/);
});

// ---- open / close -----------------------------------------------------------------------------
test("closing one session changes only that row and is logged with who did it", () => {
  const t = boot(); seed(t);
  t.api("api_setOpen", "cot-2027-1", "S2", false);
  assert.deepStrictEqual([t.sheets.Clubs.rows[1][14], t.sheets.Clubs.rows[2][14]], ["yes", "no"]);
  const log = t.sheets.Log.rows[1];
  assert.ok(/closed/.test(log[1]) && /owner@example.com/.test(log[2]) && /S2/.test(log[2]));
});

test("opening or closing a whole club does every session; unknown club or session is refused", () => {
  const t = boot(); seed(t);
  t.api("api_setOpen", "cot-2027-1", "", false);
  assert.deepStrictEqual([t.sheets.Clubs.rows[1][14], t.sheets.Clubs.rows[2][14]], ["no", "no"]);
  t.api("api_setOpen", "cot-2027-1", "", true);
  assert.deepStrictEqual([t.sheets.Clubs.rows[1][14], t.sheets.Clubs.rows[2][14]], ["yes", "yes"]);
  assert.throws(() => t.api("api_setOpen", "nope", "", true), /not found/);
  assert.throws(() => t.api("api_setOpen", "cot-2027-1", "S9", true), /not found/);
});

// ---- new club ---------------------------------------------------------------------------------
const goodClub = () => ({
  clubName: "Poplar Street", venue: "Poplar Street Primary School", address: "Poplar Street, Audenshaw M34 5AB (in the hall)",
  day: "Wednesday", dates: [wed(0), wed(1), wed(2)],
  sessions: [{ time: "3.30–4.10pm", ages: "For younger riders: Nursery", yearGroups: ["Nursery"], places: "15" },
             { time: "4.15–4.55pm", ages: "For older riders: Reception and Year 1", yearGroups: ["Reception", "Year 1"], places: 12 }],
  price: "8", siblingPrice: "7", coachEmail: "", openNow: false,
});

test("a new club adds one row per session, closed, with plain-text dates and a unique Club ID", () => {
  const t = boot(); seed(t);
  const r = t.api("api_newClub", goodClub());
  assert.deepStrictEqual([r.ok, r.clubId, r.slug, r.sessions, r.open], [true, "poplar-street-" + wed(0).slice(0, 4) + "-1", "poplar-street", 2, false]);
  const rows = t.sheets.Clubs.rows.slice(3);
  assert.strictEqual(rows.length, 2);
  assert.deepStrictEqual(rows[0].slice(0, 7), ["poplar-street-" + wed(0).slice(0, 4) + "-1", "Poplar Street", "Poplar Street Primary School", "Poplar Street, Audenshaw M34 5AB (in the hall)", "Wednesday", [wed(0), wed(1), wed(2)].join(", "), "S1"]);
  assert.deepStrictEqual(rows[1].slice(6, 16), ["S2", "Session 2", "4.15–4.55pm", "For older riders: Reception and Year 1", "Reception, Year 1", 12, 8, 7, "no", "freewheelerzclub@gmail.com"]);
  assert.ok(t.sheets.Clubs.formats.some((f) => f.col === 1 && f.nc === 11 && f.f === "@"), "text columns are set to plain text before writing");
  assert.ok(/new club/.test(t.sheets.Log.rows[1][1]));
  // the public booking side reads the same tab: the new club must group into one club with two sessions
  assert.strictEqual(t.api("api_clubs").clubs.length, 2);
  // a second club with the same name in the same year gets the next number
  const again = goodClub(); again.dates = [wed(0)]; again.venue = "Poplar Street Primary School (hall 2)";
  again.clubName = "Poplar  Street"; // same short name once spaces are tidied
  const second = t.api("api_newClub", Object.assign(again, { dates: [wed(4)] }));
  assert.strictEqual(second.clubId, "poplar-street-" + wed(4).slice(0, 4) + "-" + (wed(4).slice(0, 4) === wed(0).slice(0, 4) ? 2 : 1));
});

test("opening a club straight away is only done when asked", () => {
  const t = boot(); seed(t);
  const c = goodClub(); c.openNow = true;
  assert.strictEqual(t.api("api_newClub", c).open, true);
  assert.strictEqual(t.sheets.Clubs.rows[3][14], "yes");
});

test("a repeat click on 'add' does not add the club twice", () => {
  const t = boot(); seed(t);
  t.api("api_newClub", goodClub());
  assert.throws(() => t.api("api_newClub", goodClub()), /already a club/);
  assert.strictEqual(t.sheets.Clubs.rows.length, 5);
});

test("new club: mistakes are caught with a plain message and nothing is written", () => {
  const cases = [
    [(c) => { c.clubName = " "; }, /short name/],
    [(c) => { c.venue = ""; }, /venue/],
    [(c) => { c.address = "x"; }, /address/],
    [(c) => { c.day = "Funday"; }, /day of the week/],
    [(c) => { c.dates = []; }, /session dates/],
    [(c) => { c.dates = ["03/03/2027"]; }, /isn't a date/],
    [(c) => { c.dates = ["2027-02-30"]; }, /isn't a date/],
    [(c) => { c.dates = [new Date(new Date(wed(0) + "T12:00:00Z").getTime() + 864e5).toISOString().slice(0, 10)]; }, /Thursday, not a Wednesday/],
    [(c) => { c.dates = [wed(1), wed(0)]; }, /in order/],
    [(c) => { c.dates = [wed(0), wed(0)]; }, /in order/],
    [(c) => { c.dates = ["2020-03-04"]; c.day = "Wednesday"; }, /in the past/],
    [(c) => { c.sessions = []; }, /between 1 and 4/],
    [(c) => { c.sessions[0].time = ""; }, /Session 1: please give the time/],
    [(c) => { c.sessions[1].yearGroups = ["Year 9"]; }, /Session 2: please tick/],
    [(c) => { c.sessions[0].places = "0"; }, /places must be/],
    [(c) => { c.sessions[0].places = "abc"; }, /places must be/],
    [(c) => { c.price = "-1"; }, /price per session/],
    [(c) => { c.siblingPrice = "9"; }, /can't be more/],
    [(c) => { c.coachEmail = "not an email"; }, /coach email/],
  ];
  cases.forEach(([mutate, expected], i) => {
    const t = boot(); seed(t);
    const c = goodClub(); mutate(c);
    const before = t.sheets.Clubs.rows.length;
    assert.throws(() => t.api("api_newClub", c), expected, "case " + i);
    assert.strictEqual(t.sheets.Clubs.rows.length, before, "case " + i + " must not write");
  });
});

test("new club: text that a Sheet would treat as a formula is stored as plain text", () => {
  const t = boot(); seed(t);
  const c = goodClub(); c.venue = "=HYPERLINK(\"http://evil\")"; c.address = "+44 High Street, Leeds"; c.clubName = "@Bad";
  t.api("api_newClub", c);
  const row = t.sheets.Clubs.rows[3];
  assert.ok(row[2].startsWith("'="), "venue is marked as text");
  assert.ok(row[3].startsWith("'+"), "address is marked as text");
  assert.ok(row[1].startsWith("'@"), "name is marked as text");
});

test("new club: dates may skip a half-term week", () => {
  const t = boot(); seed(t);
  const c = goodClub(); c.dates = [wed(0), wed(1), wed(3), wed(4)];
  assert.strictEqual(t.api("api_newClub", c).ok, true);
});

// ---- school details, emails and feedback ---------------------------------------------------------
test("school details: saved once per school, phone kept as text, and the coach's email changes on every session", () => {
  const t = boot(); seed(t);
  const d = { contactName: "Mrs Head", contactEmail: "head@example.com", contactPhone: "01274 000000", coachName: "Kate", space: "Outdoors", charge: "12.5", arrival: "Side gate", notes: "=1+1", coachEmail: "kate@example.com" };
  t.api("api_saveDetails", "cot-2027-1", d); t.api("api_saveDetails", "cot-2027-1", { ...d, coachName: "Kate B" });
  const rows = t.sheets["School details"].rows; assert.strictEqual(rows.length, 2, "one row, updated not repeated");
  assert.deepStrictEqual(rows[1].slice(0, 9), ["cot-2027-1", "Mrs Head", "head@example.com", "01274 000000", "Kate B", "Outdoors", 12.5, "Side gate", "'=1+1"]);
  const c = t.api("api_clubs").clubs; assert.strictEqual(c[0].details.contactName, "Mrs Head"); assert.strictEqual(c[0].coachEmail, "kate@example.com");
  assert.deepStrictEqual(t.sheets.Clubs.rows.slice(1).map((r) => r[15]), ["kate@example.com", "kate@example.com"]);
});
test("school details: bad emails, places and charges are refused and nothing is saved", () => {
  const t = boot(); seed(t);
  for (const bad of [{ contactEmail: "nope" }, { coachEmail: "nope" }, { space: "Moon" }, { charge: "-1" }, { charge: "lots" }]) assert.throws(() => t.api("api_saveDetails", "cot-2027-1", bad));
  assert.throws(() => t.api("api_saveDetails", "other", {}), /Club not found/); assert.ok(!t.sheets["School details"]);
});
test("automatic emails can't be turned on before they're set up, and each switch is separate", () => {
  const t = boot(); seed(t);
  assert.throws(() => t.api("api_setEmails", "reminders", true), /set up/); assert.throws(() => t.api("api_setEmails", "feedback", true), /set up/); assert.throws(() => t.api("api_setEmails", "toString", true), /not found/);
  t.sheets.Settings.rows.push(["Feedback app address", "https://example.test/exec"], ["Feedback link key (keep private)", "k".repeat(64)]);
  t.api("api_setEmails", "reminders", true); let f = t.api("api_feedback"); assert.deepStrictEqual([f.reminders, f.on, f.endsOnly], [true, false, false]);
  t.api("api_setEmails", "feedback", true); t.api("api_setEmails", "endsOnly", true); t.api("api_setEmails", "reminders", false);
  f = t.api("api_feedback"); assert.deepStrictEqual([f.reminders, f.on, f.endsOnly], [false, true, true]);
});
const inDays = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const runs = (t, ...days) => t.sheets.Clubs.rows.slice(1).filter((r) => r[0] === "cot-2027-1").forEach((r) => { r[5] = days.map(inDays).join(", "); });
const addBlock = (t, id, name, open, ...days) => { const r = t.sheets.Clubs.rows[1].slice(); r[0] = id; r[1] = name; r[5] = days.map(inDays).join(", "); r[14] = open; t.sheets.Clubs.rows.push(r); return r; };
const plain = (x) => JSON.parse(JSON.stringify(x));
const todo = (t) => plain(t.api("api_overview").nextBlocks.map((n) => n.step));
test("next block: nothing until three weeks before the end, then ask, wait, set up, open, done", () => {
  const t = boot(); seed(t); runs(t, -6, 1, 8, 15, 22); assert.deepStrictEqual(todo(t), []);
  runs(t, -7, 0, 7, 14, 21); assert.deepStrictEqual(todo(t), ["ask"]); const n = t.api("api_overview").nextBlocks[0]; assert.strictEqual(n.children, 5); assert.strictEqual(n.replyBy, inDays(7));
  t.api("api_setNextBlock", "cot-2027-1", "Asked", ""); assert.deepStrictEqual(todo(t), ["waiting"]); t.sheets["School details"].rows[1][11] = inDays(-8); assert.strictEqual(t.api("api_overview").nextBlocks[0].days, 8);
  t.api("api_setNextBlock", "cot-2027-1", "Yes", ""); assert.deepStrictEqual(todo(t), ["setup"]);
  const b = addBlock(t, "cot-2027-2", "Cottingley", "no", 35, 42); assert.deepStrictEqual(todo(t), ["open"]); b[14] = "yes"; assert.deepStrictEqual(todo(t), []);
});
test("next block: can't host, then families are sent to a new school's block that starts later", () => {
  const t = boot(); seed(t); runs(t, -7, 0, 7); t.api("api_saveDetails", "cot-2027-1", { contactPhone: "01274 000000" }); t.api("api_setNextBlock", "cot-2027-1", "Can't host", ""); assert.deepStrictEqual(todo(t), ["find"]);
  addBlock(t, "early-1", "Early", "yes", 3, 10); addBlock(t, "beech-1", "Beech", "no", 21, 28); assert.deepStrictEqual(plain(t.api("api_overview").nextBlocks[0].options.map((o) => o.clubId)), ["beech-1"]);
  for (const bad of ["early-1", "cot-2027-1", "nope"]) assert.throws(() => t.api("api_setNextBlock", "cot-2027-1", "Can't host", bad), /starts after/); assert.throws(() => t.api("api_setNextBlock", "cot-2027-1", "Maybe", ""), /choose one/);
  t.api("api_setNextBlock", "cot-2027-1", "Can't host", "beech-1"); assert.deepStrictEqual(todo(t), ["open"]);
  t.api("api_saveDetails", "cot-2027-1", { contactPhone: "01274 111111" }); const r = t.sheets["School details"].rows; assert.strictEqual(r.length, 2); assert.deepStrictEqual([r[1][3], r[1][10], r[1][12]], ["01274 111111", "Can't host", "beech-1"], "changing the contact keeps the answer");
  t.api("api_setNextBlock", "cot-2027-1", "Not running", ""); assert.deepStrictEqual(todo(t), []);
});
const ready = (t) => { t.sheets.Settings.rows.push(["Parents' email (replies go here)", "club@example.com"]); return t; };
const msg = (x) => ({ id: "m1", clubId: "cot-2027-1", subject: "Hello", message: "First <b>part</b>.\n\nSecond part\nof it.", ...x });
test("messages: one email per family, to paid live bookings only, never showing other addresses", () => {
  const t = ready(boot()); seed(t); const r = t.api("api_message", msg({ coach: true })); assert.strictEqual(r.sent, 4);
  assert.deepStrictEqual(t.state.sent.map((m) => m.to).sort(), ["alice@example.com", "bob@example.com", "coach@example.com", "hal@example.com"]);
  assert.ok(t.state.sent.every((m) => m.name === "Freewheelerz" && m.replyTo === "club@example.com" && !m.cc && !m.bcc)); const h = t.state.sent.find((m) => m.to === "bob@example.com").htmlBody;
  assert.ok(/Hi Bob,/.test(h) && /&lt;b&gt;/.test(h) && /Second part<br>of it/.test(h)); assert.strictEqual(t.sheets["Messages sent"].rows.length, 2);
  assert.strictEqual(t.api("api_message", msg({ coach: true })).already, true); assert.strictEqual(t.state.sent.length, 4, "a double tap sends nothing more");
});
test("messages: one session, one booking, or a test to Phil only", () => {
  const t = ready(boot()); seed(t); t.api("api_message", msg({ sessionId: "S2" })); assert.deepStrictEqual(t.state.sent.map((m) => m.to), ["bob@example.com"]); t.state.sent.length = 0;
  t.api("api_message", msg({ id: "m2", bookingId: "FW-A" })); assert.deepStrictEqual(t.state.sent.map((m) => m.to), ["alice@example.com"]); t.state.sent.length = 0;
  t.api("api_message", msg({ id: "m3", test: true })); assert.deepStrictEqual(t.state.sent.map((m) => m.to + m.subject), ["club@example.comTEST: Hello"]); t.api("api_message", msg({ id: "m3" })); assert.strictEqual(t.state.sent.length, 4, "a test doesn't use up the real send");
});
test("messages: refused when empty, when there aren't enough emails left today, or with nobody to send to; a failure is reported", () => {
  const t = ready(boot()); seed(t); for (const bad of [{ subject: "" }, { message: "Hi" }, { id: "" }, { clubId: "x" }, { bookingId: "FW-C" }, { bookingId: "FW-G" }]) assert.throws(() => t.api("api_message", msg(bad)));
  t.state.mail.quota = 12; assert.throws(() => t.api("api_message", msg()), /only let 2 more/); assert.strictEqual(t.state.sent.length, 0); assert.ok(!t.sheets["Messages sent"]); t.state.mail.quota = 90;
  const h = t.sheets.Bookings.rows[0].indexOf("Parent email"); t.sheets.Bookings.rows.find((r) => r[0] === "FW-A")[h] = "bounce@example.com"; assert.deepStrictEqual(plain(t.api("api_message", msg())), { ok: true, sent: 2, failed: ["bounce@example.com"] });
  assert.throws(() => { const u = boot(); seed(u); u.api("api_message", msg()); }, /Settings/);
});
test("dates: move, cancel and add, on every session of the school, kept in order", () => {
  const t = boot(); seed(t); runs(t, 2, 9, 16); const dates = () => t.sheets.Clubs.rows.slice(1).map((r) => r[5]);
  t.api("api_changeDate", "cot-2027-1", inDays(2), inDays(23)); assert.deepStrictEqual(dates(), Array(2).fill([9, 16, 23].map(inDays).join(", "))); t.api("api_changeDate", "cot-2027-1", inDays(16), ""); t.api("api_changeDate", "cot-2027-1", "", inDays(11));
  assert.deepStrictEqual(dates(), Array(2).fill([9, 11, 23].map(inDays).join(", ")));
  for (const [a, b] of [["", ""], [inDays(5), inDays(6)], [inDays(9), inDays(11)], [inDays(9), inDays(-3)], [inDays(9), "2027-02-31"], [inDays(9), "soon"]]) assert.throws(() => t.api("api_changeDate", "cot-2027-1", a, b)); runs(t, -7, 0, 7); assert.throws(() => t.api("api_changeDate", "cot-2027-1", inDays(-7), inDays(9)), /already been/);
  runs(t, 3); assert.throws(() => t.api("api_changeDate", "cot-2027-1", inDays(3), ""), /only session/);
});
test("moving a child: only into a space, only paid bookings, and only that child moves", () => {
  const t = boot(); seed(t); const at = (id, c) => t.sheets.Children.rows.find((r) => r[0] === id && r[4] === c)[3];
  assert.throws(() => t.api("api_moveChild", "FW-A", "1", "S2"), /full/); t.api("api_moveChild", "FW-B", "1", "S1"); assert.strictEqual(at("FW-B", "Zed"), "S1");
  t.sheets.Clubs.rows[2][11] = 15; t.api("api_moveChild", "FW-A", "1", "S2"); assert.strictEqual(at("FW-A", "Ella"), "S2"); assert.strictEqual(at("FW-H", "Joe"), "S1");
  for (const bad of [["FW-C", "1", "S2"], ["FW-A", "9", "S1"], ["FW-A", "1", "S9"], ["nope", "1", "S1"]]) assert.throws(() => t.api("api_moveChild", ...bad));
});
test("correcting a school: saved on each session, never below the children booked; dates and open/closed stay", () => {
  const t = boot(); seed(t); const f = { venue: "New venue", address: "New address", price: "9", siblingPrice: "8", sessions: [{ time: "3.20–4pm", ages: "Younger", yearGroups: ["Nursery"], places: "12" }, { time: "4.05–4.45pm", ages: "Older", yearGroups: ["Reception"], places: "10" }] };
  const was = t.sheets.Clubs.rows.slice(1).map((r) => [r[0], r[1], r[5], r[14], r[15]]); t.api("api_editClub", "cot-2027-1", f); assert.deepStrictEqual(t.sheets.Clubs.rows[2].slice(2, 14).filter((_, i) => i !== 2 && i !== 3), ["New venue", "New address", "S2", "Session 2", "4.05–4.45pm", "Older", "Reception", 10, 9, 8]);
  assert.deepStrictEqual(t.sheets.Clubs.rows.slice(1).map((r) => [r[0], r[1], r[5], r[14], r[15]]), was); f.sessions[0].places = "1"; assert.throws(() => t.api("api_editClub", "cot-2027-1", f), /already has/); f.sessions.pop(); assert.throws(() => t.api("api_editClub", "cot-2027-1", f));
});
test("possible hosts: added once, updated in place, due ones shown, and a phone number stays text", () => {
  const t = boot(); seed(t); const id = t.api("api_saveHost", { school: "Westgate Primary", contactPhone: "01943 000000", stage: "Contacted", nextOn: inDays(-1) }).id; t.api("api_saveHost", { school: "Poplar Street", nextOn: inDays(4) });
  assert.throws(() => t.api("api_saveHost", { school: "westgate primary" }), /already on the list/); assert.deepStrictEqual(plain(t.api("api_overview").hostsDue.map((h) => h.school)), ["Westgate Primary"]);
  t.api("api_saveHost", { id, school: "Westgate Primary", contactPhone: "01943 111111", stage: "Said no", nextOn: inDays(-1), notes: "=1+1" }); assert.strictEqual(t.sheets["Possible hosts"].rows.length, 3); assert.deepStrictEqual(t.sheets["Possible hosts"].rows[1].slice(0, 10), [id, "Westgate Primary", "", "", "", "01943 111111", "", "Said no", inDays(-1), "'=1+1"]);
  assert.strictEqual(t.api("api_overview").hostsDue.length, 0); for (const bad of [{ school: "" }, { school: "New", contactEmail: "x" }, { school: "New", stage: "?" }, { school: "New", nextOn: "soon" }, { id: "H99", school: "New" }]) assert.throws(() => t.api("api_saveHost", bad));
});
test("money: what's left after the coach and the school's charge, for every week of the block", () => {
  const t = boot(); seed(t); t.api("api_saveDetails", "cot-2027-1", { charge: "10", coachCost: "60" }); const c = t.api("api_overview").clubs[0]; assert.strictEqual(c.costs, 70 * c.dates.length); assert.strictEqual(c.left, c.net - c.costs);
});
test("league table: fair per-week profit, a plain verdict, and the one thing that would help", () => {
  const t = boot(); seed(t); const C = t.sheets.Clubs.rows, B = t.sheets.Bookings.rows, K = t.sheets.Children.rows, bh = B[0], kh = K[0]; C.length = B.length = K.length = 1;
  const school = (id, name, kids, from, weeks, places, more = {}) => { const r = ["", "", "V", "A", "Monday", "", "S1", "Session 1", "3.30–4.10pm", "x", "Nursery, Reception", places, 8, 7, more.open || "yes", "c@example.com"]; r[0] = id; r[1] = name; r[5] = Array.from({ length: weeks }, (_, i) => inDays(from + i * 7)).join(", "); C.push(r);
    for (let i = 0; i < kids; i++) { const b = bh.map(() => ""), k = kh.map(() => ""), bid = "FW-" + id.toUpperCase().replace("-", "") + i, put = (row, h, o) => Object.entries(o).forEach(([c, v]) => { row[h.indexOf(c)] = v; }); put(b, bh, { "Booking ID": bid, Status: "PAID", "Club ID": id, "Parent name": "P", "Parent email": (more.family || name) + i + "@example.com", "Total (£)": 8 * weeks, Mode: "live", Created: new Date() }); put(k, kh, { "Booking ID": bid, Child: 1, "Club ID": id, "Session ID": "S1", "First name": "K", "Price (£)": 8 * weeks }); B.push(b); K.push(k); }
    if (more.cost !== 0) t.api("api_saveDetails", id, { coachCost: String(more.cost || 60), contactEmail: "head@example.com", contactName: "Mrs Head" }); };
  school("good-1", "Good", 12, -7, 5, 15); school("weak-1", "Weak", 3, 5, 6, 15); school("full-1", "Full", 10, -7, 5, 10); school("far-1", "Far", 1, 60, 5, 15); school("free-1", "Nocost", 9, -7, 5, 15, { cost: 0 }); school("old-1", "Back", 6, -60, 5, 15); school("old-2", "Back", 2, 3, 5, 15); school("shut-1", "Shut", 0, 30, 5, 15, { open: "no" });
  const L = Object.fromEntries(t.api("api_overview").league.map((r) => [r.name, plain(r)])); assert.ok(!L.Shut, "never opened: not ranked");
  assert.deepStrictEqual([L.Good.state, L.Good.week, L.Good.children], ["well", 36, 12]); assert.deepStrictEqual([L.Weak.state, L.Weak.week], ["push", -36]); assert.ok(/^5 more children would cover its costs/.test(L.Weak.advice[0].text)); assert.strictEqual(3 + 5 >= 60 / 8, true);
  assert.strictEqual(L.Full.state, "well"); assert.ok(/It's full/.test(L.Full.advice[0].text)); assert.strictEqual(L.Far.state, "early"); assert.ok(L.Nocost.advice.some((a) => a.do === "costs")); assert.deepStrictEqual([L.Back.clubId, L.Back.blocks, L.Back.stayed, L.Back.before], ["old-2", 2, 2, 6]); assert.ok(L.Back.advice.some((a) => /Only 2 of 6 families came back/.test(a.text)));
});
test("league table: lukewarm parents and children not turning up are pointed out; a few answers aren't enough to judge", () => {
  const t = boot(); seed(t); runs(t, -7, 0, 7); const P = ["Sent", "Club ID", "Club", "Booking ID", "Parent", "Session date", "When", "Answer", "Book again", "Comment", "Please get in touch", "OK to quote", "Dealt with"], say = (...a) => { t.sheets["Parent feedback"] = emptySheet(); t.sheets["Parent feedback"].rows.push(P, ...a.map((x, i) => [new Date(), "cot-2027-1", "Cottingley", "FW-" + i, "P", inDays(-7), "", x, "", "", "No", "No", ""])); return plain(t.api("api_overview").league[0]); };
  assert.strictEqual(say("It was OK", "It was OK").score, -1); let r = say("It was OK", "It was OK", "Loved it", "We missed the session"); assert.strictEqual(r.state, "push"); assert.ok(/lukewarm/.test(r.advice[0].text)); r = say("5 stars", "4 stars", "5 stars"); assert.strictEqual(r.stars, 4.7); assert.ok(!r.advice.some((a) => /lukewarm/.test(a.text)));
  t.sheets["Coach reports"] = emptySheet(); t.sheets["Coach reports"].rows.push(["Sent", "Club ID", "Club", "Date", "Coach", "Came", "Booked", "Absent", "How it went", "Support or session change", "Accident or concern", "Accident details", "For next week", "Dealt with"], [new Date(), "cot-2027-1", "Cottingley", inDays(-7), "K", "2", "5", "", "Good", "", "No", "", "", ""]); assert.ok(plain(t.api("api_overview").league[0]).advice.some((a) => /Only 40% are turning up/.test(a.text)));
});
test("asking a school to share the link: one email to the school, once, with a working link", () => {
  const t = ready(boot()); seed(t); const m = { id: "n1", clubId: "cot-2027-1", subject: "Places", message: "Hi <b>there</b>,\n\nhttps://proridecoaching.co.uk/freewheelerz/book/?club=cot-2027-1\n\nThanks" }; assert.throws(() => t.api("api_mailSchool", m), /Add the school contact's email/);
  t.api("api_saveDetails", "cot-2027-1", { contactEmail: "head@example.com" }); t.api("api_mailSchool", m); assert.strictEqual(t.api("api_mailSchool", m).already, true); assert.deepStrictEqual(t.state.sent.map((x) => x.to), ["head@example.com"]); assert.ok(/<a href="https:\/\/proridecoaching\.co\.uk\/freewheelerz\/book\/\?club=cot-2027-1">/.test(t.state.sent[0].htmlBody) && /&lt;b&gt;/.test(t.state.sent[0].htmlBody));
});
test("only an allowed person can use the new functions", () => {
  const t = boot({ email: "stranger@example.com" }); seed(t);
  for (const [n, ...a] of [["api_saveDetails", "cot-2027-1", {}], ["api_feedback"], ["api_setEmails", "feedback", false], ["api_setDealt", "report", "x", true], ["api_setNextBlock", "cot-2027-1", "Yes", ""], ["api_message", {}], ["api_mailSchool", {}], ["api_changeDate", "cot-2027-1", "", ""], ["api_moveChild", "FW-A", "1", "S2"], ["api_editClub", "cot-2027-1", {}], ["api_saveHost", {}]]) assert.throws(() => t.api(n, ...a), /Not allowed/, n);
});

// ---- the page itself --------------------------------------------------------------------------
test("the page script has no un-escaped output of Sheet text", () => {
  const html = fs.readFileSync(path.join(__dirname, "Index.html"), "utf8");
  const script = html.slice(html.indexOf("<script>"));
  // every use of "innerHTML" must be fed by the view functions, which only build text through esc()
  assert.ok(/function esc\(/.test(script));
  assert.ok(!/\.innerHTML\s*=\s*[a-z]*\.(parent|name|email|needs|emergency|school)/i.test(script));
  assert.ok(!/eval\(|document\.write\(/.test(script));
});

console.log(passed + " admin app checks passed");
