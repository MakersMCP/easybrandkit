"use strict";

// Text a site wrote, as the kit keeps it and prints it. A control character
// can clear a terminal, set its title or hide lines, so none is kept. And a
// long run of one character can hold a pattern for minutes on the one thread
// that answers Ctrl-C, so such text is cut to a sensible length where it is
// read, before any pattern meets it.

// C0 and C1 controls, but for the line break.
const CONTROLS = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]+/g;

// Text with its control characters out and its line breaks kept: what the
// kit prints, the user's own paths and names among it, as they were given.
const noControls = (text) => String(text === undefined || text === null ? "" : text).replace(CONTROLS, " ");

// The characters that turn text around on a terminal or start a line of
// their own without showing: the marks, embeddings, overrides and isolates
// of bidi text, and the line and paragraph separators.
const TURNS = /[\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/g;

// XML's text, as an SVG file the kit writes holds it, with nothing in it that
// acts on a terminal or does not show where a person reads the file: the C0
// controls, which XML 1.0 takes but for tab, line feed and carriage return,
// left out, and DEL, the C1 controls, the line and paragraph separators and
// every character Unicode leaves unseen by default, the marks, embeddings,
// overrides and isolates of bidi text and the joiners among them, as
// character references, which an SVG reader takes as the characters
// themselves, so the picture is drawn as the page drew it.
const xmlText = (text) =>
  String(text)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/[\u007f-\u009f\u2028\u2029\p{Default_Ignorable_Code_Point}]/gu, (c) => `&#x${c.codePointAt(0).toString(16)};`);

// A message as one line on the terminal, as the kit's last line is: its
// control characters, a line break among them, as a space, as noControls
// gives them, and the characters that turn text around as ?, so no value in
// it, the user's own or a site's, adds a line or turns the line around.
const oneLine = (text) => String(text === undefined || text === null ? "" : text).replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").replace(TURNS, "?");

