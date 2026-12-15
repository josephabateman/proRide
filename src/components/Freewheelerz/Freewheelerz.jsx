import React from "react";
import Seo from "../Seo";
import content from "../../data/siteContent.json";
import logo from "../../static/images/freewheelerz/freewheelerz-logo.webp";
// To change the main photo, replace this file (keep the same name) or point this import at a new one.
import photo from "../../static/images/freewheelerz/balance-bike-outdoor.webp";
import { useFreewheelerzBody, FwFooter, FwTopBar, BrushStroke } from "./FwLayout";
import { inline } from "./richText";

const fw = content.freewheelerz;
// Parents' questions go to the Freewheelerz address set in /admin, not the schools inbox.
const email = fw.parentsEmail || content.contact.email;

// One setting in /admin switches the main button:
//   "interest" -> "Register your interest", linking to the Google Form
//                 (or to an email, until the form link is filled in)
//   "book"     -> "Book now", linking to the booking form
function mainButton() {
  if (String(fw.buttonMode).trim().toLowerCase() === "book") {
    return { label: fw.bookButton, href: fw.bookingLink, external: false };
  }
  const href =
    fw.interestFormLink ||
    `mailto:${email}?subject=${encodeURIComponent("Freewheelerz: register my interest")}` +
    `&body=${encodeURIComponent(fw.interestEmailBody || "")}`;
  return { label: fw.interestButton, href, external: Boolean(fw.interestFormLink) };
}

function InfoRow({ icon, tone, label, children }) {
  return (
    <li className="fw-info__row">
      <span className={`fw-info__icon fw-info__icon--${tone}`} aria-hidden="true">
        <i className={`fas fa-${icon}`}></i>
      </span>
      <span>
        <strong>{label}:</strong> {children}
      </span>
    </li>
  );
}

function Club({ club, button }) {
  return (
    <section className="fw-club" aria-label={`${club.name} club`}>
      <ul className="fw-info">
        <InfoRow icon="location-dot" tone="blue" label="Venue">
          {club.venue}
          {club.address && <span className="fw-info__sub">{club.address}</span>}
        </InfoRow>
        <InfoRow icon="calendar-day" tone="green" label="Day">{club.day}</InfoRow>
        <InfoRow icon="calendar-days" tone="red" label="Dates">{club.dates}</InfoRow>
        {club.whoCanCome && (
          <InfoRow icon="children" tone="yellow" label="Who can come">{club.whoCanCome}</InfoRow>
        )}
      </ul>

      <div className="fw-card">
        <h2 className="fw-card__title">Sessions and prices</h2>
        <ul className="fw-sessions">
          {club.sessions.map((s) => (
            <li key={s.name} className="fw-session">
              <div className="fw-session__head">
                <span className="fw-session__name">{s.name}</span>
                <span className="fw-session__time">{s.time}</span>
              </div>
              <div className="fw-session__ages">{s.ages}</div>
              {s.places && <div className="fw-session__places">{s.places}</div>}
            </li>
          ))}
        </ul>
        <p className="fw-card__price">
          <strong>Price:</strong> {club.price}
        </p>
        {club.siblingPrice && <p className="fw-card__line">{club.siblingPrice}</p>}
        <ul className="fw-card__notes">
          {fw.sessionNotes.map((n) => (
            <li key={n}>
              <i className="fas fa-check" aria-hidden="true"></i> {n}
            </li>
          ))}
        </ul>
      </div>

      <div className="fw-cta">
        {String(fw.buttonMode).trim().toLowerCase() !== "book" && fw.interestNote && (
          <p className="fw-cta__note">{fw.interestNote}</p>
        )}
        <a
          className="fw-button"
          href={button.href}
          {...(button.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
        >
          {button.label}
        </a>
        <p className="fw-cta__email">
          or email <a href={`mailto:${email}`}>{email}</a>
        </p>
      </div>
    </section>
  );
}

function Freewheelerz() {
  useFreewheelerzBody();
  const button = mainButton();
  const club = fw.clubs[0] || {};
  const answered = (fw.questions || []).filter((item) => item.q && item.a);

  return (
    <div className="fw-page">
      <Seo
        title={`Freewheelerz | After-school balance bike club for young children${club.venue ? ` at ${club.venue}` : ""}`}
        description={`${fw.intro} ${club.day ? `${club.day}, ${club.dates}.` : ""}`.trim()}
        image={photo}
      />

      <FwTopBar />

      <header className="fw-hero">
        <div className="fw-hero__text">
          <h1 className="fw-title">
            <img src={logo} alt="Freewheelerz" width="900" height="153" />
          </h1>
          <BrushStroke className="fw-title__brush" />
          <p className="fw-tagline">{fw.tagline}</p>
          <p className="fw-strapline">{fw.strapline}</p>
        </div>
        <div className="fw-hero__photo">
          <img
            src={photo}
            alt="A smiling child in a helmet riding a balance bike in a school playground"
            width="1100"
            height="1265"
          />
        </div>
        <p className="fw-intro">{fw.intro}</p>
      </header>

      <main className="fw-main">
        {fw.clubs.map((c) => (
          <Club key={c.name || c.venue} club={c} button={button} />
        ))}

        <section className="fw-section">
          <h2 className="fw-heading">{fw.trustHeading}</h2>
          <ul className="fw-trust">
            {fw.trustPoints.map((t) => (
              <li key={t.text}>
                <span className="fw-trust__icon" aria-hidden="true">
                  <i className={`fas fa-${t.icon}`}></i>
                </span>
                {t.text}
              </li>
            ))}
          </ul>
          {fw.trustLinkText && (
            <p className="fw-trust__more">
              <a href={fw.trustLinkUrl || "/"}>
                {fw.trustLinkText} <i className="fas fa-arrow-right" aria-hidden="true"></i>
              </a>
            </p>
          )}
        </section>

        <section className="fw-section fw-wear">
          <h2 className="fw-heading">{fw.wearHeading}</h2>
          <p>
            <i className="fas fa-shirt" aria-hidden="true"></i> {fw.wearText}
          </p>
        </section>

        {/* Questions only appear once an answer has been added in /admin. */}
        {answered.length > 0 && (
          <section className="fw-section">
            <h2 className="fw-heading">{fw.questionsHeading}</h2>
            <div className="fw-faq">
              {answered.map((item) => (
                <details key={item.q}>
                  <summary>{item.q}</summary>
                  <p>{inline(item.a)}</p>
                </details>
              ))}
            </div>
          </section>
        )}
      </main>

      <FwFooter />
    </div>
  );
}

export default Freewheelerz;
