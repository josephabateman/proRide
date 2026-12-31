import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import emailjs from "@emailjs/browser";
import FreewheelerzInterest from "./FreewheelerzInterest";

jest.mock("@emailjs/browser", () => ({ __esModule: true, default: { send: jest.fn() } }));

function fill(extra = {}, url = "/freewheelerz/interest") {
  window.scrollTo = jest.fn();
  const { container } = render(<MemoryRouter initialEntries={[url]}><FreewheelerzInterest /></MemoryRouter>);
  const values = { "i-name": "Pat Example", "i-email": "pat@example.com", "i-area": "Shipley", "i-ages": "3 and 5", ...extra };
  Object.entries(values).forEach(([id, value]) => fireEvent.change(container.querySelector(`#${id}`), { target: { value } }));
  fireEvent.click(container.querySelector('input[name="consent"]'));
  fireEvent.submit(container.querySelector("form"));
}

beforeEach(() => emailjs.send.mockReset());

test("sends the parent's details to the Pro Ride inbox, then thanks them", async () => {
  emailjs.send.mockResolvedValue({ status: 200 });
  fill();
  expect(await screen.findByText(/Thank you for registering your interest/)).toBeInTheDocument();
  const [service, template, params] = emailjs.send.mock.calls[0];
  expect([service, template]).toEqual(["proridecoaching", "proridetemplate"]);
  expect(params).toMatchObject({ name: "Pat Example", email: "pat@example.com", postcode: "Shipley", school: "Freewheelerz interest" });
  expect(params.message).toContain("Child's age (or ages): 3 and 5");
});

test("if sending fails, says so and keeps what the parent typed", async () => {
  jest.spyOn(console, "error").mockImplementation(() => {});
  emailjs.send.mockRejectedValue(new Error("down"));
  fill();
  expect(await screen.findByText(/your details didn't send/)).toBeInTheDocument();
  expect(screen.getByLabelText("Your full name").value).toBe("Pat Example");
  expect(screen.queryByText(/Thank you for registering/)).toBeNull();
});

test("a Coming soon club's button fills in that school, and unknown names are ignored", async () => {
  emailjs.send.mockResolvedValue({ status: 200 });
  fill({ "i-heard": "A flyer" }, "/freewheelerz/interest?club=Poplar%20Street");
  await screen.findByText(/Thank you for registering/);
  expect(emailjs.send.mock.calls[0][2].message).toContain("School or nursery: Poplar Street Primary School");
  expect(emailjs.send.mock.calls[0][2].message).toContain("How they heard about Freewheelerz: A flyer");
  render(<MemoryRouter initialEntries={["/freewheelerz/interest?club=Made%20Up"]}><FreewheelerzInterest /></MemoryRouter>);
  expect(screen.getByLabelText("School or nursery (optional)").value).toBe("");
});

test("a bot that fills in the hidden box sends nothing", async () => {
  fill({ "i-company-website": "spam" });
  expect(emailjs.send).not.toHaveBeenCalled();
});