// A value as JSON, on one line or with indent as JSON.stringify takes it,
// with each of those characters, which JSON.stringify writes as they are,
// escaped as \u and its code, as JSON reads them back.
const toJson = (value, indent) => JSON.stringify(value, null, indent).replace(/[\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

// Text a site wrote without the characters that do not show, which can hide
// words from a person who reads the kit while an agent reads them, or turn
// the words around. A byte order mark is a space, as between two words.
// Unicode tags spell ASCII no screen shows, so they go, but for the tag
// sequences of the flags of England, Scotland and Wales. Every other default
// ignorable character goes too (as the soft hyphen, the Hangul fillers, the
// zero width space, the marks, embeddings, overrides and isolates of bidi
// text, the word joiner and the code points kept for more of them), and so do
// the interlinear annotation characters and the format controls of Egyptian
// hieroglyphs. A variation selector stays only right after a character it is
// made for: the text and emoji presentation selectors after an emoji or a
// keycap's digit, # or *, the others after an ideograph, which keeps one, as
// Japanese names need it, Mongolian's free variation selectors after a
// Mongolian letter, and its vowel separator between two. One after any other
// character, or a run of them, which can carry bytes no screen shows, goes.
// The zero width joiner and non joiner stay, one at a time, beside a letter,
// a mark or a digit of a script that needs them, those written from right to
// left, those of India and South East Asia and Mongolian, as Persian parts a
// word with one after a digit or a Latin name too, and a joiner stays between
// two parts of an emoji. Beside Latin, Greek, Cyrillic or Chinese and the
// marks and signs those share with such a script they show nothing, so a row
// of them there would spell what no screen shows, and they go. Each text is
// cleaned as a whole, so one that starts with a selector loses it, as a text
// node of a page does whose letter ends the node before it. Its patterns are
// all in it, so the page model of --facts runs this very function in the
// page, in a JavaScript world of the kit's own (see facts.js PAGE_MODEL).
function withoutHidden(text) {
  // Made once, as a page has thousands of texts.
  if (!withoutHidden.needless) {
    const scripts = "Arabic Hebrew Syriac Thaana Nko Adlam Mandaic Mongolian Phags_Pa Devanagari Bengali Gurmukhi Gujarati Oriya Tamil Telugu Kannada Malayalam Sinhala Tibetan Myanmar Khmer Balinese Javanese Chakma Meetei_Mayek Newa Tirhuta".split(" ");
    const of = (names) => names.map((name) => `\\p{Script_Extensions=${name}}`).join("");
    const needs = `(?![\\p{Default_Ignorable_Code_Point}${of(["Latin", "Greek", "Cyrillic", "Han"])}])[${of(scripts)}]`;
    withoutHidden.needless = new RegExp(`(?!(?<=${needs})|.(?=${needs})|(?<=[\\p{Extended_Pictographic}\\p{Emoji_Modifier}]\\ufe0f?)\\u200d(?=\\p{Extended_Pictographic}))[\\u200c\\u200d]`, "gu");
  }
  return String(text)
    .replace(/\ufeff/g, " ")
    .replace(/(\u{1f3f4}\u{e0067}\u{e0062}(?:\u{e0065}\u{e006e}\u{e0067}|\u{e0073}\u{e0063}\u{e0074}|\u{e0077}\u{e006c}\u{e0073})\u{e007f})|[\u{e0000}-\u{e007f}]/gu, (all, flag) => flag || "")
    .replace(/(?![\u180b-\u180f\u200c\u200d\ufe00-\ufe0f\u{e0020}-\u{e007f}\u{e0100}-\u{e01ef}])[\p{Default_Ignorable_Code_Point}\ufff9-\ufffb\u{13430}-\u{1343f}]/gu, "")
    .replace(/(\p{Extended_Pictographic}|[#*0-9])([\ufe0e\ufe0f])|(\p{Ideographic})([\ufe00-\ufe0f\u{e0100}-\u{e01ef}])|[\ufe00-\ufe0f\u{e0100}-\u{e01ef}]/gu, (all, emoji, presentation, ideograph, variant) => (emoji ? emoji + presentation : ideograph ? ideograph + variant : ""))
    .replace(/((?=\p{L})\p{Script=Mongolian})([\u180b-\u180d\u180f])|((?=\p{L})\p{Script=Mongolian})\u180e(?=(?=\p{L})\p{Script=Mongolian})|[\u180b-\u180f]/gu, (all, letter, variant, before) => (letter ? letter + variant : before ? `${before}\u180e` : ""))
    .replace(/([\u200c\u200d])[\u200c\u200d]+/gu, "$1")
    .replace(withoutHidden.needless, "");
}

// Text a site wrote, with its control characters and the characters that do
// not show out and its line breaks kept.
const siteText = (text) => withoutHidden(noControls(text));

// At most max UTF-16 units of the text, cut between two characters, never
// between the two halves that write an emoji. Where the cut falls inside a
// flag's tag sequence, a sequence the zero width joiner ties together or
// Mongolian's vowel separator and the letter after it, the tags, the joiner or
// the separator it leaves at its end go too, so the character before them
// stays whole.
function cutText(text, max) {
  const all = String(text === undefined || text === null ? "" : text);
  if (all.length <= max) return all;
  let end = max;
  const code = (at) => all.charCodeAt(at);
  if (code(end - 1) >= 0xd800 && code(end - 1) <= 0xdbff) end--;
  for (;;) {
    if (end >= 2 && code(end - 2) === 0xdb40 && code(end - 1) >= 0xdc00 && code(end - 1) <= 0xdc7e) end -= 2;
    else if (end >= 1 && (code(end - 1) === 0x200c || code(end - 1) === 0x200d || code(end - 1) === 0x180e)) end--;
    else break;
  }
  return all.slice(0, end);
}

// One line of text a site wrote, at most max characters, with single spaces
// between its words.
const plainText = (text, max = 300) => cutText(siteText(text).replace(/\s+/g, " ").trim(), max).trim();

// Text a site wrote, set into Markdown as plain text on one line: no link,
// emphasis, HTML, heading or table cell of its own can come out of it.
const escapeMarkdown = (text) => text.replace(/[\\`*_[\]<>|#~]/g, "\\$&");
const md = (text) => escapeMarkdown(siteText(text).replace(/\s+/g, " ").trim());

// An address set into Markdown: in angle brackets as the browser writes it,
// or as text, as md sets it, when it is no web address or would end the
// brackets.
function mdAddress(raw) {
  try {
    const url = new URL(String(raw));
    if (/^https?:$/.test(url.protocol) && !/[\s<>]/.test(url.href)) return `<${url.href}>`;
  } catch {
    // Not an address.
  }
  return md(raw);
}

// A line of the kit's own words that names what a site wrote, as a note does,
// set into Markdown as md sets text, but for each web address in it, which
// goes in angle brackets as it is, so it can still be copied as the address.
// An address ends at a space, < or >, and the end of a sentence or a closing
// bracket that it opened none for is not part of it, as in GitHub's Markdown.
const ADDRESS = /\bhttps?:\/\/[^\s<>]+/g;
function addressLength(address) {
  let end = address.length;
  let open = 0;
  let close = 0;
  for (const char of address) {
    if (char === "(") open++;
    else if (char === ")") close++;
  }
  while (end > 0) {
    const last = address[end - 1];
    if (".,;:!?'\"".includes(last)) end--;
    else if (last === ")" && close > open) {
      end--;
      close--;
    } else break;
  }
  return end;
}
function mdLine(text) {
  const line = siteText(text).replace(/\s+/g, " ").trim();
  let out = "";
  let at = 0;
  for (const found of line.matchAll(ADDRESS)) {
    const end = found.index + addressLength(found[0]);
    if (end <= found.index + "https://".length) continue;
    out += `${escapeMarkdown(line.slice(at, found.index))}<${line.slice(found.index, end)}>`;
    at = end;
  }
  return out + escapeMarkdown(line.slice(at));
}

// The fence for a block of text a site wrote: one backtick longer than the
// longest run of backticks in it, and three at least, so no line of the text
// can close it.
function fenceFor(text) {
  let longest = 2;
  for (const [ticks] of String(text).matchAll(/`+/g)) longest = Math.max(longest, ticks.length);
  return "`".repeat(longest + 1);
}

// A path without the slashes at its end. A pattern for it starts over at each
// slash of a run, so a link with a long run in it costs the square of the run.
function noEndSlashes(text) {
  let end = text.length;
  while (end > 0 && text.charCodeAt(end - 1) === 47) end--;
  return text.slice(0, end);
}

module.exports = { noControls, oneLine, toJson, xmlText, withoutHidden, siteText, cutText, plainText, md, mdAddress, mdLine, fenceFor, noEndSlashes };
