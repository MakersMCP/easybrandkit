"use strict";

// The logo a kit saves as SVG: that it is still the picture the page drew,
// for the files site owners ship, and that it is a drawing and nothing else,
// whatever the site put into it. The files in fixtures/vectors/kept are
// written as Illustrator, Inkscape, Figma, Sketch, SVGO and people write
// them.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { launch, openPage, navigate, inOwnWorld } = require("../skills/easybrandkit/scripts/lib/chrome");
const { findLogos, captureLogos, saveVector } = require("../skills/easybrandkit/scripts/lib/logos");
const { makeKit } = require("../skills/easybrandkit/scripts/lib/kit");
const { setTimeLimit } = require("../skills/easybrandkit/scripts/lib/time");
const { noBrowserHere } = require("./temp-skip");
const { withoutBusyNotes } = require("./busy-notes");
const { pngOf } = require("./kit-helpers");

test.beforeEach(() => setTimeLimit(120_000));
const noBrowser = noBrowserHere();
const KEPT = path.join(__dirname, "fixtures", "vectors", "kept");
const SVG = 'xmlns="http://www.w3.org/2000/svg"';
const PNG = `data:image/png;base64,${pngOf(8, 8, (x, y) => [x * 30, 90, y * 30]).toString("base64")}`;
const base64 = (text) => Buffer.from(text).toString("base64");

