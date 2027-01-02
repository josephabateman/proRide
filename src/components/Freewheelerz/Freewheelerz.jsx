import React from "react";
import { Link, Redirect, useParams } from "react-router-dom";
import Seo from "../Seo";
import content from "../../data/siteContent.json";
import logo from "../../static/images/freewheelerz/freewheelerz-logo.webp";
// To change the main photo, replace this file (keep the same name) or point this import at a new one.
import photo from "../../static/images/freewheelerz/hall-group.webp";
import { useFreewheelerzBody, FwFooter, FwTopBar, BrushStroke } from "./FwLayout";
import { richText } from "./richText";

const fw = content.freewheelerz;
const INTEREST_PATH = "/freewheelerz/interest";
// Parents' questions go to the Freewheelerz address set in /admin, not the schools inbox.
const email = fw.parentsEmail || content.contact.email;

// One setting in /admin switches the main button:
//   "interest" -> "Register your interest", linking to the interest form on this site
//                 (or to another form, if its link is filled in in /admin)
//   "book"     -> "Book now", linking to the booking form
function bookingOpen() {
  return String(fw.buttonMode).trim().toLowerCase() === "book";
}

// A club with a "bookingClubId" (its Club ID in the bookings Sheet) sends parents to the form for that club.
export function bookingHref(club) {
  const id = club && String(club.bookingClubId || "").trim();
  if (!id) return fw.bookingLink;
  return `${fw.bookingLink}${String(fw.bookingLink).includes("?") ? "&" : "?"}club=${encodeURIComponent(id)}`;
}

