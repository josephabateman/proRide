import React, { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import emailjs from "@emailjs/browser";
import Seo from "../Seo";
import content from "../../data/siteContent.json";
import logo from "../../static/images/freewheelerz/freewheelerz-logo.webp";
import { useFreewheelerzBody, FwFooter, FwTopBar, BrushStroke } from "./FwLayout";

// "Register your interest" form for parents. Uses the same EmailJS service and
// template as the Pro Ride contact form, so it lands in the same inbox. That
// template has fixed boxes, so the parent's answers are laid out in the message.
const SERVICE_ID = "proridecoaching";
const TEMPLATE_ID = "proridetemplate";
const PUBLIC_KEY = "user_rhsl2oZqwgrD38edYovoz";

const fw = content.freewheelerz;
const email = fw.parentsEmail || content.contact.email;

function field(form, name) {
  const el = form.elements[name];
  return el ? String(el.value || "").trim() : "";
}

export function buildParams(form) {
  const v = (n) => field(form, n) || "-";
  return {
    name: field(form, "name"),
    email: field(form, "email"),
    school: "Freewheelerz interest",
    postcode: field(form, "area"),
    date: "",
    total_number_of_children_taking_part: "",
    num_in_each_class: "",
    message: [
      "FREEWHEELERZ: PARENT REGISTERING INTEREST (sent from the Freewheelerz page)",
      "",
      `Parent's name: ${v("name")}`,
      `Email: ${v("email")}`,
      `Mobile: ${v("mobile")}`,
      `Town or postcode: ${v("area")}`,
      `Child's age (or ages): ${v("ages")}`,
      `School or nursery: ${v("school")}`,
      `How they heard about Freewheelerz: ${v("heard")}`,
      "",
      "Message:",
      v("message"),
      "",
      "They ticked the box agreeing to be contacted about Freewheelerz clubs.",
    ].join("\n"),
  };
}

function FreewheelerzInterest() {
  useFreewheelerzBody();
  // "idle" | "sending" | "sent" | "error"
  const [status, setStatus] = useState("idle");

  // From a "Coming soon" club's button (?club=...): fill in that school's name.
  // Only names from our own list are used. Done after the page loads, so it
  // matches the pre-rendered page.
  const { search } = useLocation();
  const schoolBox = useRef(null);
  useEffect(() => {
    const name = new URLSearchParams(search).get("club");
    const club = name && (fw.clubs || []).find((c) => c.name === name);
    if (club && schoolBox.current && !schoolBox.current.value) schoolBox.current.value = club.venue || club.name;
  }, [search]);

  function done() {
    setStatus("sent");
    window.scrollTo(0, 0);
  }

  function submit(e) {
    e.preventDefault();
    const form = e.target;

    // Spam trap filled in: pretend it worked but don't send anything.
    if (field(form, "company_website")) {
      done();
      return;
    }

    setStatus("sending");
    // Only thank the parent once the message has really gone. If it fails, the
    // form and everything they typed stays put.
    emailjs.send(SERVICE_ID, TEMPLATE_ID, buildParams(form), { publicKey: PUBLIC_KEY }).then(done, (error) => {
      console.error("Interest form failed to send", error);
      setStatus("error");
    });
  }

  return (
    <div className="fw-page fw-page--doc">
      <Seo
        title="Register your interest | Freewheelerz balance bike clubs"
        description="Tell us where you are and we'll let you know when a Freewheelerz balance bike club starts near you."
      />
      <FwTopBar />
      <header className="fw-doc-head">
        <Link to="/freewheelerz" className="fw-doc-head__logo">
          <img src={logo} alt="Freewheelerz" width="932" height="168" />
        </Link>
        <BrushStroke className="fw-title__brush fw-title__brush--small" />
      </header>

      <main className="fw-doc fw-form">
        {status === "sent" ? (
          <div className="fw-thanks" role="status">
            <div className="fw-modal__tick">
              <i className="fas fa-check" aria-hidden="true"></i>
            </div>
            <h1 className="fw-heading">{fw.interestThanksHeading}</h1>
            <p>{fw.interestThanksText}</p>
          </div>
        ) : (
          <>
            <h1 className="fw-heading">{fw.interestHeading}</h1>
            <p>{fw.interestIntro}</p>

            <form onSubmit={submit}>
              <fieldset className="fw-form__box">
                <legend className="fw-form__legend">Your details</legend>
                <div className="fw-field">
                  <label className="fw-field__label" htmlFor="i-name">Your full name</label>
                  <input id="i-name" name="name" required maxLength={100} autoComplete="name" />
                </div>
                <div className="fw-form__row">
                  <div className="fw-field">
                    <label className="fw-field__label" htmlFor="i-email">Email</label>
                    <input id="i-email" name="email" type="email" required maxLength={200} autoComplete="email" />
                  </div>
                  <div className="fw-field">
                    <label className="fw-field__label" htmlFor="i-mobile">Mobile number (optional)</label>
                    <input id="i-mobile" name="mobile" type="tel" maxLength={30} autoComplete="tel" />
                  </div>
                </div>
                <div className="fw-field">
                  <label className="fw-field__label" htmlFor="i-area">Your town or postcode</label>
                  <input id="i-area" name="area" required maxLength={80} />
                </div>
              </fieldset>

              <fieldset className="fw-form__box">
                <legend className="fw-form__legend">Your child</legend>
                <div className="fw-form__row">
                  <div className="fw-field">
                    <label className="fw-field__label" htmlFor="i-ages">Child's age (or ages)</label>
                    <input id="i-ages" name="ages" required maxLength={60} placeholder="e.g. 3 and 5" />
                  </div>
                  <div className="fw-field">
                    <label className="fw-field__label" htmlFor="i-school">School or nursery (optional)</label>
                    <input id="i-school" name="school" maxLength={120} ref={schoolBox} />
                  </div>
                </div>
                <div className="fw-field">
                  <label className="fw-field__label" htmlFor="i-heard">How did you hear about Freewheelerz? (optional)</label>
                  <select id="i-heard" name="heard" defaultValue="">
                    <option value="">Choose…</option>
                    <option>My child's school or nursery</option>
                    <option>A Pro Ride day at school</option>
                    <option>A flyer</option>
                    <option>A friend or family member</option>
                    <option>Facebook or other social media</option>
                    <option>Searching online</option>
                    <option>Something else</option>
                  </select>
                </div>
                <div className="fw-field">
                  <label className="fw-field__label" htmlFor="i-message">Any questions? (optional)</label>
                  <textarea id="i-message" name="message" rows={3} maxLength={1000}></textarea>
                </div>
              </fieldset>

              <label className="fw-check">
                <input type="checkbox" name="consent" required />
                <span>
                  I'm happy for Pro Ride Coaching to contact me about Freewheelerz clubs. Our{" "}
                  <a href="/freewheelerz/privacy" target="_blank" rel="noopener noreferrer">privacy notice</a> explains how we look after your details.
                </span>
              </label>

              {/* Spam trap: hidden from people and screen readers, so only bots fill it in. */}
              <div className="contact-form__hp" aria-hidden="true">
                <label htmlFor="i-company-website">Leave this field empty</label>
                <input id="i-company-website" name="company_website" type="text" tabIndex={-1} autoComplete="off" />
              </div>

              {status === "error" && (
                <p className="fw-alert fw-alert--error" role="alert">
                  <strong>Sorry, your details didn't send.</strong> Please try again, or email us at{" "}
                  <a href={`mailto:${email}`}>{email}</a>.
                </p>
              )}

              <button type="submit" className="fw-pay-button" disabled={status === "sending"}>
                {status === "sending" ? "Sending…" : fw.interestSendButton}
              </button>
            </form>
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

export default FreewheelerzInterest;
