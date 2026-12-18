import React from "react";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import FreewheelerzBooked from "./FreewheelerzBooked";
import { confirmPayment } from "./bookingApi";

jest.mock("./bookingApi", () => ({
  API_URL: "https://example.test/exec",
  PRERENDERING: false,
  confirmPayment: jest.fn(),
}));

const paid = {
  ok: true, status: "PAID", bookingId: "FW-TEST1234", email: "ph…@example.com", emailSent: true,
  children: [{ name: "Ella", session: "Session 1", time: "3.30–4.10pm" }],
  venue: "Cottingley Village Primary School", day: "Monday",
  firstDate: "Mon 11 Jan 2027", lastDate: "Mon 8 Feb 2027", sessionCount: 5,
};

function renderBooked() {
  return render(
    <MemoryRouter initialEntries={["/freewheelerz/booked/?session_id=cs_test_abc123"]}>
      <FreewheelerzBooked />
    </MemoryRouter>
  );
}

beforeEach(() => {
  confirmPayment.mockReset();
  window.localStorage.clear();
});

test("shows the booked pop-up with the child, session and email message once payment is confirmed", async () => {
  confirmPayment.mockResolvedValue(paid);
  renderBooked();
  const dialog = await screen.findByRole("alertdialog");
  expect(dialog).toHaveTextContent("Ella is booked!");
  expect(dialog).toHaveTextContent("Ella is booked onto Session 1, 3.30–4.10pm.");
  expect(dialog).toHaveTextContent("Cottingley Village Primary School, Mondays, 11 Jan to 8 Feb 2027 (5 sessions).");
  expect(dialog).toHaveTextContent("A confirmation has been sent to your email inbox (ph…@example.com)");
  expect(dialog).toHaveTextContent("FW-TEST1234");
  expect(confirmPayment).toHaveBeenCalledWith("cs_test_abc123");
});

test("the pop-up closes with the button and the page underneath still shows the booking", async () => {
  confirmPayment.mockResolvedValue(paid);
  renderBooked();
  fireEvent.click(await screen.findByRole("button", { name: /ok, thanks/i }));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(screen.getByRole("heading", { name: "You're booked!" })).toBeInTheDocument();
  expect(screen.getByText("FW-TEST1234")).toBeInTheDocument();
});

test("the pop-up closes with the Escape key", async () => {
  confirmPayment.mockResolvedValue(paid);
  renderBooked();
  await screen.findByRole("alertdialog");
  fireEvent.keyDown(document, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
});

test("names every child when brothers and sisters are booked", async () => {
  confirmPayment.mockResolvedValue({
    ...paid,
    children: [
      { name: "Ella", session: "Session 1", time: "3.30–4.10pm" },
      { name: "Sam", session: "Session 2", time: "4.15–4.55pm" },
    ],
  });
  renderBooked();
  const dialog = await screen.findByRole("alertdialog");
  expect(dialog).toHaveTextContent("Your children are booked!");
  expect(dialog).toHaveTextContent("Ella is booked onto Session 1, 3.30–4.10pm.");
  expect(dialog).toHaveTextContent("Sam is booked onto Session 2, 4.15–4.55pm.");
});

test("still works against the older booking system that sends no child details", async () => {
  confirmPayment.mockResolvedValue({ ok: true, status: "PAID", bookingId: "FW-OLD00001", email: "ab…@example.com" });
  renderBooked();
  const dialog = await screen.findByRole("alertdialog");
  expect(dialog).toHaveTextContent("You're booked!");
  expect(dialog).toHaveTextContent("Your child is booked onto their Freewheelerz session.");
  expect(dialog).toHaveTextContent("A confirmation has been sent to your email inbox (ab…@example.com)");
});

test("is honest when the confirmation email hasn't gone yet", async () => {
  confirmPayment.mockResolvedValue({ ...paid, emailSent: false });
  renderBooked();
  const dialog = await screen.findByRole("alertdialog");
  expect(dialog).toHaveTextContent("We're sending your confirmation");
  expect(dialog).not.toHaveTextContent("has been sent");
});

test("shows no 'booked' pop-up when the payment isn't confirmed", async () => {
  confirmPayment.mockResolvedValue({ ok: false, error: "nope" });
  renderBooked();
  expect(await screen.findByText("Thanks for booking")).toBeInTheDocument();
  expect(screen.queryByRole("alertdialog")).toBeNull();
});


describe("dateRange", () => {
  const { dateRange } = require("./FreewheelerzBooked");
  test("drops the repeated weekday and the shared year", () => {
    expect(dateRange("Mon 11 Jan 2027", "Mon 8 Feb 2027", "Monday")).toBe("11 Jan to 8 Feb 2027");
  });
  test("keeps both years when they differ", () => {
    expect(dateRange("Mon 7 Dec 2026", "Mon 4 Jan 2027", "Monday")).toBe("7 Dec 2026 to 4 Jan 2027");
  });
  test("keeps the weekday when no day is shown", () => {
    expect(dateRange("Mon 11 Jan 2027", "Mon 8 Feb 2027", "")).toBe("Mon 11 Jan to Mon 8 Feb 2027");
  });
  test("a single date stays as it is", () => {
    expect(dateRange("Mon 11 Jan 2027", "Mon 11 Jan 2027", "Monday")).toBe("11 Jan 2027");
  });
});