// A browser with one tab and a server of the test's own, which has the pages
// and keeps what it was asked for. The browser may ask for anything: every
// host is this server, so nothing it would load from elsewhere goes unseen.
async function workshop(t) {
  const pages = {};
  const asked = [];
  const server = http.createServer((req, res) => {
    asked.push(req.url);
    const body = pages[req.url];
    if (body === undefined) return res.writeHead(404).end();
    res.writeHead(200, { "content-type": req.url.endsWith(".svg") ? "image/svg+xml" : req.url.endsWith(".png") ? "image/png" : "text/html; charset=utf-8", "cache-control": "no-store" }).end(body);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const dir = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-vectors-"));
  let chrome = null;
  t.after(async () => {
    if (chrome) await chrome.close();
    server.closeAllConnections();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  chrome = await launch({ width: 1200, height: 900 }, { guard: { judge: async () => "", route: async () => ({ why: "", addresses: ["127.0.0.1"] }) } });
  const cdp = await openPage(chrome, { width: 1200, height: 900 });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    assert.equal(exceptionDetails, undefined, JSON.stringify(exceptionDetails));
    return result.value;
  };
  let count = 0;
  return {
    pages,
    asked,
    origin,
    cdp,
    dir,
    evaluate,
    show: async (html) => {
      pages["/page.html"] = html;
      await navigate(cdp, `${origin}/page.html`);
    },
    // The vector saved of the page's element at the selector, as an <img>
    // whose file is text or, without one, as an inline <svg>: its text, or
    // "", and the notes.
    save: async (selector, text) => {
      const { root } = await cdp.send("DOM.getDocument", { depth: 0 });
      const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector });
      assert.ok(nodeId, selector);
      const { node } = await cdp.send("DOM.describeNode", { nodeId });
      const mark = { kind: text === undefined ? "svg" : "img", backendNodeId: node.backendNodeId, src: text === undefined ? "" : `data:image/svg+xml;base64,${base64(text)}` };
      const notes = [];
      const name = `logo-${++count}.svg`;
      const file = await saveVector(cdp, mark, dir, name, notes);
      assert.ok(file === "" || file === name, file);
      return { svg: file ? fs.readFileSync(path.join(dir, file), "utf8") : "", notes };
    },
  };
}

// Draws two pictures, SVG files' texts or addresses of data:, in the page
// and counts the pixels that differ by more than most in any channel.
const DIFFERENT = `async (a, b, width, height, most) => {
  const draw = async (picture) => {
    const img = new Image();
    img.src = picture.startsWith("data:") ? picture : "data:image/svg+xml," + encodeURIComponent(picture);
    await img.decode();
    const canvas = document.createElement("canvas");
    Object.assign(canvas, { width, height });
    const pen = canvas.getContext("2d");
    pen.drawImage(img, 0, 0, width, height);
    return { size: [img.naturalWidth, img.naturalHeight].join("x"), data: pen.getImageData(0, 0, width, height).data };
  };
  const [one, two] = [await draw(a), await draw(b)];
  let differ = 0;
  let drawn = 0;
  for (let i = 0; i < one.data.length; i += 4) {
    if ([0, 1, 2, 3].some((k) => Math.abs(one.data[i + k] - two.data[i + k]) > most)) differ++;
    if (one.data[i + 3]) drawn++;
  }
  return { differ, drawn, sizes: [one.size, two.size] };
}`;
const compared = ({ evaluate }, a, b, { width = 600, height = 240, most = 0 } = {}) => evaluate(`(${DIFFERENT})(${JSON.stringify(a)}, ${JSON.stringify(b)}, ${width}, ${height}, ${most})`);

test("a logo that is an SVG file is saved as the same picture, as Illustrator, Inkscape, Figma, Sketch, SVGO and people write one", { skip: noBrowser }, async (t) => {
  const shop = await workshop(t);
  await shop.show("<!doctype html><title>x</title><p>x</p>");
  const files = fs.readdirSync(KEPT);
  assert.ok(files.length >= 12, files.join(" "));
  const saved = {};
  for (const file of files) {
    const text = fs.readFileSync(path.join(KEPT, file), "utf8");
    const { svg, notes } = await shop.save("p", text);
    assert.deepEqual(notes, [], file);
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/, file);
    saved[file] = svg;
    const { differ, drawn, sizes } = await compared(shop, text, svg);
    assert.equal(differ, 0, `${file}: ${differ} of ${drawn} pixels`);
    assert.ok(drawn > 500, `${file}: ${drawn} pixels`);
    assert.equal(sizes[0], sizes[1], file);
    // Nothing of the programs' own, no comment, no link and no address but
    // the namespaces'.
    assert.doesNotMatch(svg, /<!|<\?|<\w+:|<a\b|<animate[ />]|<set\b|foreignObject|metadata|inkscape|sodipodi|sketch:|adobe|\s(?:data-|on|target|focusable)/, file);
    assert.doesNotMatch(svg.replace(/ xmlns(?::xlink)?="[^"]*"/g, "").replace(/data:(?:image\/png|font\/ttf);base64,[\w+/=]+/g, ""), /https?:|\/\/|@import/, file);
  }
  // What was in them and is of the drawing is still there.
  assert.match(saved["illustrator.svg"], /<switch>\s*<g>/);
  assert.match(saved["inkscape.svg"], /<linearGradient xlink:href="#linearGradient1001" id="linearGradient1003"/);
  assert.match(saved["prefixed.svg"], /<use xlink:href="#leaf" x="10" y="10"\/>/);
  assert.match(saved["figma.svg"], /<image id="image0_12_345" width="12" height="12" xlink:href="data:image\/png;base64,/);
  assert.match(saved["google-font.svg"], /\.word \{ font: 700 28px\/1 Inter, "Acme Sans", sans-serif; fill: #0f172a; \}/);
  assert.match(saved["data-font.svg"], /@font-face\{font-family:EbkMark;src:url\("data:font\/ttf;base64,/);
  assert.match(saved["link.svg"], /<g class="home" fill="#9333ea"[\s\S]*<tspan font-weight="bold" fill="#9333ea">Acme<\/tspan>/);
  assert.match(saved["motion.svg"], /<animateTransform attributeName="transform"/);
  assert.match(saved["theme.svg"], /@media \(prefers-color-scheme: dark\)[\s\S]*@keyframes spin/);
});

// Logos drawn as an inline <svg>, each in a box of its own, with what stands
// elsewhere in the page: its style sheet, a sprite and a gradient.
const INLINE = {
  "a class of the page's style sheet, a link and a part the page hides": '<svg width="160" height="60" viewBox="0 0 160 60" class="mark"><a href="https://acme.example/" target="_top" data-track="logo"><path class="ink" d="M10 50L40 8l30 42z"/></a><g class="narrow"><rect width="160" height="60"/></g><circle class="soft" cx="110" cy="30" r="22"/></svg>',
  "a sprite of the page": '<svg width="60" height="60" fill="#0369a1"><use xlink:href="#sprite-logo"></use></svg>',
  "a gradient by the page's whole address, and an id by it too": '<svg width="120" height="60"><rect class="far" width="50" height="50"/><use href="/page.html#sprite-logo" x="60" width="50" height="50" fill="#b45309"/></svg>',
  "a clip path, a mask and a filter of its own by a style sheet": '<svg width="160" height="60"><defs><clipPath id="c1"><circle cx="30" cy="30" r="24"/></clipPath><mask id="m1"><rect x="60" width="50" height="60" fill="#fff"/><circle cx="85" cy="30" r="12"/></mask><filter id="f1"><feColorMatrix type="hueRotate" values="120"/></filter></defs><rect class="clipped" width="60" height="60" fill="#be123c"/><rect class="masked" x="60" width="50" height="60" fill="#4338ca"/><rect class="turned" x="115" y="5" width="40" height="50" fill="#ea580c"/></svg>',
  "a picture in it": `<svg width="60" height="60" viewBox="0 0 8 8"><image width="8" height="8" xlink:href="${PNG}"></image></svg>`,
  "a link within its text": '<svg width="200" height="60" font-family="sans-serif" font-size="24"><text x="4" y="40">by <a href="/">Acme</a> <tspan dy="4">Inc</tspan></text></svg>',
  "parts under content-visibility: hidden, which one browser hides and another draws": '<svg width="200" height="60" font-size="24"><rect width="200" height="60" fill="#ccc"/><g class="later"><circle cx="20" cy="30" r="14"/></g><text class="later" x="40" y="40">Ac</text><use class="later" href="#sprite-logo" x="75" width="30" height="50"/><svg class="later" x="110"><circle cx="15" cy="30" r="14"/></svg><a class="later"><circle cx="155" cy="30" r="14"/></a><switch class="later"><circle cx="184" cy="20" r="9"/></switch><text x="170" y="58"><tspan class="later">m</tspan>e</text><rect class="later" x="1" width="9" height="9"/></svg>',
  "a text the page clips and texts it turns": '<svg width="200" height="60" font-size="16"><text class="clip" x="20" y="40" stroke="#be123c" stroke-width="14">Ac</text><text class="down" x="100" y="4">Acme</text><g class="down"><text x="150" y="4">Inc</text><text class="level" x="60" y="20">by</text></g></svg>',
  "a form in it whose field has the name of what the browser calls the part around one": '<svg width="60" height="60"><rect width="50" height="50" fill="#0369a1"/><foreignObject width="9" height="9"><form><input type="hidden" name="parentNode"></form></foreignObject></svg>',
};
const AROUND = `<style>
  body{margin:0;background:#fff}
  .box{position:absolute;left:20px;width:220px;height:70px}
  .box svg,.box img{display:block}
  .mark{color:#0f766e;--soft:.4}.ink{fill:currentColor}.narrow{display:none}.soft{fill:#0f766e;fill-opacity:var(--soft);stroke:#111;stroke-width:2px}
  .far{fill:url("/page.html#grad")}
  .clipped{clip-path:url(#c1)}.masked{mask:url(#m1)}.turned{filter:url("#f1")}
  .later{content-visibility:hidden}.clip{contain:paint}.down{-epub-writing-mode:vertical-rl}.level{writing-mode:horizontal-tb}
</style>
<svg width="0" height="0" style="position:absolute"><symbol id="sprite-logo" viewBox="0 0 10 10"><path d="M5 0L10 10H0z"/><rect x="4" y="5" width="2" height="3" style="fill:#fff;cursor:pointer"/></symbol><linearGradient id="grad"><stop stop-color="#7c3aed"/><stop offset="1" stop-color="#f59e0b"/></linearGradient></svg>`;

test("a logo drawn as an inline <svg> is saved as the page drew it, a link around a part of it as a plain group", { skip: noBrowser }, async (t) => {
  const shop = await workshop(t);
  const boxes = (parts) => `<!doctype html><title>x</title>${AROUND}${parts.map((part, i) => `<div class="box" id="b${i}" style="top:${10 + i * 80}px">${part}</div>`).join("")}`;
  const pictureOf = async (i) => (await shop.cdp.send("Page.captureScreenshot", { format: "png", clip: { x: 20, y: 10 + i * 80, width: 220, height: 70, scale: 1 } })).data;
  await shop.show(boxes(Object.values(INLINE)));
  const drawn = [];
  const vectors = [];
  for (const [i, what] of Object.keys(INLINE).entries()) {
    drawn.push(await pictureOf(i));
    const { svg, notes } = await shop.save(`#b${i} svg`);
    assert.deepEqual(notes, [], what);
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/, what);
    assert.doesNotMatch(svg, /<a\b|target|data-track|cursor|https?:\/\/(?!www\.w3\.org\/)/, what);
    vectors.push(svg);
  }
  await shop.show(boxes(vectors.map((svg) => `<img src="data:image/svg+xml;base64,${base64(svg)}">`)));
  for (const [i, what] of Object.keys(INLINE).entries()) {
    const { differ } = await compared(shop, `data:image/png;base64,${drawn[i]}`, `data:image/png;base64,${await pictureOf(i)}`, { width: 220, height: 70, most: 2 });
    assert.equal(differ, 0, what);
  }
});

const NOTE = {
  address: /^logo-\d+\.png has no vector beside it: a part of its drawing comes from an address, as a picture or a sprite in a file of its own does, and a vector holds nothing from an address\.$/,
  motion: /^logo-\d+\.png has no vector beside it: a part of its drawing is animated, and without the animation, which a vector leaves out, the logo may not be whole\.$/,
  unknown: /^logo-\d+\.png has no vector beside it: its drawing holds something easybrandkit does not know, and a vector holds only what it knows for a drawing\.$/,
};

test("a logo that would be another picture without what goes has no vector, and the note says why", { skip: noBrowser }, async (t) => {
  const shop = await workshop(t);
  shop.pages["/sprite.svg"] = `<svg ${SVG}><symbol id="logo" viewBox="0 0 10 10"><path d="M5 0L10 10H0z"/></symbol><clipPath id="c"><circle r="20"/></clipPath></svg>`;
  shop.pages["/logo.png"] = Buffer.from(PNG.split(",")[1], "base64");
  const rect = '<rect width="60" height="40" fill="#2050c0"/>';
  // Drawn in the page, so what comes from an address may have been seen.
  const inline = [
    ["address", '<svg width="60" height="40"><use href="/sprite.svg#logo"></use></svg>'],
    ["address", `<svg width="60" height="40">${rect}<image href="/logo.png" width="8" height="8"></image></svg>`],
    ["address", `<svg width="60" height="40" class="unprefixed">${rect}<image width="8" height="8"></image></svg>`],
    ["address", '<svg width="60" height="40"><rect class="cut" width="60" height="40" fill="#2050c0"/></svg>'],
    ["address", '<svg width="60" height="40"><rect width="60" height="40" fill="url(/sprite.svg#g) red"/></svg>'],
    ["unknown", `<svg width="60" height="40"><image href="data:image/svg+xml,${encodeURIComponent(`<svg ${SVG} width="9" height="9">${rect}</svg>`)}" width="60" height="40"></image></svg>`],
    ["motion", '<svg width="60" height="40"><rect width="0" height="40" fill="#2050c0"><animate attributeName="width" to="60" dur="1s" fill="freeze"/></rect></svg>'],
    ["motion", '<svg width="60" height="40"><rect width="9" height="40" fill="#2050c0"><animate attributeName="width" to="60" dur="1s" fill="freeze"/></rect></svg>'],
    ["unknown", `<svg width="60" height="40">${rect}<foreignObject width="60" height="40"><div>Acme</div></foreignObject></svg>`],
  ];
  await shop.show(`<!doctype html><title>x</title><style>.cut{clip-path:url(/sprite.svg#c)}</style><p>x</p>${inline.map(([, svg], i) => `<div id="i${i}">${svg}</div>`).join("")}`);
  // As a script can write it: a link of xlink's without its prefix.
  await shop.evaluate("document.querySelector('.unprefixed image').setAttributeNS('http://www.w3.org/1999/xlink', 'href', '/logo.png')");
  for (const [i, [why, text]] of inline.entries()) {
    const { svg, notes } = await shop.save(`#i${i} svg`);
    assert.equal(svg, "", text);
    assert.equal(notes.length, 1, text);
    assert.match(notes[0], NOTE[why], text);
  }
  // A file, whose <img> loads nothing.
  const file = (body, more = "") => `<svg ${SVG} width="60" height="40" ${more}>${body}</svg>`;
  for (const [why, text] of [
    ["motion", file('<path d="M0 0h60v40H0z" opacity="0"><animate attributeName="opacity" from="0" to="1" dur="1s" fill="freeze"/></path>')],
    ["motion", file(`<style>.a{opacity:0}</style><g class="a">${rect}<set attributeName="opacity" to="1" begin="1s"/></g><circle r="5"/>`)],
    ["motion", file('<path id="p" stroke="#111" stroke-dasharray="90" stroke-dashoffset="90" d="M0 20H60"/><animate href="#p" attributeName="stroke-dashoffset" to="0" dur="1s" fill="freeze"/>')],
    ["motion", file(`<clipPath id="c"><rect x="-60" width="60" height="40"><animate attributeName="x" to="0" dur="1s" fill="freeze"/></rect></clipPath><g clip-path="url(#c)">${rect}</g>`)],
    ["motion", file(`${rect}<g transform="scale(0)"><circle r="9" fill="red"/><animateTransform attributeName="transform" type="scale" to="1" dur="1s" begin="first.end" fill="freeze"/></g><circle cx="30" cy="20" r="5"><animate id="first" attributeName="r" values="5;6;5" dur="1s"/></circle>`)],
    ["motion", file(`${rect}<animate attributeName="opacity" to="1" dur="1s" fill="freeze"/>`, 'opacity="0"')],
    // An animation that rests in another colour, shape or place than the one
    // the part is written with, though the part shows without it too.
    ["motion", file('<path d="M0 0h60v40H0z" fill="#ccc"><animate attributeName="fill" from="#ccc" to="#c02050" dur="0.8s" fill="freeze"/></path>')],
    ["motion", file('<rect width="9" height="40"><animate attributeName="width" from="9" to="60" dur="1s" fill="freeze"/></rect>')],
    ["motion", file('<path d="M0 0h9v9H0z"><animate attributeName="d" values="M0 0h9v9H0z;M0 0h60v40H0z" dur="1s" fill="freeze"/></path>')],
    ["motion", file(`<g opacity=".1">${rect}<animate attributeName="opacity" from=".1" to="1" dur="1s" fill="freeze"/></g>`)],
    ["motion", file('<rect width="60" height="40" fill="#ccc"><set attributeName="fill" to="#c02050" begin="0.5s"/></rect>')],
    ["motion", file(`<clipPath id="c"><rect width="9" height="40"><animate attributeName="width" to="60" dur="1s" fill="freeze"/></rect></clipPath><g clip-path="url(#c)">${rect}</g>`)],
    ["motion", file(`${rect}<rect width="60" height="20" fill="red"><set attributeName="display" to="none" begin="1s"/></rect>`)],
    ["motion", file(`<style>.b{fill:red}</style>${rect}<circle r="9"><set attributeName="class" to="b"/></circle>`)],
    ["motion", file(`${rect}<circle r="9"><animate attributeName="r" values="3;9;3" dur="1s" repeatCount="indefinite"/></circle>`)],
    ["motion", file(rect + '<animate attributeName="x" values="0;0" dur="1s"/>'.repeat(201))],
    ["unknown", file(`${rect}<foreignObject width="60" height="40"><div xmlns="http://www.w3.org/1999/xhtml">Acme</div></foreignObject>`)],
    ["unknown", file(`${rect}<switch><foreignObject width="60" height="40"><div xmlns="http://www.w3.org/1999/xhtml">Acme</div></foreignObject><text y="20">Acme</text></switch>`)],
    ["unknown", file(`${rect}<foreignObject width="60" height="40"><div xmlns="http://www.w3.org/1999/xhtml" style="background:conic-gradient(red,blue);height:100%"/></foreignObject>`)],
    ["unknown", file(`<style>rect{all:unset}</style>${rect}`)],
    ["unknown", file('<style>rect{--a:url(#g);fill:var(--a)}</style><linearGradient id="g"><stop stop-color="red"/></linearGradient><rect width="60" height="40"/>')],
    ["unknown", file('<style>[data-part=ink]{fill:red}</style><rect data-part="ink" width="60" height="40"/>')],
    ["unknown", file(`<image width="60" height="40" href="data:image/svg+xml;base64,${base64(file(rect))}"/>`)],
    ["unknown", file(`<style>@layer a{rect{fill:red}}</style>${rect}`)],
    ["unknown", file(`<style>.a{fill:made-up(1)}</style>${rect}`)],
    ["unknown", file(`<style>a rect{fill:red}</style><a>${rect}</a>`)],
    ["unknown", file(`<style>rect:first-child{fill:red}</style><script/>${rect}`)],
    ["unknown", file(`<style>rect{fill:red</style>${rect}`)],
  ]) {
    const { svg, notes } = await shop.save("p", text);
    assert.equal(svg, "", text);
    assert.equal(notes.length, 1, text);
    assert.match(notes[0], NOTE[why], text);
  }
  // The same parts where the drawing stands without them.
  for (const text of [
    file(`${rect}<circle r="9" fill="red"><animate attributeName="r" values="9;12;9" dur="1s" repeatCount="indefinite"/><set attributeName="fill" to="blue" begin="click"/></circle>`),
    // Each rests as it is written, or moves only once it is touched.
    file(`${rect}<circle r="9" fill="red"><animate id="grow1" attributeName="r" values="9;12;9" dur="1s" fill="freeze"/><set attributeName="fill" to="blue" begin="grow1.click; indefinite"/><animate attributeName="cx" to="20" dur="1s"/><animate attributeName="cy" to="9" dur="1s" repeatCount="indefinite"/></circle>`),
    file(`<linearGradient id="g"><stop stop-color="red"><animate attributeName="stop-color" values="red;blue;red" dur="2s" repeatCount="indefinite"/></stop><stop offset="1" stop-color="blue"/></linearGradient><rect width="60" height="40" fill="url(#g)"/>`),
  ]) {
    const { svg, notes } = await shop.save("p", text);
    assert.deepEqual(notes, [], text);
    assert.doesNotMatch(svg, /<animate|<set/);
    assert.equal((await compared(shop, text, svg)).differ, 0, text);
  }
  // What no browser draws goes without a word, words that only a comment
  // parts stay two, a style of XHTML's counts as one of SVG's own, and a
  // picture's kind may be written as browsers take it too.
  for (const text of [
    file(`${rect}<g requiredExtensions="http://ns.adobe.com/Extensibility/1.0/"><circle r="30" fill="red"/><foreignObject width="60" height="40"><div xmlns="http://www.w3.org/1999/xhtml">Acme</div></foreignObject></g><foreignObject width="60" height="40"/>`),
    file('<style>.a{font:bold/**/20px/**/serif}</style><text class="a" y="30">Ac</text>'),
    file(`<style xmlns="http://www.w3.org/1999/xhtml">.a{fill:#c02050}</style><rect class="a" width="60" height="40"/>`),
    file(`<image width="60" height="40" href="${PNG.replace("image/png", "img/png")}"/>`),
  ]) {
    const { svg, notes } = await shop.save("p", text);
    assert.deepEqual(notes, [], text);
    const { differ, drawn } = await compared(shop, text, svg);
    assert.equal(differ, 0, text);
    assert.ok(drawn > 100, text);
  }
  // What hides, clips, sizes or turns a part, which up to 0.5.1 went without a
  // word: the first part of each was drawn whole. Of the properties
  // Chrome 155 has that the list had not, these were found to change a part.
  // Not each changes one in every browser, as Chrome 159 draws what a group
  // under content-visibility: hidden holds: one that does not here is told.
  const told = [];
  for (const [style, body] of [
    ["content-visibility:hidden", '<g style="S"><circle r="30" fill="red"/></g>'],
    ["content-visibility:hidden", '<text style="S" y="30" font-size="30">Ac</text>'],
    ["contain:paint", '<text style="S" x="10" y="30" font-size="20" stroke="red" stroke-width="16">Ac</text>'],
    ["block-size:9px", '<rect style="S" width="20" height="30" fill="red"/>'],
    ["-epub-writing-mode:vertical-rl", '<text style="S" x="30" y="4" font-size="12">Acme</text>'],
  ]) {
    const text = file(`${rect}${body.replace("S", style)}`);
    const { svg, notes } = await shop.save("p", text);
    assert.deepEqual(notes, [], text);
    assert.ok(svg.includes(` style="${style}"`), svg);
    assert.equal((await compared(shop, text, svg)).differ, 0, text);
    if ((await compared(shop, text, file(`${rect}${body.replace("S", "")}`))).differ > 100) told.push(style);
    else t.diagnostic(`${body.replace("S", style)} is drawn here as it is without the style`);
  }
  assert.notEqual(told.length, 0);
  // In a page, whose vector has the styles on its parts no more, a part whose
  // inside the page may hide goes by the browser's own answer, here one given
  // for it: hidden, as Chrome 155 has it, and drawn, as Chrome 159 has it. A
  // shape is there all the same. A text keeps both of its styles, and nothing
  // says what changes nothing in it.
  await shop.show(`<!doctype html><title>x</title><style>svg *{contain:paint}.later{content-visibility:hidden}.both{mix-blend-mode:multiply}</style><p>x</p><svg width="60" height="40">${rect}<defs><circle id="c" r="30" fill="red"/></defs><g class="later"><circle r="30" fill="red"/></g><text class="later" y="30" font-size="30">Ac</text><use class="later" href="#c"/><rect class="later" x="50" width="9" height="9" fill="red"/><text class="both" y="30">Ac</text></svg>`);
  const page = await shop.evaluate("document.documentElement.outerHTML");
  for (const [drawn, kept] of [["false", ["rect"]], ["true", ["g", "text", "use", "rect"]]]) {
    await inOwnWorld(shop.cdp, (contextId) => shop.cdp.send("Runtime.evaluate", { expression: `Element.prototype.checkVisibility = () => ${drawn}`, contextId }));
    const shown = await shop.save("body > svg");
    assert.deepEqual(shown.notes, []);
    assert.deepEqual([...shown.svg.matchAll(/<(\w+) class="later"/g)].map((m) => m[1]), kept, shown.svg);
    assert.match(shown.svg, /<text class="both"[^>]* style="mix-blend-mode:multiply;contain:paint">Ac</);
    assert.doesNotMatch(shown.svg.replace(/<text [^>]*>/g, ""), /contain|writing-mode/);
  }
  assert.equal(await shop.evaluate("document.documentElement.outerHTML"), page);
  // A picture at an address, for which an <img> draws the sign of a broken
  // one: that sign is no part of the logo.
  const { svg, notes } = await shop.save("p", file(`${rect}<image width="20" height="20" href="https://acme.example/shine.png"/>`));
  assert.deepEqual(notes, []);
  assert.equal((await compared(shop, file(rect), svg)).differ, 0);
});

// What a site could try, with S for an address that is asked for: each runs
// a script or loads something in one way or another where it stands in a
// file that is opened or pasted, or would if it were read less well.
const RUN = "fetch('S')";
const XHTML = "http://www.w3.org/1999/xhtml";
const HOSTILE = [
  ["a script", `<script>${RUN}</script>`],
  ["a script of another prefix", `<s:script xmlns:s="http://www.w3.org/2000/svg">${RUN}</s:script>`],
  ["a script at an address", '<script href="S"/>'],
  ["a script of XHTML", `<h:script xmlns:h="${XHTML}">${RUN}</h:script>`],
  ["a script in a CDATA section", `<script><![CDATA[${RUN}]]></script>`],
  ["a script in a title", `<title>Acme<script>${RUN}</script></title>`],
  ["event handlers", `<g onload="${RUN}"><image href="x:" onerror="${RUN}"/><svg onload="${RUN}"/></g>`],
  ["an animation's handler", `<rect width="9" height="9"><animateTransform attributeName="transform" type="scale" from="1" to="2" dur="1ms" onbegin="${RUN}" onend="${RUN}"/><set attributeName="x" to="1" onbegin="${RUN}"/></rect>`],
  ["a frame of XHTML", `<h:iframe xmlns:h="${XHTML}" src="javascript:${RUN}"/><iframe xmlns="${XHTML}" src="S"/>`],
  ["embedded HTML", `<foreignObject width="60" height="40"><body xmlns="${XHTML}"><img src="S"/><img src="x:" onerror="${RUN}"/><iframe src="S"/></body></foreignObject>`],
  ["HTML's own media", `<h:img xmlns:h="${XHTML}" src="S"/><h:video xmlns:h="${XHTML}" src="S" autoplay="autoplay"/><h:object xmlns:h="${XHTML}" data="S"/><h:embed xmlns:h="${XHTML}" src="S"/><h:link xmlns:h="${XHTML}" rel="stylesheet" href="S"/>`],
  ["a link made a script by an animation", `<a><rect id="hit" width="60" height="40"/><animate attributeName="href" values="javascript:${RUN};javascript:${RUN}" dur="1s"/><set attributeName="xlink:href" to="javascript:${RUN}"/></a>`],
  ["a link that is a script", `<a xlink:href="java&#10;script:${RUN}"><rect width="60" height="40"/></a>`],
  ["an animateTransform of a link", `<image width="9" height="9"><animateTransform attributeName="href" type="translate" from="S" to="S" dur="1s"/><animate attributeName="href" to="S" dur="1s" fill="freeze"/></image>`],
  ["an import", "<style>@import 'S';</style>"],
  ["an import by url()", "<style>/**/@import url(S);rect{fill:red}</style>"],
  ["an import spelled with escapes", "<style>@\\69 mport \"S\";</style>"],
  ["an import in capitals after a charset", "<style>@charset \"utf-8\";@IMPORT url( 'S' ) all;</style>"],
  ["an import in XML references", "<style>&#64;import 'S';</style>"],
  ["an import in a title's style", "<title><style>@import 'S';</style></title><desc><style>@import 'S';</style></desc>"],
  ["an import in a style of XHTML", `<h:style xmlns:h="${XHTML}">@import 'S';</h:style>`],
  ["a namespace at an address", "<style>@namespace url(S);</style>"],
  ["addresses in a sheet", "<style>svg{background:url(S)}rect{fill:url(S#a);filter:url('S#f');mask:url(S);cursor:url(S),auto;clip-path:url(\"S#c\")}g{mask-image:url(S);list-style-image:url(S)}</style>"],
  ["addresses with escapes", "<style>svg{background:u\\72l(S)}rect{fill:\\55\\52\\4c('S#a')}g{mask:url(\\S)}</style>"],
  ["addresses in capitals and with comments", "<style>svg{background/**/:/**/URL( S )}rect{mask:url(S)/**/}</style>"],
  ["image-set() and its like", "<style>svg{background:image-set('S' 1x)}rect{mask:-webkit-image-set(url(S) 1x)}g{background:cross-fade(url(S),red)}text{background:src('S')}</style>"],
  ["an address by a variable", "<style>svg{--a:url(S);--b:'S';background:var(--a)}rect{mask-image:image-set(var(--b) 1x)}</style>"],
  ["the file itself as a background", "<style>svg{background:url(#self);-webkit-mask-box-image:url(#self);border-image:url(#self)}rect{-webkit-mask:url(#self)}</style>"],
  ["a font at an address", "<style>@font-face{font-family:F;src:url(S)}@font-face{font-family:G;src:url(#g)}text{font-family:F,G}</style><text y=\"20\">Acme</text>"],
  ["rules in rules", "<style>@media all{@supports (fill:red){svg{background:url(S)}}}@layer a{svg{background:url(S)}}svg{&{background:url(S)}}</style>"],
  ["a style after a stray bracket", "<style>}svg{background:url(S)}</style><style>a{b:c'\n}svg{background:url(S)}</style>"],
  ["style attributes", '<rect width="9" height="9" style="background:url(S);mask:u\\72 l(S)"/><g style="mask-image:url(&quot;S&quot;)"><rect width="9" height="9"/></g>'],
  ["attributes that are styles", '<rect width="9" height="9" fill="url(S#a)" mask="url(S)" filter="url(S#f)" clip-path="url(S#c)" cursor="url(S),auto"/>'],
  ["a picture at an address", '<image width="9" height="9" href="S"/><image width="9" height="9" xlink:href="S"/><image width="9" height="9" xmlns:y="http://www.w3.org/1999/xlink" y:href="S"/>'],
  ["a picture whose first address goes", '<image width="9" height="9" href="S" xlink:href="S"/>'],
  ["a picture at an address in references and spaces", '<image width="9" height="9" href="&#32;&#10;&#x68;ttpS"/><image width="9" height="9" href="//S"/>'],
  ["an SVG in a data: address", `<image width="60" height="40" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' onload='${RUN}'%3E%3Cimage href='S'/%3E%3C/svg%3E"/>`],
  ["an SVG said to be a PNG", `<image width="60" height="40" href="data:image/png,%3Csvg xmlns='http://www.w3.org/2000/svg'%3E%3Cimage href='S'/%3E%3C/svg%3E"/>`],
  ["parts at an address", '<use href="S#a"/><use xlink:href="data:image/svg+xml,%3Csvg id=\'a\'/%3E#a"/><linearGradient id="g" href="S#g"/><rect width="9" height="9" fill="url(#g)"/><text><textPath href="S#p">Acme</textPath></text>'],
  ["a filter's picture at an address", '<filter id="f"><feImage href="S"/></filter><rect width="9" height="9" filter="url(#f)"/>'],
  ["a base for its own ids", '<g xml:base="S"><use href="#a"/><image width="9" height="9" href="/hit/base/a.png"/></g>'],
  ["what other readers run", '<handler type="text/ecmascript">x</handler><listener/><video href="S" width="9" height="9"/><audio href="S"/><iframe href="S" width="9" height="9"/><discard/>'],
  ["names no parser of XML takes", "<rect width='9' height='9' aria-\"onload=\"S\"/><style>svg{font\\3a\\75\\72\\6c\\28 \\68ttpS\\29:x}</style>"],
  ["what a page's scripts would run", '<rect width="9" height="9" data-hx-get="S" hx-get="S" x-init="run" v-html="run" tabindex="0" autofocus="autofocus"/>'],
];
const marked = (text, at) => text.replaceAll("\\S", `\\68 ttp://${at.slice(7)}`).replaceAll("ttpS", at.slice(1)).replaceAll("//S", at.slice(5)).replaceAll("S", (s, i, all) => (/[A-Za-z]/.test(all[i - 1] || "") || /[A-Za-z]/.test(all[i + 1] || "") ? s : at));

// What a page's script can build in its own tree and no parser would.
const BUILT = `(at) => {
  const NS = "http://www.w3.org/2000/svg";
  const box = (id, fill) => {
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("width", "60");
    svg.setAttribute("height", "40");
    const rect = document.createElementNS(NS, "rect");
    rect.setAttribute("width", "60");
    rect.setAttribute("height", "40");
    svg.append(rect);
    fill(svg, (name, of = svg) => { const el = document.createElementNS(NS, name); of.append(el); return el; });
    const div = document.createElement("div");
    div.id = id;
    div.append(svg);
    document.body.append(div);
  };
  box("t0", (svg, add) => { const image = add("image"); image.setAttribute("xlink:href", at); image.setAttribute("width", "9"); image.setAttribute("height", "9"); });
  box("t1", (svg, add) => { add("s:script").textContent = "fetch('" + at + "')"; });
  box("t2", (svg, add) => { svg.setAttributeNS("urn:x", "x:onload", "fetch('" + at + "')"); svg.setAttributeNS("urn:x", "x:href", at); });
  box("t3", (svg, add) => { const g = add("g"); g.setAttribute("style", "mask:u\\u0001rl(" + at + ")"); g.id = "t3g"; });
  box("t4", (svg, add) => { add("title").append(new Comment("--!><img src='" + at + "'>"), "</title><script>fetch('" + at + "')</" + "script>"); });
  box("t5", (svg, add) => { const div = document.createElement("div"); div.innerHTML = '<svg><rect a"onload="fetch(\\'' + at + '\\')" width="9" height="9"/></svg>'; svg.append(div.querySelector("rect")); });
  box("t6", (svg, add) => { svg.append(document.createProcessingInstruction("xml-stylesheet", "href='" + at + "'")); });
  return 7;
}`;

test("whatever a site puts into its logo, the vector saved of it runs nothing and asks for nothing, opened by itself or pasted into a page", { skip: noBrowser }, async (t) => {
  const shop = await workshop(t);
  const written = [];
  const rect = '<rect width="60" height="40" fill="#2050c0"/>';
  // As a file, each as the whole of a logo, and four that no element holds.
  const file = (body, before = "") => `${before}<svg ${SVG} xmlns:xlink="http://www.w3.org/1999/xlink" width="60" height="40" id="self">${rect}${body}</svg>`;
  const names = HOSTILE.map(([what]) => what);
  const files = HOSTILE.map(([, body]) => file(body));
  const at = (kind, i) => `${shop.origin}/hit/${kind}/${i}`;
  for (const [what, text] of [
    ["a style sheet named before the root", file("", '<?xml-stylesheet href="S" type="text/css"?>')],
    ["an entity that is a script", file("&run;", `<!DOCTYPE svg [<!ENTITY run "<script xmlns='http://www.w3.org/2000/svg'>${RUN.replaceAll("'", "&#39;")}</script>">]>`)],
    ["an entity at an address", file("&far;", '<!DOCTYPE svg [<!ENTITY far SYSTEM "S">]>')],
    ["a handler on the root", `<svg ${SVG} width="60" height="40" onload="${RUN}" onfocusin="${RUN}">${rect}</svg>`],
  ]) {
    names.push(what);
    files.push(text);
  }
  await shop.show("<!doctype html><title>x</title><p>x</p>");
  for (const [i, text] of files.entries()) {
    const { svg } = await shop.save("p", marked(text, at("file", i)));
    if (svg) written.push([`file/${i}`, `${names[i]}, in a file`, svg]);
  }
  const inFiles = written.length;
  // Drawn in the page, read by the browser's own reader of HTML, one at a
  // time, as a style in one is the whole page's.
  await shop.show("<!doctype html><title>x</title><body>");
  for (const [i, [, body]] of HOSTILE.entries()) {
    await shop.evaluate(`document.body.innerHTML = ${JSON.stringify(`<svg width="60" height="40">${rect}${marked(body, at("page", i))}</svg>`)}; 0`);
    const { svg } = await shop.save("body > svg");
    if (svg) written.push([`page/${i}`, `${names[i]}, in the page`, svg]);
  }
  const built = await shop.evaluate(`document.body.innerHTML = ""; (${BUILT})(${JSON.stringify(at("built", 0))})`);
  for (let i = 0; i < built; i++) {
    const { svg } = await shop.save(`#t${i} > svg`);
    if (svg) written.push([`built/${i}`, `what a script built, ${i}`, svg]);
  }
  // A drawing that stands without what goes keeps its vector, so there is
  // something to look at.
  assert.ok(inFiles >= 30 && written.length >= inFiles + 25, `${inFiles} of ${files.length} files, ${written.length} in all`);

  // Each opened as a document of its own, and pasted into one, clicked too.
  // The pages above asked for /hit/, and some of that may still be on its
  // way, so what these ask for is told by another name.
  // Each page it is pasted into asks for one thing of the test's own once it
  // has drawn it and clicked, after whatever else it would ask for.
  const click = (id) => `<script>onload = () => { document.querySelectorAll("svg *").forEach((el) => el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))); setTimeout(() => fetch("/last/${id}"), 200); }</script>`;
  for (const [id, , saved] of written) {
    const svg = saved.replaceAll("/hit/", "/ask/");
    shop.pages[`/open/${id}.svg`] = svg;
    shop.pages[`/paste/${id}.html`] = `<!doctype html><title>x</title><body>${svg}${click(id)}`;
  }
  const own = new Set(["/page.html", "/favicon.ico", ...Object.keys(shop.pages)]);
  await shop.show(`<!doctype html><title>x</title>${written.map(([id]) => `<iframe src="/open/${id}.svg"></iframe><iframe src="/paste/${id}.html"></iframe>`).join("")}`);
  for (const until = Date.now() + 60_000; ; await new Promise((resolve) => setTimeout(resolve, 50))) {
    const left = written.filter(([id]) => !shop.asked.includes(`/last/${id}`));
    if (!left.length) break;
    assert.ok(Date.now() < until, `not drawn or not clicked: ${left.map(([, what]) => what).join(", ")}`);
  }
  const told = (url) => {
    const [, how, kind, i] = url.split("/");
    const [, what] = written.find(([id]) => id === (how === "ask" ? `${kind}/${i}` : `${kind}/${parseInt(i, 10)}`)) || [];
    return `${what}: ${url}`;
  };
  assert.deepEqual([...new Set(shop.asked)].filter((url) => !own.has(url) && !/^\/(?:hit|last)\//.test(url)).map(told), []);
  // Each was opened, once: a background that is the file itself asks twice.
  for (const url of own) {
    if (!url.startsWith("/open/") && !url.startsWith("/paste/")) continue;
    assert.equal(shop.asked.filter((one) => one === url).length, 1, told(url));
  }
  // Nor does one name an address or a script, but for the words of a title.
  for (const [, what, svg] of written) assert.doesNotMatch(svg.replace(/ xmlns(?::xlink)?="[^"]*"|<title>[^<]*/g, ""), /127\.0\.0\.1|<script|\son\w+=|javascript:|@import|data:image\/svg/i, what);
});

test("a vector is read once more as it is written, strictly, and one with anything in it but a drawing is not saved", async (t) => {
  const dir = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-vectors-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mark = { kind: "svg", backendNodeId: 1, src: "" };
  let count = 0;
  const saved = async (value) => {
    const name = `logo-${++count}.svg`;
    const notes = [];
    const cdp = { world: 7, send: async (method) => (method === "DOM.resolveNode" ? { object: { objectId: "o" } } : { result: { value } }) };
    const file = await saveVector(cdp, mark, dir, name, notes);
    assert.equal(fs.existsSync(path.join(dir, name)), file === name, value);
    if (file) assert.equal(fs.readFileSync(path.join(dir, file), "utf8"), `${value}\n`);
    return file ? "saved" : notes.map((note) => (NOTE.unknown.test(note) ? "unknown" : note)).join(" ");
  };
  const open = `<svg ${SVG}`;
  for (const svg of [
    `${open}/>`,
    `${open} width="10" height="10" viewBox="0 0 10 10"><title>Acme &lt;script&gt; onload="x" &#x9b;</title><g><path d="M0 0h1"/></g></svg>`,
    `${open} xmlns:xlink="http://www.w3.org/1999/xlink"><use xlink:href="#a"/><image href="${PNG}"/></svg>`,
    `${open}><style>.a{fill:url(#a)}</style><text xml:space="preserve">a &amp; b</text></svg>`,
  ]) assert.equal(await saved(svg), "saved", svg);
  for (const svg of [
    `${open}><!-- a --></svg>`,
    `${open}><style><![CDATA[.a{}]]></style></svg>`,
    `${open}><?a b?></svg>`,
    `${open}/><!DOCTYPE svg>`,
    `${open}/>a`,
    `${open}/>${open}/>`,
    `${open}><g></svg>`,
    `${open}><g>`,
    `${open}>a</svg>`,
    `${open}><title><style>.a{}</style></title></svg>`,
    `${open}><title>a & b</title></svg>`,
    `${open}><title>&nbsp;</title></svg>`,
    `${open}><title>&#0;</title></svg>`,
    `${open}><path d='M0 0'/></svg>`,
    `${open}><path d="M0 0"id="a"/></svg>`,
    `${open}><path d="M0 0" hidden/></svg>`,
    `${open}><Path d="M0 0"/></svg>`,
    `${open}><s:path d="M0 0"/></svg>`,
    `${open}><foreignObject/></svg>`,
    `${open}><animate attributeName="href" to="#a"/></svg>`,
    `${open}><animateTransform attributeName="href" to="#a"/></svg>`,
    `${open}><a href="#a"/></svg>`,
    `<svg xmlns="${XHTML}"/>`,
    `${open} xmlns:xlink="${XHTML}"/>`,
    `${open} xmlns:x="urn:x"/>`,
    `${open} xml:base="https://acme.example/"/>`,
    `${open} data-name="a"/>`,
    `${open}><use href="https://acme.example/a.svg#a"/></svg>`,
    `${open}><use href="a.svg#a"/></svg>`,
    `${open}><use href="${PNG}"/></svg>`,
    `${open}><image href="data:image/svg+xml;base64,AAAA"/></svg>`,
    `${open}><image href="&#x68;ttps://acme.example/a.png"/></svg>`,
    `${open}><path id="https://acme.example/"/></svg>`,
    `${open}><path fill="url(https://acme.example/a.svg#a)"/></svg>`,
    `${open}><path fill="u\\72l(#a)"/></svg>`,
    `${open}><image src="https://acme.example/a.png"/></svg>`,
    `${open} background="https://acme.example/a.png"/>`,
    `${open}><style>svg{--a:url(#self);background:var(--a)}</style></svg>`,
    `${open}><path style="background:url(#a)"/></svg>`,
    `${open}><path style="position:fixed"/></svg>`,
    `${open}><path style="fill:red/* a */"/></svg>`,
    `${open}><style>@import "a.css";</style></svg>`,
    `${open}><style>&#64;import "a.css";</style></svg>`,
    `${open}><style>.a{background:image-set("a.png" 1x)}</style></svg>`,
    `${open}><style>.a{fill:red</style></svg>`,
    `${open}><style>&lt;!-- .a{fill:red} --&gt;</style></svg>`,
  ]) assert.equal(await saved(svg), "unknown", svg);
  // An escape in it that the file is written without does not hide a word.
  assert.equal(await saved(`${open}><path style="mask:u\u0001rl(https://acme.example/)"/></svg>`), "unknown");
});

test("a logo's two files are new ones: a file or a link that has the name already is neither written nor followed", { skip: noBrowser }, async (t) => {
  const shop = await workshop(t);
  await shop.show('<!doctype html><title>Acme</title><header><a href="/"><svg width="120" height="30" aria-label="Acme"><rect width="120" height="30" fill="#c02050"/></svg></a></header>');
  const { marks } = await findLogos(shop.cdp, `${shop.origin}/page.html`, 1200, 900);
  assert.equal(marks.length, 1);
  for (const [name, link] of [["logo-01.png", false], ["logo-01.svg", false], ["logo-01.png", true], ["logo-01.svg", true]]) {
    const dir = fs.mkdtempSync(path.join(shop.dir, "kit-"));
    const other = path.join(shop.dir, `other-${path.basename(dir)}`);
    fs.writeFileSync(other, "mine");
    if (link) fs.symlinkSync(other, path.join(dir, name));
    else fs.writeFileSync(path.join(dir, name), "mine");
    await assert.rejects(captureLogos(shop.cdp, marks, dir, 1200, 900), { code: "EEXIST" }, `${name} ${link}`);
    assert.equal(fs.readFileSync(path.join(dir, name), "utf8"), "mine", `${name} ${link}`);
    assert.equal(fs.readFileSync(other, "utf8"), "mine");
  }
});

test("a kit of a page whose logo is a sprite in a file of its own keeps the picture, saves no vector of it and says why", { skip: noBrowser }, async (t) => {
  const page = `<!doctype html><html><head><title>Acme</title><style>body{margin:0}header,footer{height:80px}main{height:900px}</style></head><body>
    <header><a href="/" aria-label="Acme"><svg width="120" height="30"><rect width="30" height="30" fill="#c02050"/><use href="/sprite.svg#logo"></use></svg></a></header><main><h1>Acme</h1></main>
    <footer><a href="/"><img src="/logo.svg" alt="Acme" width="140" height="36"></a></footer></body></html>`;
  const server = http.createServer((req, res) => {
    if (req.url === "/") return res.writeHead(200, { "content-type": "text/html" }).end(page);
    if (req.url === "/sprite.svg") return res.writeHead(200, { "content-type": "image/svg+xml" }).end(`<svg ${SVG}><symbol id="logo" viewBox="0 0 120 30"><rect x="40" width="80" height="30" fill="#2050c0"/></symbol></svg>`);
    if (req.url === "/logo.svg") return res.writeHead(200, { "content-type": "image/svg+xml" }).end(`<svg ${SVG} width="140" height="36"><style>@import url(https://fonts.googleapis.com/css?family=Inter);.a{fill:#c02050}</style><a href="javascript:alert(1)"><rect class="a" width="140" height="36"/></a></svg>`);
    return res.writeHead(404).end();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-vectors-"));
  t.after(() => {
    server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const dir = path.join(parent, "kit");
  const { kit } = await makeKit(`http://127.0.0.1:${server.address().port}/`, { dir, stores: false });
  assert.deepEqual(kit.logos.map((logo) => [logo.file, logo.where, logo.svg]), [["logo-01.png", "header", ""], ["logo-02.png", "footer", "logo-02.svg"]]);
  const notes = withoutBusyNotes(kit.notes);
  assert.equal(notes.length, 1, JSON.stringify(notes));
  assert.match(notes[0], NOTE.address);
  assert.match(notes[0], /^logo-01\.png /);
  assert.ok(fs.readFileSync(path.join(dir, "BRAND.md"), "utf8").includes("- logo-01.png has no vector beside it: "));
  assert.deepEqual(fs.readdirSync(dir).filter((name) => /^logo/.test(name)).sort(), ["logo-01.png", "logo-02.png", "logo-02.svg"]);
  assert.equal(fs.readFileSync(path.join(dir, "logo-02.svg"), "utf8"), `<svg ${SVG} width="140" height="36"><style>.a{fill:#c02050}</style><g><rect class="a" width="140" height="36"/></g></svg>\n`);
});
