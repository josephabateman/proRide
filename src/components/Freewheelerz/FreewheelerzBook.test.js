import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import FreewheelerzBook from "./FreewheelerzBook";
import { getSessions } from "./bookingApi";

jest.mock("./bookingApi", () => ({
  API_URL: "https://example.test/exec",
  PRERENDERING: false,
  getSessions: jest.fn(),
  createBooking: jest.fn(),
  cancelHold: jest.fn(),
  money: (n) => "£" + n,
}));

const sheet = (s1, s2) => ({
  ok: true, mode: "live",
  yearGroups: ["Not at school yet", "Nursery", "Reception", "Year 1", "Year 2"],
  clubs: [{
    clubId: "c1", clubName: "Cottingley", venue: "Cottingley Village Primary School", address: "BD16 1SY",
    day: "Monday", dates: ["2027-01-11", "2027-01-18", "2027-01-25", "2027-02-01", "2027-02-08"],
    sessions: [
      { sessionId: "S1", name: "Session 1", time: "3.30–4.10pm", ages: "For younger riders: Nursery", yearGroups: s1, placesLeft: 10, open: true, closed: false, pricePerSession: 8, siblingPricePerSession: 7, sessions: 5 },
      { sessionId: "S2", name: "Session 2", time: "4.15–4.55pm", ages: "For older riders", yearGroups: s2, placesLeft: 10, open: true, closed: false, pricePerSession: 8, siblingPricePerSession: 7, sessions: 5 },
    ],
  }],
});

async function openForm(data) {
  getSessions.mockResolvedValue(data);
  window.localStorage.clear();
  render(<MemoryRouter initialEntries={["/freewheelerz/book/"]}><FreewheelerzBook /></MemoryRouter>);
  return screen.findByLabelText("Year group");
}

const optionsOf = (select) => Array.from(select.querySelectorAll("option")).map((o) => o.textContent).filter((t) => t !== "Choose…");

test("offers only Nursery, Reception and Year 1 when the Sheet says so (no Year 2, no pre-schoolers)", async () => {
  const select = await openForm(sheet(["Nursery"], ["Reception", "Year 1"]));
  expect(optionsOf(select)).toEqual(["Nursery", "Reception", "Year 1"]);
});

test("never offers 'Not at school yet', even if the Sheet lists it", async () => {
  const select = await openForm(sheet(["Not at school yet", "Nursery"], ["Reception", "Year 1"]));
  expect(optionsOf(select)).toEqual(["Nursery", "Reception", "Year 1"]);
});

test("still offers Year 2 if the Sheet says the club is for Year 2", async () => {
  const select = await openForm(sheet(["Nursery"], ["Reception", "Year 1", "Year 2"]));
  expect(optionsOf(select)).toEqual(["Nursery", "Reception", "Year 1", "Year 2"]);
});

test("a date of birth that makes a child too old for the club is refused, naming Year 1", async () => {
  await openForm(sheet(["Nursery"], ["Reception", "Year 1"]));
  fireEvent.change(screen.getByLabelText("Date of birth"), { target: { value: "2019-03-05" } }); // 7 at first session
  expect(await screen.findByText(/up to Year 1/)).toBeInTheDocument();
});

test("a date of birth for a Year 1 child is accepted", async () => {
  await openForm(sheet(["Nursery"], ["Reception", "Year 1"]));
  fireEvent.change(screen.getByLabelText("Date of birth"), { target: { value: "2020-11-02" } }); // 6 at first session
  expect(screen.queryByText(/up to Year/)).toBeNull();
});

// ---- several clubs ----------------------------------------------------------------------------

import { pickClub } from "./FreewheelerzBook";
import { cancelHold } from "./bookingApi";

const club = (clubId, venue, closed = false) => ({
  clubId, clubName: venue, venue, address: "1 High Street", day: "Wednesday",
  dates: ["2027-02-24", "2027-03-03"],
  sessions: [
    { sessionId: "S1", name: "Session 1", time: "3.30–4.10pm", ages: "Nursery", yearGroups: ["Nursery"], placesLeft: 10, open: !closed, closed, pricePerSession: 8, siblingPricePerSession: 7, sessions: 2 },
  ],
});
const twoClubs = () => ({
  ok: true, mode: "live", yearGroups: ["Nursery", "Reception", "Year 1"],
  clubs: [club("alpha-1", "Alpha Primary School"), club("bravo-1", "Bravo Primary School")],
});

