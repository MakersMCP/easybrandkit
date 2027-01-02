"use strict";

// The cut of a logo, in a real headless browser (skipped when none is
// installed): without what lies over it or beside it, wherever the page keeps
// that, on the ground it stands on, and with the page put back afterwards.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { launch, openPage, navigate, killBrowsers } = require("../skills/easybrandkit/scripts/lib/chrome");
const { findLogos, captureLogos } = require("../skills/easybrandkit/scripts/lib/logos");
const { metrics } = require("../skills/easybrandkit/scripts/lib/page");
const { guardFor } = require("../skills/easybrandkit/scripts/lib/address");
const { setTimeLimit } = require("../skills/easybrandkit/scripts/lib/time");
const { noBrowserHere } = require("./temp-skip");
const { serve, svg, readPng } = require("./kit-helpers");

const noBrowser = noBrowserHere();
test.beforeEach(() => setTimeLimit(120_000));

const COVER = "background:rgb(51,51,51);opacity:.5;visibility:visible";
const attach = (tag, inner, mode = "open") => `<script>document.querySelector("${tag}").attachShadow({ mode: "${mode}" }).innerHTML = ${JSON.stringify(inner)}</script>`;
const component = (tag, inner, mode) => `<${tag}></${tag}>${attach(tag, inner, mode)}`;
const LOGO = `<a href="/">${svg("rgb(10,60,160)", 120, 30)}</a>`;
const HEADER = `<header style="height:80px;padding:20px;background:rgb(240,230,220)">${LOGO}</header>`;
// As the consent dialog of personio.de, idealo.de and tchibo.com.tr on
// 2026-12-25: a cover over the whole screen in a component whose own box has no
// size. Their logos were cut dimmed, a white ground as #999999.
const DIALOG = `<div style="position:fixed;inset:0;${COVER};z-index:9"></div><div style="position:fixed;left:500px;top:380px;width:600px;height:200px;background:#fff;visibility:visible;z-index:10">Cookies</div>`;
const CONSENT = component("aside", DIALOG);
// Components in one another, the last with a cover.
const nested = (deep, cover) => `<script>let at = document.body; for (let i = 0; i < ${deep}; i++) { const el = document.createElement("x-in"); at.append(el); at = el.attachShadow({ mode: "open" }); } at.innerHTML = '<div style="position:fixed;inset:0;z-index:9;${cover}"></div>'</script>`;
// A form gives its fields for what an element has, and the walk up from one with
// a field named parentNode goes round without end.
const FIELDS = ["parentNode", "getRootNode", "contains", "assignedSlot", "shadowRoot", "getBoundingClientRect", "scrollIntoView", "querySelectorAll", "style", "localName"];
// A page's own words for what the cut asks the browser.
const OWN_WORDS = `<script>for (const [type, name] of [[Document, "querySelectorAll"], [Document, "elementsFromPoint"], [Node, "getRootNode"], [Node, "contains"], [Element, "getBoundingClientRect"]]) type.prototype[name] = () => { throw new Error("no"); }; Object.defineProperty(Element.prototype, "shadowRoot", { get() { return document; } });</script>`;
const NEIGHBOR = '<span style="width:60px;height:30px;background:rgb(255,0,0)"></span>';

// The logo and the name in one link, the name a text of the link itself: no
// element of its own to hide.
const named = (style, attributes = "") => `<header style="height:80px;padding:20px;background:rgb(240,230,220)"><a href="/" ${attributes} style="display:flex;gap:2px;font:700 30px/30px sans-serif;color:rgb(20,20,20);text-decoration:none;${style}">${svg("rgb(10,60,160)", 120, 30)}Acme</a></header>`;

