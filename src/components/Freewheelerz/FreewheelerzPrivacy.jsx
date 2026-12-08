import React from "react";
import { Link } from "react-router-dom";
import Seo from "../Seo";
import content from "../../data/siteContent.json";
import logo from "../../static/images/freewheelerz/freewheelerz-logo.webp";
import { useFreewheelerzBody, FwFooter, BrushStroke } from "./FwLayout";
import { richText, inline } from "./richText";

const fw = content.freewheelerz;

function FreewheelerzPrivacy() {
  useFreewheelerzBody();

  return (
    <div className="fw-page fw-page--doc">
      <Seo
        title="Freewheelerz privacy notice | Pro Ride Coaching"
        description="How Pro Ride Coaching collects, uses and protects your and your child's information when you register for or book Freewheelerz, our balance bike club."
      />
      <header className="fw-doc-head">
        <Link to="/freewheelerz" className="fw-doc-head__logo">
          <img src={logo} alt="Freewheelerz" width="900" height="153" />
        </Link>
        <BrushStroke className="fw-title__brush fw-title__brush--small" />
      </header>

      <main className="fw-doc">
        <h1 className="fw-heading">{fw.privacyHeading}</h1>
        <p className="fw-doc__updated">{inline(fw.privacyUpdated)}</p>
        {richText(fw.privacyBody)}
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

export default FreewheelerzPrivacy;
