import React from "react";
import content from "../../data/siteContent.json";
import FwDocPage from "./FwDocPage";

const fw = content.freewheelerz;
// {email} in the terms text shows the parents' email address set in /admin.
const email = fw.parentsEmail || content.contact.email;

function FreewheelerzTerms() {
  return (
    <FwDocPage
      seoTitle="Freewheelerz booking terms | Pro Ride Coaching"
      seoDescription="The booking terms for Freewheelerz, Pro Ride Coaching's balance bike classes for toddlers and young children: payment, missed and cancelled sessions, refunds and safety."
      heading={fw.termsHeading}
      updated={fw.termsUpdated}
      body={fw.termsBody.replace(/\{email\}/g, email)}
    />
  );
}

export default FreewheelerzTerms;