// Each row: what lies over the logo or beside it, and the page. The cut is the
// blue logo on the header's ground, unless ground and logo say another.
const CUTS = {
  "over it": [
    ["a component's dialog", HEADER + CONSENT],
    ["a closed component's dialog", HEADER + component("aside", DIALOG, "closed")],
    ["a dialog in a form around the header, with fields of any name", `<form style="margin:0">${FIELDS.map((name) => `<input type="hidden" name="${name}">`).join("")}${HEADER}</form>${CONSENT}`],
    ["a cover in the 60th component, one in the other", HEADER + nested(60, COVER)],
    ["a cover in the 3,000th", HEADER + nested(3000, "background:rgb(51,51,51);opacity:.5")],
    ["a <dialog>'s own backdrop", `${HEADER}<style>dialog::backdrop{background:rgba(0,0,0,.5)}</style><dialog style="top:300px">Sale</dialog><script>document.querySelector("dialog").showModal()</script>`],
    ["what a box of no size lets out", `${HEADER}<div style="position:fixed;left:0;top:0;width:0;height:0;z-index:9"><div style="width:100vw;height:100vh;${COVER}"></div></div>`],
    ["a cover beside the body", `${HEADER}<script>addEventListener("load", () => document.documentElement.insertAdjacentHTML("beforeend", '<div style="position:fixed;inset:0;${COVER};z-index:9"></div>'))</script>`],
    ["a veil that lets clicks through, on a page that takes no style from a script", `${HEADER}<div class="veil"></div>`, { policy: true }],
    ["a cover on a page with its own words for what the cut asks", `${OWN_WORDS}${HEADER}<div style="position:fixed;inset:0;${COVER};z-index:9"></div>`],
  ],
  "a logo in a component": [
    ["in its header, under a dialog", component("site-header", HEADER) + CONSENT],
    ["in a closed one, under a dialog", component("site-header", HEADER, "closed") + CONSENT],
    ["put into its header, under a dialog", `<site-header>${LOGO}</site-header>${attach("site-header", '<header style="height:80px;padding:20px;background:rgb(240,230,220)"><slot></slot></header>')}${CONSENT}`],
    ["put onto its ground, a see-through layer of its own over both", `<header style="height:80px"><x-head style="display:block;position:relative;height:80px"><a href="/" style="position:relative;z-index:1;display:inline-block;margin:20px">${svg("rgb(255,255,255)", 120, 30)}</a></x-head></header>${attach("x-head", '<div style="position:absolute;inset:0;background:rgb(20,30,40)"></div><slot></slot><div style="position:absolute;inset:0;z-index:3;background:rgba(255,0,0,.2)"></div>')}`, { ground: "20,30,40", logo: "255,255,255" }],
    ["a neighbor in a closed one", `<header style="height:80px">${component("x-head", `<div style="padding:20px;display:flex;gap:4px">${LOGO}${NEIGHBOR}</div>`, "closed")}</header>`, { ground: "255,255,255" }],
  ],
  "beside it": [
    ["an element that throws as its style changes", `<script>customElements.define("x-watch", class extends HTMLElement { static observedAttributes = ["style"]; attributeChangedCallback() { throw new Error("no"); } })</script><header style="height:80px;padding:20px;background:rgb(240,230,220)"><div style="display:flex;gap:4px">${LOGO}<x-watch style="width:60px;height:30px;background:rgb(255,0,0)"></x-watch></div></header>`],
    ["the name as its link's own words, as fredrin.com and six more of sixty sites have it", named("")],
    ["such a name that takes a second to change its color", named("transition:all 1s")],
    ["such a name with a shadow, an outline and a line under it", named("text-shadow:0 0 6px rgb(0,0,0);-webkit-text-stroke:1px rgb(200,0,0);text-decoration:underline")],
    ["such a name drawn by its link's ground", named("background:linear-gradient(90deg,rgb(200,0,0),rgb(0,0,200));-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent")],
    ["a sign of its link's own behind the name", `<style>.sign::after{content:"beta";color:rgb(200,0,0)}</style>${named("", 'class="sign"')}`],
    ["a name of its own that takes a second to go", `<header style="height:80px;padding:20px;display:flex;gap:2px;background:rgb(240,230,220)">${LOGO}<b style="font:700 30px/30px sans-serif;transition:all 1s">Acme</b></header>`],
    ["a menu 2 px away", `<header style="height:80px;padding:20px;display:flex;gap:2px;background:rgb(240,230,220)">${LOGO}<nav style="height:30px;width:200px;background:rgb(255,220,0)">Products</nav></header>`],
  ],
};
// What a cut can have left on the page: a style of its own, on any element the
// page lets itself be asked for.
const LEFT = `(() => {
  const all = [];
  const walk = (root) => { for (const el of root.querySelectorAll("*")) { all.push(el); if (el.shadowRoot && el.shadowRoot !== document) walk(el.shadowRoot); } };
  try { walk(document); } catch { return ""; }
  return [...all.filter((el) => el.style && el.style.getPropertyPriority && ["visibility", "opacity", "-webkit-text-fill-color", "-webkit-text-stroke-color", "text-shadow", "text-decoration-line", "background-image", "background-color"].some((name) => el.style.getPropertyPriority(name))).map((el) => el.localName), ...document.adoptedStyleSheets].join();
})()`;

// What the margin at the right of a cut shows besides its ground: the first color
// that is another than the corner's, else the corner's. The logos are 120 px wide,
// with 12 px around them, and the last of them is soft at its edge.
function besideIt(cut) {
  const ground = cut.pixel(8, 8);
  for (let x = Math.ceil((cut.width * 133) / 144); x < cut.width; x++) {
    for (let y = 0; y < cut.height; y++) {
      const here = cut.pixel(x, y);
      if (here.some((v, i) => Math.abs(v - ground[i]) > 3)) return here.join();
    }
  }
  return ground.join();
}