function mainButton(club) {
  if (bookingOpen()) {
    return { label: fw.bookButton, href: bookingHref(club), external: false };
  }
  return {
    label: fw.interestButton,
    href: fw.interestFormLink || INTEREST_PATH,
    external: Boolean(fw.interestFormLink),
  };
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
        {!bookingOpen() && fw.interestNote && (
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

// Club status in /admin: "soon" shows a "Coming soon" card with no page or booking.
const isSoon = (c) => String(c.status || "").trim().toLowerCase() === "soon";
// Other clubs only show once they have a web address name (slug), which gives them their page.
const clubs = (fw.clubs || []).filter((c) => c.slug || isSoon(c));
// Club type in /admin: "community" (open to all families) or anything else = an after-school club.
const isCommunity = (c) => String(c.type || "").trim().toLowerCase() === "community";
const schoolClubs = clubs.filter((c) => !isCommunity(c));
const communityClubs = clubs.filter(isCommunity);

function communityInterestLink() {
  if (fw.communityFormLink) return { href: fw.communityFormLink, external: true };
  return { href: INTEREST_PATH, external: false };
}

function Hero({ tagline }) {
  return (
    <header className="fw-hero">
      <div className="fw-hero__text">
        <h1 className="fw-title">
          <img src={logo} alt="Freewheelerz" width="932" height="168" />
        </h1>
        <BrushStroke className="fw-title__brush" />
        <p className="fw-tagline">{tagline}</p>
        <p className="fw-strapline">{fw.strapline}</p>
      </div>
      <div className="fw-hero__photo">
        <img
          src={photo}
          alt="Five young children in helmets on Strider balance bikes in a hall, with an adult helping them"
          width="1100"
          height="600"
        />
      </div>
      <p className="fw-intro">{fw.intro}</p>
    </header>
  );
}

function TrustSection() {
  return (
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
  );
}

function WearSection() {
  return (
    <section className="fw-section fw-wear">
      <h2 className="fw-heading">{fw.wearHeading}</h2>
      <p>
        <i className="fas fa-shirt" aria-hidden="true"></i> {fw.wearText}
      </p>
    </section>
  );
}

// Questions only appear once an answer has been added in /admin.
function QuestionsSection() {
  const answered = (fw.questions || []).filter((item) => item.q && item.a);
  if (answered.length === 0) return null;
  return (
    <section className="fw-section">
      <h2 className="fw-heading">{fw.questionsHeading}</h2>
      <div className="fw-faq">
        {answered.map((item) => (
          <details key={item.q}>
            <summary>{item.q}</summary>
            {richText(item.a)}
          </details>
        ))}
      </div>
    </section>
  );
}

function ClubCard({ club }) {
  const soon = isSoon(club);
  const open = bookingOpen() && !soon;
  return (
    <li className="fw-clubcard">
      <div className="fw-clubcard__head">
        <h3 className="fw-clubcard__name">{club.venue || club.name}</h3>
        <span className={`fw-clubcard__badge${open ? " fw-clubcard__badge--open" : ""}`}>
          {soon ? "Coming soon" : open ? "Booking open" : "Booking opens soon"}
        </span>
      </div>
      <ul className="fw-clubcard__facts">
        {club.area && (
          <li>
            <i className="fas fa-location-dot" aria-hidden="true"></i> <strong>{club.area}</strong>
          </li>
        )}
        {club.day && (
          <li>
            <i className="fas fa-calendar-day" aria-hidden="true"></i> {club.day}
          </li>
        )}
        {club.dates && (
          <li>
            <i className="fas fa-calendar-days" aria-hidden="true"></i> {club.dates}
          </li>
        )}
        {club.whoCanCome && (
          <li>
            <i className="fas fa-children" aria-hidden="true"></i> {club.whoCanCome}
          </li>
        )}
      </ul>
      {soon ? (
        <Link
          to={`${INTEREST_PATH}?club=${encodeURIComponent(club.name)}`}
          className="fw-button fw-clubcard__button fw-clubcard__button--soon"
        >
          {fw.comingSoonButton || "Tell me when booking opens"}
        </Link>
      ) : (
        <Link to={`/freewheelerz/${club.slug}`} className="fw-button fw-clubcard__button">
          {fw.clubButton || "Find out more"} <i className="fas fa-arrow-right" aria-hidden="true"></i>
        </Link>
      )}
    </li>
  );
}

// proridecoaching.co.uk/freewheelerz: what Freewheelerz is, and where it runs.
function Freewheelerz() {
  useFreewheelerzBody();

  return (
    <div className="fw-page">
      <Seo
        title="Freewheelerz | After-school balance bike clubs for young children"
        description={fw.intro}
        image={photo}
      />

      <FwTopBar />
      <Hero tagline={fw.tagline} />

      <main className="fw-main">
        <section className="fw-section fw-section--first" aria-labelledby="fw-clubs-heading">
          <h2 className="fw-heading" id="fw-clubs-heading">{fw.clubsHeading}</h2>

          {/* Once there's a community club, the list splits into two groups. */}
          {communityClubs.length > 0 && schoolClubs.length > 0 && (
            <h3 className="fw-subheading">{fw.schoolClubsHeading}</h3>
          )}
          {schoolClubs.length > 0 && (
            <>
              <ul className="fw-clubcards">
                {schoolClubs.map((c) => (
                  <ClubCard key={c.slug || c.name} club={c} />
                ))}
              </ul>
              {fw.clubsNote && <p className="fw-clubs__note">{fw.clubsNote}</p>}
            </>
          )}

          {communityClubs.length > 0 ? (
            <>
              <h3 className="fw-subheading">{fw.communityHeading}</h3>
              <ul className="fw-clubcards">
                {communityClubs.map((c) => (
                  <ClubCard key={c.slug || c.name} club={c} />
                ))}
              </ul>
              {fw.communityNote && <p className="fw-clubs__note">{fw.communityNote}</p>}
            </>
          ) : (
            fw.communityLine && (
              <p className="fw-community">
                <i className="fas fa-people-group" aria-hidden="true"></i>
                <span>
                  {fw.communityLine}{" "}
                  <a
                    href={communityInterestLink().href}
                    {...(communityInterestLink().external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                  >
                    {fw.communityLinkText || "Register your interest"}
                  </a>
                </span>
              </p>
            )
          )}
        </section>

        {(fw.howPoints || []).length > 0 && (
          <section className="fw-section">
            <h2 className="fw-heading">{fw.howHeading}</h2>
            <ul className="fw-how">
              {fw.howPoints.map((h) => (
                <li key={h.text}>
                  <span className="fw-how__icon" aria-hidden="true">
                    <i className={`fas fa-${h.icon}`}></i>
                  </span>
                  {h.text}
                </li>
              ))}
            </ul>
          </section>
        )}

        <TrustSection />
        <WearSection />
        <QuestionsSection />

        {fw.schoolsHeading && (
          <section className="fw-section fw-schools">
            <h2 className="fw-heading">{fw.schoolsHeading}</h2>
            <p>{fw.schoolsText}</p>
            <a className="fw-button fw-button--light" href="/contact">
              {fw.schoolsButton || "Get in touch"}
            </a>
          </section>
        )}
      </main>

      <FwFooter />
    </div>
  );
}

// proridecoaching.co.uk/freewheelerz/<club>: one club's dates, times, prices and booking.
export function FreewheelerzClub() {
  const { club: slug } = useParams();
  const club = clubs.find((c) => !isSoon(c) && String(c.slug).toLowerCase() === String(slug).toLowerCase());
  useFreewheelerzBody();
  // An unknown or old club address goes to the main Freewheelerz page.
  if (!club) return <Redirect to="/freewheelerz" />;
  const button = mainButton(club);

  return (
    <div className="fw-page">
      <Seo
        title={`Freewheelerz at ${club.venue || club.name} | ${isCommunity(club) ? "Balance bike club" : "After-school balance bike club"}`}
        description={`${fw.intro} ${club.day ? `${club.day}, ${club.dates}.` : ""}`.trim()}
        image={photo}
      />

      <FwTopBar />
      <Hero
        tagline={`Weekly ${isCommunity(club) ? "" : "after-school "}balance bike club at ${club.venue || club.name}`}
      />

      <main className="fw-main">
        <Club club={club} button={button} />
        <TrustSection />
        <WearSection />
        <QuestionsSection />
        <p className="fw-allclubs">
          <Link to="/freewheelerz">
            <i className="fas fa-arrow-left" aria-hidden="true"></i> About Freewheelerz and all our clubs
          </Link>
        </p>
      </main>

      <FwFooter />
    </div>
  );
}

export default Freewheelerz;
