import React, { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import Seo from "../Seo";
import logo from "../../static/images/freewheelerz/freewheelerz-logo.webp";
import { useFreewheelerzBody, FwFooter, FwTopBar, BrushStroke } from "./FwLayout";
import { richText, inline } from "./richText";
import { hasDraft } from "./bookingDraft";

// Shared layout for the Freewheelerz text pages (privacy notice, booking terms).
function FwDocPage({ seoTitle, seoDescription, heading, updated, body }) {
  useFreewheelerzBody();
  const { search } = useLocation();
  // If the parent has a booking on the go, give them an obvious way back to it.
  // Worked out after the page loads, so it matches the pre-rendered page.
  const [booking, setBooking] = useState(false);
  // The club they were booking, so "Back to your booking" returns to that club's form.
  const [clubId, setClubId] = useState("");
  useEffect(() => {
    const params = new URLSearchParams(search);
    setBooking(params.get("from") === "book" || hasDraft());
    setClubId(params.get("club") || "");
  }, [search]);

  const backToBooking = (
    <Link to={`/freewheelerz/book?back=1${clubId ? `&club=${encodeURIComponent(clubId)}` : ""}`} className="fw-button fw-doc__to-booking">
      <i className="fas fa-arrow-left" aria-hidden="true"></i> Back to your booking
    </Link>
  );

  return (
    <div className={`fw-page fw-page--doc${booking ? " fw-page--with-booking-bar" : ""}`}>
      <Seo title={seoTitle} description={seoDescription} />
      <FwTopBar />
      <header className="fw-doc-head">
        <Link to="/freewheelerz" className="fw-doc-head__logo">
          <img src={logo} alt="Freewheelerz" width="932" height="168" />
        </Link>
        <BrushStroke className="fw-title__brush fw-title__brush--small" />
      </header>

      <main className="fw-doc">
        {booking && <p className="fw-doc__booking-bar">{backToBooking}</p>}
        <h1 className="fw-heading">{heading}</h1>
        {updated && <p className="fw-doc__updated">{inline(updated)}</p>}
        {richText(body)}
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

export default FwDocPage;
