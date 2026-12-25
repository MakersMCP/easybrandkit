"use strict";

// What lies over a page and what the page pins of its own, in a real headless
// browser (skipped when none is installed): which boxes are hidden for the
// first screen, on which pages the walk down is let go, and what a kit of a page
// under a dialog says of the page and of the dialog.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { makeKit } = require("../skills/easybrandkit/scripts/lib/kit");
const { launch, openPage, navigate, killBrowsers } = require("../skills/easybrandkit/scripts/lib/chrome");
const { findLogos } = require("../skills/easybrandkit/scripts/lib/logos");
const { metrics, hideOverlays, freeScroll } = require("../skills/easybrandkit/scripts/lib/page");
const { guardFor } = require("../skills/easybrandkit/scripts/lib/address");
const { setTimeLimit } = require("../skills/easybrandkit/scripts/lib/time");
const { noBrowserHere } = require("./temp-skip");
const { serve, svg, readPng } = require("./kit-helpers");

const noBrowser = noBrowserHere();
test.beforeEach(() => setTimeLimit(120_000));

const page = (body, style = "") => `<!doctype html><html><head><title>Acme</title><style>
  body{margin:0;background:#fff}
  a{display:inline-block}
  .pin{position:fixed}
  .all{position:fixed;inset:0}
  ${style}
</style></head><body>${body}</body></html>`;
// A header of a logo and two links, a heading and a button on the first screen,
// and more below it.
const LOGO = `<a href="/">${svg("rgb(10,60,160)", 120, 30)}</a>`;
const HEAD = `<header id="head" class="pin" style="left:0;right:0;top:0;height:60px;background:#fff">${LOGO}<a href="/a">Pricing</a></header>`;
const TOP = '<section style="height:1400px;padding-top:200px"><h1>Acme for teams</h1><a href="/start">Start now</a></section>';
const MORE = '<section style="height:900px"><h2>Plans that grow</h2><p>One</p><p>Two</p></section><footer style="height:200px">The end</footer>';
const PAGE = HEAD + TOP + MORE;
const DIALOG = '<div role="dialog" style="width:400px;height:300px;background:#fff">We use cookies <button>OK</button></div>';

