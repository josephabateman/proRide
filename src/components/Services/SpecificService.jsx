import React, { useEffect } from "react";
import ScrollToTop from "react-scroll-to-top";
import { Accordion, Container, Row, Col, Image } from "react-bootstrap";
import { Link } from "react-router-dom";
import Seo from "../Seo";
import fwPhoto from "../../static/images/freewheelerz/balance-bike-outdoor.webp";
import fwLogo from "../../static/images/freewheelerz/freewheelerz-logo.webp";

// Freewheelerz panel: the club photo and logo, a short pitch and a button to the Freewheelerz page.
function FreewheelerzPanel({ heading, text }) {
  return (
    <aside className="fw-promo" aria-label="Freewheelerz">
      <Link to="/freewheelerz" className="fw-promo__photo" tabIndex={-1} aria-hidden="true">
        <img src={fwPhoto} alt="" width="1100" height="1265" loading="lazy" />
      </Link>
      <div className="fw-promo__body">
        <img className="fw-promo__logo" src={fwLogo} alt="Freewheelerz" width="900" height="153" loading="lazy" />
        <h2 className="fw-promo__heading">{heading}</h2>
        <p className="fw-promo__text">{text}</p>
        <Link to="/freewheelerz" className="button fw-promo__button">
          Find out about Freewheelerz
        </Link>
      </div>
    </aside>
  );
}

function SpecificService(props) {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  // "Whole School Days" already says "school", so skip the " for Schools" suffix.
  const seoTitle = /school/i.test(props.title)
    ? `${props.title} | Pro Ride Coaching`
    : `${props.title} for Schools | Pro Ride Coaching`;

  return (
    <div className="service-detail-page">
      <Seo
        title={seoTitle}
        description={`${props.header}. ${props.title} from Pro Ride Coaching — fun, professionally coached cycling sessions for primary schools across the UK.`}
        image={props.tile}
      />
      <ScrollToTop smooth />

      {/* Hero */}
      <div className="service-hero">
        <div
          className="service-hero__photo"
          role="img"
          aria-label={`${props.title} — Pro Ride Coaching`}
          style={{ backgroundImage: `url("${props.tile}")` }}
        ></div>
        <div className="service-hero__overlay">
          <h1 className="service-hero__title">{props.title}</h1>
          {props.header ? (
            <p className="service-hero__sub">{props.header}</p>
          ) : (
            ""
          )}
        </div>
      </div>

      <Container className="service-detail">
        <Row className="g-4 g-lg-5 justify-content-center">
          {/* Body — the main content, shown first */}
          <Col xs={12} lg={7}>
            <div className="service-detail__body text-start">
              {props.dropdown1 && props.dropdown2 ? (
                <Accordion id="acc1" defaultActiveKey="0" flush>
                  <Accordion.Item eventKey="0">
                    <Accordion.Header>{props.dropdown1}</Accordion.Header>
                    <Accordion.Body>{props.text1}</Accordion.Body>
                  </Accordion.Item>

                  <Accordion.Item eventKey="1">
                    <Accordion.Header>{props.dropdown2}</Accordion.Header>
                    <Accordion.Body>{props.text2}</Accordion.Body>
                  </Accordion.Item>
                </Accordion>
              ) : (
                <div className="service-detail__text">{props.text1}</div>
              )}
            </div>

            <div className="text-center text-lg-start">
              {props.extraLink ? (
                <Link to={props.extraLink.to} className="button">
                  {props.extraLink.label}
                </Link>
              ) : null}
              <Link
                to="/contact"
                className={props.extraLink ? "button button--ghost" : "button"}
              >
                Get in touch
              </Link>
            </div>
          </Col>

          {/* Photo + downloads — supporting sidebar */}
          <Col xs={12} lg={5}>
            <div className="service-detail__media mb-3">
              <Image
                src={props.img}
                alt={`${props.title} — Pro Ride Coaching cycling day for schools`}
              />
            </div>

            <div className="service-detail__downloads">
              {props.flyer ? (
                <a
                  href={props.flyer}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="button button--ghost me-2"
                >
                  <i className="fas fa-file-pdf me-2"></i>
                  {props.flyerLabel
                    ? props.flyerLabel
                    : props.dropdown1
                    ? `${props.dropdown1} PDF`
                    : `${props.title} PDF`}
                </a>
              ) : (
                ""
              )}

              {props.flyer2 ? (
                <a
                  href={props.flyer2}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="button button--ghost"
                >
                  <i className="fas fa-file-pdf me-2"></i>
                  {props.dropdown2 ? `${props.dropdown2} PDF` : "Further info PDF"}
                </a>
              ) : (
                ""
              )}
            </div>

            {props.freewheelerzHeading && props.freewheelerzText ? (
              <FreewheelerzPanel heading={props.freewheelerzHeading} text={props.freewheelerzText} />
            ) : null}
          </Col>
        </Row>
      </Container>
    </div>
  );
}

export default SpecificService;
