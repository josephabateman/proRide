import content from "../../data/siteContent.json";

// The booking system is a Google Apps Script web app (booking/Code.gs).
// Its address is set in /admin as "bookingApiUrl". It is public: it holds no keys.
export const API_URL = String(content.freewheelerz.bookingApiUrl || "").trim();

// True while scripts/prerender.js is taking its static snapshot (headless
// browser). The booking pages don't call the booking system then, so the
// snapshot matches what a parent's browser first draws.
export const PRERENDERING = typeof navigator !== "undefined" && navigator.webdriver === true;

export async function getSessions() {
  const res = await fetch(`${API_URL}?action=sessions`);
  return res.json();
}

export async function confirmPayment(sessionId) {
  const res = await fetch(`${API_URL}?action=confirm&session_id=${encodeURIComponent(sessionId)}`);
  return res.json();
}

export async function cancelHold(bookingId) {
  const res = await fetch(`${API_URL}?action=cancel&booking=${encodeURIComponent(bookingId)}`);
  return res.json();
}

// Sent as text/plain so the browser doesn't need a CORS pre-flight, which
// Apps Script can't answer.
export async function createBooking(booking) {
  const res = await fetch(API_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ action: "book", ...booking }),
  });
  return res.json();
}

export function money(pounds) {
  return "£" + (Number.isInteger(pounds) ? pounds : pounds.toFixed(2));
}
