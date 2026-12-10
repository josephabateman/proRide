import React, { useEffect } from "react";
import { Link } from "react-router-dom";
import proRideLogo from "../../static/images/logo.png";
import content from "../../data/siteContent.json";
import "./freewheelerz.css";

const fw = content.freewheelerz;

// The Freewheelerz pages have their own flyer-style look, so they replace the
// usual Pro Ride navigation bar and footer (see App.js).
export function useFreewheelerzBody() {
  useEffect(() => {
    document.body.classList.add("fw-body");
    window.scrollTo(0, 0);
    return () => document.body.classList.remove("fw-body");
  }, []);
}

// Wavy hills and a tree, like the grass along the bottom of the flyer.
export function Grass() {
  return (
    <div className="fw-grass" aria-hidden="true">
      <svg viewBox="0 0 1200 120" preserveAspectRatio="none" className="fw-grass__hills">
        <path d="M0 70 C 150 20, 300 20, 450 55 S 750 95, 900 50 S 1100 20, 1200 45 L1200 120 L0 120 Z" fill="#7cc576" />
        <path d="M0 95 C 200 55, 380 60, 560 85 S 900 110, 1050 80 S 1160 70, 1200 78 L1200 120 L0 120 Z" fill="#2C9D3D" />
      </svg>
      <svg viewBox="0 0 80 110" className="fw-grass__tree">
        <rect x="35" y="60" width="10" height="50" rx="3" fill="#8a5a2b" />
        <circle cx="40" cy="38" r="30" fill="#3fae4f" />
        <circle cx="24" cy="50" r="18" fill="#2C9D3D" />
        <circle cx="57" cy="48" r="19" fill="#2C9D3D" />
      </svg>
    </div>
  );
}

// Slim Pro Ride bar across the top, so parents can see straight away who runs
// the club and get to the main website.
export function FwTopBar() {
  return (
    <div className="fw-topbar">
      <a href="/" className="fw-topbar__brand">
        <img src={proRideLogo} alt="Pro Ride Coaching" width="120" height="30" />
        <span className="fw-topbar__by">{fw.topBarText}</span>
      </a>
      <a href="/" className="fw-topbar__link">
        {fw.topBarLink} <i className="fas fa-arrow-right" aria-hidden="true"></i>
      </a>
    </div>
  );
}

export function FwFooter() {
  return (
    <>
      <Grass />
      <footer className="fw-footer">
        <a href="/" className="fw-footer__logo">
          <img src={proRideLogo} alt="Pro Ride Coaching" width="170" height="42" />
        </a>
        <p className="fw-footer__line">{fw.footerLine}</p>
        <p className="fw-footer__links">
          <Link to="/freewheelerz">Freewheelerz</Link>
          <span aria-hidden="true"> · </span>
          <Link to="/freewheelerz/privacy">Privacy notice</Link>
          <span aria-hidden="true"> · </span>
          {String(fw.termsLive).trim().toLowerCase() === "yes" && (
            <>
              <Link to="/freewheelerz/terms">Booking terms</Link>
              <span aria-hidden="true"> · </span>
            </>
          )}
          <a href={`mailto:${fw.parentsEmail || content.contact.email}`}>{fw.parentsEmail || content.contact.email}</a>
          <span aria-hidden="true"> · </span>
          <a href="/">proridecoaching.co.uk</a>
        </p>
        <p className="fw-footer__small">{content.footer.bottomLine}</p>
      </footer>
    </>
  );
}

// Green brush-stroke underline under the title.
export function BrushStroke({ className }) {
  return (
    <svg className={className} viewBox="0 0 400 26" preserveAspectRatio="none" aria-hidden="true">
      <path d="M6 17 C 90 7, 220 4, 394 11" stroke="#2C9D3D" strokeWidth="11" strokeLinecap="round" fill="none" />
      <path d="M30 21 C 140 13, 260 12, 370 16" stroke="#2C9D3D" strokeWidth="5" strokeLinecap="round" fill="none" opacity="0.7" />
    </svg>
  );
}