// Runs work with a tab, on pages this process serves.
async function withTab(t, work) {
  let shown = "";
  const { server, origin } = await serve((req, res) => (req.url === "/" ? res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(shown) : res.writeHead(404).end()));
  t.after(() => server.close());
  const chrome = await launch({ width: 1600, height: 900 }, { guard: guardFor(origin) });
  t.after(() => killBrowsers());
  const cdp = await openPage(chrome, { width: 1600, height: 900 });
  const ask = async (expression) => (await cdp.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value;
  await work({ cdp, ask, show: async (html) => ((shown = html), navigate(cdp, `${origin}/`)) });
}

// Each row: what is pinned, the page, and the ids of what is hidden for the
// first screen. All else that has an id stays.
const PINNED = {
  "what lies over the page": [
    ["a wall over a header the page pins, a heading and one button", `${PAGE}<div id="wall" class="all" style="background:rgba(0,0,0,.5)"></div>`, "wall"],
    ["a wall one can see through over a heading alone", `<h1>Acme</h1><div id="wall" class="all" style="background:rgba(0,0,0,.5)"><p>Hello</p></div>`, "wall"],
    ["a solid one over a heading and a line", `<h1>Acme</h1><p>For teams</p><div id="wall" class="all" style="background:#fff"><p>Hello</p></div>`, "wall"],
    ["a solid one over a header and a heading", `${PAGE}<div id="wall" class="all" style="background:#fff"><p>Choose your country</p></div>`, "wall"],
    ["a dialog of the whole screen over a page of two words", `<h1>Acme</h1><div id="wall" class="all" role="dialog"><p>Choose</p></div>`, "wall"],
    ["a dialog of one color over a heading alone", `<h1>Acme</h1><div id="wall" class="all" role="dialog" style="background:#fff"></div>`, "wall"],
    ["a box around a dialog", `<h1>Acme</h1><div id="holder" class="all">${DIALOG}</div>`, "holder"],
    ["a modal box by aria-modal", `<h1>Acme</h1><div id="wall" class="all" aria-modal="true"><p>Choose</p></div>`, "wall"],
    ["a <dialog> the page pins", `<h1>Acme</h1><dialog id="wall" class="all" open>Choose</dialog>`, "wall"],
    ["a cookie bar in a <footer>", `${PAGE}<footer id="bar" class="pin cookie-consent" style="left:0;right:0;bottom:0;height:120px;background:#111">We use cookies</footer>`, "bar"],
    ["a cookie bar at the top", `${TOP}${MORE}<div id="bar" class="pin cookie-bar" style="left:0;right:0;top:0;height:60px;background:#111">We use cookies</div>`, "bar"],
    ["a chat bubble", `${PAGE}<div id="chat" class="pin" style="right:20px;bottom:20px;width:60px;height:60px;background:#0a0">Chat</div>`, "chat"],
    ["a box at the top, over the heading", `${HEAD}<h1 style="margin:90px 40px">Acme for teams</h1>${MORE}<div id="offer" class="pin" style="left:20px;top:70px;width:500px;height:200px;background:#fc0">20% off</div>`, "offer"],
    ["a menu of the whole screen moved off the page", `${PAGE}<div id="menu" class="all" style="background:#73e;transform:translateX(100%)"><a href="/a">Pricing</a></div>`, "menu"],
    ["one kept ready unseen", `${PAGE}<div id="ready" class="all" style="opacity:0"><p>Join our list</p></div>`, "ready"],
    ["a wall over slides, called as they are", `<div class="all slide" style="background:#a00"><h2>One</h2></div><div class="all slide" style="background:#0a0"><h2>Two</h2><p>Two</p></div><div id="wall" class="all" style="background:rgba(0,0,0,.5)"></div>`, "wall"],
    ["a note over an app's own box", `<div id="app" class="all" style="overflow:auto">${TOP}${MORE}</div><div id="note" class="pin" style="right:20px;bottom:20px;width:300px;height:80px;background:#c00">We use cookies</div>`, "note"],
  ],
  "what the page pins of its own": [
    ["a side of a split screen", `<div id="side" class="pin" style="left:0;top:0;bottom:0;width:40%;background:#0b3d91"><h1>We build houses</h1><a href="/call">Call us</a></div><main style="margin-left:40%"><h2>Our work</h2>${MORE}</main>`, ""],
    ["a button beside the menu", `<div id="logo" class="pin" style="left:24px;top:24px">${LOGO}</div><div id="menu" class="pin" style="left:700px;top:24px;height:40px"><a href="/a">Work</a></div><a id="call" class="pin" href="/start" style="right:24px;top:24px;width:160px;height:40px;background:#f50">Start a project</a>${TOP}${MORE}`, ""],
    ["a header in a see-through layer over the page", `${TOP.replace("</h1>", "</h1><p>Trusted by</p><p>12,000 shops</p>")}${MORE}<div id="layer" class="all" style="pointer-events:none"><div style="height:60px;background:#fd0">${LOGO}<a href="/a">Pricing</a></div></div>`, ""],
    ["a tab bar in a <nav> at the foot", `${PAGE}<nav id="tabs" class="pin" style="left:200px;right:200px;bottom:20px;height:60px;background:#fd0"><a href="/a">Home</a><a href="/b">Cart</a></nav>`, ""],
    ["a header called has-cookie-bar", `<header id="head" class="pin has-cookie-bar" style="left:0;right:0;top:0;height:60px;background:#fff">${LOGO}</header>${TOP}${MORE}`, ""],
    ["an app's own box, three links to skip before it", `${'<a href="#main" style="position:absolute;width:1px;height:1px;overflow:hidden">Skip</a>'.repeat(3)}<div id="app" class="all" style="overflow:auto;background:#fff">${TOP}${MORE}</div>`, ""],
    ["an app's own box, a loader left under it", `<p style="margin-top:300px">Loading</p><div id="app" class="all" style="overflow:auto;background:#fff">${TOP}${MORE}</div>`, ""],
    ["an app's bar at the left and its page beside it", `<div id="bar" class="pin" style="left:0;top:0;bottom:0;width:240px;background:#0b3d91"><a href="/a">Home</a></div><div id="app" class="pin" style="left:240px;top:0;right:0;bottom:0;overflow:auto">${TOP}${MORE}</div>`, ""],
    ["slides one on the other", '<main>'.concat(...["#a00", "#0a0", "#00a"].map((color, i) => `<section id="slide-${i + 1}" class="all slide" style="z-index:${3 - i};background:${color}"><h2>Slide ${i + 1}</h2><p>More</p><a href="/go">Go</a></section>`), "</main>"), ""],
    ["a first screen the rest slides over", `<section id="first" class="all" style="background:#0b3d91"><h1>Acme moves</h1><p>One</p><p>Two</p></section><main style="position:relative;margin-top:900px;background:#fff">${TOP}${MORE}</main>`, ""],
    ["a film behind the page, by its place", `<div id="film" class="all" style="background:#0b3d91"><p>One</p><p>Two</p></div><main style="position:relative">${TOP}${MORE}</main>`, ""],
    ["a film behind the page, by its z-index", `${TOP}${MORE}<div id="film" class="all" style="z-index:-1;background:#0b3d91"><p>One</p><p>Two</p></div>`, ""],
    ["a page pinned in place under a dialog", `<div id="wall" class="all" style="background:rgba(0,0,0,.5)">${DIALOG}</div>${TOP}${MORE}`, "wall", "body{position:fixed;inset:0;overflow:hidden}"],
  ],
};

test("a page's first screen is without what lies over it, a consent wall on a page of few words too, and with what the page pins of its own: a side of a split screen, a button beside the menu, a header in a layer over the page, slides and an app's own box", { skip: noBrowser }, async (t) => {
  await withTab(t, async ({ cdp, ask, show }) => {
    const wrong = [];
    for (const [kind, rows] of Object.entries(PINNED)) {
      for (const [what, body, wanted, style] of rows) {
        await show(page(body, style));
        const { width, viewportHeight } = await metrics(cdp);
        await hideOverlays(cdp, width, viewportHeight);
        const hidden = await ask('[...document.querySelectorAll("[id]")].filter((el) => getComputedStyle(el).display === "none").map((el) => el.id).join(", ")');
        if (hidden !== wanted) wrong.push(`${kind}, ${what}: ${hidden || "nothing"} hidden instead of ${wanted || "nothing"}`);
      }
    }
    assert.deepEqual(wrong, []);
  });
});

// Each row: what holds the page, its body, whether it is let go, and its style.
const HOLD = "html,body{overflow:hidden;height:100%}";
const HELD = [
  ["a wall", `${PAGE}<div class="all" style="background:rgba(0,0,0,.5)"></div>`, true],
  ["a wall, the page pinned in place", `${PAGE}<div class="all" style="background:rgba(0,0,0,.5)"></div>`, true, "body{position:fixed;inset:0;overflow:hidden}"],
  ["a <dialog> of the browser's own", `${PAGE}<dialog>Cookies</dialog><script>document.querySelector("dialog").showModal()</script>`, true],
  ["one of them at the top edge", `${PAGE}<dialog style="margin-top:0;height:60px">Cookies</dialog><script>document.querySelector("dialog").showModal()</script>`, true],
  ["a small dialog without a backdrop", `${PAGE}<div class="pin" style="left:600px;top:300px;width:400px;height:300px;background:#fff">Cookies</div>`, true],
  ["a bar at the foot", `${PAGE}<div class="pin" style="left:0;right:0;bottom:0;height:120px;background:#111">Cookies</div>`, true],
  ["a small box in the corner", `${PAGE}<div class="pin" style="right:24px;bottom:24px;width:420px;height:200px;background:#111">Cookies</div>`, true],
  ["a wall in a component", `${PAGE}<x-wall></x-wall><script>document.querySelector("x-wall").attachShadow({ mode: "open" }).innerHTML = '<div style="position:fixed;inset:0;background:rgba(0,0,0,.5)"></div>'</script>`, true],
  ["nothing over it", PAGE, false],
  ["a header and a side bar alone", `${PAGE}<div class="pin" style="left:0;top:0;bottom:0;width:240px;background:#eee">Menu</div>`, false],
  ["a pane of its own that scrolls, a chat bubble beside it", `${HEAD}<main style="height:100%;overflow:auto">${TOP}${MORE}</main><div class="pin" style="right:24px;bottom:24px;width:300px;height:200px;background:#0a0">Chat</div>`, false],
  ["a page that is not held, a wall over it", `${PAGE}<div class="all" style="background:rgba(0,0,0,.5)"></div>`, false, ""],
];

test("a page kept from scrolling is let go under a wall, a dialog of the browser's own, a small one and a bar at the foot, and stays as it is where nothing lies over it or it scrolls in a pane of its own", { skip: noBrowser }, async (t) => {
  await withTab(t, async ({ cdp, ask, show }) => {
    const wrong = [];
    for (const [what, body, wanted, style = HOLD] of HELD) {
      await show(page(body, style));
      const freed = await freeScroll(cdp);
      const down = await ask("scrollTo(0, 700), new Promise((r) => requestAnimationFrame(() => r(scrollY > 600)))");
      if (freed !== wanted || down !== (wanted || !style)) wrong.push(`${what}: ${freed ? "let go" : "left"}, and it ${down ? "scrolls" : "does not scroll"}`);
    }
    assert.deepEqual(wrong, []);
  });
});

test("a page of one screen under a wall of another color has its own ground and colors", { skip: noBrowser }, async (t) => {
  await withTab(t, async ({ cdp, show }) => {
    await show(page(`${HEAD}<h1 style="margin-top:200px">Acme for teams</h1><div class="all" style="background:rgb(124,58,237)"><p>Choose your country</p></div>`));
    const { width, height, viewportHeight } = await metrics(cdp);
    const { brand } = await findLogos(cdp, "https://acme.test/", width, height, "Acme", viewportHeight);
    assert.equal(brand.background, "#ffffff");
    assert.ok(!brand.colors.some(({ hex }) => hex === "#7c3aed"), JSON.stringify(brand.colors));
  });
});

test("a kit of a page under a dialog that dims it by its shadow has the page's own colors and logo, nothing of the dialog, and on its first screen what the cut of the logo had hidden", { skip: noBrowser }, async (t) => {
  // The header floats over a line of the page, and only the logo in it tells it
  // from a box of somebody else's. A yellow box stands 2 px beside the logo, so
  // the cut hides it. The dialog is purple.
  const html = page(
    `<p style="position:absolute;left:800px;top:60px;margin:0">Save the date</p><div class="bar"><a class="brand" href="/">${svg("rgb(10,60,160)", 120, 30)}</a><nav class="by">Products</nav><a class="book" href="/book">Book a demo</a></div>${TOP}${MORE}<div class="box" role="dialog"><h2>Get 20% off</h2><a href="/claim">Claim</a></div>`,
    `.bar{position:fixed;left:200px;right:200px;top:40px;height:80px;background:rgb(0,190,190)}
    .brand{position:absolute;left:20px;top:20px;height:30px}
    .by{position:absolute;left:142px;top:20px;width:200px;height:30px;background:rgb(255,220,0)}
    .book{position:absolute;left:900px;top:18px;width:180px;height:44px;background:rgb(234,88,12);color:#fff}
    .box{position:fixed;left:350px;top:200px;width:900px;height:500px;background:rgb(124,58,237);box-shadow:0 0 0 100vmax rgba(0,0,0,.6);z-index:9}
    .box a{width:180px;height:44px;background:rgb(255,0,170);color:#fff}`,
  );
  const { server, origin } = await serve((req, res) => (req.url === "/" ? res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(html) : res.writeHead(404).end()));
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const { kit } = await makeKit(`${origin}/`, { dir: path.join(parent, "kit"), stores: false });
  assert.deepEqual(kit.logos.map((logo) => [logo.where, logo.background, logo.color]), [["header", "#00bebe", "#0a3ca0"]]);
  const colors = kit.colors.map((color) => color.hex);
  for (const own of ["#00bebe", "#ea580c"]) assert.ok(colors.includes(own), `the bar's own: ${colors}`);
  assert.deepEqual(kit.text.ctas, ["Book a demo"]);
  for (const own of ["#7c3aed", "#ff00aa"]) assert.ok(!colors.includes(own), `the dialog's: ${colors}`);
  assert.deepEqual(kit.text.headings.map((heading) => heading.text), ["Acme for teams", "Plans that grow"]);
  const screen = readPng(path.join(parent, "kit", "screen-01.png"));
  // At 2x: the box beside the logo, the bar, and the page where the dialog was.
  assert.deepEqual([[900, 135], [1400, 100], [1600, 900], [100, 1700]].map(([x, y]) => screen.pixel(x, y).join()), ["255,220,0", "0,190,190", "255,255,255", "255,255,255"]);
});
