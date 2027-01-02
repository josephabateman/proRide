import React, { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import Seo from "../Seo";
import content from "../../data/siteContent.json";
import logo from "../../static/images/freewheelerz/freewheelerz-logo.webp";
import { useFreewheelerzBody, FwFooter, FwTopBar, BrushStroke } from "./FwLayout";
import { API_URL, PRERENDERING, getSessions, createBooking, cancelHold, money } from "./bookingApi";
import { loadDraft, saveDraft, clearDraft } from "./bookingDraft";

const fw = content.freewheelerz;
const email = fw.parentsEmail || content.contact.email;

// Which club the parent is booking. The booking link carries the club (?club=<Club ID from the Sheet>).
// Old links with no club still work while there is only one club open for booking.
//   "ok"      -> `club` is the one to show
//   "closed"  -> `club` is the one named, but none of its sessions are open for booking
//   "choose"  -> several clubs and none picked: let the parent choose
//   "unknown" -> the link names a club the Sheet doesn't have: let the parent choose
export function pickClub(clubs, wantedId) {
  const list = Array.isArray(clubs) ? clubs : [];
  const wanted = String(wantedId || "").trim().toLowerCase();
  if (wanted) {
    const found = list.find((c) => String(c.clubId).trim().toLowerCase() === wanted);
    if (!found) return { status: "unknown", club: null };
    return { status: takesBookings(found) ? "ok" : "closed", club: found };
  }
  const bookable = bookableClubs(list);
  if (bookable.length === 1) return { status: "ok", club: bookable[0] };
  if (list.length === 1) return { status: "closed", club: list[0] };
  return { status: "choose", club: null };
}

// A full session still counts: its form shows the waiting list. Only "closed" ones don't.
function takesBookings(club) {
  return Boolean(club.sessions && club.sessions.some((s) => !s.closed));
}

// Clubs worth offering in the chooser: those with at least one session open for booking.
export function bookableClubs(clubs) {
  return (Array.isArray(clubs) ? clubs : []).filter(takesBookings);
}

// The website's own entry for a club in the Sheet (matched by Club ID), for "who can come".
function siteClub(clubId) {
  const id = String(clubId || "").trim().toLowerCase();
  return (fw.clubs || []).find((c) => id && String(c.bookingClubId || "").trim().toLowerCase() === id);
}

// The list of clubs a parent can book, each a link to that club's own form.
function ClubChoices({ clubs }) {
  return (
    <ul className="fw-form__clubs">
      {clubs.map((c) => (
        <li key={c.clubId}>
          {/* A normal link (not in-app) so the page starts fresh for that club. */}
          <a className="fw-form__club-link" href={`/freewheelerz/book/?club=${encodeURIComponent(c.clubId)}`}>
            <strong>{c.venue || c.clubName}</strong>
            <span>{c.day}s{c.address ? `, ${c.address}` : ""}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
const OLDER = ["Year 1", "Year 2"];
// The booking system still lists this year group, but after-school clubs are for pupils only.
const NOT_AT_SCHOOL = "Not at school yet";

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

// Children can start from 2 and a half (Phil has coached that age before); the oldest
// allowed is set by the club's oldest year group. Also catches a mistyped year of birth
// (e.g. 2026 instead of 2022).
const MIN_MONTHS = 30;
// Oldest age (in whole years) a child in each year group can be at the first session.
const YEAR_MAX_AGE = { Nursery: 4, Reception: 5, "Year 1": 6, "Year 2": 7 };

// The oldest year group any session of this club is for. The booking Sheet decides this,
// so the form and the Sheet can't disagree about who the club is for.
function oldestYear(club) {
  let best = null;
  ((club && club.sessions) || []).forEach((s) =>
    (s.yearGroups || []).forEach((y) => {
      if (YEAR_MAX_AGE[y] && (!best || YEAR_MAX_AGE[y] > YEAR_MAX_AGE[best])) best = y;
    }));
  return best;
}

// Year groups to offer: only those the club's sessions are for, and never "not at school yet".
function yearGroupsFor(club, all) {
  return (all || []).filter((y) =>
    y !== NOT_AT_SCHOOL && ((club && club.sessions) || []).some((s) => (s.yearGroups || []).includes(y)));
}

function dobProblem(child, firstSessionDate, club) {
  const age = ageOn(child.dob, firstSessionDate);
  if (age === null) return "";
  const who = child.firstName || "your child";
  if (child.dob > firstSessionDate) return "That date is after the club starts. Please check the year of birth.";
  if (monthsOn(child.dob, firstSessionDate) < MIN_MONTHS) {
    return `Children need to be at least 2½ at the first session to take part. That date would make ${who} ` +
      `${age < 1 ? "under 1" : age < 2 ? "1" : "under 2½"}. Please check the year of birth.`;
  }
  const oldest = oldestYear(club) || "Year 2";
  if (age > YEAR_MAX_AGE[oldest]) {
    return `That would make ${who} ${age} at the first session. This club is for children up to ${oldest}, so please check the year of birth.`;
  }
  // After-school clubs are for the host school's pupils only, so a child must be in Nursery or above.
  if (yearGroupFor(child.dob, firstSessionDate) === NOT_AT_SCHOOL) {
    return `Our after-school clubs are for children who go to the school, from Nursery upwards. That date of birth means ${who} ` +
      `won't be in Nursery yet. Please check the year of birth.`;
  }
  return "";
}

// Ask "tall for their age?" only for older children, who might need a bigger bike.
function asksTall(child, firstSessionDate) {
  const age = ageOn(child.dob, firstSessionDate);
  return OLDER.includes(child.yearGroup) || (age !== null && age >= 5);
}

// Suggest the session for the child's year group (Session 1 younger, Session 2 older).
// Parents can still choose the other one.
function suggestSession(club, yearGroup) {
  const match = club.sessions.find((s) => s.yearGroups.includes(yearGroup) && s.open);
  return match ? match.sessionId : "";
}

// Phone numbers: allow spaces, brackets and +44, but need a sensible number of digits.
function phoneProblem(value, emptyMessage) {
  const digits = (value || "").replace(/\D/g, "");
  if (!value.trim()) return emptyMessage;
  if (digits.length < 10 || digits.length > 13) return "Check the number. It should be a full phone number, like 07700 900123.";
  return "";
}

// Everything the parent still needs to fix, in the order it appears on the page.
// Each problem has the id of the field it belongs to, so we can take the parent there.
function findProblems({ parent, emergency, children, agree, club }) {
  const out = [];
  const add = (id, message, where = "") => message && out.push({ id, message, where });
  add("p-name", parent.name.trim() ? "" : "Enter your full name.");
  add("p-email", !parent.email.trim() ? "Enter your email address."
    : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(parent.email.trim()) ? "" : "Check the email address. It should look like name@example.com.");
  add("p-mobile", phoneProblem(parent.mobile, "Enter your mobile number."));
  add("e-name", emergency.name.trim() ? "" : "Enter the emergency contact's name.", "Emergency contact");
  add("e-phone", phoneProblem(emergency.phone, "Enter the emergency contact's phone number."), "Emergency contact");
  const firstDate = club.dates && club.dates[0];
  children.forEach((c, i) => {
    const id = (name) => `child${i}-${name}`;
    const where = c.firstName.trim() || `Child ${i + 1}`;
    const atSchool = c.yearGroup && c.yearGroup !== "Not at school yet";
    add(id("first"), c.firstName.trim() ? "" : "Enter the child's first name.", `Child ${i + 1}`);
    add(id("surname"), c.surname.trim() ? "" : "Enter the child's surname.", where);
    add(id("dob"), c.dob ? dobProblem(c, firstDate, club) : "Enter the date of birth.", where);
    add(id("year"), c.yearGroup ? "" : "Choose a year group.", where);
    if (atSchool) add(id("school"), c.school.trim() ? "" : "Enter the name of the school or nursery.", where);
    add(id("session"), c.sessionId ? "" : "Choose a session.", where);
  });
  add("fw-agree-box", agree ? "" : "Tick the box to agree to the booking terms.");
  return out;
}

// Take the parent to a field: scroll it to the middle of the screen and put the cursor in it.
function goToField(id) {
  const el = document.getElementById(id);
  if (!el) return;
  const box = el.closest(".fw-field, .fw-check") || el;
  box.scrollIntoView({ block: "center", behavior: "smooth" });
  el.focus({ preventScroll: true });
}

function Field({ label, hint, children, id, error }) {
  // The error goes under the label, so it stays in view when a phone keyboard opens.
  // Always mapped, so the field isn't rebuilt (and doesn't lose the cursor) when an error appears.
  const marked = React.Children.map(children, (c) =>
    error && React.isValidElement(c) && c.props.id === id
      ? React.cloneElement(c, { "aria-invalid": "true", "aria-describedby": `${id}-error` })
      : c);
  return (
    <div className={`fw-field${error ? " fw-field--error" : ""}`}>
      <label htmlFor={id} className="fw-field__label">{label}</label>
      {hint && !error && <p className="fw-field__hint">{hint}</p>}
      {error && <p className="fw-field__error" id={`${id}-error`}>{error}</p>}
      {marked}
    </div>
  );
}

function ChildForm({ index, child, club, yearGroups, onChange, onRemove, errors }) {
  const id = (name) => `child${index}-${name}`;
  const firstDate = club.dates && club.dates[0];
  const age = ageOn(child.dob, firstDate);
  const problem = dobProblem(child, firstDate, club);
  // A wrong date of birth shows straight away; missing answers show after "Continue" is pressed.
  const err = (name) => (name === "dob" && problem) || errors[id(name)] || "";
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
      if (worked && worked !== NOT_AT_SCHOOL) {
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
        <Field label="First name" id={id("first")} error={err("first")}>
          <input id={id("first")} value={child.firstName} onChange={set("firstName")} required autoComplete="off" />
        </Field>
        <Field label="Surname" id={id("surname")} error={err("surname")}>
          <input id={id("surname")} value={child.surname} onChange={set("surname")} required autoComplete="off" />
        </Field>
      </div>
      <div className="fw-form__row">
        <Field label="Date of birth" id={id("dob")} error={err("dob")}>
          <input id={id("dob")} type="date" value={child.dob} onChange={set("dob")} required
            aria-describedby={age !== null ? id("dob-note") : undefined} />
          {!err("dob") && age !== null && (
            <p className="fw-field__hint" id={id("dob-note")}>Age at the first session: {age}</p>
          )}
        </Field>
        <Field label="Year group" id={id("year")} error={err("year")}
          hint={child.yearAuto && !problem ? "Worked out from the date of birth. Change it if your child is in a different year." : null}>
          <select id={id("year")} value={child.yearGroup} onChange={set("yearGroup")} required>
            <option value="">Choose…</option>
            {yearGroups.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </Field>
      </div>
      {atSchool && (
        <Field label="Name of school or nursery" id={id("school")} error={err("school")}>
          <input id={id("school")} value={child.school} onChange={set("school")} required />
        </Field>
      )}
      <Field label="Session" id={id("session")} error={err("session")} hint={child.yearGroup ? "We've suggested a session from the year group. You can change it." : null}>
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
            Tick this box if {child.firstName || "your child"} is taller than most children of the same age.{" "}
            <span className="fw-field__hint">We ask so the coach brings the right size of bike. We have some bigger bikes for taller children.</span>
          </span>
        </label>
      )}
      <Field label="Anything else we need to know" id={id("needs")} hint="Tell us anything we need to know about your child, such as any medical conditions we need to be aware of, allergies etc. Leave blank if none.">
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
  const clubParam = params.get("club") || "";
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
  // After the first press of "Continue", problems show beside each field and clear as they're fixed.
  const [tried, setTried] = useState(false);
  // Part-filled forms are kept on the parent's device (see bookingDraft.js).
  const [restoredDraft, setRestoredDraft] = useState(false);
  const [draftReady, setDraftReady] = useState(false);
  // The club a saved draft was for. Stripe's "Back" link returns without ?club=, and so can the way back
  // from the terms page, so we go back to this one.
  const [draftClubId, setDraftClubId] = useState("");

  useEffect(() => {
    if (PRERENDERING) return;
    const d = loadDraft();
    // A draft belongs to one club (session ids like S1 mean different things at different clubs).
    const sameClub = d && (!clubParam || !d.clubId || String(d.clubId).toLowerCase() === clubParam.toLowerCase());
    if (d && d.clubId) setDraftClubId(String(d.clubId));
    if (sameClub) {
      if (d.parent) setParent({ name: "", email: "", mobile: "", ...d.parent });
      if (d.emergency) setEmergency({ name: "", phone: "", ...d.emergency });
      if (Array.isArray(d.children) && d.children.length) {
        setChildren(d.children.slice(0, 6).map((c) => ({ ...newChild(), ...c })));
      }
      if (d.agree === true) setAgree(true);
      setRestoredDraft(true);
    }
    setDraftReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const wantedId = clubParam || (cancelled || cameBack ? draftClubId : "");
  const picked = data && draftReady ? pickClub(data.clubs, wantedId) : { status: "wait", club: null };
  // The form only shows for a club that is taking bookings.
  const club = picked.status === "ok" ? picked.club : null;

  useEffect(() => {
    if (!draftReady) return;
    const typed = Object.values(parent).some(Boolean) || Object.values(emergency).some(Boolean) ||
      children.some((c) => c.firstName || c.surname || c.dob || c.yearGroup || c.school || c.needs);
    if (typed) saveDraft({ clubId: club ? club.clubId : draftClubId, parent, emergency, children, agree });
  }, [draftReady, parent, emergency, children, agree, club, draftClubId]);

  function startAgain() {
    clearDraft();
    setParent({ name: "", email: "", mobile: "" });
    setEmergency({ name: "", phone: "" });
    setChildren([newChild()]);
    setAgree(false);
    setRestoredDraft(false);
    setError("");
    setTried(false);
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

  const problems = useMemo(
    () => (club && tried ? findProblems({ parent, emergency, children, agree, club }) : []),
    [club, tried, parent, emergency, children, agree]
  );
  const errors = useMemo(() => Object.fromEntries(problems.map((p) => [p.id, p.message])), [problems]);

  async function submit(e) {
    e.preventDefault();
    setError("");
    const now = findProblems({ parent, emergency, children, agree, club });
    if (now.length) {
      setTried(true);
      // Wait for the error messages to appear, then take the parent to the first one.
      setTimeout(() => goToField(now[0].id), 50);
      return;
    }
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
      <Seo title="Book Freewheelerz | Pro Ride Coaching" description="Book a place at Freewheelerz, Pro Ride Coaching's after-school balance bike club for young children." noindex />
      <FwTopBar />
      <header className="fw-doc-head">
        <Link to="/freewheelerz" className="fw-doc-head__logo">
          <img src={logo} alt="Freewheelerz" width="932" height="168" />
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
            Online booking isn't open just yet. <Link to="/freewheelerz/interest">Register your interest</Link> and we'll
            email you as soon as it is, or email <a href={`mailto:${email}`}>{email}</a>.
          </p>
        )}

        {!notOpen && !data && <p>Loading sessions and places…</p>}

        {data && draftReady && !club && (
          <section className="fw-form__box fw-form__choose">
            {picked.status === "unknown" && (
              <p className="fw-alert">We couldn't find that club. Please choose from the list below.</p>
            )}
            {picked.status === "closed" && (
              <p className="fw-alert">
                Booking isn't open for {picked.club.venue || picked.club.clubName} at the moment.{" "}
                <Link to="/freewheelerz/interest">Register your interest</Link> and we'll email you when it is.
              </p>
            )}
            {bookableClubs(data.clubs).length ? (
              <>
                <h2 className="fw-form__title">
                  {picked.status === "closed" ? "Clubs open for booking" : "Which club would you like to book?"}
                </h2>
                {fw.clubsNote && <p>{fw.clubsNote}</p>}
                <ClubChoices clubs={bookableClubs(data.clubs)} />
              </>
            ) : picked.status !== "closed" && (
              <p>No clubs are open for booking right now. Email <a href={`mailto:${email}`}>{email}</a> and we'll let you know when places open.</p>
            )}
          </section>
        )}

        {club && restoredDraft && (
          <p className="fw-alert">
            We've kept the details you'd already filled in.{" "}
            <button type="button" className="fw-link-button" onClick={startAgain}>Start again</button>
          </p>
        )}

        {club && (
          <form onSubmit={submit} noValidate>
            <section className="fw-form__box fw-form__club">
              <h2 className="fw-form__title">{club.venue}</h2>
              <p>{club.address}</p>
              {siteClub(club.clubId) && siteClub(club.clubId).whoCanCome && (
                <p><strong>{siteClub(club.clubId).whoCanCome}</strong></p>
              )}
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
              <Field label="Your full name" id="p-name" error={errors["p-name"]}>
                <input id="p-name" value={parent.name} onChange={(e) => setParent({ ...parent, name: e.target.value })} required autoComplete="name" />
              </Field>
              <div className="fw-form__row">
                <Field label="Email" id="p-email" error={errors["p-email"]}>
                  <input id="p-email" type="email" value={parent.email} onChange={(e) => setParent({ ...parent, email: e.target.value })} required autoComplete="email" />
                </Field>
                <Field label="Mobile number" id="p-mobile" error={errors["p-mobile"]}>
                  <input id="p-mobile" type="tel" value={parent.mobile} onChange={(e) => setParent({ ...parent, mobile: e.target.value })} required autoComplete="tel" />
                </Field>
              </div>
            </fieldset>

            <fieldset className="fw-form__box">
              <legend className="fw-form__legend">Emergency contact</legend>
              <p className="fw-field__hint">Someone we can call who won't be at the session.</p>
              <div className="fw-form__row">
                <Field label="Name" id="e-name" error={errors["e-name"]}>
                  <input id="e-name" value={emergency.name} onChange={(e) => setEmergency({ ...emergency, name: e.target.value })} required />
                </Field>
                <Field label="Phone number" id="e-phone" error={errors["e-phone"]}>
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
                yearGroups={yearGroupsFor(club, data.yearGroups)}
                onChange={(next) => setChildren(children.map((x, j) => (j === i ? next : x)))}
                onRemove={i > 0 ? () => setChildren(children.filter((_, j) => j !== i)) : null}
                errors={errors}
              />
            ))}
            {children.length < 6 && (
              <button type="button" className="fw-add-button" onClick={() => setChildren([...children, newChild(children[0].surname)])}>
                + Add a brother or sister
              </button>
            )}

            <div className="fw-form__box fw-form__total">
              <p>
                <strong>Total: {money(total)}</strong>
              </p>
              <ul className="fw-cost">
                <li>
                  First child{children[0].firstName.trim() ? ` (${children[0].firstName.trim()})` : ""}:{" "}
                  {money(club.sessions[0].pricePerSession)} a session
                </li>
                <li>
                  Second and subsequent children
                  {children.slice(1).some((c) => c.firstName.trim())
                    ? ` (${children.slice(1).map((c) => c.firstName.trim()).filter(Boolean).join(", ")})`
                    : ""}
                  : {money(club.sessions[0].siblingPricePerSession)} a session
                </li>
                <li>Number of sessions in block: {club.sessions[0].sessions}</li>
              </ul>
              <p className="fw-field__hint">Payment is for the whole block.</p>
              <p className="fw-alert">
                <strong>Please stay for your child's first session</strong>, so we can make sure they settle.
                If they may need extra support, please stay for every session: the coach is looking after the
                whole group and can't give one-to-one care.
              </p>
              <div className={errors["fw-agree-box"] ? "fw-check--error" : undefined}>
              {errors["fw-agree-box"] && (
                <p className="fw-field__error" id="fw-agree-error">{errors["fw-agree-box"]}</p>
              )}
              <label className="fw-check" id="fw-agree">
                <input type="checkbox" id="fw-agree-box" checked={agree} onChange={(e) => setAgree(e.target.checked)} required
                  aria-invalid={errors["fw-agree-box"] ? "true" : undefined}
                  aria-describedby={errors["fw-agree-box"] ? "fw-agree-error" : undefined} />
                <span>
                  I agree to the <Link to={`/freewheelerz/terms?from=book&club=${encodeURIComponent(club.clubId)}`}>booking terms</Link> and have read the{" "}
                  <Link to={`/freewheelerz/privacy?from=book&club=${encodeURIComponent(club.clubId)}`}>privacy notice</Link>, including how medical
                  information is used. Your answers are saved on this device while you read them.
                </span>
              </label>
              </div>
              {problems.length > 0 && (
                <div className="fw-error-summary" role="alert">
                  <p className="fw-error-summary__title">
                    {problems.length === 1 ? "Please fix 1 thing before paying:" : `Please fix ${problems.length} things before paying:`}
                  </p>
                  <ul>
                    {problems.map((p) => (
                      <li key={p.id}>
                        <a href={`#${p.id}`} onClick={(e) => { e.preventDefault(); goToField(p.id); }}>
                          {p.where ? `${p.where}: ` : ""}{p.message}
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {error && <p className="fw-alert fw-alert--error" role="alert">{error}</p>}
              <button type="submit" className="fw-pay-button" disabled={sending}>
                {sending ? "Please wait…" : (
                  <><i className="fas fa-lock" aria-hidden="true"></i> Continue to secure payment</>
                )}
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
