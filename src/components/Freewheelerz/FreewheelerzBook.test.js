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