async function openAt(url, data) {
  getSessions.mockResolvedValue(data);
  cancelHold.mockResolvedValue({ ok: true });
  render(<MemoryRouter initialEntries={[url]}><FreewheelerzBook /></MemoryRouter>);
}

test("pickClub: one club and no club in the link still works (old links keep working)", () => {
  expect(pickClub([club("a", "A")], "").club.clubId).toBe("a");
});

test("pickClub: the link's club wins, ignoring letter case", () => {
  expect(pickClub(twoClubs().clubs, "BRAVO-1")).toMatchObject({ status: "ok", club: { clubId: "bravo-1" } });
});

test("pickClub: several clubs and none named means choose; an unknown name also means choose", () => {
  expect(pickClub(twoClubs().clubs, "").status).toBe("choose");
  expect(pickClub(twoClubs().clubs, "nope").status).toBe("unknown");
});

test("pickClub: if only one of several clubs is open for booking, that one is used", () => {
  const clubs = [club("a", "A", true), club("b", "B")];
  expect(pickClub(clubs, "").club.clubId).toBe("b");
});

test("the form shows the club named in the booking link", async () => {
  await openAt("/freewheelerz/book/?club=bravo-1", twoClubs());
  expect(await screen.findByText("Bravo Primary School")).toBeInTheDocument();
  expect(screen.queryByText("Alpha Primary School")).toBeNull();
});

test("with several clubs and no club in the link, the parent is asked which club", async () => {
  await openAt("/freewheelerz/book/", twoClubs());
  expect(await screen.findByText("Which club would you like to book?")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /Alpha Primary School/ }).getAttribute("href")).toBe("/freewheelerz/book/?club=alpha-1");
  expect(screen.getByRole("link", { name: /Bravo Primary School/ }).getAttribute("href")).toBe("/freewheelerz/book/?club=bravo-1");
  expect(screen.queryByText("Your details")).toBeNull();
});

