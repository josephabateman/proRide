// Test set-up (not part of the website): adds the toBeInTheDocument() style checks
// and stands in for window.scrollTo, which the test browser doesn't have.
import "@testing-library/jest-dom";

window.scrollTo = jest.fn();
