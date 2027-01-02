// Tests for the Freewheelerz feedback app. Run with:  node booking/feedback/Code.test.js
// Runs the real Code.gs + Page.html against a fake Sheet, clock, mailbox and web page.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const crypto = require("crypto");
const { execFileSync } = require("child_process");
const { JSDOM } = require("jsdom");
const admin = require("../admin/harness");

execFileSync("node", [path.join(__dirname, "build.js")], { stdio: "pipe" });
const code = fs.readFileSync(path.join(__dirname, "FeedbackApp.gs"), "utf8");

function boot(nowIso = "2027-01-11T17:05:00Z", email = "owner@example.com") {
  const a = admin.boot(); admin.seed(a);               // the same made-up bookings the admin tests use
  // Fixed pay dates, so these checks give the same answer whatever day they're run.
  const bh = a.sheets.Bookings.rows[0]; a.sheets.Bookings.rows.slice(1).forEach((r) => { r[bh.indexOf("Paid at")] = r[bh.indexOf("Created")] = new Date("2026-12-20T10:00:00Z"); });
  const s = a.sheets, sent = [], state = { now: nowIso, email, quota: 90, opens: 0, reads: 0, fetched: [], page: { code: 200, text: "<html>" }, html: "", triggers: [] };
  s.Settings.rows.push(["Copy of each booking to", "prorideadmin@example.com"], ["Parents' email (replies go here)", "club@example.com"]);
  class FakeDate extends Date { constructor(...x) { if (x.length) super(...x); else super(state.now); } static now() { return new Date(state.now).getTime(); } }
  state.api = () => { const clubs = {}; s.Clubs.rows.slice(1).forEach((r) => { (clubs[r[0]] = clubs[r[0]] || { clubId: r[0], sessions: [] }).sessions.push({ sessionId: r[6], open: r[14] === "yes" }); }); return { code: 200, text: JSON.stringify({ ok: true, clubs: Object.values(clubs) }) }; };
  const ctx = {
    console, Date: FakeDate, Math, JSON, String, Number, Object, Array, RegExp, isNaN, encodeURIComponent,
    Utilities: {
      getUuid: () => crypto.randomUUID(), sleep() {},
      formatDate: (d, tz, f) => f === "H" ? String(d.getUTCHours()) : d.toISOString().slice(0, 10),
      computeHmacSha256Signature: (v, k) => Array.from(crypto.createHmac("sha256", k).update(v).digest()).map((b) => (b > 127 ? b - 256 : b)),
    },
    Session: { getActiveUser: () => ({ getEmail: () => state.email }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    MailApp: { getRemainingDailyQuota: () => state.quota, sendEmail: (m) => { if (state.bounce && m.to === state.bounce) throw new Error("Invalid email"); if (state.count) state.quota--; sent.push(JSON.parse(JSON.stringify(m))); } },
    ScriptApp: {
      getService: () => ({ getUrl: () => "https://script.google.com/macros/s/TEST/exec" }),
      getProjectTriggers: () => state.triggers, deleteTrigger: (t) => { state.triggers = state.triggers.filter((x) => x !== t); },
      newTrigger: () => { const b = { timeBased: () => b, atHour: () => b, everyHours: () => b, create: () => state.triggers.push({ getUniqueId: () => "T" + state.triggers.length }) }; return b; },
    },
    UrlFetchApp: { fetch: (url) => { state.fetched.push(url); const api = /script\.google/.test(url); const r = api ? state.api() : state.page; return { getResponseCode: () => r.code, getContentText: () => r.text }; } },
    SpreadsheetApp: { ProtectionType: { SHEET: "SHEET" }, openById: () => (state.opens++, { getSheetByName: (n) => { const sh = s[n]; if (!sh) return null; state.reads++; return Object.assign(sh, { getProtections: () => sh.guard || [], protect: () => { const g = { setDescription: () => g, setWarningOnly: (v) => { sh.guard = [v]; return g; } }; return g; } }); }, insertSheet: (n) => (s[n] = admin.emptySheet()), getOwner: () => ({ getEmail: () => "Owner@Example.com" }) }) },

    HtmlService: { createHtmlOutput: (html) => { state.html = html; const o = { setTitle: () => o, addMetaTag: () => o }; return o; } },
  };
  vm.createContext(ctx); vm.runInContext(code, ctx);
  const t = { ctx, sheets: s, sent, state,
    set(name, v) { s.Settings.rows.find((r) => r[0].startsWith(name))[1] = v; return t; },
    ready(...on) { ctx.setup(); ctx.doGet({ parameter: {} }); on.forEach((n) => t.set(n, "yes")); return t; },
    due() { const n = sent.length; ctx.sendDue_(state.now.slice(0, 10), new Date(state.now).getUTCHours()); return sent.slice(n); },
    link: (html, n = 0) => { const u = new URL([...html.matchAll(/href="([^"]+)"/g)][n][1].replace(/&amp;/g, "&")); return Object.fromEntries(u.searchParams); },
    async open(params) {
      ctx.doGet({ parameter: params });
      const dom = new JSDOM(state.html, { runScripts: "dangerously", url: "https://example.test/", beforeParse(w) {
        w.scrollTo = () => {};
        const chain = (ok, bad) => new Proxy({}, { get: (_, n) => n === "withSuccessHandler" ? (f) => chain(f, bad) : n === "withFailureHandler" ? (f) => chain(ok, f)
          : (arg) => { let r; try { r = ctx[n](JSON.parse(JSON.stringify(arg))); } catch (e) { bad(e); return; } ok(r); } });
        w.google = { script: { run: chain() } };
      } });
      const d = dom.window.document;
      return { d, w: dom.window, text: () => d.getElementById("fb").textContent, click: (el) => el.click(), pick: (n, v) => d.querySelector(`input[name="${n}"][value="${v}"]`).click(), type: (id, v) => { d.getElementById(id).value = v; }, send: () => d.getElementById("send").click() };
    } };
  return t;
}
const rowsOf = (t, name) => { const [h, ...r] = t.sheets[name].rows; return r.map((x) => Object.fromEntries(h.map((k, i) => [k, x[i]]))); };
let passed = 0;
async function test(name, fn) { try { await fn(); passed++; } catch (e) { console.error("FAIL: " + name + "\n  " + (e.stack || e)); process.exitCode = 1; } }

const FB = "Feedback emails on", RE = "Reminder emails on";
(async () => {
  await test("everything is off until turned on, even after set-up", () => {
    for (const now of ["2027-01-09T10:00:00Z", "2027-01-11T17:05:00Z"]) assert.strictEqual(boot(now).ready().due().length, 0);
  });
  await test("only the owner can run set-up, and only the real timer can start the hourly job", () => {
    const t = boot(undefined, ""); assert.throws(() => t.ctx.setup(), /Not allowed/);
    const o = boot().ready(FB); assert.throws(() => o.ctx.everyHour(), /Not allowed/); assert.throws(() => o.ctx.everyHour({ triggerUid: "guess" }), /Not allowed/);
    o.ctx.everyHour({ triggerUid: o.state.triggers[0].getUniqueId() }); assert.strictEqual(o.sent.filter((m) => /go today/.test(m.subject)).length, 4);
    o.ctx.setup(); assert.strictEqual(o.state.triggers.length, 1, "running set-up twice doesn't double the emails");
  });

  // ---- reminders
  await test("reminders go two days before, once, to paid live bookings only", () => {
    const t = boot("2027-01-09T10:00:00Z").ready(RE), m = t.due();
    assert.deepStrictEqual(m.map((x) => x.to).sort(), ["alice@example.com", "bob@example.com", "hal@example.com"]);
    assert.ok(m.every((x) => x.replyTo === "club@example.com" && /Monday 11 January/.test(x.subject)));
    t.state.now = "2027-01-09T11:00:00Z"; assert.strictEqual(t.due().length, 0); t.state.now = "2027-01-10T10:00:00Z"; assert.strictEqual(t.due().length, 0, "not again the day before");
    t.state.now = "2027-01-11T10:00:00Z"; assert.strictEqual(t.due().length, 0, "nor on the day");
    t.state.now = "2027-01-16T10:00:00Z"; assert.strictEqual(t.due().length, 3, "and again for the second session");
  });
  await test("a reminder says who, when, where and what to wear, and the first asks parents to stay", () => {
    const t = boot("2027-01-09T10:00:00Z").ready(RE), h = t.due().find((x) => x.to === "alice@example.com").htmlBody;
    assert.ok(/Here are the details:/.test(h) && /<b>Ella Smith:<\/b> 3\.30–4\.10pm/.test(h) && /Cottingley Village Primary School, Cottingley Moor Road/.test(h) && /trainers/.test(h) && /stay for this first session/.test(h) && !/outside/.test(h));
    t.state.now = "2027-01-16T10:00:00Z"; assert.ok(!/stay for this first/.test(t.due()[0].htmlBody));
    t.state.now = "2027-02-06T10:00:00Z"; assert.ok(/last session of this block/.test(t.due().find((x) => x.to === "alice@example.com").htmlBody));
  });
  await test("outdoor clubs are told to bring a warm layer", () => {
    const t = boot("2027-01-09T10:00:00Z").ready(RE); t.sheets["School details"] = admin.emptySheet();
    t.sheets["School details"].rows.push(["Club ID", "Coach name", "Where it runs"], ["cot-2027-1", "Kate Example", "Outdoors, indoors if wet"]);
    assert.ok(/warm layer/.test(t.due()[0].htmlBody));
  });
  await test("a reminder missed on the first day goes the day before, and never at night", () => {
    const t = boot("2027-01-10T07:00:00Z").ready(RE); assert.strictEqual(t.due().length, 0); t.state.now = "2027-01-10T21:00:00Z"; assert.strictEqual(t.due().length, 0);
    t.state.now = "2027-01-10T09:00:00Z"; assert.strictEqual(t.due().length, 3);
  });
  await test("someone who booked in the last day isn't sent a reminder on top of their confirmation", () => {
    const t = boot("2027-01-09T10:00:00Z").ready(RE), h = t.sheets.Bookings.rows[0], row = t.sheets.Bookings.rows.find((r) => r[0] === "FW-A");
    row[h.indexOf("Paid at")] = new Date("2027-01-09T08:00:00Z"); assert.ok(!t.due().some((x) => x.to === "alice@example.com"));
  });
  await test("taking a cancelled date off the school stops its reminder", () => {
    const t = boot("2027-01-16T10:00:00Z").ready(RE); t.sheets.Clubs.rows.slice(1).forEach((r) => { r[5] = r[5].replace("2027-01-18, ", ""); }); assert.strictEqual(t.due().length, 0);
  });

  // ---- after the session
  await test("feedback goes once the last session has finished, the same day, once", () => {
    const t = boot("2027-01-11T16:59:00Z").ready(FB); assert.strictEqual(t.due().length, 0, "4.55pm finish: not in the 4pm hour");
    t.state.now = "2027-01-11T17:10:00Z"; assert.deepStrictEqual(t.due().map((m) => m.to).sort(), ["alice@example.com", "bob@example.com", "coach@example.com", "hal@example.com"]);
    t.state.now = "2027-01-11T18:10:00Z"; assert.strictEqual(t.due().length, 0); t.state.now = "2027-01-13T17:10:00Z"; assert.strictEqual(t.due().length, 0);
  });
  await test("finish times are read however they're typed", () => {
    const e = (time) => boot().ctx.endHour_({ sessions: [{ time }] });
    assert.deepStrictEqual(["3.30–4.10pm", "4.15–4.55pm", "9.30-10.15am", "11.30am–12.15pm", "3:15-4:00", "5–6pm", "tbc", "7.30-8.30pm"].map(e), [17, 17, 11, 13, 16, 18, 17, 20]);
  });
  await test("it can be set to ask parents after the first and last session only; the coach is still asked every time", () => {
    const t = boot("2027-01-18T17:05:00Z").ready(FB).set("Ask parents", "first and last"); assert.deepStrictEqual(t.due().map((m) => m.to), ["club@example.com", "coach@example.com"], "the first is the prompt to Phil about the next block");
    t.state.now = "2027-02-08T17:05:00Z"; assert.strictEqual(t.due().length, 4);
  });
  await test("stops before using up the day's emails, so booking confirmations can still go", () => {
    const t = boot("2027-01-09T10:00:00Z").ready(RE, FB); t.state.quota = 30; assert.strictEqual(t.due().length, 0);
  });
  await test("no email mentions the next block, because the privacy notice promises no marketing emails", () => {
    const t = boot("2027-02-08T17:05:00Z").ready(RE, FB); const next = t.sheets.Clubs.rows[1].slice(); next[0] = "cot-2027-2"; next[5] = "2027-02-22, 2027-03-01"; t.sheets.Clubs.rows.push(next);
    const m = t.due(); assert.strictEqual(m.length, 4); assert.ok(!m.some((x) => /next block|cot-2027-2/.test(x.htmlBody)));
  });

  // ---- coach's form
  const coachMail = (t) => t.due().find((m) => m.to === "coach@example.com");
  await test("the coach's form: shows first names and an initial, no contact or medical details", async () => {
    const t = boot().ready(FB), p = await t.open(t.link(coachMail(t).htmlBody));
    assert.ok(/Ella S/.test(p.text()) && /Amy J/.test(p.text()) && !/Smith|Jones/.test(p.text()));
    assert.ok(!/07700|@example|Asthma|Alice/.test(t.state.html)); assert.ok(!/Max L|Ivy F|Tess/.test(p.text()), "refunded, unpaid and test children are left out");
  });
  await test("the coach's report is saved with who came; sending again replaces it", async () => {
    const t = boot().ready(FB), link = t.link(coachMail(t).htmlBody); t.sent.length = 0;
    let p = await t.open(link);
    p.send(); assert.ok(/Please give your name/.test(p.text()));
    p.type("coach", "Kate"); p.send(); assert.ok(/Please say how it went/.test(p.text()));
    p.pick("went", "Good"); p.send(); assert.ok(/accident or concern/.test(p.text()));
    p.pick("accident", "No"); p.d.querySelector('input[name="here"]').click(); p.type("next", "=HYPERLINK(1)"); p.send();
    assert.ok(/Thank you/.test(p.text()));
    let r = rowsOf(t, "Coach reports"); assert.strictEqual(r.length, 1);
    assert.deepStrictEqual([r[0].Coach, r[0].Came, r[0].Booked, r[0].Absent, r[0]["How it went"], r[0]["Accident or concern"], r[0]["For next week"]], ["Kate", "4", "5", "Ella S", "Good", "No", "'=HYPERLINK(1)"]);
    assert.strictEqual(t.sent.length, 0, "no alert when all is well");
    p = await t.open(link); assert.ok(/already sent a report/.test(p.text()));
    p.type("coach", "Kate"); p.pick("went", "OK"); p.pick("accident", "No"); p.send();
    r = rowsOf(t, "Coach reports"); assert.strictEqual(r.length, 1); assert.strictEqual(r[0]["How it went"], "OK"); assert.strictEqual(r[0].Came, "5");
  });
  await test("an accident must be described, and alerts the Freewheelerz inbox, never the Pro Ride one", async () => {
    const t = boot().ready(FB), p = await t.open(t.link(coachMail(t).htmlBody)); t.sent.length = 0;
    p.type("coach", "Kate"); p.pick("went", "Poor"); p.pick("accident", "Yes"); assert.strictEqual(p.d.getElementById("acc").hidden, false);
    p.send(); assert.ok(/Please say what happened/.test(p.text()));
    p.type("accnotes", "Grazed knee <b>, mum told"); p.send();
    assert.deepStrictEqual(t.sent.map((m) => m.to), ["club@example.com"]); assert.ok(/Accident or concern at Cottingley/.test(t.sent[0].subject) && /&lt;b&gt;/.test(t.sent[0].htmlBody));
  });
  await test("wrong, changed, early and old links are refused, and so is sending from them", async () => {
    const t = boot().ready(FB), good = t.link(coachMail(t).htmlBody);
    for (const bad of [{ ...good, k: "0".repeat(32) }, { ...good, k: "" }, { ...good, d: "2027-01-18" }, { ...good, c: "other" }, {}]) {
      const p = await t.open(bad); assert.ok(/isn't working/.test(p.text())); assert.ok(!/Ella/.test(t.state.html));
      assert.throws(() => t.ctx.sendCoachReport({ ...bad, coach: "X Y", went: "Good", accident: false, here: [] }), /expired/);
    }
    t.state.now = "2027-01-18T10:00:00Z"; assert.ok(!/isn't working/.test((await t.open(good)).text()), "works for a week");
    t.state.now = "2027-01-19T10:00:00Z"; assert.ok(/isn't working/.test((await t.open(good)).text()), "then stops");
  });
  await test("without a link key nothing opens", async () => {
    const t = boot(); assert.ok(/isn't working/.test((await t.open({ c: "cot-2027-1", d: "2027-01-11", k: "" })).text()));
  });

  // ---- parents' form
  const parentMail = (t, to) => t.due().find((m) => m.to === to);
  await test("after a session: one answer, saved against that date; a suggestion needs a comment and raises an alert", async () => {
    const t = boot().ready(FB), link = t.link(parentMail(t, "alice@example.com").htmlBody); t.sent.length = 0;
    const p = await t.open(link); assert.strictEqual(p.d.querySelector("h1").textContent, "How did Freewheelerz go today?"); assert.ok(/How did Ella find it/.test(p.text()) && /We missed the session/.test(p.text()) && !p.d.getElementById("quote"));
    p.send(); assert.ok(/choose one of the answers/.test(p.text()));
    assert.ok(!/Not for them/.test(p.text()));
    p.pick("answer", "It would be better if…"); assert.strictEqual(p.d.querySelector('label[for="comment"]').textContent, "It would be better if…"); p.send(); assert.ok(/what would make it better/.test(p.text())); p.type("comment", "it was quieter"); p.send(); assert.ok(/Thank you/.test(p.text()));
    const r = rowsOf(t, "Parent feedback"); assert.deepStrictEqual([r[0]["Booking ID"], r[0]["Session date"], r[0].When, r[0].Answer, r[0].Comment], ["FW-A", "2027-01-11", "Session 1 of 5", "It would be better if…", "it was quieter"]);
    assert.ok(/has a suggestion/.test(t.sent[0].subject) && t.sent[0].to === "club@example.com");
  });
  await test("each week is kept separately; answering the same week again replaces it", async () => {
    const t = boot().ready(FB), one = t.link(parentMail(t, "bob@example.com").htmlBody); t.state.now = "2027-01-18T17:05:00Z"; const two = t.link(parentMail(t, "bob@example.com").htmlBody);
    for (const [l, a] of [[one, "Loved it"], [two, "It was OK"], [two, "Loved it"]]) { const p = await t.open(l); p.pick("answer", a); p.send(); }
    assert.deepStrictEqual(rowsOf(t, "Parent feedback").map((r) => [r.When, r.Answer]), [["Session 1 of 5", "Loved it"], ["Session 2 of 5", "Loved it"]]);
  });
  await test("a parent can ask not to be asked again, and still gets reminders", async () => {
    const t = boot().ready(FB, RE), p = await t.open(t.link(parentMail(t, "bob@example.com").htmlBody)); p.pick("answer", "Loved it"); p.d.getElementById("stop").click(); p.send();
    t.state.now = "2027-01-16T10:00:00Z"; assert.ok(parentMail(t, "bob@example.com")); t.state.now = "2027-01-18T17:05:00Z"; assert.ok(!parentMail(t, "bob@example.com"));
  });
  const addNext = (t, open) => { const n = t.sheets.Clubs.rows[1].slice(); n[0] = "cot-2027-2"; n[5] = "2027-02-22, 2027-03-01"; n[14] = open; t.sheets.Clubs.rows.push(n); return n; };
  await test("after the last session, next block open: rating, then a way straight to booking; quoting only if ticked", async () => {
    const t = boot("2027-02-08T17:05:00Z").ready(FB); addNext(t, "yes");
    const p = await t.open(t.link(parentMail(t, "bob@example.com").htmlBody)); t.sent.length = 0; assert.strictEqual(p.d.querySelector("h1").textContent, "How was Freewheelerz this term?"); assert.ok(/Can we book Zed and Amy onto the next block/.test(p.text()) && /Monday 22 February/.test(p.text()) && !/tell me when/.test(p.text()));
    p.pick("answer", "5 stars"); p.send(); assert.ok(/tell us about the next block/.test(p.text()));
    p.pick("again", "Yes please"); assert.strictEqual(p.d.getElementById("send").textContent, "Send, then book"); p.type("comment", "Brilliant"); p.send(); const r = rowsOf(t, "Parent feedback")[0];
    assert.deepStrictEqual([r.When, r["Book again"], r["OK to quote"]], ["Last session", "Yes please", "No"]); assert.strictEqual(t.sent.length, 0);
    assert.ok(/One last step/.test(p.text()) && /Zed and Amy aren't booked in yet/.test(p.text()) && /club=cot-2027-2$/.test(p.d.querySelector("#fb a.go").href));
    t.state.now = "2027-02-09T10:00:00Z"; assert.ok(!t.due().some((m) => /next block/i.test(m.subject)), "no email about it: they didn't ask for one");
  });
  await test("next block not open yet: parents can ask to be told, and only they get one email when it opens", async () => {
    const t = boot("2027-02-08T17:05:00Z").ready(FB), row = addNext(t, "no"), mail = t.due();
    for (const [to, say] of [["bob@example.com", "Yes please, tell me when booking opens"], ["alice@example.com", "Not this time"], ["hal@example.com", "Yes please, tell me when booking opens"]]) {
      const p = await t.open(t.link(mail.find((m) => m.to === to).htmlBody)); p.pick("answer", "4 stars"); p.pick("again", say); p.send(); assert.strictEqual(/We'll email you as soon as/.test(p.text()), /^Yes/.test(say)); assert.ok(!p.d.querySelector("#fb a.go"));
    }
    t.state.now = "2027-02-09T10:00:00Z"; assert.ok(!t.due().some((m) => /next block/i.test(m.subject)), "not while it's closed"); row[14] = "yes";
    const h = t.sheets.Bookings.rows[0], again = t.sheets.Bookings.rows.find((r) => r[h.indexOf("Parent email")] === "hal@example.com").slice(); again[0] = "FW-HAL2"; again[h.indexOf("Club ID")] = "cot-2027-2"; t.sheets.Bookings.rows.push(again);
    const m = t.due(); assert.deepStrictEqual(m.map((x) => x.to), ["bob@example.com"], "not Alice, who said no, nor Hal, who has already booked"); assert.ok(/club=cot-2027-2/.test(m[0].htmlBody) && /You asked us to tell you/.test(m[0].htmlBody));
    assert.strictEqual(t.due().length, 0, "once only");
  });
  const details = (t, ...more) => { t.sheets["School details"] = admin.emptySheet(); t.sheets["School details"].rows.push(["Club ID", "Coach name", "Where it runs", "Next block", "Next block changed", "Families continue at"], ["cot-2027-1", "Kate", "Indoors", ...more]); return t.sheets["School details"].rows[1]; };
  await test("yes to the next block but not booked: one email two days later, never to anyone who has booked or said no", async () => {
    const t = boot("2027-02-08T17:05:00Z").ready(FB), mail = t.due(), row = addNext(t, "yes");
    for (const [to, say] of [["bob@example.com", "Yes please"], ["alice@example.com", "Not this time"], ["hal@example.com", "Yes please"]]) { const p = await t.open(t.link(mail.find((m) => m.to === to).htmlBody)); p.pick("answer", "4 stars"); p.pick("again", say); p.send(); }
    const h = t.sheets.Bookings.rows[0], b = t.sheets.Bookings.rows.find((r) => r[h.indexOf("Parent email")] === "hal@example.com").slice(); b[0] = "FW-HAL2"; b[h.indexOf("Club ID")] = "cot-2027-2"; t.sheets.Bookings.rows.push(b);
    t.state.now = "2027-02-09T18:00:00Z"; assert.ok(!t.due().some((m) => /booked in/.test(m.subject)), "not the next day");
    t.state.now = "2027-02-10T09:00:00Z"; row[14] = "no"; assert.strictEqual(t.due().length, 0, "not if booking has closed"); row[14] = "yes"; const places = row[11]; row[11] = 0; assert.strictEqual(t.due().length, 0, "not if it's full"); row[11] = places;
    const m = t.due(); assert.deepStrictEqual(m.map((x) => x.to), ["bob@example.com"]); assert.ok(/Zed and Amy aren't booked in/.test(m[0].subject) && /club=cot-2027-2/.test(m[0].htmlBody));
    t.state.now = "2027-02-15T09:00:00Z"; assert.strictEqual(t.due().length, 0, "once only");
  });
  await test("Phil is prompted three weeks before the last session, once, and to ring them if there's no reply", () => {
    const t = boot("2027-01-17T10:00:00Z").ready(RE), prompts = () => t.due().filter((m) => m.to === "club@example.com").map((m) => m.subject);
    assert.deepStrictEqual(prompts(), []); t.state.now = "2027-01-18T09:00:00Z"; assert.deepStrictEqual(prompts(), ["Time to ask Cottingley about the next block"]); t.state.now = "2027-01-19T09:00:00Z"; assert.deepStrictEqual(prompts(), []);
    const d = details(t, "Asked", "2027-01-19", ""); t.state.now = "2027-01-29T09:00:00Z"; assert.deepStrictEqual(prompts(), []); t.state.now = "2027-01-30T09:00:00Z"; assert.deepStrictEqual(prompts(), ["No reply yet from Cottingley about the next block"]);
    d[3] = "Yes"; t.state.now = "2027-01-31T09:00:00Z"; assert.deepStrictEqual(prompts(), []);
    const u = boot("2027-01-18T09:00:00Z").ready(RE); addNext(u, "no"); assert.strictEqual(u.due().filter((m) => m.to === "club@example.com").length, 0, "no prompt if the next block is already in");
  });
  await test("the school can't host: parents are told a new place is being found, then offered the new host by name", async () => {
    const t = boot("2027-02-08T17:05:00Z").ready(FB), d = details(t, "Can't host", "2027-02-01", ""), link = t.link(parentMail(t, "alice@example.com").htmlBody);
    let p = await t.open(link); assert.ok(/We're finding a new place to run it/.test(p.text()) && /tell me when booking opens/.test(p.text())); p.pick("answer", "5 stars"); p.pick("again", "Yes please, tell me when booking opens"); p.send();
    const n = addNext(t, "yes"); n[0] = "beech-1"; n[1] = "Beech"; n[2] = "Beech Primary School"; t.state.now = "2027-02-09T09:00:00Z"; assert.ok(!t.due().some((m) => m.to === "alice@example.com"), "another school isn't offered until Phil chooses it");
    d[5] = "beech-1"; const m = t.due(); assert.deepStrictEqual(m.map((x) => x.to), ["alice@example.com"]); assert.ok(/Beech Primary School/.test(m[0].htmlBody) && /club=beech-1/.test(m[0].htmlBody));
    p = await t.open(link); assert.ok(/Monday 22 February at Beech Primary School/.test(p.text()));
  });
  await test("no next block planned: parents aren't asked about one", async () => {
    const t = boot("2027-02-08T17:05:00Z").ready(FB); details(t, "Not running", "2027-02-01", ""); const p = await t.open(t.link(parentMail(t, "alice@example.com").htmlBody));
    assert.ok(!/next block/.test(p.text())); p.pick("answer", "5 stars"); p.send(); assert.ok(/Thank you/.test(p.text())); assert.strictEqual(rowsOf(t, "Parent feedback")[0]["Book again"], "");
  });
  // ---- schools, coaches and blocks that look after themselves
  const SCHOOL_TAB = ["Club ID", "Contact name", "Contact email", "Contact phone", "Coach name", "Where it runs", "School charge per week (£)", "Arrival and collection", "Notes", "Updated", "Next block", "Next block changed", "Families continue at", "Coach cost per week (£)", "School's message"];
  const school = (t, next = "", on = "") => { t.sheets["School details"] = admin.emptySheet(); t.sheets["School details"].rows.push(SCHOOL_TAB, ["cot-2027-1", "Mrs Head", "head@example.com", "", "Kate Example", "Indoors", 0, "Hall door", "", "", next, on, "", 0, ""]); return t.sheets["School details"].rows[1]; };
  await test("the school gets one note before the block starts: numbers and arrangements, no children's names", () => {
    const t = boot("2027-01-09T10:00:00Z").ready(RE); school(t); const m = t.due().filter((x) => x.to === "head@example.com"); assert.strictEqual(m.length, 1); assert.ok(/So far 5 children are booked/.test(m[0].htmlBody) && /Hall door/.test(m[0].htmlBody) && !/Ella|Zed|Amy|Smith/.test(m[0].htmlBody)); t.state.now = "2027-01-16T10:00:00Z"; assert.ok(!t.due().some((x) => x.to === "head@example.com"));
  });
  await test("the school answers with one tap: the app's record changes, Phil is told, and it can't be used by anyone else", async () => {
    const t = boot("2027-01-26T09:00:00Z").ready(RE), d = school(t, "Emailed", "2027-01-19"); const nudge = t.due().find((m) => m.to === "head@example.com"); assert.ok(/quick nudge/.test(nudge.htmlBody)); t.state.now = "2027-01-27T09:00:00Z"; assert.ok(!t.due().some((m) => m.to === "head@example.com"), "one nudge only"); t.sent.length = 0;
    const link = t.link(nudge.htmlBody), p = await t.open(link); assert.ok(/Can Freewheelerz carry on at Cottingley/.test(p.text())); p.send(); assert.ok(/choose one of the answers/.test(p.text())); p.pick("answer", "Yes, but something needs to change"); p.send(); assert.ok(/what needs to change/.test(p.text())); p.type("note", "Not 22 March"); p.send(); assert.ok(/We've got your answer/.test(p.text()));
    assert.deepStrictEqual([d[10], d[11], d[14]], ["Yes", "2027-01-27", "Something needs to change: Not 22 March"]); assert.deepStrictEqual(t.sent.map((m) => m.to + m.subject), ["club@example.comCottingley can host the next block"]);
    assert.ok(/isn't working/.test((await t.open({ ...link, h: "other" })).text())); assert.throws(() => t.ctx.sendSchoolAnswer({ ...link, k: "0".repeat(32), answer: "Sorry, not this time" }), /expired/);
    const q = await t.open(link); q.pick("answer", "Sorry, not this time"); q.send(); assert.strictEqual(d[10], "Can't host"); addNext(t, "yes"); assert.ok(/already set up/.test((await t.open(link)).text())); assert.throws(() => t.ctx.sendSchoolAnswer({ ...link, answer: "Sorry, not this time" }), /already set up/);
  });
  await test("a coach who forgets gets one nudge the next morning, and none if the report is in", async () => {
    const t = boot().ready(FB), first = t.due().find((m) => m.to === "coach@example.com"); t.state.now = "2027-01-12T10:00:00Z"; const m = t.due(); assert.deepStrictEqual(m.map((x) => x.to + x.subject), ["coach@example.comYesterday's report for Cottingley"]); assert.deepStrictEqual(t.link(m[0].htmlBody), t.link(first.htmlBody));
    const u = boot().ready(FB), p = await u.open(u.link(u.due().find((x) => x.to === "coach@example.com").htmlBody)); p.type("coach", "Kate"); p.pick("went", "Good"); p.pick("accident", "No"); p.send(); u.state.now = "2027-01-12T10:00:00Z"; assert.strictEqual(u.due().length, 0);
  });
  await test("a finished block closes itself; one still running stays open", () => {
    const t = boot("2027-02-08T20:00:00Z").ready(); t.ctx.closeFinished_("2027-02-08"); assert.ok(t.sheets.Clubs.rows.slice(1).every((r) => r[14] === "yes")); t.ctx.closeFinished_("2027-02-09"); assert.ok(t.sheets.Clubs.rows.slice(1).every((r) => r[14] === "no"));
  });

  // ---- when things go wrong
  const healthy = (now = "2027-01-13T12:00:00Z", ...on) => { const t = boot(now).ready(...on); school(t); t.sheets.Checks.rows.push(["Bookings job", new Date(now), "Yes", ""], ["Payments check", new Date(now), "Yes", ""]); t.sheets.Bookings.rows.slice(1).forEach((r) => { const h = t.sheets.Bookings.rows[0]; if (/PAID|PART/.test(r[2])) { r[h.indexOf("Emails sent")] = new Date("2026-12-20T10:05:00Z"); r[h.indexOf("Children")] = t.sheets.Children.rows.filter((k) => k[0] === r[0]).length; } if (r[2] === "HELD") r[2] = "EXPIRED"; }); return t; };
  const found = (t) => { const d = new Date(t.state.now); return JSON.parse(JSON.stringify(t.ctx.health_(t.state.now.slice(0, 10), d.getUTCHours()))).map((p) => (p.urgent ? "! " : "") + p.text); };
  await test("health check: all well says so, keeps quiet, and writes it down", () => { const t = healthy(); assert.deepStrictEqual(found(t), []); assert.strictEqual(t.sent.length, 0); const r = t.sheets.Checks.rows.find((x) => x[0] === "Health check"); assert.strictEqual(r[2], "Yes"); });
  await test("health check: every fault we know of is caught, in plain words", () => {
    const B = (t) => { const h = t.sheets.Bookings.rows[0]; return (id, col, v) => { t.sheets.Bookings.rows.find((r) => r[0] === id)[h.indexOf(col)] = v; }; }, club = (t, col, v) => { const at = t.sheets.Clubs.rows[0].findIndex((h) => h.startsWith(col)); t.sheets.Clubs.rows[1][at] = v; }, checks = (t, name) => t.sheets.Checks.rows.find((r) => r[0] === name);
    const faults = [
      ["bookings job stopped", (t) => { checks(t, "Bookings job")[1] = new Date("2027-01-13T09:00:00Z"); }, /^! The job that confirms payments stopped/],
      ["payment missing from the Sheet", (t) => { const c = checks(t, "Payments check"); c[2] = "No"; c[3] = "Stripe has taken £40.00 for booking FW-X, but it isn't in the Bookings tab."; }, /^! Stripe has taken £40/],
      ["payments not compared", (t) => { checks(t, "Payments check")[1] = new Date("2027-01-13T02:00:00Z"); }, /haven't been compared/],
      ["no confirmation", (t) => B(t)("FW-A", "Emails sent", ""), /^! The confirmation email hasn't gone to Alice Smith \(07700 900111\)/],
      ["a child missing", (t) => { t.sheets.Children.rows = t.sheets.Children.rows; const i = t.sheets.Children.rows.findIndex((r) => r[4] === "Amy"); t.sheets.Children.rows.splice(i, 1); }, /^! Booking FW-B should have 2 children but 1/],
      ["stuck payment", (t) => { B(t)("FW-D", "Status", "HELD"); B(t)("FW-D", "Hold expires", new Date("2027-01-13T09:00:00Z")); }, /^! Booking FW-D is stuck/],
      ["overbooked", (t) => club(t, "Places", 2), /^! Cottingley Session 1 has \d children for 2 places/],
      ["booked twice", (t) => { const k = t.sheets.Children.rows.find((r) => r[4] === "Ella"); t.sheets.Children.rows.push(k.slice()); B(t)("FW-A", "Children", 2); }, /Ella Smith is booked twice/],
      ["in no session", (t) => { t.sheets.Children.rows.find((r) => r[4] === "Ella")[3] = "S9"; }, /^! Ella Smith isn't in a session/],
      ["mistyped date", (t) => t.sheets.Clubs.rows.slice(1).forEach((r) => { r[5] = "2027-01-11, 18/01/2027, 2027-01-25"; }), /^! Cottingley has a missing or mistyped date/],
      ["no coach email", (t) => t.sheets.Clubs.rows.slice(1).forEach((r) => { r[15] = ""; }), /^! Cottingley has no coach's email/],
      ["no school email", (t) => { t.sheets["School details"].rows[1][2] = ""; }, /no school contact email/],
      ["no price", (t) => club(t, "Price per session", ""), /^! Cottingley Session 1 has no places or price/],
      ["website down", (t) => { t.state.page = { code: 500, text: "" }; }, /^! The booking page on the website isn't opening/],
      ["booking system down", (t) => { t.state.api = () => ({ code: 200, text: "<html>error" }); }, /^! The booking system isn't answering/],
      ["open but not showing", (t) => { t.state.api = () => ({ code: 200, text: JSON.stringify({ ok: true, clubs: [] }) }); }, /^! A session that should be open/],
      ["errors logged", (t) => { t.sheets.Log.rows.push([new Date("2027-01-13T10:00:00Z"), "error (POST)", "x"]); }, /1 error was logged/],
      ["allowance nearly gone", (t) => { t.state.quota = 5; }, /^! Google's email allowance/],
    ];
    faults.forEach(([name, make, want]) => { const t = healthy(); make(t); const f = found(t); assert.ok(f.some((x) => want.test(x)), name + ": " + JSON.stringify(f)); assert.ok(f.length <= 2, name + " raised too much: " + JSON.stringify(f)); assert.strictEqual(t.sent.length, t.sent.length && 1); assert.ok(t.sent.length === 1 && t.sent[0].to === "club@example.com", name + " should email Phil"); });
  });
  await test("health check: no register by 9am, or no reminders by noon the day before, is caught in time to act", () => {
    const t = healthy("2027-01-11T09:00:00Z"); assert.ok(found(t).some((x) => /^! The coach hasn't been sent today's register for Cottingley/.test(x))); t.sheets.Log.rows.push([new Date(), "register sent", "Cottingley 2027-01-11 to coach@example.com"]); assert.deepStrictEqual(found(t), []);
    const u = healthy("2027-01-10T12:00:00Z", RE); assert.ok(found(u).some((x) => /^! 3 parents haven't had a reminder for tomorrow/.test(x))); u.due(); assert.deepStrictEqual(found(u), []);
  });
  await test("Phil is emailed once about each thing, daily if it's urgent, and it clears by itself", () => {
    const t = healthy(), c = t.sheets.Checks.rows.find((r) => r[0] === "Bookings job"); c[1] = new Date("2027-01-13T09:00:00Z"); found(t); found(t); assert.strictEqual(t.sent.length, 1); assert.ok(/^URGENT/.test(t.sent[0].subject)); t.state.now = "2027-01-14T12:00:00Z"; found(t); assert.strictEqual(t.sent.length, 2);
    c[1] = new Date(t.state.now); t.sheets.Checks.rows.find((r) => r[0] === "Payments check")[1] = new Date(t.state.now); assert.deepStrictEqual(found(t), []);
  });
  await test("Monday's summary: the week ahead, sent once", () => { const t = healthy("2027-01-18T09:00:00Z"); t.sheets.Log.rows.push([new Date(), "register sent", "Cottingley 2027-01-18 to x"]); found(t); found(t); const m = t.sent.filter((x) => /this week/.test(x.subject)); assert.strictEqual(m.length, 1); assert.ok(/Monday 18 January/.test(m[0].htmlBody) && /5 children/.test(m[0].htmlBody) && /All the checks have passed/.test(m[0].htmlBody)); });
  await test("an email that fails is tried three times, then Phil is asked to ring them", () => {
    const t = healthy("2027-01-09T10:00:00Z", RE); t.state.bounce = "alice@example.com"; t.due(); t.state.now = "2027-01-09T11:00:00Z"; t.due(); assert.ok(!found(t).some((x) => /couldn't be sent/.test(x))); t.state.now = "2027-01-09T12:00:00Z"; t.due(); t.state.now = "2027-01-09T13:00:00Z"; t.due();
    const r = t.sheets["Feedback emails"].rows.filter((x) => /FW-A$/.test(x[0])); assert.strictEqual(r.length, 1); assert.strictEqual(r[0][3], 3); assert.ok(found(t).some((x) => /^! An email couldn't be sent to Alice Smith \(07700/.test(x)));
    const u = healthy("2027-01-09T10:00:00Z", RE); u.state.bounce = "alice@example.com"; u.due(); u.state.bounce = ""; u.state.now = "2027-01-09T11:00:00Z"; assert.deepStrictEqual(u.due().map((m) => m.to), ["alice@example.com"], "only the one that failed goes again");
  });
  await test("one school with bad details can't stop the others", () => {
    const t = boot("2027-01-09T10:00:00Z").ready(RE), bad = t.sheets.Clubs.rows[1].slice(); bad[0] = "bad-1"; bad[1] = "Bad"; bad[5] = ""; t.sheets.Clubs.rows.splice(1, 0, bad); assert.strictEqual(t.due().length, 3); bad[5] = "soon"; t.state.now = "2027-01-16T10:00:00Z"; assert.strictEqual(t.due().length, 3);
  });

  // ---- lots of schools: a whole block, hour by hour, with the real email limits
  function term(schools, perSession, limit) {
    const t = boot("2027-01-06T00:05:00Z").ready(RE, FB), C = t.sheets.Clubs.rows, B = t.sheets.Bookings.rows, K = t.sheets.Children.rows, bh = B[0], kh = K[0]; C.length = B.length = K.length = 1; t.state.count = true; t.state.quota = limit;
    t.sheets["School details"] = admin.emptySheet(); t.sheets["School details"].rows.push(SCHOOL_TAB);
    for (let n = 0; n < schools; n++) {
      const id = "s" + n, dates = [0, 1, 2, 3, 4].map((w) => new Date(Date.UTC(2027, 0, 11 + (n % 5) + 7 * w, 12)).toISOString().slice(0, 10)).join(", ");
      ["S1", "S2"].forEach((s, i) => C.push([id, "School " + n, "Venue " + n, "Road", "Day", dates, s, "Session " + (i + 1), i ? "4.15–4.55pm" : "3.30–4.10pm", "x", "Nursery", 15, 8, 7, "yes", "coach" + n + "@example.com"]));
      t.sheets["School details"].rows.push([id, "Head " + n, "head" + n + "@example.com", "", "Coach " + n, "Indoors", 0, "", "", "", "", "", "", 0, ""]);
      for (let f = 0; f < perSession * 2; f++) { const bid = "FW-" + String(n).padStart(3, "0") + String(f).padStart(3, "0"), row = bh.map(() => ""), kid = kh.map(() => ""), set = (r, h, c, v) => { r[h.indexOf(c)] = v; };
        [["Booking ID", bid], ["Status", "PAID"], ["Club ID", id], ["Parent name", "P " + f], ["Parent email", bid.toLowerCase() + "@example.com"], ["Parent mobile", "07700 900000"], ["Children", 1], ["Mode", "live"], ["Created", new Date("2026-12-20T10:00:00Z")], ["Paid at", new Date("2026-12-20T10:00:00Z")], ["Emails sent", new Date("2026-12-20T10:00:00Z")]].forEach(([c, v]) => set(row, bh, c, v));
        [["Booking ID", bid], ["Child", 1], ["Club ID", id], ["Session ID", f % 2 ? "S2" : "S1"], ["First name", "Kid" + f], ["Surname", "S" + n]].forEach(([c, v]) => set(kid, kh, c, v)); B.push(row); K.push(kid); }
    }
    let most = 0, worstReads = 0; const uid = t.state.triggers[0].getUniqueId();
    for (let h = 0; h < 24 * 39; h++) { const at = new Date(Date.UTC(2027, 0, 6, h, 5)); t.state.now = at.toISOString(); if (at.getUTCHours() === 0) { most = Math.max(most, limit - t.state.quota); t.state.quota = limit; }
      ["Bookings job", "Payments check"].forEach((n) => { const r = t.sheets.Checks.rows.find((x) => x[0] === n) || t.sheets.Checks.rows[t.sheets.Checks.rows.push([n, "", "Yes", ""]) - 1]; r[1] = at; });
      if (at.getUTCHours() === 7) C.slice(1).filter((r) => r[6] === "S1" && r[5].includes(t.state.now.slice(0, 10))).forEach((r) => t.sheets.Log.rows.push([at, "register sent", r[1] + " " + t.state.now.slice(0, 10) + " to x"]));
      t.state.reads = 0; t.ctx.everyHour({ triggerUid: uid }); worstReads = Math.max(worstReads, t.state.reads); }
    const n = (re) => t.sent.filter((m) => re.test(m.subject)).length, families = schools * perSession * 2, each = {}; t.sent.filter((m) => /^fw-/.test(m.to)).forEach((m) => { const k = m.to + "|" + m.subject + "|" + (/(\d{4}-\d{2}-\d{2})&/.exec(m.htmlBody) || [""])[0]; each[k] = (each[k] || 0) + 1; });
    return { families, reminders: n(/^Freewheelerz reminder/), feedback: n(/^How did Freewheelerz|^How was Freewheelerz/), coach: n(/^How did School/), twice: Object.values(each).filter((x) => x > 1).length, most, worstReads, errors: t.sheets.Log.rows.filter((r) => /error|FAILED/.test(r[1])).length, warned: n(/needs you to check/) > 0 && t.sent.some((m) => /paid Google account/.test(m.htmlBody)) };
  }
  await test("2 full schools on Google's free limit: every family gets every reminder and every question, none twice", () => { const r = term(2, 15, 100); assert.deepStrictEqual([r.reminders, r.feedback, r.coach, r.twice, r.errors], [r.families * 5, r.families * 5, 10, 0, 0], JSON.stringify(r)); });
  await test("5 full schools, one each weekday, on the free limit: reminders all go; Phil is warned if it gets tight", () => { const r = term(5, 15, 100); console.log("   5 schools, free limit:", JSON.stringify(r)); assert.strictEqual(r.reminders, r.families * 5); assert.strictEqual(r.twice, 0); assert.strictEqual(r.errors, 0); });
  await test("20 full schools on a paid account (1,500 a day): everything goes, nothing twice, and each run stays quick", () => { const r = term(20, 15, 1500); console.log("   20 schools, paid account:", JSON.stringify(r)); assert.deepStrictEqual([r.reminders, r.feedback, r.coach, r.twice, r.errors], [r.families * 5, r.families * 5, 100, 0, 0]); assert.ok(r.worstReads < 60, "reads " + r.worstReads); assert.strictEqual(r.warned, false); });
  await test("10 full schools squeezed onto the free limit: reminders still come first and Phil is told to upgrade", () => { const r = term(10, 15, 100); console.log("   10 schools, free limit:", JSON.stringify(r)); assert.ok(r.reminders > r.feedback); assert.ok(r.warned); assert.strictEqual(r.twice, 0); });

  await test("one parent's link can't open or answer for another booking or date", () => {
    const t = boot().ready(FB), l = t.link(parentMail(t, "alice@example.com").htmlBody);
    for (const bad of [{ ...l, b: "FW-B" }, { ...l, s: "2027-01-18" }]) assert.throws(() => t.ctx.sendParentFeedback({ ...bad, answer: "Loved it" }), /expired/);
  });
  await test("names can't break out of the page's code", async () => {
    const t = boot().ready(FB); t.sheets.Children.rows[1][4] = "</script><img src=x onerror=window.bad=1>";
    const p = await t.open(t.link(coachMail(t).htmlBody)); assert.strictEqual(p.d.querySelector("#fb img"), null); assert.strictEqual(p.w.bad, undefined);
  });
  await test("the admin app reads the same tabs and makes exactly the same private links", async () => {
    const today = new Date().toISOString().slice(0, 10), t = boot(today + "T17:05:00Z");
    t.sheets.Clubs.rows.slice(1).forEach((r) => { r[5] = today; }); t.ready(FB); const mail = t.due();
    const a = admin.boot(); const join = () => Object.keys(t.sheets).forEach((k) => { a.sheets[k] = t.sheets[k]; }); join();
    let f = a.api("api_feedback"); assert.strictEqual(f.missing.length, 1); assert.strictEqual(f.ready, true);
    assert.deepStrictEqual(Object.fromEntries(new URL(f.missing[0].link).searchParams), t.link(mail.find((m) => m.to === "coach@example.com").htmlBody));
    let p = await t.open(t.link(mail.find((m) => m.to === "coach@example.com").htmlBody)); p.type("coach", "Kate"); p.pick("went", "Good"); p.pick("accident", "Yes"); p.type("accnotes", "Grazed knee"); p.send();
    p = await t.open(t.link(mail.find((m) => m.to === "alice@example.com").htmlBody)); p.pick("answer", "1 star"); p.pick("again", "Not this time"); p.d.getElementById("contact").click(); p.send(); join();
    f = a.api("api_feedback"); assert.strictEqual(f.missing.length, 0); assert.ok(f.reports[0].look && f.reports[0].accidentNotes === "Grazed knee" && f.parents[0].look && f.parents[0].contact);
    assert.strictEqual(a.api("api_overview").lookAt, 2); a.api("api_setDealt", "report", f.reports[0].key, true); a.api("api_setDealt", "parent", f.parents[0].key, true);
    assert.strictEqual(a.api("api_overview").lookAt, 0); assert.ok(a.api("api_feedback").parents[0].dealt);
  });
  console.log(passed + " reminder and feedback checks passed");
})();
