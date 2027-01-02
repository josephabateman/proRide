// Click-through tests for the admin page. Run with:  node booking/admin/Page.test.js
// Loads the real Index.html in a fake browser (jsdom) and connects its google.script.run calls to the
// real server code (AdminApp.gs) running against a fake Sheet, so what is tested is what Phil will use.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");
const { boot, seed, emptySheet } = require("./harness");

const html = fs.readFileSync(path.join(__dirname, "Index.html"), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function runner(t) {
  function chain(ok, fail) {
    return new Proxy({}, {
      get(_, name) {
        if (name === "withSuccessHandler") return (f) => chain(f, fail);
        if (name === "withFailureHandler") return (f) => chain(ok, f);
        return (...args) => setTimeout(() => {
          let result;
          try { result = JSON.parse(JSON.stringify(t.ctx[name](...args) ?? null)); } catch (e) { if (fail) fail(e); return; }
          if (ok) ok(result);
        }, 0);
      },
    });
  }
  return chain(null, null);
}

async function open(t, confirmAnswer = true) {
  const dom = new JSDOM(html, {
    runScripts: "dangerously", pretendToBeVisual: true, url: "https://example.test/",
    beforeParse(w) {
      w.google = { script: { run: runner(t) } };
      w.__confirms = []; w.__prompts = []; w.__printed = 0;
      w.confirm = (q) => { w.__confirms.push(q); return confirmAnswer; };
      w.prompt = (q) => { w.__prompts.push(q); return null; };
      w.print = () => { w.__printed++; };
      w.scrollTo = () => {};
    },
  });
  const w = dom.window, d = w.document;
  const api = {
    w, d,
    text: () => d.getElementById("view").textContent,
    async until(cond, what) {
      for (let i = 0; i < 100; i++) { if (cond()) return; await sleep(10); }
      throw new Error("Timed out waiting for " + what + ". Page shows: " + api.text().slice(0, 300));
    },
    click(el) { el.dispatchEvent(new w.MouseEvent("click", { bubbles: true })); },
    type(el, value) { el.value = value; el.dispatchEvent(new w.Event("input", { bubbles: true })); el.dispatchEvent(new w.Event("change", { bubbles: true })); },
    tick(el, on) { el.checked = on; el.dispatchEvent(new w.Event("change", { bubbles: true })); },
    // The Schools list is now part of Home: "clubs" opens the first school's page, as Phil would by tapping it.
    async school(id) { await api.until(() => d.querySelector('[data-act="openschool"]'), "the schools"); api.click(d.querySelector('[data-act="openschool"]' + (id ? '[data-club="' + id + '"]' : ""))); await api.until(() => d.querySelector('[data-act="dates"]'), "the school's page"); },
    tab(name) { api.click(d.querySelector('#tabs button[data-tab="' + name + '"]')); },
  };
  await api.until(() => /Children booked/.test(api.text()) || /No schools yet/.test(api.text()), "the overview");
  return api;
}

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; } catch (e) { console.error("FAIL: " + name + "\n  " + (e.stack || e)); process.exitCode = 1; }
}

