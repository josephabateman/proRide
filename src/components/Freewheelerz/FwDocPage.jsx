import React from "react";
import { Link } from "react-router-dom";
import Seo from "../Seo";
import logo from "../../static/images/freewheelerz/freewheelerz-logo.webp";
import { useFreewheelerzBody, FwFooter, FwTopBar, BrushStroke } from "./FwLayout";
import { richText, inline } from "./richText";

// Shared layout for the Freewheelerz text pages (privacy notice, booking terms).
function FwDocPage({ seoTitle, seoDescription, heading, updated, body }) {
  useFreewheelerzBody();

  return (
    <div className="fw-page fw-page--doc">
      <Seo title={seoTitle} description={seoDescription} />
      <FwTopBar />
      <header className="fw-doc-head">
        <Link to="/freewheelerz" className="fw-doc-head__logo">
          <img src={logo} alt="Freewheelerz" width="900" height="153" />
        </Link>
        <BrushStroke className="fw-title__brush fw-title__brush--small" />
      </header>

      <main className="fw-doc">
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
