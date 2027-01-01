"use strict";

// The kit end to end in a real headless browser (skipped when none is
// installed), against sites served from this process: the style sheets,
// pictures, scripts and data a page loses as their connections are closed
// under the browser, which stop the run, go into its notes, or are taken back
// once the page asks for them again and gets them.

const assert = require("node:assert/strict");
const dns = require("node:dns");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { once } = require("node:events");
const test = require("node:test");
const { makeKit } = require("../skills/easybrandkit/scripts/lib/kit");
const { LOADED } = require("../skills/easybrandkit/scripts/lib/logos");
const { setTimeLimit } = require("../skills/easybrandkit/scripts/lib/time");
const { noBrowserHere } = require("./temp-skip");
const { withoutBusyNotes } = require("./busy-notes");
const { svg, filesOf, writeFiles, EARLIER, brandPage, dialHere, openssl, CLOSED_UNDER, openingTab, pageComes, cdnSite, useRelay } = require("./kit-helpers");

// Each test starts with the time a run has by default: a browser is waited
// for as long as the run has left, and a test before it can have used that
// up.
// Each test starts with the settings for the browser this file started
// with: a test whose cleanup failed part way, before it gave them back,
// would leave its stand-in browser to every test after it.
const BROWSER_SETTINGS = ["CHROME_PATH", "STAND_IN_BROWSER", "STAND_IN_RELAY", "STAND_IN_ARGS", "STAND_IN_DROP", "STAND_IN_LOG", "STAND_IN_LOCAL_STATE", "STAND_IN_ASKED"];
const STARTED_WITH = Object.fromEntries(BROWSER_SETTINGS.map((name) => [name, process.env[name]]));
test.beforeEach(() => {
  setTimeLimit(120_000);
  for (const [name, value] of Object.entries(STARTED_WITH)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});
const noBrowser = noBrowserHere();

// The style sheets of the page the kit reads that the browser told as not
// loaded (see chrome.js watchAnswer), and what the run makes of them. One
// whose connection was closed under it, as Chrome closes its connections as
// it builds its certificate verifier anew, stops the run: read without it
// the page shows none of the fonts and colors it sets, which no visitor
// sees. Of several, the first by its address is told, whichever the browser
// told first. One lost in another way is named in the notes, each once, the
// first three by address. Those of a page the tab has left say nothing of
// the page it shows.
// Chrome on macOS 15 answered a page whose site closed the connection in its TLS
// handshake with net::ERR_CONNECTION_RESET, which on Linux is the site's own
// reset: such a page was not asked for again there.
test("a reset is one of the words of a connection closed under a page on macOS and on no other system", () => {
  const chrome = path.join(__dirname, "..", "skills", "easybrandkit", "scripts", "lib", "chrome.js");
  const words = (platform) => {
    const r = spawnSync(process.execPath, ["-e", `Object.defineProperty(process, "platform", { value: ${JSON.stringify(platform)} }); console.log(JSON.stringify([...require(${JSON.stringify(chrome)}).CLOSED_UNDER]));`], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  const RESET = "net::ERR_CONNECTION_RESET";
  const five = CLOSED_UNDER.filter((word) => word !== RESET);
  assert.deepEqual(["linux", "win32", "darwin"].map(words), [five, five, [...five, RESET]]);
});

test("a style sheet the browser lost as its connection was closed under it stops the run, one lost in another way is named in the notes, and those of a page the tab left say nothing", () => {
  const { lostSheets, sheetLostUnder, lostSheetNotes } = require("../skills/easybrandkit/scripts/lib/chrome");
  const page = "https://acme.example/";
  const answer = {
    document: "page",
    sheetsFailed: [
      { sheet: "https://acme.example/before.css", document: "before", error: "net::ERR_CONNECTION_CLOSED" },
      { sheet: "https://cdn.acme.example/b.css", document: "page", error: "net::ERR_EMPTY_RESPONSE" },
      { sheet: "https://acme.example/a.css", document: "page", error: "net::ERR_CONNECTION_REFUSED" },
    ],
  };
  assert.deepEqual(lostSheets(answer), [
    { sheet: "https://cdn.acme.example/b.css", error: "net::ERR_EMPTY_RESPONSE" },
    { sheet: "https://acme.example/a.css", error: "net::ERR_CONNECTION_REFUSED" },
  ]);
  assert.equal(sheetLostUnder(lostSheets(answer)), null);
  for (const error of CLOSED_UNDER) {
    const lost = [{ sheet: "https://cdn.acme.example/z.css", error }, { sheet: "https://acme.example/b.css", error: "net::ERR_EMPTY_RESPONSE" }, { sheet: "https://acme.example/c.css", error }];
    assert.deepEqual(sheetLostUnder(lost), { sheet: "https://acme.example/c.css", error }, error);
    assert.deepEqual(sheetLostUnder([...lost].reverse()), { sheet: "https://acme.example/c.css", error }, `${error}, told in the other order`);
  }
  assert.equal(sheetLostUnder([]), null);
  const failed = ["e", "b", "d", "a", "b", "c"].map((name) => ({ sheet: `https://acme.example/${name}.css`, error: "net::ERR_EMPTY_RESPONSE" }));
  assert.deepEqual(lostSheetNotes(failed, page), [
    "The style sheet https://acme.example/a.css of https://acme.example/ did not load (net::ERR_EMPTY_RESPONSE), so fonts and colors it sets may be missing from the kit.",
    "The style sheet https://acme.example/b.css of https://acme.example/ did not load (net::ERR_EMPTY_RESPONSE), so fonts and colors it sets may be missing from the kit.",
    "The style sheet https://acme.example/c.css of https://acme.example/ did not load (net::ERR_EMPTY_RESPONSE), so fonts and colors it sets may be missing from the kit.",
    "2 more style sheets of https://acme.example/ did not load either.",
  ]);
  assert.deepEqual(lostSheetNotes(failed.slice(0, 4), page).slice(3), ["1 more style sheet of https://acme.example/ did not load either."]);
  assert.deepEqual(lostSheetNotes([], page), []);
  // A sheet the run kept out itself is not named as one that did not load:
  // one on the host of Chrome's own reports, which the browser finds no
  // address for, and one the kit's proxy refused, by its tunnel's host and
  // port or by its whole plain http address, which the proxy's own note
  // names, or leaves out for a name not found.
  const asked = [{ what: "10.0.0.5:443", why: "is not on the public internet", page }, { what: "http://10.0.0.5/plain.css", why: "is not on the public internet", page }, { what: "gone.acme.example:443", why: "is on a host whose name could not be looked up", page }];
  const keptOutToo = [
    { sheet: "https://update.googleapis.com/reports.css", error: "net::ERR_NAME_NOT_RESOLVED" },
    { sheet: "http://update.googleapis.com/reports.css", error: "net::ERR_NAME_NOT_RESOLVED" },
    { sheet: "https://10.0.0.5/private.css", error: "net::ERR_TUNNEL_CONNECTION_FAILED" },
    { sheet: "http://10.0.0.5/plain.css", error: "net::ERR_EMPTY_RESPONSE" },
    { sheet: "https://gone.acme.example/gone.css", error: "net::ERR_TUNNEL_CONNECTION_FAILED" },
  ];
  assert.deepEqual(lostSheetNotes([...keptOutToo, { sheet: "https://10.0.0.5:8443/other-port.css", error: "net::ERR_TUNNEL_CONNECTION_FAILED" }, { sheet: "http://10.0.0.5/other.css", error: "net::ERR_EMPTY_RESPONSE" }], page, asked), [
    "The style sheet http://10.0.0.5/other.css of https://acme.example/ did not load (net::ERR_EMPTY_RESPONSE), so fonts and colors it sets may be missing from the kit.",
    "The style sheet https://10.0.0.5:8443/other-port.css of https://acme.example/ did not load (net::ERR_TUNNEL_CONNECTION_FAILED), so fonts and colors it sets may be missing from the kit.",
  ]);
  // The README's Limits quote such a note as the kit writes it, and the
  // last line of a run that lost a sheet so; SKILL.md has that line's form.
  const readme = fs.readFileSync(path.join(__dirname, "..", "README.md"), "utf8").replace(/\s+/g, " ");
  const skill = fs.readFileSync(path.join(__dirname, "..", "skills", "easybrandkit", "SKILL.md"), "utf8").replace(/\s+/g, " ");
  const [note] = lostSheetNotes([{ sheet: "https://acme.com/site.css", error: "net::ERR_EMPTY_RESPONSE" }], "https://acme.com/");
  assert.ok(readme.includes(`as in \`${note}\``), note);
  const { sheetLostFailure } = require("../skills/easybrandkit/scripts/lib/chrome");
  const stop = sheetLostFailure("https://acme.com/", { sheet: "https://acme.com/site.css", error: "net::ERR_CONNECTION_CLOSED" });
  assert.ok(readme.includes(`as in \`${stop.message}\``), stop.message);
  const form = sheetLostFailure("<url>", { sheet: "<sheet>", error: "<error>" });
  const head = `${form.message.slice(0, form.message.length - form.ending.length)}: ...`;
  assert.ok(skill.includes(`A last line like \`${head}\``), head);
});

// The pictures of the page's logos the browser told as not loaded, and what
// the run makes of them, as of its style sheets above: one whose connection
// was closed under it stops the run, as the kit would be without that logo
// and its color with no word of either; one lost in another way is named
// in the notes; and the run's own refusals are not named so. A picture the
// page shows, as one asked for again by the page that came, and those of a
// page the tab left say nothing.
test("a logo's picture the browser lost as its connection was closed under it stops the run, one lost in another way is named in the notes, and those the page shows or of a page the tab left say nothing", () => {
  const { lostPictures, pictureLostUnder, lostPictureNotes, pictureLostFailure } = require("../skills/easybrandkit/scripts/lib/chrome");
  const page = "https://acme.example/";
  const answer = {
    document: "page",
    picturesFailed: [
      { picture: "https://acme.example/before.svg", document: "before", error: "net::ERR_CONNECTION_CLOSED" },
      { picture: "https://acme.example/logo.svg", document: "page", error: "net::ERR_CONNECTION_CLOSED" },
      { picture: "https://cdn.acme.example/mark.png", document: "page", error: "net::ERR_EMPTY_RESPONSE" },
      { picture: "https://acme.example/hero.jpg", document: "page", error: "net::ERR_CONNECTION_CLOSED" },
    ],
  };
  // The logos the page does not show: the header's, written with a
  // fragment, which the browser does not send, the footer's and that of the
  // page the tab left. The hero's picture is no logo.
  const unshown = ["https://acme.example/logo.svg#mark", "https://cdn.acme.example/mark.png", "https://acme.example/before.svg"];
  assert.deepEqual(lostPictures(answer, unshown), [
    { picture: "https://acme.example/logo.svg", error: "net::ERR_CONNECTION_CLOSED" },
    { picture: "https://cdn.acme.example/mark.png", error: "net::ERR_EMPTY_RESPONSE" },
  ]);
  assert.deepEqual(lostPictures(answer, []), []);
  assert.deepEqual(pictureLostUnder(lostPictures(answer, unshown)), { picture: "https://acme.example/logo.svg", error: "net::ERR_CONNECTION_CLOSED" });
  // A picture led on by a redirect and lost where it was led is the logo
  // whose <img> names the address the page gave it, or where it was led,
  // and is told by the address the page gave it.
  const moved = { document: "page", picturesFailed: [{ picture: "https://acme.example/logo.svg", last: "https://acme.example/img/logo.svg", document: "page", error: "net::ERR_CONNECTION_CLOSED" }] };
  const told = { picture: "https://acme.example/logo.svg", last: "https://acme.example/img/logo.svg", error: "net::ERR_CONNECTION_CLOSED" };
  assert.deepEqual(lostPictures(moved, ["https://acme.example/logo.svg"]), [told]);
  assert.deepEqual(lostPictures(moved, ["https://acme.example/img/logo.svg"]), [told]);
  assert.deepEqual(lostPictures(moved, ["https://acme.example/other.svg"]), []);
  assert.equal(pictureLostFailure(page, pictureLostUnder(lostPictures(moved, ["https://acme.example/logo.svg"]))).message, `${page} lost its logo picture https://acme.example/logo.svg while it was read (net::ERR_CONNECTION_CLOSED), so no kit was made: that logo would be missing from the kit. Try again, or check the page in a normal browser.`);
  for (const error of CLOSED_UNDER) {
    const lost = [{ picture: "https://acme.example/z.svg", error }, { picture: "https://acme.example/b.svg", error: "net::ERR_EMPTY_RESPONSE" }, { picture: "https://acme.example/c.svg", error }];
    assert.deepEqual(pictureLostUnder(lost), { picture: "https://acme.example/c.svg", error }, error);
    assert.deepEqual(pictureLostUnder([...lost].reverse()), { picture: "https://acme.example/c.svg", error }, `${error}, told in the other order`);
  }
  assert.equal(pictureLostUnder([{ picture: "https://acme.example/b.svg", error: "net::ERR_EMPTY_RESPONSE" }]), null);
  const asked = [{ what: "10.0.0.5:443", why: "is not on the public internet", page }];
  const failed = [
    ...["d", "b", "c", "a", "b"].map((name) => ({ picture: `https://acme.example/${name}.svg`, error: "net::ERR_EMPTY_RESPONSE" })),
    { picture: "https://update.googleapis.com/logo.png", error: "net::ERR_NAME_NOT_RESOLVED" },
    { picture: "https://10.0.0.5/logo.png", error: "net::ERR_TUNNEL_CONNECTION_FAILED" },
  ];
  assert.deepEqual(lostPictureNotes(failed, page, asked), [
    "The logo picture https://acme.example/a.svg of https://acme.example/ did not load (net::ERR_EMPTY_RESPONSE), so that logo is not in the kit.",
    "The logo picture https://acme.example/b.svg of https://acme.example/ did not load (net::ERR_EMPTY_RESPONSE), so that logo is not in the kit.",
    "The logo picture https://acme.example/c.svg of https://acme.example/ did not load (net::ERR_EMPTY_RESPONSE), so that logo is not in the kit.",
    "1 more logo picture of https://acme.example/ did not load either.",
  ]);
  assert.deepEqual(lostPictureNotes([], page), []);
  // One led on by a redirect is judged where it was led: there the proxy
  // refused it, which the proxy's own note tells, or it is told by the
  // address the page gave it.
  const ledTo = { picture: "https://acme.example/l.svg", last: "https://10.0.0.5/l.svg", error: "net::ERR_TUNNEL_CONNECTION_FAILED" };
  assert.deepEqual(lostPictureNotes([ledTo], page, asked), []);
  assert.deepEqual(lostPictureNotes([{ ...ledTo, last: "https://cdn.acme.example/l.svg" }], page, asked), ["The logo picture https://acme.example/l.svg of https://acme.example/ did not load (net::ERR_TUNNEL_CONNECTION_FAILED), so that logo is not in the kit."]);
  // The README and SKILL.md quote the note and the last line as the kit
  // writes them.
  const readme = fs.readFileSync(path.join(__dirname, "..", "README.md"), "utf8").replace(/\s+/g, " ");
  const skill = fs.readFileSync(path.join(__dirname, "..", "skills", "easybrandkit", "SKILL.md"), "utf8").replace(/\s+/g, " ");
  const [note] = lostPictureNotes([{ picture: "https://acme.com/logo.svg", error: "net::ERR_EMPTY_RESPONSE" }], "https://acme.com/");
  assert.ok(readme.includes(`as in \`${note}\``), note);
  const stop = pictureLostFailure("https://acme.com/", { picture: "https://acme.com/logo.svg", error: "net::ERR_CONNECTION_CLOSED" });
  assert.ok(readme.includes(`as in \`${stop.message}\``), stop.message);
  const form = pictureLostFailure("<url>", { picture: "<picture>", error: "<error>" });
  const head = `${form.message.slice(0, form.message.length - form.ending.length)}: ...`;
  assert.ok(skill.includes(`A last line like \`${head}\``), head);
});

// What the kit's own watch of the tab keeps of the pictures and style sheets
// that did not load, as the browser tells them. A picture led on by a
// redirect is kept by the address the page gave it, which its <img> names,
// and where it was led, since the browser tells the redirect as the next
// request of the same one. Each address is kept once a document, with the
// first error told for it, unless a later loss of it came with one of the
// five errors of a connection closed under the browser and the first did
// not: then with that one, in the same place, as a loss so stops the run.
// That is what a page whose header and footer give one logo picture, the
// footer's lazy, meets when the header's request is taken and ended and the
// footer's connection is closed under the browser, where the kit kept the
// first error and made a kit without that logo. And a logo's picture lost
// before many more pictures is still told, as on a page whose site ends
// every connection after its page's, where the kit kept only the last 50
// that did not load; past what it keeps, those of a page the tab left go
// first.
test("the kit keeps a picture that did not load by the address the page gave it, also after a redirect, each address once a page, with one of the five errors when a loss of it came with one, and a logo's picture lost before many more pictures is still told, but a style sheet the page then got on a later ask before the kit read the page is not, on a page the tab opened after the one marked as read too, and one got only once the read began is told for that read by its first loss, also when the page loses it again", { timeout: 30_000 }, async () => {
  const { lostPictures, pictureLostUnder, lostSheets, sheetLostUnder } = require("../skills/easybrandkit/scripts/lib/chrome");
  const address = "https://acme.example/";
  const tab = await openingTab(address);
  let n = 0;
  const lose = (type, url, { error = "net::ERR_CONNECTION_CLOSED", loaderId = "page", ledTo = [] } = {}) => {
    const requestId = `r${++n}`;
    tab.tell("Network.requestWillBeSent", { requestId, loaderId, type, frameId: "main", request: { url } });
    for (const to of ledTo) tab.tell("Network.requestWillBeSent", { requestId, loaderId, type, frameId: "main", request: { url: to }, redirectResponse: { status: 302 } });
    tab.tell("Network.loadingFailed", { requestId, errorText: error, canceled: false });
  };
  // The tab's earlier page lost 2,000 pictures.
  tab.tell("Page.frameNavigated", { frame: { id: "main", loaderId: "before", url: `${address}before` } });
  for (let i = 0; i < 2_000; i++) lose("Image", `${address}before/${i}.png`, { loaderId: "before" });
  tab.tell("Page.frameNavigated", { frame: { id: "main", loaderId: "page", url: address } });
  const logo = `${address}logo.svg`;
  lose("Image", logo, { ledTo: [`${address}img/logo.svg`] });
  const told = { picture: logo, last: `${address}img/logo.svg`, error: "net::ERR_CONNECTION_CLOSED" };
  assert.deepEqual(lostPictures(tab.answer, [logo]), [told]);
  assert.deepEqual(pictureLostUnder(lostPictures(tab.answer, [logo])), told);
  // A sheet that a redirect led on is kept by where it was led, as before.
  lose("Stylesheet", `${address}a.css`, { ledTo: [`${address}b.css`] });
  assert.deepEqual(lostSheets(tab.answer), [{ sheet: `${address}b.css`, error: "net::ERR_CONNECTION_CLOSED" }]);
  // The page asks for the logo again, which fails in another way, and for
  // another picture again and again: each is kept once, with its first error.
  lose("Image", logo, { error: "net::ERR_EMPTY_RESPONSE" });
  for (let i = 0; i < 3_000; i++) lose("Image", `${address}spinner.gif`, { error: "net::ERR_EMPTY_RESPONSE" });
  assert.deepEqual(lostPictures(tab.answer, [logo]), [told]);
  assert.equal(tab.answer.picturesFailed.filter((one) => one.picture === `${address}spinner.gif`).length, 1);
  // A picture that fails in another way and then, asked for again, with one
  // of the five errors is kept once, with that error, which stops the run;
  // the same for a style sheet. One of the five after another of them
  // leaves the first.
  CLOSED_UNDER.forEach((error, i) => {
    const mark = `${address}mark/${i}.svg`;
    lose("Image", mark, { error: "net::ERR_EMPTY_RESPONSE" });
    lose("Image", mark, { error });
    assert.deepEqual(lostPictures(tab.answer, [mark]), [{ picture: mark, error }], error);
    assert.deepEqual(pictureLostUnder(lostPictures(tab.answer, [mark])), { picture: mark, error }, error);
  });
  lose("Image", logo, { error: "net::ERR_NETWORK_CHANGED" });
  assert.deepEqual(lostPictures(tab.answer, [logo]), [told], "the first of the five errors stays");
  lose("Stylesheet", `${address}a/site.css`, { error: "net::ERR_EMPTY_RESPONSE" });
  lose("Stylesheet", `${address}a/site.css`, { error: "net::ERR_CONNECTION_CLOSED" });
  assert.deepEqual(sheetLostUnder(lostSheets(tab.answer)), { sheet: `${address}a/site.css`, error: "net::ERR_CONNECTION_CLOSED" });
  assert.equal(tab.answer.sheetsFailed.length, 2, "the sheet is kept once");
  // A frame inside the page has a document of its own (loader id "frame"),
  // and what it loses is kept apart from what the page loses at the same
  // address: the page's loss keeps its own error, which alone can stop the
  // run, whichever of the two came first.
  for (const [type, key, lost, under] of [
    ["Image", "picture", (at) => lostPictures(tab.answer, [at]), pictureLostUnder],
    ["Stylesheet", "sheet", (at) => lostSheets(tab.answer).filter((one) => one.sheet === at), sheetLostUnder],
  ]) {
    const at = (name) => `${address}docs/${name}.${key === "picture" ? "svg" : "css"}`;
    // The page loses it in another way, then a frame with one of the five.
    lose(type, at("page-first"), { error: "net::ERR_EMPTY_RESPONSE" });
    lose(type, at("page-first"), { loaderId: "frame" });
    assert.deepEqual(lost(at("page-first")), [{ [key]: at("page-first"), error: "net::ERR_EMPTY_RESPONSE" }], `${type}: the page's loss keeps its error after the frame's`);
    assert.equal(under(lost(at("page-first"))), null, `${type}: the frame's loss stops nothing`);
    // A frame loses it in another way, then the page with one of the five.
    lose(type, at("frame-first"), { error: "net::ERR_EMPTY_RESPONSE", loaderId: "frame" });
    lose(type, at("frame-first"));
    assert.deepEqual(under(lost(at("frame-first"))), { [key]: at("frame-first"), error: "net::ERR_CONNECTION_CLOSED" }, `${type}: the page's loss after the frame's stops the run`);
    // A frame loses it with one of the five, then the page in another way.
    lose(type, at("frame-four"), { loaderId: "frame" });
    lose(type, at("frame-four"), { error: "net::ERR_EMPTY_RESPONSE" });
    assert.deepEqual(lost(at("frame-four")), [{ [key]: at("frame-four"), error: "net::ERR_EMPTY_RESPONSE" }], `${type}: the page's loss is told with its own error`);
    assert.equal(under(lost(at("frame-four"))), null, `${type}: the frame's loss of the five stops nothing`);
    const list = key === "picture" ? tab.answer.picturesFailed : tab.answer.sheetsFailed;
    assert.deepEqual(list.filter((one) => one[key].startsWith(`${address}docs/`)).map((one) => [one[key].slice(address.length), one.document]), ["page-first", "frame-first", "frame-four"].flatMap((name) => {
      const file = at(name).slice(address.length);
      return name === "page-first" ? [[file, "page"], [file, "frame"]] : [[file, "frame"], [file, "page"]];
    }), `${type}: each address kept once a document`);
  }
  // 10,000 more pictures of the page are lost after the logo's.
  for (let i = 0; i < 10_000; i++) lose("Image", `${address}p/${i}.png`);
  assert.deepEqual(pictureLostUnder(lostPictures(tab.answer, [logo])), told, "the logo's picture lost before 10,000 more");
  assert.equal(tab.answer.picturesFailed.length, 2_000, "what the tab keeps has its bound");
  // With the list full of the page's own, the picture asked for again and
  // again takes one of the five errors in its own place, and nothing is
  // added or dropped.
  const spinner = tab.answer.picturesFailed.findIndex((one) => one.picture === `${address}spinner.gif`);
  const kept = tab.answer.picturesFailed.slice();
  lose("Image", `${address}spinner.gif`, { error: "net::ERR_CERT_VERIFIER_CHANGED" });
  assert.deepEqual(tab.answer.picturesFailed[spinner], { picture: `${address}spinner.gif`, document: "page", error: "net::ERR_CERT_VERIFIER_CHANGED" });
  assert.deepEqual(tab.answer.picturesFailed.map((one) => one.picture), kept.map((one) => one.picture), "the same pictures in the same places");
  assert.equal(tab.answer.picturesFailed.filter((one) => one.document === "before").length, 0, "those of the page the tab left went first");
  // A sheet the page lost and then asked for again in the same document and
  // got (see chrome.js takeBack) is taken back, whatever its error, at the
  // address the page gave or the one a redirect led it to. One answered with
  // a status of 400 or more, one a frame got, one asked for as a script and
  // one still on its way take nothing back; nor does a logo's picture got
  // again, as whether the page shows it tells (see lostPictures).
  const get = (type, url, { status = 200, loaderId = "page", ledTo = [], finished = true } = {}) => {
    const requestId = `r${++n}`;
    tab.tell("Network.requestWillBeSent", { requestId, loaderId, type, frameId: "main", request: { url } });
    for (const to of ledTo) tab.tell("Network.requestWillBeSent", { requestId, loaderId, type, frameId: "main", request: { url: to }, redirectResponse: { status: 302 } });
    if (!finished) return;
    tab.tell("Network.responseReceived", { requestId, loaderId, type, frameId: "main", response: { url: ledTo.length ? ledTo[ledTo.length - 1] : url, status } });
    tab.tell("Network.loadingFinished", { requestId });
  };
  const again = (name) => `${address}again/${name}.css`;
  const back = () => lostSheets(tab.answer).filter(({ sheet }) => sheet.startsWith(`${address}again/`));
  lose("Stylesheet", again("four"));
  assert.deepEqual(sheetLostUnder(back()), { sheet: again("four"), error: "net::ERR_CONNECTION_CLOSED" }, "lost, it stops the run");
  get("Stylesheet", again("four"));
  assert.deepEqual(back(), [], "got again, it is taken back");
  lose("Stylesheet", again("other"), { error: "net::ERR_EMPTY_RESPONSE" });
  get("Stylesheet", again("other"), { status: 304 });
  lose("Stylesheet", again("led"), { ledTo: [again("led-on")] });
  get("Stylesheet", again("led"), { ledTo: [again("led-on")] });
  lose("Stylesheet", again("first"));
  get("Stylesheet", again("first"), { ledTo: [again("first-on")] });
  assert.deepEqual(back(), [], "taken back in another way, after a redirect and at the address the page gave");
  for (const [name, how] of [["400", { status: 400 }], ["404", { status: 404 }], ["frame", { loaderId: "frame" }], ["on-its-way", { finished: false }]]) {
    lose("Stylesheet", again(name));
    get("Stylesheet", again(name), how);
  }
  lose("Stylesheet", again("script"));
  get("Script", again("script"));
  assert.deepEqual(back(), ["400", "404", "frame", "on-its-way", "script"].map((name) => ({ sheet: again(name), error: "net::ERR_CONNECTION_CLOSED" })));
  get("Image", logo);
  assert.deepEqual(lostPictures(tab.answer, [logo]), [told], "a picture got again is told by whether the page shows it");
  // Once the kit has begun to read the page (see chrome.js markRead), a
  // sheet the page gets takes back no loss for that read, one asked for
  // after the mark as one still on its way at it; each takes its loss back
  // as the next read of the page begins, which has it. A loss of it that
  // comes after it came is kept, with that loss's error.
  const { markRead } = require("../skills/easybrandkit/scripts/lib/chrome");
  const late = (name) => `${address}read/${name}.css`;
  const lateLost = () => lostSheets(tab.answer).filter(({ sheet }) => sheet.startsWith(`${address}read/`));
  lose("Stylesheet", late("after"));
  lose("Stylesheet", late("under-way"));
  tab.tell("Network.requestWillBeSent", { requestId: "under-way", loaderId: "page", type: "Stylesheet", frameId: "main", request: { url: late("under-way") } });
  markRead(tab.answer);
  get("Stylesheet", late("after"));
  tab.tell("Network.responseReceived", { requestId: "under-way", loaderId: "page", type: "Stylesheet", frameId: "main", response: { url: late("under-way"), status: 200 } });
  tab.tell("Network.loadingFinished", { requestId: "under-way" });
  assert.deepEqual(sheetLostUnder(lateLost()), { sheet: late("after"), error: "net::ERR_CONNECTION_CLOSED" }, "got once the page is read, it still stops the run");
  assert.deepEqual(lateLost(), [late("after"), late("under-way")].map((sheet) => ({ sheet, error: "net::ERR_CONNECTION_CLOSED" })), "on its way as the page is read, it still stops the run");
  markRead(tab.answer);
  assert.deepEqual(lateLost(), [], "the next read of the page has them");
  lose("Stylesheet", late("lost-after"), { error: "net::ERR_EMPTY_RESPONSE" });
  markRead(tab.answer);
  get("Stylesheet", late("lost-after"));
  lose("Stylesheet", late("lost-after"));
  markRead(tab.answer);
  assert.deepEqual(lateLost(), [{ sheet: late("lost-after"), error: "net::ERR_CONNECTION_CLOSED" }], "a loss after it came is kept, with its error");
  // Lost with one of the five, got once the page is read and then lost
  // again: the read under way, made without it, is still told its first
  // loss, by the rule for an address lost again, and stops the run; the
  // next read, which began after it came, is told the losses after it came
  // alone, by the same rule, so one in another way is a note. Got again
  // after those, the next read has it.
  const lostOf = (name) => lateLost().filter(({ sheet }) => sheet === late(name));
  for (const [name, after, next] of [
    ["empty", ["net::ERR_EMPTY_RESPONSE"], "net::ERR_EMPTY_RESPONSE"],
    ["empty-four", ["net::ERR_EMPTY_RESPONSE", "net::ERR_NETWORK_CHANGED"], "net::ERR_NETWORK_CHANGED"],
    ["four-empty", ["net::ERR_NETWORK_CHANGED", "net::ERR_EMPTY_RESPONSE"], "net::ERR_NETWORK_CHANGED"],
    ["got-again", ["net::ERR_EMPTY_RESPONSE", "got"], null],
  ]) {
    lose("Stylesheet", late(name));
    markRead(tab.answer);
    get("Stylesheet", late(name));
    for (const error of after) {
      if (error === "got") get("Stylesheet", late(name));
      else lose("Stylesheet", late(name), { error });
    }
    assert.deepEqual(sheetLostUnder(lostOf(name)), { sheet: late(name), error: "net::ERR_CONNECTION_CLOSED" }, `${name}: the read under way stops the run on the first loss`);
    markRead(tab.answer);
    assert.deepEqual(lostOf(name), next ? [{ sheet: late(name), error: next }] : [], `${name}: what the next read is told`);
  }
  // A request of another document than the page marked as read takes its
  // loss back at once, as on a menu page read with --facts that the tab has
  // opened since: that page's text is read after it came.
  markRead(tab.answer);
  tab.tell("Page.frameNavigated", { frame: { id: "main", loaderId: "menu", url: `${address}pricing` } });
  lose("Stylesheet", `${address}pricing.css`, { loaderId: "menu" });
  assert.deepEqual(sheetLostUnder(lostSheets(tab.answer)), { sheet: `${address}pricing.css`, error: "net::ERR_CONNECTION_CLOSED" }, "lost on the menu page");
  get("Stylesheet", `${address}pricing.css`, { loaderId: "menu" });
  assert.deepEqual(lostSheets(tab.answer), [], "got again on the menu page before it is marked as read, it is taken back at once");
  markRead(tab.answer);
  assert.deepEqual(lostSheets(tab.answer), [], "and the menu page's read has it");
  assert.deepEqual(tab.unexpected, []);
});

// The scripts of the page and the data its scripts ask for (Fetch and XHR),
// with a stand-in tab and the kit's own watchAnswer: those the browser lost
// as their connections were closed under it are kept, each address once a
// document, and told for the page the tab shows; those lost in another way,
// given up (canceled) or of a frame inside the page are not. Read for the
// page's facts, its style sheets lost so come with them. The notes name the
// first three by address and count the rest, and say to run it again.
test("the kit keeps the scripts and data of the page the browser lost as their connections were closed under it, but not one the page then got on a later ask of the same before the kit read the page, and its notes name them and say to run it again", { timeout: 30_000 }, async () => {
  const { lostScripts, lostScriptNotes, lostForFacts } = require("../skills/easybrandkit/scripts/lib/chrome");
  const address = "https://acme.example/";
  const tab = await openingTab(address);
  let n = 0;
  const lose = (type, url, { error = "net::ERR_CONNECTION_CLOSED", loaderId = "page", canceled = false, asked = {} } = {}) => {
    const requestId = `r${++n}`;
    tab.tell("Network.requestWillBeSent", { requestId, loaderId, type, frameId: "main", request: { url, ...asked } });
    tab.tell("Network.loadingFailed", { requestId, errorText: error, canceled });
  };
  tab.tell("Page.frameNavigated", { frame: { id: "main", loaderId: "before", url: `${address}before` } });
  lose("Script", `${address}before.js`, { loaderId: "before" });
  tab.tell("Page.frameNavigated", { frame: { id: "main", loaderId: "page", url: address } });
  lose("Script", `${address}app.js`);
  lose("Script", `${address}app.js`, { error: "net::ERR_NETWORK_CHANGED" });
  lose("Fetch", `${address}api/brand.json`, { error: "net::ERR_SOCKET_NOT_CONNECTED" });
  lose("XHR", `${address}api/plans.json`, { error: "net::ERR_CERT_VERIFIER_CHANGED" });
  lose("Script", `${address}gone.js`, { error: "net::ERR_EMPTY_RESPONSE" });
  lose("Fetch", `${address}api/gone.json`, { error: "net::ERR_CONNECTION_REFUSED" });
  lose("Script", `${address}left.js`, { canceled: true });
  lose("Fetch", `${address}api/frame.json`, { loaderId: "frame" });
  lose("Stylesheet", `${address}site.css`);
  lose("Stylesheet", `${address}other.css`, { error: "net::ERR_EMPTY_RESPONSE" });
  lose("Font", `${address}font.woff2`);
  const scripts = lostScripts(tab.answer);
  assert.deepEqual(scripts, [
    { kind: "script", file: `${address}app.js`, error: "net::ERR_CONNECTION_CLOSED" },
    { kind: "data", file: `${address}api/brand.json`, error: "net::ERR_SOCKET_NOT_CONNECTED" },
    { kind: "data", file: `${address}api/plans.json`, error: "net::ERR_CERT_VERIFIER_CHANGED" },
  ]);
  assert.deepEqual(lostForFacts(tab.answer), [{ kind: "style sheet", file: `${address}site.css`, error: "net::ERR_CONNECTION_CLOSED" }, ...scripts]);
  const more = [1, 2].map((i) => ({ kind: "data", file: `${address}z/${i}.json`, error: "net::ERR_CONNECTION_CLOSED" }));
  assert.deepEqual(lostScriptNotes([...scripts, ...more], address), [
    `The data ${address}api/brand.json that a script of ${address} asked for did not load, as its connection was closed under the browser (net::ERR_SOCKET_NOT_CONNECTED), so the kit may lack what the script makes of it, as a logo, colors or words. Run it again.`,
    `The data ${address}api/plans.json that a script of ${address} asked for did not load, as its connection was closed under the browser (net::ERR_CERT_VERIFIER_CHANGED), so the kit may lack what the script makes of it, as a logo, colors or words. Run it again.`,
    `The script ${address}app.js of ${address} did not load, as its connection was closed under the browser (net::ERR_CONNECTION_CLOSED), so the kit may lack what that script puts on the page, as a logo, colors or words. Run it again.`,
    `2 more scripts or data of ${address} did not load so either.`,
  ]);
  assert.deepEqual(lostScriptNotes(more.slice(1), address).length, 1);
  assert.deepEqual(lostScriptNotes([...scripts, more[0]], address).slice(3), [`1 more script or data of ${address} did not load so either.`]);
  // A script or data the page lost and then asked for again in the same
  // document and got (see chrome.js takeBack) is taken back, data asked for
  // with fetch and then by XHR too, also when a redirect led the later
  // request on; so is a style sheet read for the page's facts. One answered
  // with a status of 400 or more, one a frame got, one asked for as another
  // kind and one still on its way take nothing back.
  const get = (type, url, { status = 200, loaderId = "page", ledTo = [], finished = true, asked = {} } = {}) => {
    const requestId = `r${++n}`;
    tab.tell("Network.requestWillBeSent", { requestId, loaderId, type, frameId: "main", request: { url, ...asked } });
    for (const to of ledTo) tab.tell("Network.requestWillBeSent", { requestId, loaderId, type, frameId: "main", request: { url: to }, redirectResponse: { status: 302 } });
    if (!finished) return;
    tab.tell("Network.responseReceived", { requestId, loaderId, type, frameId: "main", response: { url: ledTo.length ? ledTo[ledTo.length - 1] : url, status } });
    tab.tell("Network.loadingFinished", { requestId });
  };
  const again = `${address}again/`;
  lose("Script", `${again}app.js`);
  lose("Fetch", `${again}brand.json`);
  lose("XHR", `${again}plans.json`);
  lose("Stylesheet", `${again}facts.css`);
  get("Script", `${again}app.js`);
  get("XHR", `${again}brand.json`);
  get("XHR", `${again}plans.json`, { ledTo: [`${again}plans/2.json`] });
  get("Stylesheet", `${again}facts.css`);
  for (const [name, how] of [["400.js", { status: 400 }], ["404.js", { status: 404 }], ["frame.js", { loaderId: "frame" }], ["on-its-way.js", { finished: false }]]) {
    lose("Script", `${again}${name}`);
    get("Script", `${again}${name}`, how);
  }
  lose("Script", `${again}kind.js`);
  get("Fetch", `${again}kind.js`);
  lose("Fetch", `${again}kind.json`);
  get("Script", `${again}kind.json`);
  const kept = ["400.js", "404.js", "frame.js", "on-its-way.js", "kind.js"].map((name) => ({ kind: "script", file: `${again}${name}`, error: "net::ERR_CONNECTION_CLOSED" }));
  kept.push({ kind: "data", file: `${again}kind.json`, error: "net::ERR_CONNECTION_CLOSED" });
  assert.deepEqual(lostScripts(tab.answer).filter(({ file }) => file.startsWith(again)), kept);
  assert.deepEqual(lostForFacts(tab.answer).filter(({ file }) => file.startsWith(again)), kept);
  // Data is taken back only by a later request that asks the same at its
  // address, with the same method and the same body (see chrome.js askOf):
  // at an address that answers every question of a page, as one of GraphQL
  // does, a question answered takes back no other question's loss, and an
  // address that lost two questions is told once, with its first loss, until
  // both came. A body Chrome does not give is the same as no other.
  const asks = `${address}asks/`;
  const post = (body, more = {}) => ({ asked: { method: "POST", hasPostData: true, ...(body === null ? {} : { postData: body }) }, ...more });
  const askedAt = (name, error = "net::ERR_CONNECTION_CLOSED") => ({ kind: "data", file: `${asks}${name}`, error });
  const asked = () => lostScripts(tab.answer).filter(({ file }) => file.startsWith(asks));
  lose("Fetch", `${asks}graphql`, post("{ brand { logo } }"));
  get("Fetch", `${asks}graphql`, post("{ cart { count } }"));
  lose("Fetch", `${asks}same`, post("{ brand { logo } }"));
  get("XHR", `${asks}same`, post("{ brand { logo } }"));
  lose("Fetch", `${asks}get`);
  get("Fetch", `${asks}get`, post(""));
  lose("Fetch", `${asks}post`, post(""));
  get("Fetch", `${asks}post`);
  lose("Fetch", `${asks}put`, { asked: { method: "PUT", hasPostData: true, postData: "{ brand { logo } }" } });
  get("Fetch", `${asks}put`, post("{ brand { logo } }"));
  lose("XHR", `${asks}unseen`, post(null));
  get("XHR", `${asks}unseen`, post(null));
  // A redirect's next request, of which Chrome gives no body here, is known
  // by what the page asked.
  lose("Fetch", `${asks}led`, post("{ brand { logo } }"));
  get("Fetch", `${asks}led`, post("{ brand { logo } }", { ledTo: [`${asks}led/2`] }));
  lose("Fetch", `${asks}two`, post("{ brand { logo } }"));
  lose("Fetch", `${asks}two`, post("{ cart { count } }", { error: "net::ERR_NETWORK_CHANGED" }));
  assert.deepEqual(asked(), [askedAt("graphql"), askedAt("get"), askedAt("post"), askedAt("put"), askedAt("unseen"), askedAt("two")]);
  get("Fetch", `${asks}two`, post("{ brand { logo } }"));
  assert.deepEqual(asked(), [askedAt("graphql"), askedAt("get"), askedAt("post"), askedAt("put"), askedAt("unseen"), askedAt("two", "net::ERR_NETWORK_CHANGED")]);
  assert.deepEqual(lostForFacts(tab.answer).filter(({ file }) => file.startsWith(asks)), asked());
  get("Fetch", `${asks}two`, post("{ cart { count } }"));
  assert.deepEqual(asked().map(({ file }) => file.slice(asks.length)), ["graphql", "get", "post", "put", "unseen"], "each question of the address got again");
  // Got once the kit has begun to read the page (see chrome.js markRead),
  // data takes back no loss for that read; it does as the next read begins.
  const { markRead } = require("../skills/easybrandkit/scripts/lib/chrome");
  lose("Fetch", `${asks}late`, post("{ brand { logo } }"));
  markRead(tab.answer);
  get("Fetch", `${asks}late`, post("{ brand { logo } }"));
  assert.deepEqual(asked().filter(({ file }) => file.endsWith("late")), [askedAt("late")], "got once the page is read");
  markRead(tab.answer);
  assert.deepEqual(asked().filter(({ file }) => file.endsWith("late")), [], "the next read has it");
  assert.deepEqual(tab.unexpected, []);
  // The README's Limits quote such a note as the kit writes it.
  const readme = fs.readFileSync(path.join(__dirname, "..", "README.md"), "utf8").replace(/\s+/g, " ");
  const [note] = lostScriptNotes([{ kind: "script", file: "https://acme.com/app.js", error: "net::ERR_CONNECTION_CLOSED" }], "https://acme.com/");
  assert.ok(readme.includes(`as in \`${note}\``), note);
});

// A page's text read for its facts (see facts.js readModel) is read from a
// mark of its own (see chrome.js markRead), with a stand-in tab and the
// kit's own watchAnswer. The home page's script, lost and then got again
// once the kit's read for the brand had begun, is still lost for the brand,
// but the home page's text, read after it came, is read with it: no page is
// named as read without it. The same for a script the page gets as the kit
// settles it for its text, as it opens the page's closed details or reads
// its figures for the last time, which came before the text was read: with
// the mark before the kit settled the page, the page was named as read
// without it. Data a page gets while its text is read takes back no loss
// for that text, which was read without it.
test("a page's text read with --facts takes back the loss of a file that came before its text was read, after the read for the brand, and not of one that came while it was read", { timeout: 30_000 }, async (t) => {
  const { lostScripts, markRead } = require("../skills/easybrandkit/scripts/lib/chrome");
  const { readFactPages } = require("../skills/easybrandkit/scripts/lib/facts");
  t.mock.method(dns.promises, "lookup", async () => [{ address: "93.184.216.34", family: 4 }]);
  const address = "https://acme.example/";
  let n = 0;
  const lose = (tab, type, url) => {
    const requestId = `r${++n}`;
    tab.tell("Network.requestWillBeSent", { requestId, loaderId: "page", type, frameId: "main", request: { url } });
    tab.tell("Network.loadingFailed", { requestId, errorText: "net::ERR_CONNECTION_CLOSED", canceled: false });
  };
  const get = (tab, type, url) => {
    const requestId = `r${++n}`;
    tab.tell("Network.requestWillBeSent", { requestId, loaderId: "page", type, frameId: "main", request: { url } });
    tab.tell("Network.responseReceived", { requestId, loaderId: "page", type, frameId: "main", response: { url, status: 200 } });
    tab.tell("Network.loadingFinished", { requestId });
  };
  // A tab on the home page, whose text, as the kit reads it, has no link to
  // another page. Each step of the read is added to the tab's steps and told
  // to at with its number: "settle", as the kit finishes the page's
  // animations and opens its closed details, "figures", each time it reads
  // the page's figures to see them hold still, and "text", as it reads the
  // page's text.
  const home = async (at = () => {}) => {
    const tab = await openingTab(address);
    pageComes(tab, address, "page");
    tab.answers["Page.createIsolatedWorld"] = async () => ({ executionContextId: 7 });
    tab.steps = [];
    tab.answers["Runtime.evaluate"] = async ({ expression }) => {
      const step = expression.includes("const SKIP") ? "text" : expression.includes("details:not([open])") ? "settle" : "figures";
      tab.steps.push(step);
      at(tab, step, tab.steps.length);
      if (step !== "text") return { result: { value: "" } };
      return { result: { value: { url: address, title: "Acme", description: "", lang: "en", canonical: "", jsonLd: [], tree: { tag: "body", block: 1, kids: ["We ship in 3 days."] } } } };
    };
    return tab;
  };
  const read = await home();
  lose(read, "Script", `${address}app.js`);
  markRead(read.answer);
  get(read, "Script", `${address}app.js`);
  assert.deepEqual(lostScripts(read.answer), [{ kind: "script", file: `${address}app.js`, error: "net::ERR_CONNECTION_CLOSED" }], "lost for the brand");
  const facts = await readFactPages(read, address, () => {});
  assert.deepEqual(facts.pages.map(({ role, url }) => [role, url]), [["home", address]]);
  assert.deepEqual(facts.lost, [], "the home page's text was read with it");
  // The kit settles the page once, reads its figures twice, as the stand-in's
  // do not change, and then reads its text.
  const steps = ["settle", "figures", "figures", "text"];
  assert.deepEqual(read.steps, steps);
  const settled = [];
  for (const [when, at] of [["as the kit opened its closed details", 1], ["as the kit read its figures for the last time", 3]]) {
    const settling = await home((tab, step, nth) => nth === at && get(tab, "Script", `${address}app.js`));
    lose(settling, "Script", `${address}app.js`);
    markRead(settling.answer);
    const after = await readFactPages(settling, address, () => {});
    assert.deepEqual(settling.steps, steps);
    assert.deepEqual(after.pages.map(({ role, url }) => [role, url]), [["home", address]]);
    assert.deepEqual(after.lost, [], `got ${when}, before the text was read`);
    settled.push(settling);
  }
  const during = await home((tab, step) => step === "text" && get(tab, "Fetch", `${address}brand.json`));
  lose(during, "Fetch", `${address}brand.json`);
  const late = await readFactPages(during, address, () => {});
  assert.deepEqual(during.steps, steps);
  assert.deepEqual(late.pages.map(({ role, url }) => [role, url]), [["home", address]]);
  assert.deepEqual(late.lost, [{ role: "home", url: address, files: [{ kind: "data", file: `${address}brand.json`, error: "net::ERR_CONNECTION_CLOSED" }], more: 0 }], "got while the text was read");
  assert.deepEqual([...read.unexpected, ...settled.flatMap((tab) => tab.unexpected), ...during.unexpected], []);
});

// The same with a real browser and the whole kit. The site answers its page
// on a connection it then closes, so the page's style sheet comes on a
// connection of its own. Served, the sheet gives the kit its fonts and
// colors. Its connections ended during their handshake, which the browser
// tells as net::ERR_CONNECTION_CLOSED: no kit, and the earlier kit stays.
// Its request taken and its connection ended, which the browser tells as
// net::ERR_EMPTY_RESPONSE: the kit, read without the sheet, with a note
// that names it. Answered 404: the kit, with no note, as every visitor gets
// that page.
test("a page whose style sheet's connection is closed under the browser gives no kit and says to try again, one whose sheet fails in another way gives the kit with a note, and one whose sheet answers 404 gives the kit", { skip: noBrowser || (process.platform === "win32" && "a shell script stands in for the browser") || (!openssl && "no openssl to make the test site's certificate"), timeout: 240_000 }, async (t) => {
  const https = require("node:https");
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const made = spawnSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", "key.pem", "-out", "cert.pem", "-days", "2", "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1"], { cwd: parent, encoding: "utf8" });
  assert.equal(made.status, 0, made.stderr);
  const page = `<!doctype html><html><head><title>Acme</title><link rel="stylesheet" href="/style.css"></head><body>
    <header><a href="/">${svg("rgb(255,0,0)", 120, 30)}</a></header>
    <main><h1>Email that sells</h1><a class="cta" href="/start">Start free</a><p>Plain words about the product.</p></main>
    <footer><a href="/">${svg("rgb(0,160,0)", 120, 30)}</a></footer></body></html>`;
  const sheet = `body{margin:0;font-family:"Acme Sans",Georgia,serif;background:rgb(250,245,230)}
    header{height:80px;background:rgb(29,36,62);display:flex;align-items:center;padding-left:20px}
    h1{font-family:"Acme Display",Impact,sans-serif;color:rgb(120,20,160)}
    a.cta{display:inline-block;width:180px;height:44px;background:rgb(15,118,110);color:rgb(255,255,255)}
    footer{height:200px;background:rgb(29,36,62)}`;
  // served, cut (each connection after the page's ended at once), taken
  // (the sheet's request taken and its connection ended) or missing (404).
  let sheetIs = "served";
  let connections = 0;
  const server = https.createServer({ key: fs.readFileSync(path.join(parent, "key.pem")), cert: fs.readFileSync(path.join(parent, "cert.pem")) }, (req, res) => {
    if (req.url === "/") return res.writeHead(200, { "content-type": "text/html", connection: "close" }).end(page);
    if (req.url !== "/style.css") return res.writeHead(404).end();
    if (sheetIs === "taken") return req.socket.destroy();
    if (sheetIs === "missing") return res.writeHead(404, { "content-type": "text/css" }).end("");
    res.writeHead(200, { "content-type": "text/css" }).end(sheet);
  });
  server.on("connection", (socket) => {
    connections++;
    if (sheetIs === "cut" && connections > 1) socket.destroy();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const address = `https://127.0.0.1:${server.address().port}/`;
  // The browser takes the certificate as a machine that trusts it would.
  useRelay(t, parent, {}, ["--ignore-certificate-errors"]);
  const run = (is, dir) => {
    sheetIs = is;
    connections = 0;
    return makeKit(address, { dir, stores: false });
  };
  const served = await run("served", path.join(parent, "served"));
  assert.deepEqual(served.kit.fonts, { heading: "Acme Display", body: "Acme Sans" }, "the sheet gives the page its fonts");
  assert.ok(served.kit.colors.some((color) => color.hex === "#0f766e"), JSON.stringify(served.kit.colors));
  assert.deepEqual(served.kit.notes, []);
  const dir = path.join(parent, "kit");
  writeFiles(dir, EARLIER);
  const before = filesOf(dir);
  await assert.rejects(run("cut", dir), (err) => err.message === `${address} lost its style sheet ${address}style.css while it was read (net::ERR_CONNECTION_CLOSED), so no kit was made: the fonts and colors it sets would be missing from the kit. Try again, or check the page in a normal browser.` && err.earlierKit === dir);
  assert.deepEqual(filesOf(dir), before);
  const taken = await run("taken", path.join(parent, "taken"));
  assert.deepEqual(taken.kit.notes, [`The style sheet ${address}style.css of ${address} did not load (net::ERR_EMPTY_RESPONSE), so fonts and colors it sets may be missing from the kit.`]);
  const missing = await run("missing", path.join(parent, "missing"));
  assert.deepEqual(missing.kit.notes, []);
  assert.notDeepEqual(missing.kit.fonts, served.kit.fonts, "a page without its sheet has other fonts");
});

// The same for the picture of a logo, with a real browser and the whole kit.
// The site answers its page on a connection it then closes, so the picture
// of the header's logo comes on a connection of its own. Served, it gives
// the kit that logo and its color. Its connections ended during their
// handshake, which the browser tells as net::ERR_CONNECTION_CLOSED: no kit,
// and the earlier kit stays, where the kit was made without that logo and
// its color, with no word of either. Its request taken and its connection
// ended, net::ERR_EMPTY_RESPONSE: the kit without that logo, with a note
// that names its picture. Answered 404: the kit without that logo and no
// note, as every visitor gets that answer.
test("a page whose logo's picture has its connection closed under the browser gives no kit and says to try again, one whose logo's picture fails in another way gives the kit with a note, and one whose picture answers 404 gives the kit without that logo", { skip: noBrowser || (process.platform === "win32" && "a shell script stands in for the browser") || (!openssl && "no openssl to make the test site's certificate"), timeout: 240_000 }, async (t) => {
  const https = require("node:https");
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const made = spawnSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", "key.pem", "-out", "cert.pem", "-days", "2", "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1"], { cwd: parent, encoding: "utf8" });
  assert.equal(made.status, 0, made.stderr);
  const page = `<!doctype html><html><head><title>Acme</title><style>
    body{margin:0;background:#fff} header{height:60px;display:flex;align-items:center;padding-left:20px}
    main{height:1400px} footer{height:200px;background:rgb(29,36,62);display:flex;align-items:center;padding-left:20px}
    </style></head><body>
    <header><a href="/"><img src="/logo.svg" alt="Acme" width="120" height="30"></a></header><main><h1>Acme</h1></main>
    <footer><a href="/">${svg("rgb(255,255,255)", 140, 36)}</a></footer></body></html>`;
  // served, cut (each connection after the page's ended at once), taken
  // (the picture's request taken and its connection ended) or missing (404).
  let pictureIs = "served";
  let connections = 0;
  const server = https.createServer({ key: fs.readFileSync(path.join(parent, "key.pem")), cert: fs.readFileSync(path.join(parent, "cert.pem")) }, (req, res) => {
    if (req.url === "/") return res.writeHead(200, { "content-type": "text/html", connection: "close" }).end(page);
    if (req.url !== "/logo.svg") return res.writeHead(404).end();
    if (pictureIs === "taken") return req.socket.destroy();
    if (pictureIs === "missing") return res.writeHead(404, { "content-type": "image/svg+xml" }).end("");
    res.writeHead(200, { "content-type": "image/svg+xml" }).end(svg("rgb(255,0,0)", 120, 30));
  });
  server.on("connection", (socket) => {
    connections++;
    if (pictureIs === "cut" && connections > 1) socket.destroy();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const address = `https://127.0.0.1:${server.address().port}/`;
  // The browser takes the certificate as a machine that trusts it would.
  useRelay(t, parent, {}, ["--ignore-certificate-errors"]);
  const run = (is, dir) => {
    pictureIs = is;
    connections = 0;
    return makeKit(address, { dir, stores: false });
  };
  const where = (kit) => kit.logos.map((logo) => logo.where);
  const served = await run("served", path.join(parent, "served"));
  assert.deepEqual(where(served.kit), ["header", "footer"]);
  assert.ok(served.kit.colors.some((color) => color.hex === "#ff0000"), JSON.stringify(served.kit.colors));
  assert.deepEqual(served.kit.notes, []);
  const dir = path.join(parent, "kit");
  writeFiles(dir, EARLIER);
  const before = filesOf(dir);
  await assert.rejects(run("cut", dir), (err) => err.message === `${address} lost its logo picture ${address}logo.svg while it was read (net::ERR_CONNECTION_CLOSED), so no kit was made: that logo would be missing from the kit. Try again, or check the page in a normal browser.`);
  assert.deepEqual(filesOf(dir), before);
  const taken = await run("taken", path.join(parent, "taken"));
  assert.deepEqual(where(taken.kit), ["footer"]);
  assert.deepEqual(taken.kit.notes, [`The logo picture ${address}logo.svg of ${address} did not load (net::ERR_EMPTY_RESPONSE), so that logo is not in the kit.`]);
  const missing = await run("missing", path.join(parent, "missing"));
  assert.deepEqual(where(missing.kit), ["footer"]);
  assert.deepEqual(missing.kit.notes, []);
});

// The same page with its header's picture at /logo.svg answering a redirect
// to /img/logo.svg, which the browser tells as the next request of the same
// one. Served there, the kit has both logos and the picture's color. Each
// connection after the redirect's ended at once: no kit, and the last line
// names the address the page gave. Its request at /img/logo.svg taken and
// its connection ended: the kit without that logo, and a note that names
// the address the page gave. And the page with 60 more pictures below its
// first screen, each connection after the page's ended at once, so that
// they are lost after the logo's: no kit, as for the logo's picture alone,
// where the kit kept the last 50 pictures that did not load and made a kit
// without the logo and its color in silence.
test("a logo's picture led on by a redirect, or lost before 60 more pictures, gives no kit when its connection is closed under the browser and a note when it fails in another way, told by the address the page gave it", { skip: noBrowser || (process.platform === "win32" && "a shell script stands in for the browser") || (!openssl && "no openssl to make the test site's certificate"), timeout: 240_000 }, async (t) => {
  const https = require("node:https");
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const made = spawnSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", "key.pem", "-out", "cert.pem", "-days", "2", "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1"], { cwd: parent, encoding: "utf8" });
  assert.equal(made.status, 0, made.stderr);
  const page = (more) => `<!doctype html><html><head><title>Acme</title><style>
    body{margin:0;background:#fff} header{height:60px;display:flex;align-items:center;padding-left:20px}
    main{height:1400px} footer{height:200px;background:rgb(29,36,62);display:flex;align-items:center;padding-left:20px}
    </style></head><body>
    <header><a href="/"><img src="/logo.svg" alt="Acme" width="120" height="30"></a></header><main><h1>Acme</h1>${more ? `<div style="height:1000px"></div>${Array.from({ length: 60 }, (_, i) => `<img src="/p${i}.png" width="10" height="10" alt="">`).join("")}` : ""}</main>
    <footer><a href="/">${svg("rgb(255,255,255)", 140, 36)}</a></footer></body></html>`;
  // served, cut or taken at /img/logo.svg after the redirect; many: the page
  // with 60 more pictures and no redirect, each connection after the page's
  // ended at once.
  let pictureIs = "served";
  let redirected = false;
  let connections = 0;
  const server = https.createServer({ key: fs.readFileSync(path.join(parent, "key.pem")), cert: fs.readFileSync(path.join(parent, "cert.pem")) }, (req, res) => {
    if (req.url === "/") return res.writeHead(200, { "content-type": "text/html", connection: "close" }).end(page(pictureIs === "many"));
    if (req.url === "/logo.svg" && pictureIs !== "many") {
      redirected = true;
      return res.writeHead(302, { location: "/img/logo.svg", connection: "close", "content-length": "0" }).end();
    }
    if (req.url !== "/img/logo.svg" && req.url !== "/logo.svg") return res.writeHead(404).end();
    if (pictureIs === "taken") return req.socket.destroy();
    res.writeHead(200, { "content-type": "image/svg+xml" }).end(svg("rgb(255,0,0)", 120, 30));
  });
  server.on("connection", (socket) => {
    connections++;
    if ((pictureIs === "cut" && redirected) || (pictureIs === "many" && connections > 1)) socket.destroy();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const address = `https://127.0.0.1:${server.address().port}/`;
  // The browser takes the certificate as a machine that trusts it would.
  useRelay(t, parent, {}, ["--ignore-certificate-errors"]);
  const run = (is, dir) => {
    pictureIs = is;
    redirected = false;
    connections = 0;
    return makeKit(address, { dir, stores: false });
  };
  const where = (kit) => kit.logos.map((logo) => logo.where);
  const served = await run("served", path.join(parent, "served"));
  assert.deepEqual(where(served.kit), ["header", "footer"]);
  assert.ok(served.kit.colors.some((color) => color.hex === "#ff0000"), JSON.stringify(served.kit.colors));
  assert.deepEqual(served.kit.notes, []);
  const stop = `${address} lost its logo picture ${address}logo.svg while it was read (net::ERR_CONNECTION_CLOSED), so no kit was made: that logo would be missing from the kit. Try again, or check the page in a normal browser.`;
  const dir = path.join(parent, "kit");
  writeFiles(dir, EARLIER);
  const before = filesOf(dir);
  await assert.rejects(run("cut", dir), (err) => err.message === stop);
  assert.deepEqual(filesOf(dir), before);
  const taken = await run("taken", path.join(parent, "taken"));
  assert.deepEqual(where(taken.kit), ["footer"]);
  assert.deepEqual(taken.kit.notes, [`The logo picture ${address}logo.svg of ${address} did not load (net::ERR_EMPTY_RESPONSE), so that logo is not in the kit.`]);
  await assert.rejects(run("many", dir), (err) => err.message === stop);
  assert.deepEqual(filesOf(dir), before);
});

// A page whose header and footer give one logo picture, the footer's marked
// lazy, as WordPress marks the pictures below a page's first screen: when
// the header's request fails, the browser asks for the picture again as the
// run walks the page. Served, the kit has the logo and its color. The
// header's request taken and its connection ended, which the browser tells
// as net::ERR_EMPTY_RESPONSE, and each connection after it ended at once, so
// that the footer's request ends with net::ERR_CONNECTION_CLOSED: no kit,
// and the earlier kit stays, where the kit kept the first error alone and
// made a kit without that logo, with a note that named that error. The
// header's request taken so and the footer's served: the kit has the logo,
// cut from the footer's copy, and its color, with no note, where it had no
// logo, a note that the picture did not load and one that no logo was found
// on the page itself (see logos.js captureLogos). Every request for it taken
// so: the kit has no logo, a note that names the picture, and one, as
// BRAND.md, that no logo was found in the page as it was read, not on the
// page itself, which would say that the page has none.
test("a logo's picture that fails in another way and then, asked for again by a lazy picture of the same address, has its connection closed under the browser gives no kit and says to try again, and one whose later request is served gives the kit that logo from the later copy, with no note, while one never served gives the kit without it and does not say that the page has no logo", { skip: noBrowser || (process.platform === "win32" && "a shell script stands in for the browser") || (!openssl && "no openssl to make the test site's certificate"), timeout: 240_000 }, async (t) => {
  const https = require("node:https");
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const made = spawnSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", "key.pem", "-out", "cert.pem", "-days", "2", "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1"], { cwd: parent, encoding: "utf8" });
  assert.equal(made.status, 0, made.stderr);
  const page = `<!doctype html><html><head><title>Acme</title><style>
    body{margin:0;background:#fff} header{height:60px;display:flex;align-items:center;padding-left:20px}
    main{height:6000px} footer{height:200px;background:rgb(29,36,62);display:flex;align-items:center;padding-left:20px}
    </style></head><body>
    <header><a href="/"><img src="/logo.svg" alt="Acme" width="120" height="30"></a></header><main><h1>Acme</h1></main>
    <footer><a href="/"><img src="/logo.svg" alt="Acme" width="120" height="30" loading="lazy"></a></footer></body></html>`;
  // served; cut: the first request for the picture taken and its
  // connection ended, and each connection after that one ended at once;
  // taken: the first request taken so, and every later one served; or lost:
  // every request for it taken so.
  let pictureIs = "served";
  let connections = 0;
  let asked = [];
  const server = https.createServer({ key: fs.readFileSync(path.join(parent, "key.pem")), cert: fs.readFileSync(path.join(parent, "cert.pem")) }, (req, res) => {
    asked.push(req.url);
    if (req.url === "/") return res.writeHead(200, { "content-type": "text/html", connection: "close" }).end(page);
    if (req.url !== "/logo.svg") return res.writeHead(404, { connection: "close" }).end();
    if (pictureIs === "cut" || pictureIs === "lost" || (pictureIs === "taken" && asked.filter((url) => url === "/logo.svg").length === 1)) return req.socket.destroy();
    res.writeHead(200, { "content-type": "image/svg+xml", connection: "close" }).end(svg("rgb(255,0,0)", 120, 30));
  });
  server.on("connection", (socket) => {
    connections++;
    if (pictureIs === "cut" && connections > 2) socket.destroy();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const address = `https://127.0.0.1:${server.address().port}/`;
  // The browser takes the certificate as a machine that trusts it would.
  useRelay(t, parent, {}, ["--ignore-certificate-errors"]);
  const run = (is, dir) => {
    pictureIs = is;
    connections = 0;
    asked = [];
    return makeKit(address, { dir, stores: false });
  };
  const served = await run("served", path.join(parent, "served"));
  assert.deepEqual(served.kit.logos.map((logo) => logo.where), ["header"]);
  assert.ok(served.kit.colors.some((color) => color.hex === "#ff0000"), JSON.stringify(served.kit.colors));
  assert.deepEqual(served.kit.notes, []);
  const dir = path.join(parent, "kit");
  writeFiles(dir, EARLIER);
  const before = filesOf(dir);
  await assert.rejects(run("cut", dir), (err) => err.message === `${address} lost its logo picture ${address}logo.svg while it was read (net::ERR_CONNECTION_CLOSED), so no kit was made: that logo would be missing from the kit. Try again, or check the page in a normal browser.` && err.earlierKit === dir);
  assert.deepEqual(filesOf(dir), before);
  assert.deepEqual(asked.filter((url) => url === "/logo.svg"), ["/logo.svg"], "the header's request was the one taken");
  const taken = await run("taken", path.join(parent, "taken"));
  assert.ok(asked.filter((url) => url === "/logo.svg").length > 1, "the footer's copy was asked for after the header's request was taken");
  assert.deepEqual(taken.kit.logos.map((logo) => logo.where), ["footer"]);
  assert.ok(taken.kit.colors.some((color) => color.hex === "#ff0000"), JSON.stringify(taken.kit.colors));
  assert.deepEqual(taken.kit.notes, []);
  const lost = await run("lost", path.join(parent, "lost"));
  assert.deepEqual(lost.kit.logos, []);
  assert.deepEqual(withoutBusyNotes(lost.kit.notes), ["No logo was found in the page as it was read.", `The logo picture ${address}logo.svg of ${address} did not load (net::ERR_EMPTY_RESPONSE), so that logo is not in the kit.`]);
  assert.match(fs.readFileSync(path.join(parent, "lost", "BRAND.md"), "utf8"), /\nNo logo found in the page as it was read\. /);
});

// The copies of a mark's picture file (see logos.js findLogos), with a
// stand-in tab: they are asked about only when the mark's own picture did
// not show, in their order, and the first whose picture is whole is cut out
// in its place. When none is whole, or the one taken gives no logo, the
// mark's address goes into unshown, so that its loss is told.
test("a logo whose own picture did not show is cut from the first copy of its picture file whose picture is whole, and is told as not shown when no copy gives it", async () => {
  const { captureLogos } = require("../skills/easybrandkit/scripts/lib/logos");
  const dir = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  try {
    // What each node's picture says: shown (the mark's own check) and whole
    // (a copy's), by backendNodeId.
    let shown = {};
    let whole = {};
    let asked = [];
    const cdp = {
      on() {},
      async send(method, params = {}) {
        if (method === "DOM.getDocument" || method === "Runtime.evaluate") return {};
        if (method === "Page.getFrameTree") return { frameTree: { frame: { id: "main" } } };
        if (method === "Page.createIsolatedWorld") return { executionContextId: 7 };
        if (method === "DOM.resolveNode") return { object: { objectId: `node-${params.backendNodeId}` } };
        if (method === "Page.getLayoutMetrics") return { cssLayoutViewport: { clientWidth: 1000, clientHeight: 800 }, cssVisualViewport: { pageY: 0 }, cssContentSize: { height: 800 } };
        // Each cut finds the mark drawn too small to be a logo.
        if (method === "DOM.getContentQuads") {
          asked.push(`cut ${params.backendNodeId}`);
          return { quads: [[0, 0, 4, 0, 4, 4, 0, 4]] };
        }
        if (method === "Runtime.callFunctionOn") {
          const node = Number(String(params.objectId).slice("node-".length));
          if (params.functionDeclaration === LOADED) {
            asked.push(`shown ${node}`);
            return { result: { value: shown[node] } };
          }
          if (/naturalWidth > 0/.test(params.functionDeclaration)) {
            asked.push(`whole ${node}`);
            return { result: { value: whole[node] } };
          }
          return { result: {} };
        }
        throw new Error(`the stand-in tab got a call it did not expect: ${method}`);
      },
    };
    const src = "https://acme.example/logo.svg";
    const at = (backendNodeId, where) => ({ kind: "img", where, x: 20, y: 20, w: 120, h: 30, src, alt: "Acme", background: "#ffffff", backendNodeId });
    const read = async () => {
      asked = [];
      const unshown = [];
      const logos = await captureLogos(cdp, [{ ...at(1, "header"), copies: [at(2, "footer"), at(3, "page")] }], dir, 1000, 800, unshown);
      return { logos: logos.length, unshown, asked };
    };
    // The first copy still on its way, the second whole: the second is cut.
    // It gives no logo here, so the mark is told as not shown.
    shown = { 1: false };
    whole = { 2: false, 3: true };
    assert.deepEqual(await read(), { logos: 0, unshown: [src], asked: ["shown 1", "whole 2", "whole 3", "cut 3"] });
    // No copy whole: none is cut.
    whole = { 2: false, 3: false };
    assert.deepEqual(await read(), { logos: 0, unshown: [src], asked: ["shown 1", "whole 2", "whole 3"] });
    // The mark's own picture shown: no copy is asked about, and the mark is
    // cut as it stands.
    shown = { 1: true };
    whole = { 2: true, 3: true };
    assert.deepEqual(await read(), { logos: 0, unshown: [], asked: ["shown 1", "cut 1"] });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// A page read in the place of the address given that loses a style sheet
// while it is read ends the run as the page read as given does, its last
// line naming what the address given did first and saying to try again. The
// address given is http on a name of its own whose port 80 closes its
// connections; its https page, served on the site's first connection, loses
// its sheet as each later connection is ended during its handshake.
test("a page read over https in the place of an http address that loses its style sheet while it is read ends the run with the whole last line, which says to try again", { skip: noBrowser || (process.platform === "win32" && "a shell script stands in for the browser") || (!openssl && "no openssl to make the test site's certificate"), timeout: 240_000 }, async (t) => {
  const https = require("node:https");
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const made = spawnSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", "key.pem", "-out", "cert.pem", "-days", "2", "-subj", "/CN=brand.test", "-addext", "subjectAltName=DNS:brand.test"], { cwd: parent, encoding: "utf8" });
  assert.equal(made.status, 0, made.stderr);
  const page = `<!doctype html><html><head><title>Acme</title><link rel="stylesheet" href="/style.css"></head><body>
    <header><a href="/">${svg("rgb(255,0,0)", 120, 30)}</a></header>
    <main><h1>Email that sells</h1></main>
    <footer><a href="/">${svg("rgb(0,160,0)", 120, 30)}</a></footer></body></html>`;
  let connections = 0;
  const server = https.createServer({ key: fs.readFileSync(path.join(parent, "key.pem")), cert: fs.readFileSync(path.join(parent, "cert.pem")) }, (req, res) => {
    if (req.url === "/") return res.writeHead(200, { "content-type": "text/html", connection: "close" }).end(page);
    res.writeHead(200, { "content-type": "text/css" }).end("body{margin:0}");
  });
  server.on("connection", (socket) => {
    connections++;
    if (connections > 1) socket.destroy();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const tls = server.address().port;
  await dialHere(t, (host, port) => (port === 443 ? tls : "close"));
  useRelay(t, parent, {}, ["--ignore-certificate-errors"]);
  t.mock.method(dns.promises, "lookup", async () => [{ address: "93.184.216.34", family: 4 }]);
  const dir = path.join(parent, "kit");
  writeFiles(dir, EARLIER);
  const before = filesOf(dir);
  await assert.rejects(makeKit("http://brand.test/", { dir, stores: false }), (err) => err.message === "http://brand.test/ could not be opened (net::ERR_EMPTY_RESPONSE), and https://brand.test/, tried in its place, lost its style sheet https://brand.test/style.css while it was read (net::ERR_CONNECTION_CLOSED), so no kit was made: the fonts and colors it sets would be missing from the kit. Try again, or check the page in a normal browser.");
  assert.deepEqual(filesOf(dir), before);
});

// A frame inside the page has a document of its own, which the kit's watch
// of the tab tells by its loader id (see chrome.js watchAnswer): what the
// frame loses while the page is read says nothing of the page. Here a frame
// the page's script makes, with no address of its own, and one of
// about:srcdoc each take a style sheet and a picture from a host whose
// connections are ended during their handshake, which the browser tells as
// net::ERR_CONNECTION_CLOSED: the run reads the page as it is, with no note.
test("a style sheet and a picture that a frame inside the page loses as their connections are closed under the browser stop no run and are named in no note", { skip: noBrowser || (process.platform === "win32" && "a shell script stands in for the browser") || (!openssl && "no openssl to make the test site's certificate"), timeout: 240_000 }, async (t) => {
  const https = require("node:https");
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const made = spawnSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", "key.pem", "-out", "cert.pem", "-days", "2", "-subj", "/CN=brand.test", "-addext", "subjectAltName=DNS:brand.test"], { cwd: parent, encoding: "utf8" });
  assert.equal(made.status, 0, made.stderr);
  const lost = `<link rel="stylesheet" href="https://cdn.test/frame.css"><img src="https://cdn.test/frame.png" width="120" height="30">`;
  const page = brandPage("rgb(255,0,0)", "rgb(255,255,255)").replace("</main>", `<iframe id="made"></iframe><iframe srcdoc='${lost}'></iframe><script>document.getElementById("made").contentDocument.body.innerHTML = '${lost}';</script></main>`);
  const server = https.createServer({ key: fs.readFileSync(path.join(parent, "key.pem")), cert: fs.readFileSync(path.join(parent, "cert.pem")) }, (req, res) => {
    if (req.url === "/") return res.writeHead(200, { "content-type": "text/html" }).end(page);
    res.writeHead(404).end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const tls = server.address().port;
  const dials = await dialHere(t, (host) => (host === "cdn.test" ? "close" : tls));
  useRelay(t, parent, {}, ["--ignore-certificate-errors"]);
  t.mock.method(dns.promises, "lookup", async () => [{ address: "93.184.216.34", family: 4 }]);
  const { kit } = await makeKit("https://brand.test/", { dir: path.join(parent, "kit"), stores: false });
  assert.ok(dials.to().filter((to) => to === "cdn.test:443").length >= 2, `the frames asked for what they lost: ${dials.to().join(" ")}`);
  assert.deepEqual(kit.logos.map((logo) => logo.where), ["header", "footer"]);
  assert.deepEqual(withoutBusyNotes(kit.notes), []);
});

// A script of the page, or data a script of the page asks for, that the
// browser lost as its connection was closed under it (see chrome.js
// lostScripts). Here the script, or the data, puts the header's logo in:
// served, the kit has that logo and its color; cut, the kit is made without
// them, with a note that names the script or the data and says to run it
// again, and the note on the missing logo does not say that the page has
// none, where the kit said "No logo was found on the page itself." and no
// word of the script.
test("a script of the page, or data its script asks for, lost as its connection is closed under the browser gives the kit with a note that names it and says to run it again, and no note that the page has no logo", { skip: noBrowser || (process.platform === "win32" && "a shell script stands in for the browser") || (!openssl && "no openssl to make the test site's certificate"), timeout: 240_000 }, async (t) => {
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const logo = `<a href="/">${svg("rgb(255,0,0)", 120, 30)}</a>`;
  const page = (script) => `<!doctype html><html><head><title>Acme</title><style>
    body{margin:0;background:#fff} header{height:60px;display:flex;align-items:center;padding-left:20px} main{height:1400px}
    </style></head><body><header id="top"></header><main><h1>Email that sells</h1></main>${script}</body></html>`;
  const site = await cdnSite(t, parent, {
    "script.test/": page(`<script src="https://cdn.test/app.js"></script>`),
    "data.test/": page(`<script>fetch("https://cdn.test/brand.json").then((res) => res.json()).then((brand) => { document.getElementById("top").innerHTML = brand.logo; }).catch(() => {});</script>`),
  }, {
    "/app.js": { type: "text/javascript", body: `document.getElementById("top").innerHTML = ${JSON.stringify(logo)};` },
    "/brand.json": { type: "application/json", body: JSON.stringify({ logo }) },
  });
  // BRAND.md's line on a missing logo says the same as the note.
  const read = async (name, cut) => {
    site.cut(cut);
    const dir = path.join(parent, `${name}-${cut ? "cut" : "served"}`);
    const { kit } = await makeKit(`http://${name}.test/`, { dir, stores: false });
    const brand = (/No logo found [^.]*\./.exec(fs.readFileSync(path.join(dir, "BRAND.md"), "utf8")) || [""])[0];
    return { logos: kit.logos.map((logo) => logo.where), red: kit.colors.some((color) => color.hex === "#ff0000"), brand, notes: withoutBusyNotes(kit.notes) };
  };
  const served = { logos: ["header"], red: true, brand: "", notes: [] };
  assert.deepEqual(await read("script", false), served, "the script puts the logo in");
  assert.deepEqual(await read("script", true), { logos: [], red: false, brand: "No logo found in the page as it was read.", notes: ["No logo was found in the page as it was read.", "The script https://cdn.test/app.js of http://script.test/ did not load, as its connection was closed under the browser (net::ERR_CONNECTION_CLOSED), so the kit may lack what that script puts on the page, as a logo, colors or words. Run it again."] });
  assert.deepEqual(await read("data", false), served, "the data puts the logo in");
  assert.deepEqual(await read("data", true), { logos: [], red: false, brand: "No logo found in the page as it was read.", notes: ["No logo was found in the page as it was read.", "The data https://cdn.test/brand.json that a script of http://data.test/ asked for did not load, as its connection was closed under the browser (net::ERR_CONNECTION_CLOSED), so the kit may lack what the script makes of it, as a logo, colors or words. Run it again."] });
});

// A style sheet of the page, a script of it or data its script asks for,
// that the browser lost as its connection was closed under it, and that the
// page's own loader asks for again when told of the error, as loaders do,
// and gets (see chrome.js takeBack). The connections to cdn.test are cut
// until the page tells its site of the error; every one after that is
// served. The sheet gives the page its blue button, the script or the data
// its header's logo. The kit is the one a run that was not cut gives, with
// no note, where the tree before said that the script or the data did not
// load and stopped the run for the style sheet.
test("a style sheet, a script or data of the page lost as its connection is closed under the browser, which the page's own loader asks for again and gets, gives the kit that a run that was not cut gives, with no note", { skip: noBrowser || (process.platform === "win32" && "a shell script stands in for the browser") || (!openssl && "no openssl to make the test site's certificate"), timeout: 240_000 }, async (t) => {
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const logo = `<a href="/">${svg("rgb(255,0,0)", 120, 30)}</a>`;
  const style = "body{margin:0;background:#fff;font-family:Georgia} header{height:60px;display:flex;align-items:center;padding-left:20px} main{height:1400px} .cta{background:rgb(0,0,255);color:#fff;padding:12px 24px;display:inline-block}";
  // The loader adds its tag, or asks for its data, and when that fails,
  // tells the site and does it again, three times at most.
  const again = (once) => `<script>
    function load(n) {
      const failed = () => { if (n < 3) fetch("/errored").then(() => load(n + 1)); };
      ${once}
    }
    load(1);
    </script>`;
  const page = (head, header, body = "") => `<!doctype html><html><head><title>Acme</title>${head}</head><body><header id="top">${header}</header><main><h1>Email that sells</h1><a class="cta" href="/start">Start</a></main>${body}</body></html>`;
  const site = await cdnSite(t, parent, {
    "sheet.test/": page(again(`const l = document.createElement("link"); l.rel = "stylesheet"; l.href = "https://cdn.test/site.css"; l.onerror = failed; document.head.appendChild(l);`), logo),
    "script.test/": page(`<style>${style}</style>`, "", again(`const s = document.createElement("script"); s.src = "https://cdn.test/app.js"; s.onerror = failed; document.body.appendChild(s);`)),
    "data.test/": page(`<style>${style}</style>`, "", again(`fetch("https://cdn.test/brand.json").then((res) => res.json()).then((brand) => { document.getElementById("top").innerHTML = brand.logo; }).catch(failed);`)),
  }, {
    "/site.css": { type: "text/css", body: style },
    "/app.js": { type: "text/javascript", body: `document.getElementById("top").innerHTML = ${JSON.stringify(logo)};` },
    "/brand.json": { type: "application/json", body: JSON.stringify({ logo }) },
  });
  const read = async (name, cut) => {
    site.cut(cut);
    site.asked.length = 0;
    site.errored = 0;
    const dir = path.join(parent, `${name}-${cut ? "cut" : "served"}`);
    const { kit } = await makeKit(`http://${name}.test/`, { dir, stores: false });
    const brand = (/No logo found [^.]*\./.exec(fs.readFileSync(path.join(dir, "BRAND.md"), "utf8")) || [""])[0];
    return { kit: { logos: kit.logos.map((logo) => logo.where), red: kit.colors.some((color) => color.hex === "#ff0000"), blue: kit.colors.some((color) => color.hex === "#0000ff"), brand, notes: withoutBusyNotes(kit.notes) }, asked: site.asked.slice(), errored: site.errored };
  };
  for (const [name, file] of [["sheet", "/site.css"], ["script", "/app.js"], ["data", "/brand.json"]]) {
    const served = await read(name, false);
    assert.deepEqual(served, { kit: { logos: ["header"], red: true, blue: true, brand: "", notes: [] }, asked: [file], errored: 0 }, `${name}: served`);
    // The first ask's connection was closed before it reached cdn.test, so
    // the server got the file once, from the loader's second ask.
    const cut = await read(name, true);
    assert.deepEqual(cut, { ...served, errored: 1 }, `${name}: lost, asked for again and got`);
  }
});

// The same pages, with the sheet's logo in its footer too, and a loader
// that asks again and gets its file only once the kit has read the page:
// the site answers the loader's word of the error, and ends the cut, only
// once the kit says it cuts out the page's logos, which it does after it
// found them and their colors and read the page's words. What came after
// the kit read the page brought nothing to what it read (see chrome.js
// markRead): the sheet's run stops as for a sheet that was not got again,
// and the earlier kit stays; the script's and the data's kits keep their
// note and say that no logo was found in the page as it was read. Where the
// later request took the loss back, the sheet's kit came without the sheet's
// blue and with no note, and the others said that no logo was found on the
// page itself. The sheet's page has a logo in its header and its footer, so
// the kit reads it once; the others twice, as their header has none. The
// sheet3 page is the sheet's with one step more: once the second ask came,
// it adds the sheet once more, and cdn.test takes that third ask and ends
// its connection with no answer, which the browser tells as
// net::ERR_EMPTY_RESPONSE. The read made before the second ask came is
// still told the first loss, and the run stops (see chrome.js keepFailed),
// where the later loss took the first one's place and the kit came without
// the sheet's blue and with a note that named the later loss.
test("a style sheet, a script or data of the page lost as its connection is closed under the browser, which the page's loader asks for again and gets only once the kit has read the page, stops the run for the style sheet, also when the page then loses it once more in another way, and leaves the script's or the data's note", { skip: noBrowser || (process.platform === "win32" && "a shell script stands in for the browser") || (!openssl && "no openssl to make the test site's certificate"), timeout: 240_000 }, async (t) => {
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const logo = `<a href="/">${svg("rgb(255,0,0)", 120, 30)}</a>`;
  // Another size of it, so that the two are two files (see logos.js savedBefore).
  const below = `<a href="/">${svg("rgb(255,0,0)", 140, 36)}</a>`;
  // The page's layout is its own; the sheet sets its font and its button's
  // blue.
  const layout = "<style>body{margin:0;background:#fff} header{height:60px;display:flex;align-items:center;padding-left:20px} main{height:1400px} footer{height:200px;display:flex;align-items:center;padding-left:20px}</style>";
  const style = "body{font-family:Georgia} .cta{background:rgb(0,0,255);color:#fff;padding:12px 24px;display:inline-block}";
  const again = (once) => `<script>
    function load(n) {
      const failed = () => { if (n < 3) fetch("/errored").then(() => load(n + 1)); };
      ${once}
    }
    load(1);
    </script>`;
  const page = (head, header, body = "") => `<!doctype html><html><head><title>Acme</title>${head}</head><body><header id="top">${header}</header><main><h1>Email that sells</h1><a class="cta" href="/start">Start</a></main>${body}</body></html>`;
  const site = await cdnSite(t, parent, {
    "sheet.test/": page(layout + again(`const l = document.createElement("link"); l.rel = "stylesheet"; l.href = "https://cdn.test/site.css"; l.onerror = failed; document.head.appendChild(l);`), logo, `<footer>${below}</footer>`),
    "sheet3.test/": page(layout + again(`const l = document.createElement("link"); l.rel = "stylesheet"; l.href = "https://cdn.test/site3.css"; l.onerror = failed; l.onload = () => { if (n === 2) { const more = document.createElement("link"); more.rel = "stylesheet"; more.href = "https://cdn.test/site3.css"; document.head.appendChild(more); } }; document.head.appendChild(l);`), logo, `<footer>${below}</footer>`),
    "script.test/": page(`${layout}<style>${style}</style>`, "", again(`const s = document.createElement("script"); s.src = "https://cdn.test/app.js"; s.onerror = failed; document.body.appendChild(s);`)),
    "data.test/": page(`${layout}<style>${style}</style>`, "", again(`fetch("https://cdn.test/brand.json").then((res) => res.json()).then((brand) => { document.getElementById("top").innerHTML = brand.logo; }).catch(failed);`)),
  }, {
    "/site.css": { type: "text/css", body: style },
    "/site3.css": { type: "text/css", body: style, endFrom: 2 },
    "/app.js": { type: "text/javascript", body: `document.getElementById("top").innerHTML = ${JSON.stringify(logo)};` },
    "/brand.json": { type: "application/json", body: JSON.stringify({ logo }) },
  });
  const read = async (name, cut) => {
    site.cut(cut);
    site.hold(cut);
    site.asked.length = 0;
    site.errored = 0;
    const dir = path.join(parent, name);
    const log = (line) => {
      if (/^Cutting out/.test(line)) site.release();
    };
    const made = await makeKit(`http://${name}.test/`, { dir, stores: false, log }).then(
      ({ kit }) => {
        const brand = (/No logo found [^.]*\./.exec(fs.readFileSync(path.join(dir, "BRAND.md"), "utf8")) || [""])[0];
        return { logos: kit.logos.map((logo) => logo.where), red: kit.colors.some((color) => color.hex === "#ff0000"), blue: kit.colors.some((color) => color.hex === "#0000ff"), brand, notes: withoutBusyNotes(kit.notes) };
      },
      (err) => ({ stopped: err.message }),
    );
    site.release();
    return { made, asked: site.asked.slice(), errored: site.errored };
  };
  assert.deepEqual(await read("sheet", false), { made: { logos: ["header", "footer"], red: true, blue: true, brand: "", notes: [] }, asked: ["/site.css"], errored: 0 }, "sheet: served");
  const before = filesOf(path.join(parent, "sheet"));
  // The first ask's connection was closed before it reached cdn.test, so
  // the server got the file once, from the loader's second ask.
  assert.deepEqual(await read("sheet", true), { made: { stopped: "http://sheet.test/ lost its style sheet https://cdn.test/site.css while it was read (net::ERR_CONNECTION_CLOSED), so no kit was made: the fonts and colors it sets would be missing from the kit. Try again, or check the page in a normal browser." }, asked: ["/site.css"], errored: 1 }, "sheet: got only once the page was read");
  assert.deepEqual(filesOf(path.join(parent, "sheet")), before, "sheet: the earlier kit stays");
  // cdn.test got the second ask, which it served, and the third, which it
  // took and ended; the browser may ask for the third once more by itself.
  const third = await read("sheet3", true);
  assert.deepEqual({ ...third, asked: third.asked.slice(0, 2) }, { made: { stopped: "http://sheet3.test/ lost its style sheet https://cdn.test/site3.css while it was read (net::ERR_CONNECTION_CLOSED), so no kit was made: the fonts and colors it sets would be missing from the kit. Try again, or check the page in a normal browser." }, asked: ["/site3.css", "/site3.css"], errored: 1 }, "sheet3: got only once the page was read, then lost once more in another way");
  assert.ok(third.asked.every((one) => one === "/site3.css"), third.asked.join(" "));
  for (const [name, file, note] of [
    ["script", "/app.js", "The script https://cdn.test/app.js of http://script.test/ did not load, as its connection was closed under the browser (net::ERR_CONNECTION_CLOSED), so the kit may lack what that script puts on the page, as a logo, colors or words. Run it again."],
    ["data", "/brand.json", "The data https://cdn.test/brand.json that a script of http://data.test/ asked for did not load, as its connection was closed under the browser (net::ERR_CONNECTION_CLOSED), so the kit may lack what the script makes of it, as a logo, colors or words. Run it again."],
  ]) {
    assert.deepEqual(await read(name, false), { made: { logos: ["header"], red: true, blue: true, brand: "", notes: [] }, asked: [file], errored: 0 }, `${name}: served`);
    assert.deepEqual(await read(name, true), { made: { logos: [], red: false, blue: true, brand: "No logo found in the page as it was read.", notes: ["No logo was found in the page as it was read.", note] }, asked: [file], errored: 1 }, `${name}: got only once the page was read`);
  }
});

// A style sheet of the page lost so, which the page asks for again during
// the kit's second walk over it, once the kit's first look for its logos
// found one in its header and none in a footer: the second look, which the
// kit's kit comes from, has the sheet, and its loss is taken back then (see
// chrome.js markRead). The kit is the one a run that was not cut gives,
// with no note. The same for the first walk over a page with its logo in
// its header and its footer, which the kit walks and reads once: the kit
// marks the page as read after that walk, where marked before it the run
// stopped. And the same for a page whose loader asks for the sheet again
// 700 ms after a walk has brought the page back to its top, while the kit
// pauses 1 s there before it looks: the top page, with its logo in its
// header and its footer, after its one walk, and the top2 page, with its
// logo in its header alone, after its second. The kit marks the page after
// that pause, where marked before it the run stopped.
test("a style sheet of the page lost as its connection is closed under the browser, which the page asks for again and gets during the kit's first or second walk over it or the pause after that walk, gives the kit a run that was not cut gives", { skip: noBrowser || (process.platform === "win32" && "a shell script stands in for the browser") || (!openssl && "no openssl to make the test site's certificate"), timeout: 240_000 }, async (t) => {
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const logo = `<a href="/">${svg("rgb(255,0,0)", 120, 30)}</a>`;
  // Another size of it, so that the two are two files (see logos.js savedBefore).
  const below = `<a href="/">${svg("rgb(255,0,0)", 140, 36)}</a>`;
  // The page's layout is its own, so that the walk has a page to go down;
  // the sheet sets its font and its button's blue.
  const layout = "<style>body{margin:0;background:#fff} header{height:60px;display:flex;align-items:center;padding-left:20px} main{height:1400px} footer{height:200px;display:flex;align-items:center;padding-left:20px}</style>";
  const style = "body{font-family:Georgia} .cta{background:rgb(0,0,255);color:#fff;padding:12px 24px;display:inline-block}";
  // The page counts the times the walk takes it to its bottom: when its
  // sheet did not load, it tells its site at once and adds the sheet again
  // as the walk reaches the bottom the at-th time, or, when back is given,
  // back ms after the walk then brings it back to its top. The walk turns
  // the wheel back to the top 600 ms before it ends (see page.js walk), so
  // the sheet comes once the walk has ended, before the kit's look.
  const loader = (at, back = -1) => `<script>
    let bottoms = 0, down = false, lost = false;
    const add = () => { const l = document.createElement("link"); l.rel = "stylesheet"; l.href = "https://cdn.test/site.css"; l.onerror = () => { lost = true; fetch("/errored"); }; document.head.appendChild(l); };
    addEventListener("scroll", () => {
      const now = scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
      if (now && !down) bottoms += 1;
      down = now;
      if (!lost || bottoms !== ${at}) return;
      if (${back} < 0 && now) { lost = false; add(); }
      if (${back} >= 0 && scrollY === 0) { lost = false; setTimeout(add, ${back}); }
    });
    add();
    </script>`;
  const page = (at, footer, back) => `<!doctype html><html><head><title>Acme</title>${layout}${loader(at, back)}</head><body><header id="top">${logo}</header><main><h1>Email that sells</h1><a class="cta" href="/start">Start</a></main>${footer}</body></html>`;
  const site = await cdnSite(t, parent, { "walk.test/": page(2, ""), "walk1.test/": page(1, `<footer>${below}</footer>`), "top.test/": page(1, `<footer>${below}</footer>`, 700), "top2.test/": page(2, "", 700) }, { "/site.css": { type: "text/css", body: style } });
  const read = async (name, cut) => {
    site.cut(cut);
    site.asked.length = 0;
    site.errored = 0;
    const dir = path.join(parent, `${name}-${cut ? "cut" : "served"}`);
    const made = await makeKit(`http://${name}.test/`, { dir, stores: false }).then(
      ({ kit }) => ({ logos: kit.logos.map((logo) => logo.where), red: kit.colors.some((color) => color.hex === "#ff0000"), blue: kit.colors.some((color) => color.hex === "#0000ff"), notes: withoutBusyNotes(kit.notes) }),
      (err) => ({ stopped: err.message }),
    );
    return { kit: made, asked: site.asked.slice(), errored: site.errored };
  };
  for (const [name, logos, when] of [["walk", ["header"], "the second walk"], ["walk1", ["header", "footer"], "the first walk"], ["top", ["header", "footer"], "the pause after the first walk"], ["top2", ["header"], "the pause after the second walk"]]) {
    const served = await read(name, false);
    assert.deepEqual(served, { kit: { logos, red: true, blue: true, notes: [] }, asked: ["/site.css"], errored: 0 }, `${name}: served`);
    assert.deepEqual(await read(name, true), { ...served, errored: 1 }, `${name}: lost, and got again during ${when}`);
  }
});

// A style sheet of the page lost so, which the page's loader asks for again
// and gets while the kit looks at the page for its logos and colors (see
// logos.js findLogos): the site answers the loader's word of the error once
// the kit has asked the browser for the page's snapshot, and the relay holds
// that snapshot's answer 16 s, as a busy machine can. The snapshot was taken
// before the file came, and the run stops on the sheet's loss, as the kit
// marks the page as read before it looks (see chrome.js markRead): marked
// after its look, the kit took the loss back and came without the sheet's
// blue and with no note. The once page has its logo in its header and its
// footer, so the kit walks and reads it once; the twice page has it in its
// header alone, so the kit walks and reads it twice, and the file comes
// during the second look.
test("a style sheet of the page lost as its connection is closed under the browser, which the page's loader asks for again and gets while the kit looks at the page for its logos and colors, after its first walk or its second, stops the run", { skip: noBrowser || (process.platform === "win32" && "a shell script stands in for the browser") || (!openssl && "no openssl to make the test site's certificate"), timeout: 240_000 }, async (t) => {
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const logo = `<a href="/">${svg("rgb(255,0,0)", 120, 30)}</a>`;
  // Another size of it, so that the two are two files (see logos.js savedBefore).
  const below = `<a href="/">${svg("rgb(255,0,0)", 140, 36)}</a>`;
  // The page's layout is its own; the sheet sets its font and its button's
  // blue.
  const layout = "<style>body{margin:0;background:#fff} header{height:60px;display:flex;align-items:center;padding-left:20px} main{height:1400px} footer{height:200px;display:flex;align-items:center;padding-left:20px}</style>";
  const style = "body{font-family:Georgia} .cta{background:rgb(0,0,255);color:#fff;padding:12px 24px;display:inline-block}";
  const loader = `<script>
    function load(n) {
      const l = document.createElement("link"); l.rel = "stylesheet"; l.href = "https://cdn.test/site.css";
      l.onerror = () => { if (n < 3) fetch("/errored").then(() => load(n + 1)); };
      document.head.appendChild(l);
    }
    load(1);
    </script>`;
  const page = (footer) => `<!doctype html><html><head><title>Acme</title>${layout}${loader}</head><body><header id="top">${logo}</header><main><h1>Email that sells</h1><a class="cta" href="/start">Start</a></main>${footer}</body></html>`;
  const site = await cdnSite(t, parent, { "once.test/": page(`<footer>${below}</footer>`), "twice.test/": page("") }, { "/site.css": { type: "text/css", body: style } });
  // Cut, the at-th snapshot of the run is answered late, and the site
  // answers the loader once the relay's log holds that call, which the
  // relay writes as it passes the call on.
  const read = async (name, cut, at) => {
    site.cut(cut);
    site.hold(cut);
    site.asked.length = 0;
    site.errored = 0;
    const calls = path.join(parent, `calls-${name}-${cut ? "cut" : "served"}.log`);
    fs.writeFileSync(calls, "");
    process.env.STAND_IN_LOG = calls;
    process.env.STAND_IN_RELAY = JSON.stringify(cut ? { "DOMSnapshot.captureSnapshot": [...Array(at - 1).fill("pass"), "late", "pass"] } : {});
    let released = false;
    const watch = setInterval(() => {
      if (!cut || released || fs.readFileSync(calls, "utf8").split("\n").filter((line) => line.startsWith("DOMSnapshot.captureSnapshot")).length < at) return;
      released = true;
      site.release();
    }, 20);
    const dir = path.join(parent, name);
    const made = await makeKit(`http://${name}.test/`, { dir, stores: false })
      .then(
        ({ kit }) => ({ logos: kit.logos.map((logo) => logo.where), blue: kit.colors.some((color) => color.hex === "#0000ff"), notes: withoutBusyNotes(kit.notes) }),
        (err) => ({ stopped: err.message }),
      )
      .finally(() => clearInterval(watch));
    site.release();
    return { made, asked: site.asked.slice(), errored: site.errored, released };
  };
  for (const [name, at, logos] of [["once", 1, ["header", "footer"]], ["twice", 2, ["header"]]]) {
    assert.deepEqual(await read(name, false, at), { made: { logos, blue: true, notes: [] }, asked: ["/site.css"], errored: 0, released: false }, `${name}: served`);
    const before = filesOf(path.join(parent, name));
    // The first ask's connection was closed before it reached cdn.test, so
    // the server got the file once, from the loader's second ask.
    assert.deepEqual(await read(name, true, at), { made: { stopped: `http://${name}.test/ lost its style sheet https://cdn.test/site.css while it was read (net::ERR_CONNECTION_CLOSED), so no kit was made: the fonts and colors it sets would be missing from the kit. Try again, or check the page in a normal browser.` }, asked: ["/site.css"], errored: 1, released: true }, `${name}: got while the kit looked at the page`);
    assert.deepEqual(filesOf(path.join(parent, name)), before, `${name}: the earlier kit stays`);
  }
});

// Data a script of the page posts to an address that answers every question
// the page has, as one of GraphQL does: the header's logo for one question,
// a cart's count for another, which the page asks once the first is
// settled. The first question's connection is closed under the browser,
// the page tells its site, and the second question is answered: that takes
// back no loss of the first (see chrome.js askOf), so the kit keeps the
// data's note and says that no logo was found in the page as it was read,
// where it said that no logo was found on the page itself. A page that asks
// the first question again, the same body to the same address, and gets it,
// has its logo: that loss is taken back, and the kit is the one a run that
// was not cut gives.
test("data a page posts to an address that answers several questions, lost as its connection is closed under the browser, keeps its note when another question there is answered, and is taken back when the same question is asked again and answered", { skip: noBrowser || (process.platform === "win32" && "a shell script stands in for the browser") || (!openssl && "no openssl to make the test site's certificate"), timeout: 240_000 }, async (t) => {
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const logo = `<a href="/">${svg("rgb(255,0,0)", 120, 30)}</a>`;
  const style = "body{margin:0;background:#fff} header{height:60px;display:flex;align-items:center;padding-left:20px} main{height:1400px}";
  const ask = (query) => `fetch("https://cdn.test/graphql", { method: "POST", headers: { "content-type": "text/plain" }, body: ${JSON.stringify(query)} }).then((res) => res.json())`;
  const brand = "{ brand { logo } }";
  const cart = "{ cart { count } }";
  const show = `(answer) => { document.getElementById("top").innerHTML = answer.logo; }`;
  const page = (script) => `<!doctype html><html><head><title>Acme</title><style>${style}</style></head><body><header id="top"></header><main><h1>Email that sells</h1></main><script>${script}</script></body></html>`;
  const site = await cdnSite(t, parent, {
    // The cart is asked for once the logo's question is settled, after the
    // page told its site of an error.
    "other.test/": page(`${ask(brand)}.then(${show}, () => fetch("/errored")).then(() => ${ask(cart)}).catch(() => {});`),
    // The logo's question is asked again once the page told its site.
    "same.test/": page(`${ask(brand)}.then(${show}, () => fetch("/errored").then(() => ${ask(brand)}).then(${show})).catch(() => {});`),
  }, { "/graphql": (body) => ({ type: "application/json", body: JSON.stringify(body === brand ? { logo } : { count: 0 }) }) });
  const read = async (name, cut) => {
    site.cut(cut);
    site.posted.length = 0;
    site.errored = 0;
    const dir = path.join(parent, `${name}-${cut ? "cut" : "served"}`);
    const { kit } = await makeKit(`http://${name}.test/`, { dir, stores: false });
    const told = (/No logo found [^.]*\./.exec(fs.readFileSync(path.join(dir, "BRAND.md"), "utf8")) || [""])[0];
    return { kit: { logos: kit.logos.map((logo) => logo.where), red: kit.colors.some((color) => color.hex === "#ff0000"), brand: told, notes: withoutBusyNotes(kit.notes) }, posted: site.posted.slice(), errored: site.errored };
  };
  const served = { logos: ["header"], red: true, brand: "", notes: [] };
  assert.deepEqual(await read("other", false), { kit: served, posted: [brand, cart], errored: 0 }, "other: served");
  // The first question's connection was closed before it reached cdn.test.
  assert.deepEqual(await read("other", true), { kit: { logos: [], red: false, brand: "No logo found in the page as it was read.", notes: ["No logo was found in the page as it was read.", "The data https://cdn.test/graphql that a script of http://other.test/ asked for did not load, as its connection was closed under the browser (net::ERR_CONNECTION_CLOSED), so the kit may lack what the script makes of it, as a logo, colors or words. Run it again."] }, posted: [cart], errored: 1 }, "other: the cart's question answered");
  assert.deepEqual(await read("same", false), { kit: served, posted: [brand], errored: 0 }, "same: served");
  assert.deepEqual(await read("same", true), { kit: served, posted: [brand], errored: 1 }, "same: the logo's question asked again and answered");
});