(async () => {
  await test("home: three lists, each school's bookings and income, and a note about test bookings", async () => {
    const t = boot(); seed(t); const C = t.sheets.Clubs.rows, add = (id, name, open, from) => { const r = C[1].slice(); r[0] = id; r[1] = name; r[14] = open; r[5] = [0, 7, 14].map((n) => new Date(Date.now() + (from + n) * 864e5).toISOString().slice(0, 10)).join(", "); C.push(r); };
    add("run-1", "Runner", "no", -7); add("ready-1", "Readyschool", "no", 40); add("old-1", "Oldschool", "no", -60);
    for (const [school, stage] of [["Agreed Primary", "Agreed"], ["Interested Primary", "Interested"], ["Cold Primary", "To contact"], ["No Primary", "Said no"]]) t.api("api_saveHost", { school, stage, start: stage === "Interested" ? "After Easter" : "" });
    const p = await open(t), txt = p.text(), at = (w) => { const i = txt.indexOf(w); assert.ok(i >= 0, w + " missing: " + txt); return i; };
    assert.ok(at("Running now (2)") < at("Cottingley") && at("Runner") < at("Ready to open (2)") && at("WEEK 2 OF 3") < at("Ready to open") && at("Ready to open") < at("Readyschool") && at("Readyschool") < at("Talking to (2)") && at("Agreed Primary") < at("Talking to"));
    assert.ok(at("Interested Primary") < at("Cold Primary") && /Hoping to start: After Easter/.test(txt) && at("Finished blocks (1)") < at("Oldschool") && at("Said no for now (1)") < at("No Primary"));
    assert.ok(/5Children booked/.test(txt) && /£155Income received/.test(txt) && /5 of 17 children£155 received/.test(txt) && /1 test booking is in the Sheet/.test(txt), txt); assert.ok(!p.d.getElementById("mode").hidden);
    const none = boot(), q = await open(none); assert.ok(/No schools yet/.test(q.text()));
  });
  await test("drilling down: school, then who's coming, then one child with their feedback", async () => {
    const t = boot(); seed(t); t.api("api_saveDetails", "cot-2027-1", { charge: "0", coachCost: "10" });
    t.sheets["Coach reports"] = emptySheet(); t.sheets["Coach reports"].rows.push(["Sent", "Club ID", "Club", "Date", "Coach", "Came", "Booked", "Absent", "How it went", "Support or session change", "Accident or concern", "Accident details", "For next week", "Dealt with"], [new Date(), "cot-2027-1", "Cottingley", "2027-01-11", "Kate", "4", "5", "Ella S", "Good", "", "No", "", "", ""], [new Date(), "cot-2027-1", "Cottingley", "2027-01-18", "Kate", "5", "5", "", "Good", "", "No", "", "", ""]);
    t.sheets["Parent feedback"] = emptySheet(); t.sheets["Parent feedback"].rows.push(["Sent", "Club ID", "Club", "Booking ID", "Parent", "Session date", "When", "Answer", "Book again", "Comment", "Please get in touch", "OK to quote", "Dealt with"], [new Date(), "cot-2027-1", "Cottingley", "FW-A", "Alice Smith", "2027-01-11", "Session 1 of 5", "We missed the session", "", "", "No", "No", ""], [new Date(), "cot-2027-1", "Cottingley", "FW-A", "Alice Smith", "2027-01-18", "Session 2 of 5", "Loved it", "", "She's braver already", "No", "No", ""], [new Date(), "other", "Other", "FW-Z", "Zoe Else", "2027-01-18", "Session 2 of 5", "Loved it", "", "Not this school", "No", "No", ""]);
    const p = await open(t); await p.school("cot-2027-1"); const txt = p.text(); assert.ok(/5 of 17Children booked/.test(txt) && /£155Income received \(after £75 refunded\)/.test(txt) && /£105Left after costs/.test(txt) && /1 of 1Loved it/.test(txt), txt);
    assert.ok(/3\.30–4\.10pm4 of 15/.test(txt) && /4\.15–4\.55pm1 of 2/.test(txt) && !/Tess|Max Lee|Not this school/.test(txt) && /other bookings \(refunded, unpaid or test\)/.test(txt), txt);
    const row = [...p.d.querySelectorAll(".item")].find((x) => /Ella Smith/.test(x.textContent)); assert.ok(/came to 1 of 2/.test(row.textContent) && /LOVED IT/.test(row.textContent)); p.click(row.querySelector(".head")); assert.ok(row.classList.contains("open"));
    assert.ok(row.querySelector('a[href="tel:07700900111"]') && /MISSED/.test(row.textContent) && /She's braver already/.test(row.textContent) && row.querySelector('a[href^="https://dashboard.stripe.com/payments/pi_abc123"]'));
    const amy = [...p.d.querySelectorAll(".item")].find((x) => /Amy Jones/.test(x.textContent)); assert.ok(/MEDICAL/.test(amy.textContent) && /Asthma <b>inhaler<\/b>/.test(amy.textContent) && !amy.querySelector(".body b b"));
    p.click(p.d.querySelector('[data-act="openregister"]')); await p.until(() => p.d.querySelector("table.reg"), "its register"); p.tab("overview"); await p.until(() => /Running now/.test(p.text()), "home");
  });

  await test("bookings: filters, search, and the contact buttons", async () => {
    const t = boot(); seed(t); const p = await open(t);
    p.tab("bookings");
    await p.until(() => p.d.getElementById("q"), "the bookings list");
    let list = p.d.getElementById("list").textContent;
    assert.ok(/Alice Smith/.test(list) && /Bob Jones/.test(list) && /Hal Pine/.test(list), "paid and part-refunded are under Paid");
    assert.ok(!/Cara Lee/.test(list) && !/Dan Fox/.test(list) && !/Fay Ode/.test(list));
    p.type(p.d.getElementById("q"), "jones");
    list = p.d.getElementById("list").textContent;
    assert.ok(/Bob Jones/.test(list) && !/Alice Smith/.test(list));
    p.type(p.d.getElementById("q"), "ELLA");
    assert.ok(/Alice Smith/.test(p.d.getElementById("list").textContent), "child's first name finds the booking");
    p.type(p.d.getElementById("q"), "");
    p.click(p.d.querySelector('[data-act="filter"][data-v="refunded"]'));
    list = p.d.getElementById("list").textContent;
    assert.ok(/Cara Lee/.test(list) && /Hal Pine/.test(list) && !/Alice Smith/.test(list));
    p.click(p.d.querySelector('[data-act="filter"][data-v="paying"]'));
    assert.ok(/Dan Fox/.test(p.d.getElementById("list").textContent));
    p.click(p.d.querySelector('[data-act="filter"][data-v="all"]'));
    assert.ok(/Fay Ode/.test(p.d.getElementById("list").textContent));
    // open one booking
    p.type(p.d.getElementById("q"), "alice");
    p.click(p.d.querySelector(".item .head"));
    assert.ok(p.d.querySelector(".item.open"));
    assert.ok(p.d.querySelector('a[href="tel:07700900111"]'), "tap to call");
    assert.ok(p.d.querySelector('a[href="mailto:alice@example.com"]'), "tap to email");
    assert.ok(p.d.querySelector('a[href^="https://dashboard.stripe.com/payments/pi_abc123"]'), "link to the payment in Stripe");
  });

  await test("bookings: a test-mode booking links to Stripe's test dashboard and is marked TEST", async () => {
    const t = boot(); seed(t); const p = await open(t);
    p.tab("bookings"); await p.until(() => p.d.getElementById("q"), "list");
    p.type(p.d.getElementById("q"), "gus");
    assert.ok(/TEST/.test(p.d.getElementById("list").textContent));
    assert.ok(p.d.querySelector('a[href^="https://dashboard.stripe.com/test/payments/"]'));
  });

  await test("things parents type are shown as text, never run as page code", async () => {
    const t = boot(); seed(t);
    t.sheets.Bookings.rows[1][5] = '<img src=x onerror="window.__pwned=1">Alice';   // Parent name
    t.sheets.Bookings.rows[1][6] = '"><script>window.__pwned=1</script>@x.com';        // Parent email
    t.sheets.Children.rows[2][9] = 'Asthma <b>inhaler</b>';
    const p = await open(t);
    p.tab("bookings"); await p.until(() => p.d.getElementById("q"), "list");
    p.type(p.d.getElementById("q"), "jones");
    p.click(p.d.querySelector(".item .head"));
    assert.ok(p.d.getElementById("list").textContent.includes("Asthma <b>inhaler</b>"), "shown literally");
    p.type(p.d.getElementById("q"), "");
    p.click(p.d.querySelector('[data-act="filter"][data-v="all"]'));
    assert.strictEqual(p.d.querySelector("#list img"), null);
    assert.strictEqual(p.d.querySelector("#list script"), null);
    p.click(p.d.querySelector(".item .head")); // open the first booking in the list too
    Array.from(p.d.querySelectorAll("#list a")).forEach((a) => assert.ok(!/script|onerror/i.test(a.getAttribute("href") || ""), "no link may carry page code"));
    assert.strictEqual(p.w.__pwned, undefined);
  });

  await test("registers: paid children by session, medical notes shown, print works", async () => {
    const t = boot(); seed(t); const p = await open(t);
    p.tab("registers");
    await p.until(() => p.d.querySelector("table.reg"), "the register");
    const txt = p.text();
    assert.ok(/Session 1, 3\.30–4\.10pm/.test(txt) && /Zed Jones/.test(txt) && /Ella Smith/.test(txt) && /Amy Jones/.test(txt));
    assert.ok(!/Max Lee/.test(txt) && !/Ivy Fox/.test(txt), "refunded and unpaid children are not on the register");
    assert.ok(p.d.querySelector(".warn") && /Asthma <b>inhaler<\/b>/.test(p.d.querySelector(".warn").textContent));
    assert.ok(p.d.querySelectorAll("#regdate option").length === 5, "choose any of the five dates");
    p.click(p.d.querySelector('[data-act="print"]'));
    assert.strictEqual(p.w.__printed, 1);
  });

  await test("clubs: closing a session asks first, and does nothing if you say no", async () => {
    const t = boot(); seed(t); const no = await open(t, false);
    await no.school();
    no.click(no.d.querySelector('[data-act="setopen"][data-session="S2"]'));
    assert.ok(/Close booking for Session 2 at Cottingley/.test(no.w.__confirms[0]), no.w.__confirms[0]);
    await sleep(30);
    assert.strictEqual(t.sheets.Clubs.rows[2][14], "yes");

    const t2 = boot(); seed(t2); const yes = await open(t2, true);
    await yes.school();
    yes.click(yes.d.querySelector('[data-act="setopen"][data-session="S2"]'));
    await yes.until(() => /Closed: Session 2 at Cottingley/.test(yes.text()), "the confirmation");
    assert.strictEqual(t2.sheets.Clubs.rows[2][14], "no");
    assert.strictEqual(t2.sheets.Clubs.rows[1][14], "yes");
    assert.ok(/free[w]heelerz\/book\/\?club=cot-2027-1/i.test(yes.text()) || /proridecoaching\.co\.uk\/freewheelerz\/book\/\?club=cot-2027-1/.test(yes.text()), "the club's own booking link is shown");
  });

  await test("clubs: adding a new club end to end, and a mistake keeps what was typed", async () => {
    const t = boot(); seed(t); const p = await open(t);
    p.click(p.d.querySelector('[data-act="newclub"]')); await p.until(() => p.d.getElementById("f-clubName"), "the form");
    p.type(p.d.getElementById("f-clubName"), "Poplar Street");
    p.type(p.d.getElementById("f-venue"), "Poplar Street Primary School");
    p.type(p.d.getElementById("f-address"), "Poplar Street, Audenshaw M34 5AB (in the hall)");
    // first date: a future Wednesday
    let d = new Date(Date.now() + 30 * 864e5); while (d.getUTCDay() !== 3) d = new Date(d.getTime() + 864e5);
    const first = d.toISOString().slice(0, 10);
    p.type(p.d.getElementById("f-first"), first);
    p.type(p.d.getElementById("f-weeks"), "3");
    p.click(p.d.querySelector('[data-act="filldates"]'));
    assert.strictEqual(p.d.getElementById("f-dates").value.split(",").length, 3);
    assert.strictEqual(p.d.getElementById("f-day").value, "Wednesday");
    p.type(p.d.querySelector('input[data-k="time"]'), "3.30–4.10pm");
    p.type(p.d.querySelector('input[data-k="ages"]'), "For younger riders: Nursery");
    p.tick(p.d.querySelector('input[data-g="Nursery"]'), true);
    // a mistake first: put a Thursday in the dates
    const good = p.d.getElementById("f-dates").value;
    p.type(p.d.getElementById("f-dates"), new Date(d.getTime() + 864e5).toISOString().slice(0, 10));
    p.click(p.d.querySelector('[data-act="checkform"]'));
    await p.until(() => p.d.querySelector('[data-act="saveclub"]'), "the check screen");
    p.click(p.d.querySelector('[data-act="saveclub"]'));
    await p.until(() => /not a Wednesday/.test(p.text()), "the error message");
    assert.strictEqual(p.d.getElementById("f-clubName").value, "Poplar Street", "what was typed is kept");
    assert.strictEqual(t.sheets.Clubs.rows.length, 3, "nothing written yet");
    // fix and save
    p.type(p.d.getElementById("f-dates"), good);
    p.click(p.d.querySelector('[data-act="checkform"]'));
    await p.until(() => /Check the details/.test(p.text()) && /It will start CLOSED/.test(p.text()), "the check screen");
    p.click(p.d.querySelector('[data-act="saveclub"]'));
    await p.until(() => /School added/.test(p.text()), "the success screen");
    assert.ok(new RegExp("poplar-street-" + first.slice(0, 4) + "-1").test(p.text()));
    assert.strictEqual(t.sheets.Clubs.rows.length, 4);
    assert.strictEqual(t.sheets.Clubs.rows[3][14], "no");
    p.click(p.d.querySelector('[data-act="backtoclubs"]'));
    await p.until(() => /Ready to open \(1\)/.test(p.text()) && /Poplar Street/.test(p.text()), "the new club on the home screen");
  });

  await test("new school: copying another school's sessions, and details only Phil sees", async () => {
    const t = boot(); seed(t); const p = await open(t); 
    p.click(p.d.querySelector('[data-act="newclub"]')); await p.until(() => p.d.getElementById("copyfrom"), "the form");
    p.type(p.d.getElementById("d-contactName"), "Mr Cow"); p.type(p.d.getElementById("copyfrom"), "cot-2027-1");
    assert.strictEqual(p.d.querySelectorAll('[data-k="time"]').length, 2, "both sessions copied"); assert.strictEqual(p.d.getElementById("f-price").value, "8");
    assert.strictEqual(p.d.getElementById("f-clubName").value, "", "but not the name"); assert.strictEqual(p.d.getElementById("f-dates").value, "", "or the dates"); assert.strictEqual(p.d.getElementById("d-contactName").value, "Mr Cow", "what was typed is kept");
    p.type(p.d.getElementById("f-clubName"), "Poplar Street"); p.type(p.d.getElementById("f-venue"), "Poplar Street Primary"); p.type(p.d.getElementById("f-address"), "Audenshaw");
    const first = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10); p.type(p.d.getElementById("f-first"), first); p.type(p.d.getElementById("f-weeks"), "4"); p.click(p.d.querySelector('[data-act="filldates"]'));
    p.type(p.d.getElementById("d-space"), "Outdoors, indoors if wet"); p.click(p.d.querySelector('[data-act="checkform"]')); p.click(p.d.querySelector('[data-act="saveclub"]'));
    await p.until(() => /School added/.test(p.text()), "the success screen"); assert.ok(/Open all sessions/.test(p.text()));
    assert.strictEqual(t.sheets.Clubs.rows.length, 5); assert.ok(t.sheets.Clubs.rows.slice(3).every((r) => r[14] === "no"), "both sessions start closed");
    assert.deepStrictEqual(t.sheets["School details"].rows[1].slice(1, 6), ["Mr Cow", "", "", "", "Outdoors, indoors if wet"]);
  });
  await test("next block: everything is filled in, dates included, so it's check, confirm, done", async () => {
    const t = boot(); seed(t); const p = await open(t); await p.school();
    p.click(p.d.querySelector('[data-act="nextblock"]')); await p.until(() => p.d.getElementById("f-clubName"), "the form"); assert.strictEqual(p.d.getElementById("f-clubName").value, "Cottingley"); assert.strictEqual(p.d.getElementById("f-dates").value, "2027-02-22, 2027-03-01, 2027-03-08, 2027-03-15, 2027-03-22");
    p.click(p.d.querySelector('[data-act="checkform"]')); assert.ok(/It will be OPEN for booking straight away/.test(p.text())); p.click(p.d.querySelector('[data-act="saveclub"]'));
    await p.until(() => /School added/.test(p.text()), "the success screen"); assert.strictEqual(t.sheets.Clubs.rows.length, 5); assert.ok(t.sheets.Clubs.rows.slice(3).every((r) => r[14] === "yes" && r[0] !== "cot-2027-1"));
  });
  await test("school details can be changed later", async () => {
    const t = boot(); seed(t); const p = await open(t); await p.school();
    p.click(p.d.querySelector('[data-act="editdetails"]')); await p.until(() => p.d.getElementById("d-coachEmail"), "the form"); assert.strictEqual(p.d.getElementById("d-coachEmail").value, "coach@example.com");
    p.type(p.d.getElementById("d-coachEmail"), "kate@example.com"); p.type(p.d.getElementById("d-contactPhone"), "01274 000000"); p.click(p.d.querySelector('[data-act="savedetails"]'));
    await p.until(() => /Only you see this/.test(p.text()) && p.d.querySelector('a[href="tel:01274000000"]'), "the saved details"); assert.strictEqual(t.sheets.Clubs.rows[2][15], "kate@example.com");
  });
  await test("feedback: what needs attention is on the first screen and at the top, and can be ticked off", async () => {
    const t = boot(); seed(t);
    t.sheets["Coach reports"] = emptySheet(); t.sheets["Coach reports"].rows.push(["Sent", "Club ID", "Club", "Date", "Coach", "Came", "Booked", "Absent", "How it went", "Support or session change", "Accident or concern", "Accident details", "For next week", "Dealt with"],
      [new Date(), "cot-2027-1", "Cottingley", "2027-01-11", "Kate", "4", "5", "Ella S", "Good", "", "Yes", "Grazed <b>knee</b>", "", ""]);
    t.sheets["Parent feedback"] = emptySheet(); t.sheets["Parent feedback"].rows.push(["Sent", "Club ID", "Club", "Booking ID", "Parent", "Session date", "When", "Answer", "Book again", "Comment", "Please get in touch", "OK to quote", "Dealt with"],
      [new Date(), "cot-2027-1", "Cottingley", "FW-A", "Alice Smith", "2027-01-11", "Session 1 of 5", "Loved it", "", "Great", "No", "No", ""], [new Date(), "cot-2027-1", "Cottingley", "FW-B", "Bob Jones", "2027-01-11", "Session 1 of 5", "It was OK", "", "Call me", "Yes", "No", ""]);
    const p = await open(t); p.click(p.d.querySelector('[data-act="gofeedback"]')); await p.until(() => /To look at \(2\)/.test(p.text()), "feedback");
    assert.ok(p.text().indexOf("Bob Jones") < p.text().indexOf("What parents said") && p.text().indexOf("Alice Smith") > p.text().indexOf("What parents said")); assert.ok(!p.d.querySelector("#view .warn b"), "text from the forms is never run as code");
    p.click(p.d.querySelector('[data-act="dealt"][data-kind="parent"]')); await p.until(() => /To look at \(1\)/.test(p.text()), "one left");
    p.click(p.d.querySelector('[data-act="dealt"][data-kind="report"][data-on="1"]')); await p.until(() => !/To look at/.test(p.text()), "none left");
    p.tab("overview"); await p.until(() => /Children booked/.test(p.text()), "overview"); assert.ok(!p.d.querySelector('[data-act="gofeedback"]'));
  });
  await test("feedback: the email switches ask first and show their state", async () => {
    const t = boot(); seed(t); t.sheets.Settings.rows.push(["Feedback app address", "https://example.test/exec"], ["Feedback link key (keep private)", "k".repeat(64)]);
    const p = await open(t); p.tab("feedback"); await p.until(() => p.d.querySelector('[data-what="reminders"]'), "switches");
    p.click(p.d.querySelector('[data-what="reminders"]')); await p.until(() => /Reminders are on\./.test(p.text()), "reminders on"); assert.strictEqual(p.w.__confirms.length, 1);
    p.click(p.d.querySelector('[data-what="endsOnly"]')); await p.until(() => /After the first and last session only/.test(p.text()), "how often");
  });

  await test("next block: the first screen has the email to the school, takes the answer, and opens the form", async () => {
    const t = boot(); seed(t); const d = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10); t.sheets.Clubs.rows.slice(1).forEach((r) => { r[5] = [d(-7), d(0), d(7)].join(", "); });
    t.api("api_saveDetails", "cot-2027-1", { contactName: "Mrs Head", contactEmail: "head@example.com", contactPhone: "01274 000000" });
    const p = await open(t); assert.ok(/Cottingley: ask about the next block/.test(p.text()) && /Hi Mrs Head,/.test(p.text()) && /www\.proridecoaching\.co\.uk/.test(p.text())); assert.ok(/^mailto:head@example.com\?subject=Freewheelerz/.test(p.d.querySelector(".todo a.btn").getAttribute("href")));
    p.click(p.d.querySelector('[data-answer="Asked"]')); await p.until(() => /waiting to hear/.test(p.text()), "waiting"); p.click(p.d.querySelector('[data-answer="Yes"]')); await p.until(() => p.d.querySelector('[data-act="nextsetup"]'), "set up");
    p.click(p.d.querySelector('[data-act="nextsetup"]')); await p.until(() => p.d.getElementById("f-clubName"), "the form"); assert.strictEqual(p.d.getElementById("f-clubName").value, "Cottingley"); assert.strictEqual(p.d.getElementById("f-dates").value, [d(21), d(28), d(35)].join(", "));
  });
  const soon = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  const withMail = (t) => { t.sheets.Settings.rows.push(["Parents' email (replies go here)", "club@example.com"]); t.sheets.Clubs.rows.slice(1).forEach((r) => { r[5] = [soon(2), soon(9), soon(16)].join(", "); }); return t; };
  await test("cancelling a session, then telling the parents in the words of the booking terms", async () => {
    const t = withMail(boot()); seed(t); withMail(t); const p = await open(t); await p.school(); p.click(p.d.querySelector('[data-act="dates"]')); await p.until(() => p.d.getElementById("f-from"), "dates");
    p.click(p.d.querySelector('[data-act="canceldate"]')); assert.ok(/Choose which session first/.test(p.text())); p.type(p.d.getElementById("f-from"), soon(9)); p.click(p.d.querySelector('[data-act="canceldate"]')); await p.until(() => p.d.getElementById("f-message"), "the message");
    assert.ok(!t.sheets.Clubs.rows[1][5].includes(soon(9))); assert.strictEqual(t.state.sent.length, 0, "nobody is told until he presses send"); assert.ok(/extra session at the end of the block, or a refund for that session \(£8, or £7/.test(p.d.getElementById("f-message").value));
    p.click(p.d.querySelector('[data-act="testmessage"]')); await p.until(() => /Parents haven't had it yet/.test(p.text()), "the test"); assert.strictEqual(t.state.sent.length, 1);
    p.click(p.d.querySelector('[data-act="sendmessage"]')); await p.until(() => /Sent: 4 emails/.test(p.text()), "sent"); assert.strictEqual(t.state.sent.length, 5);
  });
  await test("moving a child from their booking, then telling the parent", async () => {
    const t = boot(); seed(t); withMail(t); t.sheets.Clubs.rows[2][11] = 15; const p = await open(t); p.tab("bookings"); await p.until(() => p.d.querySelector('[data-act="movechild"][data-id="FW-A"]'), "bookings");
    p.click(p.d.querySelector('[data-act="movechild"][data-id="FW-A"]')); await p.until(() => p.d.getElementById("f-message"), "the message"); assert.ok(/Ella Smith is now in Session 2/.test(p.text())); p.click(p.d.querySelector('[data-act="sendmessage"]')); await p.until(() => /Sent: 1 email\./.test(p.text()), "sent"); assert.deepStrictEqual(t.state.sent.map((m) => m.to), ["alice@example.com"]);
  });
  await test("possible hosts: add one, mark it agreed, and its details fill in the new school form", async () => {
    const t = boot(); seed(t); withMail(t); const p = await open(t); p.click(p.d.querySelector('[data-act="addhost"]')); await p.until(() => p.d.getElementById("f-school"), "the form");
    p.type(p.d.getElementById("f-school"), "Westgate Primary"); p.type(p.d.getElementById("f-town"), "Otley"); p.type(p.d.getElementById("f-contactName"), "Mrs Example"); p.type(p.d.getElementById("f-stage"), "Agreed"); p.click(p.d.querySelector('[data-act="savehost"]')); await p.until(() => p.d.querySelector('[data-act="edithost"]'), "the list"); assert.ok(p.text().indexOf("Westgate Primary") < p.text().indexOf("Talking to"), "agreed, so it's ready to open");
    p.click(p.d.querySelector('[data-act="edithost"]')); await p.until(() => p.d.querySelector('[data-act="hosttoclub"]'), "the school"); p.click(p.d.querySelector('[data-act="hosttoclub"]')); await p.until(() => p.d.getElementById("f-clubName"), "the new school form"); assert.strictEqual(p.d.getElementById("f-clubName").value, "Westgate Primary"); assert.strictEqual(p.d.getElementById("d-contactName").value, "Mrs Example");
  });
  await test("correcting times and prices", async () => {
    const t = boot(); seed(t); withMail(t); const p = await open(t); await p.school(); p.click(p.d.querySelector('[data-act="editclub"]')); await p.until(() => p.d.getElementById("f-price"), "the form");
    assert.ok(!p.d.querySelector('[data-act="rmsession"]')); p.type(p.d.querySelector('[data-k="time"]'), "3.20–4pm"); p.type(p.d.querySelectorAll('[data-k="places"]')[1], "12"); p.click(p.d.querySelector('[data-act="saveedit"]')); await p.until(() => /Saved\./.test(p.text()), "saved"); assert.strictEqual(t.sheets.Clubs.rows[1][8], "3.20–4pm"); assert.strictEqual(t.sheets.Clubs.rows[2][11], 12);
  });
  await test("asking the school is one tap once the emails are set up, and the email has the answer button", async () => {
    const t = boot(); seed(t); withMail(t); t.sheets.Clubs.rows.slice(1).forEach((r) => { r[5] = [soon(-7), soon(0), soon(7)].join(", "); }); t.sheets.Settings.rows.push(["Feedback app address", "https://example.test/exec"], ["Feedback link key (keep private)", "k".repeat(64)]);
    t.api("api_saveDetails", "cot-2027-1", { contactName: "Mrs Head", contactEmail: "head@example.com" }); const p = await open(t); assert.ok(!/Nothing needs you/.test(p.text())); p.click(p.d.querySelector('[data-act="askschool"]')); await p.until(() => /waiting to hear/.test(p.text()), "waiting");
    assert.deepStrictEqual(t.state.sent.map((m) => m.to), ["head@example.com"]); const h = t.state.sent[0].htmlBody; assert.ok(/Hi Mrs Head,/.test(h) && /Answer in one tap/.test(h) && /\?h=cot-2027-1&amp;k=[0-9a-f]{32}/.test(h) && !/\[button\]/.test(h)); assert.ok(/Nothing to do\. Their answer will show here by itself/.test(p.text()));
  });
  await test("the first screen: all well, things to put right, and checks that have stopped", async () => {
    const check = (t, when, list) => { t.sheets.Checks = emptySheet(); t.sheets.Checks.rows.push(["Check", "Last run", "OK", "Details"], ["Health check", when, list.length ? "No" : "Yes", JSON.stringify(list)]); return t; };
    const quiet = () => { const t = boot(); seed(t); t.sheets.Clubs.rows.slice(1).forEach((r) => { r[5] = [soon(20), soon(27), soon(34), soon(41), soon(48)].join(", "); }); return t; };
    let p = await open(check(quiet(), new Date(), [])); assert.ok(/All checks passed/.test(p.text()) && /Nothing needs you today/.test(p.text()));
    p = await open(check(quiet(), new Date(), [{ urgent: true, text: "Payment <b>problem</b>", fix: "Ring them" }])); assert.ok(/1 thing to put right/.test(p.text()) && /URGENT/.test(p.text()) && !/Nothing needs you/.test(p.text()) && !p.d.querySelector(".bad b b"));
    p = await open(check(quiet(), new Date(Date.now() - 5 * 36e5), [])); assert.ok(/automatic checks have stopped/.test(p.text()) && !/Nothing needs you/.test(p.text())); p = await open(quiet()); assert.ok(/haven't been set up yet/.test(p.text()));
  });
  await test("cancelling a session tells the school too, in its own words", async () => {
    const t = boot(); seed(t); withMail(t); t.api("api_saveDetails", "cot-2027-1", { contactName: "Mrs Head", contactEmail: "head@example.com" }); const p = await open(t); await p.school(); p.click(p.d.querySelector('[data-act="dates"]')); await p.until(() => p.d.getElementById("f-from"), "dates");
    p.type(p.d.getElementById("f-from"), soon(9)); p.click(p.d.querySelector('[data-act="canceldate"]')); await p.until(() => p.d.getElementById("f-message"), "the message"); p.click(p.d.querySelector('[data-act="sendmessage"]')); await p.until(() => /Sent: 5 emails/.test(p.text()), "sent");
    const m = t.state.sent.find((x) => x.to === "head@example.com"); assert.ok(/There's no Freewheelerz at Cottingley/.test(m.htmlBody) && /let the parents and the coach know/.test(m.htmlBody) && !/refund/.test(m.htmlBody));
  });
  await test("league table: ranked three ways, opens a school and comes back, and the nudge is ready to send", async () => {
    const t = boot(); seed(t); withMail(t); const C = t.sheets.Clubs.rows, r = C[1].slice(); r[0] = "low-1"; r[1] = "Lowschool"; C.push(r); for (const id of ["cot-2027-1", "low-1"]) t.api("api_saveDetails", id, { coachCost: id === "low-1" ? "10" : "60", contactName: "Mrs Head", contactEmail: "head@example.com" });
    const p = await open(t); p.click(p.d.querySelector('[data-act="league"]')); const names = () => [...p.d.querySelectorAll("#view article h2")].map((x) => x.textContent); assert.deepStrictEqual(names(), ["1Cottingley", "2Lowschool"]); assert.ok(/more children would cover its costs/.test(p.text()));
    p.click(p.d.querySelector('[data-act="rank"][data-v="rating"]')); assert.deepStrictEqual(names().map((n) => n[0]), ["–", "–"]); p.click(p.d.querySelector('[data-act="rank"][data-v="profit"]')); assert.ok(p.d.querySelector('[data-act="rank"].on').textContent === "Profit");
    await p.school("low-1"); assert.ok(/‹ League table/.test(p.text())); p.click(p.d.querySelector('[data-act="home"]')); await p.until(() => p.d.querySelector('[data-act="nudge"]'), "the league table again");
    p.click(p.d.querySelector('[data-act="nudge"][data-club="low-1"]')); await p.until(() => p.d.getElementById("f-message"), "the email"); const m = p.d.getElementById("f-message").value; assert.ok(/Hi Mrs Head,/.test(m) && /15 places/.test(m) && /\?club=low-1/.test(m) && /Nursery parents/.test(m)); p.click(p.d.querySelector('[data-act="sendnudge"]')); await p.until(() => /Sent to Lowschool/.test(p.text()), "sent"); assert.strictEqual(t.state.sent.length, 1);
    p.tab("overview"); await p.until(() => /Running now/.test(p.text()), "home");
  });
  await test("tapping quickly between tabs shows the last one, with no error", async () => {
    const t = boot(); seed(t); const p = await open(t);
    for (const n of ["feedback", "registers", "overview", "bookings"]) p.tab(n);
    await sleep(200); assert.ok(p.d.getElementById("q"), p.text().slice(0, 200)); assert.ok(!p.d.querySelector(".banner.err"));
  });

  await test("a person who isn't allowed sees a clear message, not data", async () => {
    const t = boot({ email: "stranger@example.com" }); seed(t);
    const dom = new JSDOM(html, { runScripts: "dangerously", url: "https://example.test/", beforeParse(w) { w.google = { script: { run: runner(t) } }; } });
    await sleep(100);
    const txt = dom.window.document.getElementById("view").textContent;
    assert.ok(/isn't allowed/.test(txt), txt);
    assert.ok(!/Alice|Smith|07700/.test(txt));
  });

  console.log(passed + " admin page checks passed");
})();
