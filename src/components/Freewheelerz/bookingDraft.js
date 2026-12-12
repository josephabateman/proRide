// Keeps a part-filled booking form on the parent's own device, so it isn't lost
// if they go off to read the terms or privacy notice, or their phone reloads the page.
// It is removed after 2 hours, when the booking is paid, or when they tap "Start again".
const KEY = "fw-booking-draft";
const MAX_AGE_MS = 2 * 60 * 60 * 1000;

export function loadDraft() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY) || "null");
    if (!saved || !saved.data || Date.now() - saved.savedAt > MAX_AGE_MS) {
      window.localStorage.removeItem(KEY);
      return null;
    }
    return saved.data;
  } catch (e) {
    return null;
  }
}

export function saveDraft(data) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ savedAt: Date.now(), data }));
  } catch (e) {
    // Private browsing or storage full: the form still works, it just isn't kept.
  }
}

export function clearDraft() {
  try {
    window.localStorage.removeItem(KEY);
  } catch (e) {
    // nothing to do
  }
}

export function hasDraft() {
  return loadDraft() !== null;
}
