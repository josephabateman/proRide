import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import Seo from "../Seo";
import content from "../../data/siteContent.json";
import logo from "../../static/images/freewheelerz/freewheelerz-logo.webp";
import { useFreewheelerzBody, FwFooter, FwTopBar, BrushStroke } from "./FwLayout";
import { API_URL, PRERENDERING, confirmPayment } from "./bookingApi";
import { clearDraft } from "./bookingDraft";

const fw = content.freewheelerz;
const email = fw.parentsEmail || content.contact.email;


// "Mon 11 Jan 2027" + "Mon 8 Feb 2027" on Mondays -> "11 Jan to 8 Feb 2027", so the pop-up
// doesn't say "Mondays, Mon 11 Jan…". The weekday is only dropped when the day is already shown,
// and the first year is only dropped when both dates are in the same year.
export function dateRange(first, last, day) {
  const tidy = (s) => (day ? String(s || "").replace(/^[A-Za-z]{3,9},?\s+/, "") : String(s || ""));
  let a = tidy(first);
  const b = last && last !== first ? tidy(last) : "";
  if (!b) return a;
  const yearA = a.match(/\s(\d{4})$/);
  const yearB = b.match(/\s(\d{4})$/);
  if (yearA && yearB && yearA[1] === yearB[1]) a = a.slice(0, -5);
  return `${a} to ${b}`;
}

// The pop-up parents see the moment their payment is confirmed. It says each child is booked,
// which session, and that the confirmation email has gone. The details are read from the booking
// system after it has checked the payment with Stripe, never from the address bar.
function BookedPopup({ booking, onClose }) {
  const closeRef = useRef(null);
  const kids = Array.isArray(booking.children) ? booking.children.filter((k) => k && k.name) : [];
  const emailSent = booking.emailSent !== false;

  useEffect(() => {
    const before = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (closeRef.current) closeRef.current.focus();
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
      // Keep keyboard focus inside the pop-up: its only control is the button.
      if (e.key === "Tab") {
        e.preventDefault();
        if (closeRef.current) closeRef.current.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      if (before && before.focus) before.focus();
    };
  }, [onClose]);

  return (
    <div className="fw-modal" role="presentation" onClick={onClose}>
      <div
        className="fw-modal__box"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="fw-modal-title"
        aria-describedby="fw-modal-text"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="fw-modal__tick" aria-hidden="true">
          <i className="fas fa-check"></i>
        </div>
        <h2 className="fw-modal__title" id="fw-modal-title">
          {kids.length > 1 ? "Your children are booked!" : kids.length === 1 ? `${kids[0].name} is booked!` : "You're booked!"}
        </h2>
        <div id="fw-modal-text">
          {kids.length > 0 ? (
            <ul className="fw-modal__kids">
              {kids.map((k, i) => (
                <li key={i}>
                  <strong>{k.name}</strong> is booked onto {k.session}
                  {k.time ? `, ${k.time}` : ""}.
                </li>
              ))}
            </ul>
          ) : (
            <p>Your child is booked onto their Freewheelerz session.</p>
          )}
          {booking.venue && booking.firstDate && (
            <p className="fw-modal__when">
              {booking.venue}, {booking.day ? `${booking.day}s, ` : ""}
              {dateRange(booking.firstDate, booking.lastDate, booking.day)}
              {booking.sessionCount ? ` (${booking.sessionCount} sessions)` : ""}.
            </p>
          )}
          <p className="fw-modal__email">
            {emailSent ? (
              <>A confirmation has been sent to your email inbox ({booking.email}). If you can't see it in a few minutes, please check your junk folder.</>
            ) : (
              <>We're sending your confirmation to your email inbox ({booking.email}). It should arrive within a few minutes, so please check your junk folder if you can't see it.</>
            )}
          </p>
          <p className="fw-modal__ref">Booking reference: <strong>{booking.ref}</strong></p>
        </div>
        <button type="button" className="fw-button fw-modal__button" onClick={onClose} ref={closeRef}>
          OK, thanks
        </button>
      </div>
    </div>
  );
}

// Stripe sends parents here after paying. The page asks the booking system to
// check the payment with Stripe; it never decides for itself that a payment worked.
function FreewheelerzBooked() {
  useFreewheelerzBody();
  const { search } = useLocation();
  const sessionId = new URLSearchParams(search).get("session_id");
  const [state, setState] = useState({ status: "checking" });
  const [showPopup, setShowPopup] = useState(false);
  const closePopup = useCallback(() => setShowPopup(false), []);

  useEffect(() => {
    if (PRERENDERING) return undefined;
    if (!API_URL || !sessionId) {
      setState({ status: "unknown" });
      return undefined;
    }
    let tries = 0;
    let timer;
    const check = () => {
      confirmPayment(sessionId)
        .then((r) => {
          if (r.ok && r.status === "PAID") {
            clearDraft(); // booked: the saved form isn't needed any more
            setState({
              status: "paid", ref: r.bookingId, email: r.email, emailSent: r.emailSent, children: r.children,
              venue: r.venue, day: r.day, firstDate: r.firstDate, lastDate: r.lastDate, sessionCount: r.sessionCount,
            });
            setShowPopup(true);
          }
          else if (r.ok && r.status === "HELD" && tries++ < 5) timer = setTimeout(check, 3000);
          else setState({ status: "unknown" });
        })
        .catch(() => (tries++ < 5 ? (timer = setTimeout(check, 3000)) : setState({ status: "unknown" })));
    };
    check();
    return () => clearTimeout(timer);
  }, [sessionId]);

  return (
    <div className="fw-page fw-page--doc">
      <Seo title="Freewheelerz booking | Pro Ride Coaching" description="Your Freewheelerz booking." noindex />
      <FwTopBar />
      <header className="fw-doc-head">
        <Link to="/freewheelerz" className="fw-doc-head__logo">
          <img src={logo} alt="Freewheelerz" width="900" height="153" />
        </Link>
        <BrushStroke className="fw-title__brush fw-title__brush--small" />
      </header>
      <main className="fw-doc fw-form">
        {state.status === "checking" && (
          <>
            <h1 className="fw-heading">Just checking your payment…</h1>
            <p>This only takes a few seconds. Please don't close the page.</p>
          </>
        )}
        {state.status === "paid" && (
          <>
            <h1 className="fw-heading">You're booked!</h1>
            <p className="fw-alert fw-alert--ok">
              Thank you. Your booking reference is <strong>{state.ref}</strong>.
            </p>
            <p>
              {state.emailSent === false ? "We're sending" : "We've emailed"} your confirmation to {state.email}. It has
              the dates, times and what to bring. If it isn't in your inbox in a few minutes, check your junk folder.
            </p>
            <p>
              Questions? Email <a href={`mailto:${email}`}>{email}</a>.
            </p>
          </>
        )}
        {state.status === "unknown" && (
          <>
            <h1 className="fw-heading">Thanks for booking</h1>
            <p>
              We're still confirming your payment with our payment provider. You'll get a confirmation email within
              a few minutes once it's done.
            </p>
            <p>
              If nothing arrives within an hour, please email <a href={`mailto:${email}`}>{email}</a> and we'll
              check for you. Please don't book again, so you aren't charged twice.
            </p>
          </>
        )}
        <p className="fw-doc__back">
          <Link to="/freewheelerz">
            <i className="fas fa-arrow-left" aria-hidden="true"></i> Back to Freewheelerz
          </Link>
        </p>
      </main>
      <FwFooter />
      {state.status === "paid" && showPopup && <BookedPopup booking={state} onClose={closePopup} />}
    </div>
  );
}

export default FreewheelerzBooked;