test("a link to a club that isn't in the Sheet says so and offers the list", async () => {
  await openAt("/freewheelerz/book/?club=nope", twoClubs());
  expect(await screen.findByText(/couldn't find that club/)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /Alpha Primary School/ })).toBeInTheDocument();
});

test("coming back from Stripe's Back link (no club in the address) returns to the club they were booking", async () => {
  window.localStorage.clear();
  window.localStorage.setItem("fw-booking-draft", JSON.stringify({
    savedAt: Date.now(),
    data: { clubId: "bravo-1", parent: { name: "Sam", email: "", mobile: "" }, emergency: { name: "", phone: "" }, children: [], agree: false },
  }));
  await openAt("/freewheelerz/book/?cancelled=FW-123", twoClubs());
  expect(await screen.findByText("Bravo Primary School")).toBeInTheDocument();
});

test("details saved for one club are not put into another club's form", async () => {
  window.localStorage.clear();
  window.localStorage.setItem("fw-booking-draft", JSON.stringify({
    savedAt: Date.now(),
    data: { clubId: "alpha-1", parent: { name: "Sam Parent", email: "", mobile: "" }, emergency: { name: "", phone: "" }, children: [], agree: false },
  }));
  await openAt("/freewheelerz/book/?club=bravo-1", twoClubs());
  await screen.findByText("Bravo Primary School");
  expect(screen.getByLabelText("Your full name").value).toBe("");
});

test("coming back from the terms page returns to the club they were booking, with their details", async () => {
  window.localStorage.clear();
  window.localStorage.setItem("fw-booking-draft", JSON.stringify({
    savedAt: Date.now(),
    data: { clubId: "bravo-1", parent: { name: "Sam Parent", email: "", mobile: "" }, emergency: { name: "", phone: "" }, children: [], agree: false },
  }));
  Element.prototype.scrollIntoView = jest.fn();
  await openAt("/freewheelerz/book?back=1", twoClubs());
  expect(await screen.findByText("Bravo Primary School")).toBeInTheDocument();
  expect(screen.getByLabelText("Your full name").value).toBe("Sam Parent");
});

test("the terms and privacy links carry the club, and the way back carries it too", async () => {
  window.localStorage.clear();
  await openAt("/freewheelerz/book/?club=bravo-1", twoClubs());
  await screen.findByText("Bravo Primary School");
  expect(screen.getByRole("link", { name: "booking terms" }).getAttribute("href")).toBe("/freewheelerz/terms?from=book&club=bravo-1");
  expect(screen.getByRole("link", { name: "privacy notice" }).getAttribute("href")).toBe("/freewheelerz/privacy?from=book&club=bravo-1");
});

test("'Back to your booking' on the terms page goes to that club's form", async () => {
  render(
    <MemoryRouter initialEntries={["/freewheelerz/terms?from=book&club=bravo-1"]}>
      <FwDocPage seoTitle="t" seoDescription="d" heading="Terms" body="Some terms." />
    </MemoryRouter>
  );
  expect((await screen.findByRole("link", { name: /Back to your booking/ })).getAttribute("href")).toBe("/freewheelerz/book?back=1&club=bravo-1");
});

test("a school that isn't open yet shows no form, and lists the schools that are open", async () => {
  window.localStorage.clear();
  const data = { ...twoClubs(), clubs: [club("alpha-1", "Alpha Primary School"), club("bravo-1", "Bravo Primary School", true)] };
  await openAt("/freewheelerz/book/?club=bravo-1", data);
  expect(await screen.findByText(/Booking isn't open for Bravo Primary School/)).toBeInTheDocument();
  expect(screen.queryByText("Your details")).toBeNull();
  expect(screen.getByRole("link", { name: /Alpha Primary School/ })).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: /Bravo Primary School/ })).toBeNull();
});

test("adding a second school that is still closed changes nothing for parents using the old link", async () => {
  window.localStorage.clear();
  const data = { ...twoClubs(), clubs: [club("alpha-1", "Alpha Primary School"), club("bravo-1", "Bravo Primary School", true)] };
  await openAt("/freewheelerz/book/", data);
  expect(await screen.findByText("Alpha Primary School")).toBeInTheDocument();
  expect(screen.getByText("Your details")).toBeInTheDocument();
  expect(screen.queryByText("Bravo Primary School")).toBeNull();
});

test("a full school still shows its form with the waiting list, not 'isn't open'", async () => {
  window.localStorage.clear();
  const full = club("bravo-1", "Bravo Primary School");
  full.sessions[0] = { ...full.sessions[0], placesLeft: 0, open: false, closed: false };
  await openAt("/freewheelerz/book/?club=bravo-1", { ...twoClubs(), clubs: [club("alpha-1", "Alpha Primary School"), full] });
  expect(await screen.findByText(/to join the waiting list/)).toBeInTheDocument();
});

test("a booking is sent for the school in the link, not the first one in the Sheet", async () => {
  window.localStorage.clear();
  createBooking.mockResolvedValue({ ok: false, error: "stop here" });
  await openAt("/freewheelerz/book/?club=bravo-1", twoClubs());
  await screen.findByText("Bravo Primary School");
  const type = (label, value, i = 0) => fireEvent.change(screen.getAllByLabelText(label)[i], { target: { value } });
  type("Your full name", "Sam Parent");
  type("Email", "sam@example.com");
  type("Mobile number", "07700 900123");
  type("Name", "Alex Other");
  type("Phone number", "07700 900456");
  type("First name", "Robin");
  type("Surname", "Parent");
  type("Date of birth", "2023-03-05");
  type("Name of school or nursery", "Bravo Primary School");
  fireEvent.click(screen.getByLabelText(/I agree to the/));
  fireEvent.click(screen.getByRole("button", { name: /Continue to secure payment/ }));
  expect(await screen.findByText("stop here")).toBeInTheDocument();
  expect(createBooking).toHaveBeenCalledTimes(1);
  expect(createBooking.mock.calls[0][0]).toMatchObject({ clubId: "bravo-1", children: [{ firstName: "Robin", sessionId: "S1", yearGroup: "Nursery" }] });
});

import FwDocPage from "./FwDocPage";
import { createBooking } from "./bookingApi";
import { bookingHref } from "./Freewheelerz";

test("a club's Book now button carries that club's booking id; a club without one links to the plain form", () => {
  expect(bookingHref({ bookingClubId: "cottingley-2027-1" })).toBe("/freewheelerz/book?club=cottingley-2027-1");
  expect(bookingHref({})).toBe("/freewheelerz/book");
});
