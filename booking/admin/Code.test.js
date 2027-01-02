// Tests for the Freewheelerz admin app. Run with:  node booking/admin/Code.test.js
// The app normally runs inside Google Apps Script, so this stands in for the Sheet, sign-in and
// page service, builds AdminApp.gs from Code.gs + Index.html, and runs the real code against them.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { boot, seed, BOOKING_HEADERS, DAY, now } = require("./harness");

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
test("only an allowed person can use the new functions", () => {
  const t = boot({ email: "stranger@example.com" }); seed(t);
  for (const [n, ...a] of [["api_saveDetails", "cot-2027-1", {}], ["api_feedback"], ["api_setEmails", "feedback", false], ["api_setDealt", "report", "x", true]]) assert.throws(() => t.api(n, ...a), /Not allowed/, n);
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