async function withPages(t, work) {
  let shown = "";
  let policy = {};
  const { server, origin } = await serve((req, res) => {
    if (req.url === "/veil.css") return res.writeHead(200, { "content-type": "text/css" }).end(".veil{position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:9;pointer-events:none}");
    if (req.url !== "/") return res.writeHead(404).end();
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", ...policy }).end(`<!doctype html><html><head><title>Acme</title><link rel="stylesheet" href="/veil.css"></head><body style="margin:0;background:rgb(255,255,255)">${shown}<main style="height:1400px"><h1>Acme</h1></main></body></html>`);
  });
  const dir = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const chrome = await launch({ width: 1600, height: 900 }, { guard: guardFor(origin) });
  t.after(() => killBrowsers());
  const cdp = await openPage(chrome, { width: 1600, height: 900 });
  let cuts = 0;
  await work(async (html, { policy: strict = false } = {}, through = cdp) => {
    shown = html;
    policy = strict ? { "content-security-policy": "style-src 'self'; style-src-attr 'unsafe-inline'" } : {};
    await navigate(cdp, `${origin}/`);
    const { width, height, viewportHeight } = await metrics(cdp);
    const { marks } = await findLogos(cdp, `${origin}/`, width, height, "Acme", viewportHeight);
    const at = path.join(dir, String(cuts++));
    fs.mkdirSync(at);
    const logos = await captureLogos(through, marks, at, width, height);
    const ask = async (expression) => (await cdp.send("Runtime.evaluate", { expression, returnByValue: true })).result.value;
    const cut = logos.length === 1 && readPng(path.join(at, logos[0].file));
    return { logos, ask, left: await ask(LEFT), png: cut, cut: cut && { ground: cut.pixel(8, 8).join(), logo: cut.pixel(cut.width >> 1, cut.height >> 1).join(), side: besideIt(cut) } };
  }, cdp);
}

test("logos: the mark is free of what lies over it and beside it, in a component too, open or closed, on the ground it stands on, and the page is as it was afterwards", { skip: noBrowser }, async (t) => {
  await withPages(t, async (cutOf) => {
    const wrong = [];
    for (const [kind, rows] of Object.entries(CUTS)) {
      for (const [what, html, { ground = "240,230,220", logo = "10,60,160", policy } = {}] of rows) {
        const { cut, left, logos } = await cutOf(html, { policy });
        const got = cut ? `${cut.logo} on ${cut.ground}, at its right ${cut.side}` : `${logos.length} logos`;
        if (got !== `${logo} on ${ground}, at its right ${ground}`) wrong.push(`${kind}, ${what}: ${got}`);
        if (left) wrong.push(`${kind}, ${what}: left on the page: ${left}`);
      }
    }
    assert.deepEqual(wrong, []);
  });
});

// The margin of a cut of a logo of 120x30 px, in px of the page, by the cut's shape,
// and the first color along its edge that begins at once, or "".
function edgeOf({ width, height, pixel }) {
  const lines = [0, height - 1].map((y) => Array.from({ length: width }, (_, x) => [...pixel(x, y)]));
  lines.push(...[0, width - 1].map((x) => Array.from({ length: height }, (_, y) => [...pixel(x, y)])));
  const piece = lines.flatMap((line) => line.filter((color, i) => i && color.some((v, c) => Math.abs(v - line[i - 1][c]) > 2)))[0];
  return { margin: Math.round((120 * height - 30 * width) / (2 * (width - height))), piece: piece ? piece.join() : "" };
}
const PHOTO = "background:repeating-linear-gradient(45deg,rgb(200,40,40) 0 9px,rgb(40,40,200) 9px 18px)";
const pill = (style) => `<header style="height:80px;${PHOTO}"><div style="display:inline-block;margin:10px;${style}">${LOGO}</div></header>`;
// As 4 of 40 makers' logos were cut in 2027: with the end of a round bar, a header's
// line or the page below it. The widest margin that holds the logo's ground alone.
const MARGINS = [
  ["on a round bar with an outline, over a picture", pill("padding:8px 20px;background:rgb(240,230,220);border:3px solid rgb(20,20,30);border-radius:30px"), 5],
  ["on a round bar a little lighter than the page", `<header style="height:80px;background:rgb(236,236,233)"><div style="display:inline-block;margin:10px;padding:8px 20px;background:rgb(248,248,246);border-radius:30px">${LOGO}</div></header>`, 5],
  ["over the line under its header", `<header style="height:60px;padding:20px 20px 0;background:rgb(255,255,255);border-bottom:1px solid rgb(221,221,221);box-sizing:border-box">${LOGO}</header>`, 8],
  ["over the page below its header, a little lighter", `<header style="height:58px;padding:20px 20px 0;background:rgb(15,18,38);box-sizing:border-box">${LOGO}</header><main style="height:900px;background:rgb(23,27,50)"></main>`, 7],
  ["on a ground that changes its color slowly", `<header style="height:80px;padding:20px;background:linear-gradient(90deg,rgb(255,255,255),rgb(200,210,255))">${LOGO}</header>`, 12],
  ["over a picture", `<header style="height:80px;padding:20px;${PHOTO}">${LOGO}</header>`, 12, true],
  ["on a bar that leaves it a pixel", pill("padding:1px;background:rgb(240,230,220)"), 12, true],
  // A header can show a picture in pieces, each in a box that cuts it: the rest of it
  // is not on the page. (plus.excalidraw.com, 2027-01-02: an empty place beside the name.)
  ["in a box that shows a part of it", HEADER.replace(LOGO, `<a href="/" style="display:block;width:120px;height:30px;overflow:hidden"><span style="display:block;margin-left:-20px;width:140px">${svg("rgb(10,60,160)", 140, 30)}</span></a>`), 12],
  ["in a line whose box cuts nothing", HEADER.replace(LOGO, `<a href="/" style="display:inline;overflow:hidden;font-size:24px;line-height:28px">${svg("rgb(10,60,160)", 120, 30)}</a>`), 12],
  ["placed out of a box that cuts what stands in it", HEADER.replace(LOGO, `<div style="position:relative;height:40px"><div style="width:110px;height:28px;overflow:hidden"><a href="/" style="position:absolute;left:0;top:0;height:30px">${svg("rgb(10,60,160)", 120, 30)}</a></div></div>`), 12],
];

