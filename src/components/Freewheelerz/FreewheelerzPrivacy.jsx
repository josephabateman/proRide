import React from "react";
import content from "../../data/siteContent.json";
import FwDocPage from "./FwDocPage";

const fw = content.freewheelerz;

function FreewheelerzPrivacy() {
  return (
    <FwDocPage
      seoTitle="Freewheelerz privacy notice | Pro Ride Coaching"
      seoDescription="How Pro Ride Coaching collects, uses and protects your and your child's information when you register for or book Freewheelerz, our balance bike club."
      heading={fw.privacyHeading}
      updated={fw.privacyUpdated}
      body={fw.privacyBody}
    />
  );
}

export default FreewheelerzPrivacy;
