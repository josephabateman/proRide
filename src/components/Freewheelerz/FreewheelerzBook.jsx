import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import Seo from "../Seo";
import content from "../../data/siteContent.json";
import logo from "../../static/images/freewheelerz/freewheelerz-logo.webp";
import { useFreewheelerzBody, FwFooter, FwTopBar, BrushStroke } from "./FwLayout";
import { API_URL, PRERENDERING, getSessions, createBooking, cancelHold, money } from "./bookingApi";
import { loadDraft, saveDraft, clearDraft } from "./bookingDraft";

const fw = content.freewheelerz;
const email = fw.parentsEmail || content.contact.email;
const OLDER = ["Year 1", "Year 2"];

const newChild = (surname = "") => ({
  firstName: "", surname, dob: "", yearGroup: "", yearAuto: false, school: "", sessionId: "",
  needs: "", tall: false, photos: false,
});

// Age in whole years on a given date (both "YYYY-MM-DD").
function ageOn(dob, isoDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob || "") || !isoDate) return null;
  const [y, m, d] = dob.split("-").map(Number);
  const [ty, tm, td] = isoDate.split("-").map(Number);
  let age = ty - y;
  if (tm < m || (tm === m && td < d)) age -= 1;
  return age;
}

// England's school years run 1 September to 31 August. Children start Reception
// in the September after they turn 4. Worked out for the school year the club runs in.
function yearGroupFor(dob, firstSessionDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob || "") || !firstSessionDate) return "";
  const [y, m] = dob.split("-").map(Number);
  const [fy, fm] = firstSessionDate.split("-").map(Number);
  const schoolYearStart = fm >= 9 ? fy : fy - 1;
  const cohort = m >= 9 ? y + 1 : y;
  const n = schoolYearStart - cohort - 4; // 0 = Reception
  if (n <= -2) return "Not at school yet";
  return { "-1": "Nursery", 0: "Reception", 1: "Year 1", 2: "Year 2" }[n] || "";
}

// Age in whole months on a given date.
function monthsOn(dob, isoDate) {
  const [y, m, d] = dob.split("-").map(Number);
  const [ty, tm, td] = isoDate.split("-").map(Number);
  return (ty - y) * 12 + (tm - m) - (td < d ? 1 : 0);
}

// Children can start from 2 and a half (Phil has coached that age before); the
// oldest are in Year 2, so up to 7. Also catches a mistyped year of birth
// (e.g. 2026 instead of 2022).
const MIN_MONTHS = 30;
function dobProblem(child, firstSessionDate) {
  const age = ageOn(child.dob, firstSessionDate);
  if (age === null) return "";
  const who = child.firstName || "your child";
  if (child.dob > firstSessionDate) return "That date is after the club starts. Please check the year of birth.";
  if (monthsOn(child.dob, firstSessionDate) < MIN_MONTHS) {
    return `Children need to be at least 2½ at the first session to take part. That date would make ${who} ` +
      `${age < 1 ? "under 1" : age < 2 ? "1" : "under 2½"}. Please check the year of birth.`;
  }
  if (age > 7) return `That would make ${who} ${age} at the first session. Freewheelerz is for children up to Year 2, so please check the year of birth.`;
  return "";
}

// Ask "tall for their age?" only for older children, who might need a bigger bike.
function asksTall(child, firstSessionDate) {
  const age = ageOn(child.dob, firstSessionDate);
  return OLDER.includes(child.yearGroup) || (age !== null && age >= 5);
}

// Suggest a session: the one that usually suits the child's year group, or, if
// that's full, any session with places. Parents can pick either: ability matters
// more than age, and both sessions need filling.
function suggestSession(club, yearGroup) {
  const match = club.sessions.find((s) => s.yearGroups.includes(yearGroup) && s.open) ||
    club.sessions.find((s) => s.open);
  return match ? match.sessionId : "";
}

function Field({ label, hint, children, id }) {
  return (
    <div className="fw-field">
      <label htmlFor={id} className="fw-field__label">{label}</label>
      {hint && <p className="fw-field__hint">{hint}</p>}
      {children}
    </div>
  );
}

