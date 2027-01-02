// Builds FeedbackApp.gs: Code.gs with the page (Page.html) put inside it, so the whole feedback app
// is ONE file to paste into a new Apps Script project.   Run:  node booking/feedback/build.js
const fs = require("fs");
const path = require("path");
const dir = __dirname;
const code = fs.readFileSync(path.join(dir, "Code.gs"), "utf8");
const html = fs.readFileSync(path.join(dir, "Page.html"), "utf8");
const marker = 'var PAGE_HTML = "__PAGE_HTML__";';
if (!code.includes(marker)) throw new Error("PAGE_HTML marker not found in Code.gs");
// JSON.stringify gives a valid JavaScript string; U+2028/2029 are escaped for older engines.
const literal = JSON.stringify(html).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
const out = code.replace(marker, () => "var PAGE_HTML = " + literal + ";");
fs.writeFileSync(path.join(dir, "FeedbackApp.gs"), out);
console.log("FeedbackApp.gs written: " + Math.round(out.length / 1024) + " KB");
