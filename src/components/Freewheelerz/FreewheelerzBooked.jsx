import React, { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import Seo from "../Seo";
import content from "../../data/siteContent.json";
import logo from "../../static/images/freewheelerz/freewheelerz-logo.webp";
import { useFreewheelerzBody, FwFooter, FwTopBar, BrushStroke } from "./FwLayout";
import { API_URL, PRERENDERING, confirmPayment } from "./bookingApi";
import { clearDraft } from "./bookingDraft";

const fw = content.freewheelerz;
const email = fw.parentsEmail || content.contact.email;

// Stripe sends parents here after paying. The page asks the booking system to
// check the payment with Stripe; it never decides for itself that a payment worked.
function FreewheelerzBooked() {
  useFreewheelerzBody();
  const { search } = useLocation();
  const sessionId = new URLSearchParams(search).get("session_id");
  const [state, setState] = useState({ status: "checking" });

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
            setState({ status: "paid", ref: r.bookingId, email: r.email });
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
              We've emailed your confirmation to {state.email}. It has the dates, times and what to bring. If it
              isn't in your inbox in a few minutes, check your junk folder.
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
    </div>
  );
}

export default FreewheelerzBooked;
