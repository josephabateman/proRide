import React from "react";

// Turns a plain-text block from siteContent.json into JSX for the Freewheelerz pages.
// - Blank line = new paragraph
// - "### Heading" = sub-heading
// - Lines starting "- " = bullet list (a paragraph can introduce the list on its first line)
// - Email addresses and web addresses become links
// - Anything in [square brackets] is highlighted, so notes still to be filled in stand out
const TOKEN = /(\[[^\]]+\]|[\w.+-]+@[\w-]+\.[\w.]+[a-z]|(?:https?:\/\/|www\.)[^\s,)]+[^\s,.)])/gi;

function inline(text) {
  return text.split(TOKEN).map((part, i) => {
    if (!part) return null;
    if (/^\[.+\]$/.test(part)) return <mark key={i} className="fw-todo">{part}</mark>;
    if (/^[\w.+-]+@/.test(part)) return <a key={i} href={`mailto:${part}`}>{part}</a>;
    if (/^(https?:\/\/|www\.)/i.test(part)) {
      const href = part.startsWith("www.") ? `https://${part}` : part;
      return <a key={i} href={href} target="_blank" rel="noopener noreferrer">{part}</a>;
    }
    return part;
  });
}

export function richText(text) {
  if (!text) return null;
  // A "### Heading" line ends its block, so the text under it needs no blank line.
  const blocks = String(text)
    .replace(/^(###[^\n]*)\n/gm, "$1\n\n")
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);
  return blocks.map((block, i) => {
    if (block.startsWith("### ")) return <h2 key={i}>{inline(block.slice(4).trim())}</h2>;
    const lines = block.split("\n").map((l) => l.trim());
    const bullets = lines.filter((l) => l.startsWith("- "));
    if (!bullets.length) return <p key={i}>{inline(block)}</p>;
    const lead = lines.filter((l) => !l.startsWith("- ")).join(" ");
    return (
      <React.Fragment key={i}>
        {lead && <p>{inline(lead)}</p>}
        <ul>{bullets.map((b, j) => <li key={j}>{inline(b.slice(2))}</li>)}</ul>
      </React.Fragment>
    );
  });
}

export { inline };