function ChildForm({ index, child, club, yearGroups, onChange, onRemove }) {
  const id = (name) => `child${index}-${name}`;
  const firstDate = club.dates && club.dates[0];
  const age = ageOn(child.dob, firstDate);
  const problem = dobProblem(child, firstDate);
  const dobRef = useRef(null);
  // Stops the form going to payment, and the phone shows the message, until the date is fixed.
  useEffect(() => {
    if (dobRef.current) dobRef.current.setCustomValidity(problem);
  }, [problem]);
  const applyYear = (next, value) => {
    next.yearGroup = value;
    next.sessionId = suggestSession(club, value) || next.sessionId;
    if (value === "Not at school yet") next.school = "";
  };
  const set = (name) => (e) => {
    const value = e.target.type === "checkbox" ? e.target.checked : e.target.value;
    const next = { ...child, [name]: value };
    if (name === "yearGroup") {
      next.yearAuto = false; // the parent chose it, so don't change it again
      applyYear(next, value);
    }
    if (name === "dob" && (!child.yearGroup || child.yearAuto)) {
      const worked = yearGroupFor(value, firstDate);
      if (worked) {
        next.yearAuto = true;
        applyYear(next, worked);
      }
    }
    onChange(next);
  };
  const atSchool = child.yearGroup && child.yearGroup !== "Not at school yet";

  return (
    <fieldset className="fw-form__box">
      <legend className="fw-form__legend">
        Child {index + 1}
        {index > 0 && <span className="fw-form__sibling"> (brother/sister price)</span>}
      </legend>
      <div className="fw-form__row">
        <Field label="First name" id={id("first")}>
          <input id={id("first")} value={child.firstName} onChange={set("firstName")} required autoComplete="off" />
        </Field>
        <Field label="Surname" id={id("surname")}>
          <input id={id("surname")} value={child.surname} onChange={set("surname")} required autoComplete="off" />
        </Field>
      </div>
      <div className="fw-form__row">
        <Field label="Date of birth" id={id("dob")}>
          <input id={id("dob")} ref={dobRef} type="date" value={child.dob} onChange={set("dob")} required
            aria-invalid={problem ? "true" : undefined} aria-describedby={id("dob-note")} />
          {problem ? (
            <p className="fw-field__error" id={id("dob-note")} role="alert">{problem}</p>
          ) : age !== null ? (
            <p className="fw-field__hint" id={id("dob-note")}>Age at the first session: {age}</p>
          ) : null}
        </Field>
        <Field label="Year group" id={id("year")}
          hint={child.yearAuto && !problem ? "Worked out from the date of birth. Change it if your child is in a different year." : null}>
          <select id={id("year")} value={child.yearGroup} onChange={set("yearGroup")} required>
            <option value="">Choose…</option>
            {yearGroups.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </Field>
      </div>
      {atSchool && (
        <Field label="School or nursery" id={id("school")}>
          <input id={id("school")} value={child.school} onChange={set("school")} required />
        </Field>
      )}
      <Field label="Session" id={id("session")} hint={child.yearGroup ? "We've suggested a session, but your child can join either. Choose the time that suits you best." : null}>
        <select id={id("session")} value={child.sessionId} onChange={set("sessionId")} required>
          <option value="">Choose…</option>
          {club.sessions.map((s) => (
            <option key={s.sessionId} value={s.sessionId} disabled={!s.open}>
              {s.name}, {s.time}
              {s.closed ? " (not open yet)" : s.placesLeft === 0 ? " (full)" : ` (${s.placesLeft} place${s.placesLeft === 1 ? "" : "s"} left)`}
            </option>
          ))}
        </select>
      </Field>
      {asksTall(child, firstDate) && (
        <label className="fw-check">
          <input type="checkbox" checked={child.tall} onChange={set("tall")} />
          <span>
            {child.firstName || "My child"} is tall for their age.{" "}
            <span className="fw-field__hint">We ask so the coach brings the right size of bike. We have some bigger bikes for taller children.</span>
          </span>
        </label>
      )}
      <Field label="Medical needs, allergies or additional needs" id={id("needs")} hint="Anything the coach should know to keep your child safe and help them enjoy the session. Leave blank if none.">
        <textarea id={id("needs")} rows="3" value={child.needs} onChange={set("needs")} />
      </Field>
      <label className="fw-check">
        <input type="checkbox" checked={child.photos} onChange={set("photos")} />
        <span>
          <strong>Optional:</strong> I'm happy for Pro Ride to take photos of {child.firstName || "my child"} at the club
          and use them on its website, social media and leaflets. Children are never named.
        </span>
      </label>
      {onRemove && (
        <button type="button" className="fw-link-button" onClick={onRemove}>
          Remove this child
        </button>
      )}
    </fieldset>
  );
}

function FreewheelerzBook() {
  useFreewheelerzBody();
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  const cancelled = params.get("cancelled");
  const cameBack = params.get("back") === "1";
  // Shown only after the page has loaded, so it matches the pre-rendered page.
  const [showCancelled, setShowCancelled] = useState(false);

  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [parent, setParent] = useState({ name: "", email: "", mobile: "" });
  const [emergency, setEmergency] = useState({ name: "", phone: "" });
  const [children, setChildren] = useState([newChild()]);
  const [agree, setAgree] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  // Part-filled forms are kept on the parent's device (see bookingDraft.js).
  const [restoredDraft, setRestoredDraft] = useState(false);
  const [draftReady, setDraftReady] = useState(false);

  useEffect(() => {
    if (PRERENDERING) return;
    const d = loadDraft();
    if (d) {
      if (d.parent) setParent({ name: "", email: "", mobile: "", ...d.parent });
      if (d.emergency) setEmergency({ name: "", phone: "", ...d.emergency });
      if (Array.isArray(d.children) && d.children.length) {
        setChildren(d.children.slice(0, 6).map((c) => ({ ...newChild(), ...c })));
      }
      if (d.agree === true) setAgree(true);
      setRestoredDraft(true);
    }
    setDraftReady(true);
  }, []);

  useEffect(() => {
    if (!draftReady) return;
    const typed = Object.values(parent).some(Boolean) || Object.values(emergency).some(Boolean) ||
      children.some((c) => c.firstName || c.surname || c.dob || c.yearGroup || c.school || c.needs);
    if (typed) saveDraft({ parent, emergency, children, agree });
  }, [draftReady, parent, emergency, children, agree]);

  function startAgain() {
    clearDraft();
    setParent({ name: "", email: "", mobile: "" });
    setEmergency({ name: "", phone: "" });
    setChildren([newChild()]);
    setAgree(false);
    setRestoredDraft(false);
    setError("");
  }

  useEffect(() => {
    if (!API_URL || PRERENDERING) return;
    if (cancelled) setShowCancelled(true);
    // If the parent came back from Stripe's payment page without paying, free their places first.
    const start = cancelled ? cancelHold(cancelled).catch(() => null) : Promise.resolve();
    start
      .then(() => getSessions())
      .then((d) => (d.ok ? setData(d) : setLoadError(true)))
      .catch(() => setLoadError(true));
  }, [cancelled]);

  const club = data && data.clubs[0];

  // Coming back from the terms or privacy page: jump to the tick box they were on.
  useEffect(() => {
    if (!club || !cameBack) return;
    const box = document.getElementById("fw-agree");
    if (box) box.scrollIntoView({ block: "center" });
  }, [club, cameBack]);

  const total = useMemo(() => {
    if (!club) return 0;
    return children.reduce((sum, c, i) => {
      const s = club.sessions.find((x) => x.sessionId === c.sessionId);
      if (!s) return sum;
      return sum + (i === 0 ? s.pricePerSession : s.siblingPricePerSession) * s.sessions;
    }, 0);
  }, [club, children]);

  async function submit(e) {
    e.preventDefault();
    setError("");
    setSending(true);
    try {
      const sent = children.map(({ yearAuto, ...c }) => ({ ...c, tall: asksTall(c, club.dates[0]) && c.tall === true }));
      const res = await createBooking({ clubId: club.clubId, parent, emergency, children: sent, agreeTerms: agree });
      if (res.ok && res.url) {
        window.location.assign(res.url);
        return;
      }
      setError(res.error || "Something went wrong. Please try again.");
    } catch (err) {
      setError(`We couldn't reach the booking system. Please check your connection and try again, or email ${email}.`);
    }
    setSending(false);
  }

  const notOpen = !API_URL || loadError;

  return (
    <div className="fw-page fw-page--doc">
      <Seo title="Book Freewheelerz | Pro Ride Coaching" description="Book a place at Freewheelerz, Pro Ride Coaching's balance bike classes for toddlers and young children." noindex />
      <FwTopBar />
      <header className="fw-doc-head">
        <Link to="/freewheelerz" className="fw-doc-head__logo">
          <img src={logo} alt="Freewheelerz" width="900" height="153" />
        </Link>
        <BrushStroke className="fw-title__brush fw-title__brush--small" />
      </header>

      <main className="fw-doc fw-form">
        <h1 className="fw-heading">Book Freewheelerz</h1>

        {data && data.mode === "test" && (
          <p className="fw-alert fw-alert--test">
            <strong>Test mode.</strong> No real payments are taken. Use Stripe's test card 4242 4242 4242 4242.
          </p>
        )}
        {showCancelled && (
          <p className="fw-alert">You haven't been charged, and your places have been released. You can try again below.</p>
        )}

        {notOpen && (
          <p className="fw-alert">
            Online booking isn't open just yet. <Link to="/freewheelerz">Register your interest</Link> and we'll
            email you as soon as it is, or email <a href={`mailto:${email}`}>{email}</a>.
          </p>
        )}

        {!notOpen && !data && <p>Loading sessions and places…</p>}

        {club && restoredDraft && (
          <p className="fw-alert">
            We've kept the details you'd already filled in.{" "}
            <button type="button" className="fw-link-button" onClick={startAgain}>Start again</button>
          </p>
        )}

        {club && (
          <form onSubmit={submit} noValidate={false}>
            <section className="fw-form__box fw-form__club">
              <h2 className="fw-form__title">{club.venue}</h2>
              <p>{club.address}</p>
              <p>
                <strong>{club.day}s</strong>, {club.sessions[0] && club.sessions[0].sessions} sessions
              </p>
              <ul className="fw-form__sessions">
                {club.sessions.map((s) => (
                  <li key={s.sessionId}>
                    <strong>{s.name}, {s.time}:</strong> {s.ages}.{" "}
                    {s.closed ? "Not open for booking yet." : s.placesLeft === 0
                      ? <>Full. Email <a href={`mailto:${email}`}>{email}</a> to join the waiting list.</>
                      : `${s.placesLeft} place${s.placesLeft === 1 ? "" : "s"} left.`}
                  </li>
                ))}
              </ul>
            </section>

            <fieldset className="fw-form__box">
              <legend className="fw-form__legend">Your details</legend>
              <Field label="Your full name" id="p-name">
                <input id="p-name" value={parent.name} onChange={(e) => setParent({ ...parent, name: e.target.value })} required autoComplete="name" />
              </Field>
              <div className="fw-form__row">
                <Field label="Email" id="p-email">
                  <input id="p-email" type="email" value={parent.email} onChange={(e) => setParent({ ...parent, email: e.target.value })} required autoComplete="email" />
                </Field>
                <Field label="Mobile number" id="p-mobile">
                  <input id="p-mobile" type="tel" value={parent.mobile} onChange={(e) => setParent({ ...parent, mobile: e.target.value })} required autoComplete="tel" />
                </Field>
              </div>
            </fieldset>

            <fieldset className="fw-form__box">
              <legend className="fw-form__legend">Emergency contact</legend>
              <p className="fw-field__hint">Someone we can call who won't be at the session.</p>
              <div className="fw-form__row">
                <Field label="Name" id="e-name">
                  <input id="e-name" value={emergency.name} onChange={(e) => setEmergency({ ...emergency, name: e.target.value })} required />
                </Field>
                <Field label="Phone number" id="e-phone">
                  <input id="e-phone" type="tel" value={emergency.phone} onChange={(e) => setEmergency({ ...emergency, phone: e.target.value })} required />
                </Field>
              </div>
            </fieldset>

            {children.map((c, i) => (
              <ChildForm
                key={i}
                index={i}
                child={c}
                club={club}
                yearGroups={data.yearGroups}
                onChange={(next) => setChildren(children.map((x, j) => (j === i ? next : x)))}
                onRemove={i > 0 ? () => setChildren(children.filter((_, j) => j !== i)) : null}
              />
            ))}
            {children.length < 6 && (
              <button type="button" className="fw-button fw-button--secondary" onClick={() => setChildren([...children, newChild(children[0].surname)])}>
                + Add a brother or sister
              </button>
            )}

            <div className="fw-form__box fw-form__total">
              <p>
                <strong>Total: {money(total)}</strong>
              </p>
              <p className="fw-field__hint">
                The first child is {money(club.sessions[0].pricePerSession)} a session; brothers and sisters are{" "}
                {money(club.sessions[0].siblingPricePerSession)} a session. You pay for the whole block.
              </p>
              <label className="fw-check" id="fw-agree">
                <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} required />
                <span>
                  I agree to the <Link to="/freewheelerz/terms?from=book">booking terms</Link> and have read the{" "}
                  <Link to="/freewheelerz/privacy?from=book">privacy notice</Link>, including how medical
                  information is used. Your details are kept while you read them.
                </span>
              </label>
              {error && <p className="fw-alert fw-alert--error" role="alert">{error}</p>}
              <button type="submit" className="fw-button" disabled={sending}>
                {sending ? "Please wait…" : "Continue to payment"}
              </button>
              <p className="fw-field__hint">
                You'll pay securely on Stripe's payment page. Your places are held for 30 minutes while you pay.
              </p>
            </div>
          </form>
        )}

        <p className="fw-doc__back">
          <Link to="/freewheelerz">
            <i className="fas fa-arrow-left" aria-hidden="true"></i> Back to Freewheelerz
          </Link>
        </p>
      </main>
      <FwFooter />
    </div>
  );
}

export default FreewheelerzBook;