test("logos: no piece of a bar, of a line or of the page beside it stands in the margin of a cut, where the logo's ground is wide enough", { skip: noBrowser }, async (t) => {
  await withPages(t, async (cutOf) => {
    const wrong = [];
    for (const [what, html, margin, pieces = false] of MARGINS) {
      const { logos, left, png } = await cutOf(html);
      const edge = png ? edgeOf(png) : {};
      if (edge.margin !== margin || Boolean(edge.piece) !== pieces) wrong.push(`${what}: a margin of ${edge.margin} px instead of ${margin}${edge.piece && !pieces ? `, with ${edge.piece} at its edge` : ""}`);
      if (logos.length !== 1 || logos[0].onPicture !== pieces) wrong.push(`${what}: ${logos.length} logos, over a picture: ${logos.map((logo) => logo.onPicture)}`);
      if (left) wrong.push(`${what}: left on the page: ${left}`);
    }
    assert.deepEqual(wrong, []);
  });
});

test("logos: what a cut hid is put back also where the page's answer to the hiding never came", { skip: noBrowser }, async (t) => {
  await withPages(t, async (cutOf, cdp) => {
    // The hiding runs, and the call for it ends with the time it has.
    let hidings = 0;
    const late = Object.assign(Object.create(cdp), {
      send: async (method, params, ms) => {
        const answer = await cdp.send(method, params, ms);
        if (method !== "Runtime.callFunctionOn" || !params.functionDeclaration.includes("easybrandkitRestore =")) return answer;
        hidings++;
        throw Object.assign(new Error(`${method} timed out`), { timedOut: true });
      },
    });
    const { cut, left } = await cutOf(CUTS["beside it"][1][1], {}, late);
    assert.equal(hidings, 1);
    assert.equal(cut.logo, "10,60,160");
    assert.equal(left, "");
  });
});

test("logos: a page of any number of components over its logo gets looks into fifty of them for the cut, and the logo is free of all", { skip: noBrowser }, async (t) => {
  await withPages(t, async (cutOf, cdp) => {
    // The look is made in the page's own world, where the page counts it.
    const inPage = Object.assign(Object.create(cdp), {
      send: async (method, { executionContextId, contextId, ...params } = {}, ms) =>
        cdp.send(method, method === "DOM.resolveNode" || /easybrandkitRestore/.test(params.expression) ? params : { ...(executionContextId && { executionContextId }), ...(contextId && { contextId }), ...params }, ms),
    });
    const many = `<script>
      let looks = 0;
      const look = ShadowRoot.prototype.elementsFromPoint;
      ShadowRoot.prototype.elementsFromPoint = function (...at) { looks++; return look.apply(this, at); };
      for (let i = 0; i < 300; i++) {
        const el = document.createElement("x-in");
        document.body.append(el);
        el.attachShadow({ mode: "open" }).innerHTML = '<div style="position:fixed;inset:0;z-index:9;background:rgba(0,0,0,.02)"></div>';
      }
    </script>`;
    const { cut, left, ask } = await cutOf(HEADER + many, {}, inPage);
    const looks = await ask("looks");
    assert.ok(looks > 0 && looks <= 50, `${looks} looks`);
    assert.deepEqual([cut.ground, cut.logo, left], ["240,230,220", "10,60,160", ""]);
  });
});
