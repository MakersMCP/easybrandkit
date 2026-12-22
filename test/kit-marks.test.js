"use strict";

// Which of the marks a page draws are its own logos, in a real headless
// browser (skipped when none is installed): the icons of the networks and
// stores a page links to are none, and a header that slides away as the page
// is walked down is looked for as the page showed it at first.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const test = require("node:test");
const { makeKit } = require("../skills/easybrandkit/scripts/lib/kit");
const { launch, openPage, navigate, killBrowsers } = require("../skills/easybrandkit/scripts/lib/chrome");
const { findLogos, noteHeader, putHeaderBack } = require("../skills/easybrandkit/scripts/lib/logos");
const { metrics, walk } = require("../skills/easybrandkit/scripts/lib/page");
const { guardFor } = require("../skills/easybrandkit/scripts/lib/address");
const { setTimeLimit } = require("../skills/easybrandkit/scripts/lib/time");
const { noBrowserHere } = require("./temp-skip");
const { serve, svg } = require("./kit-helpers");

const noBrowser = noBrowserHere();
test.beforeEach(() => setTimeLimit(120_000));

const html = (res, body) => res.writeHead(200, { "content-type": "text/html" }).end(body);

// A pixel of an 8-bit PNG as Chrome writes it, found by its row's filter.
function pixelOf(file) {
  const buf = fs.readFileSync(file);
  const [width, height] = [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  const channels = buf[25] === 6 ? 4 : 3;
  const idat = [];
  for (let pos = 8; pos < buf.length; pos += 12 + buf.readUInt32BE(pos)) if (buf.toString("ascii", pos + 4, pos + 8) === "IDAT") idat.push(buf.subarray(pos + 8, pos + 8 + buf.readUInt32BE(pos)));
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? out[y * stride + x - channels] : 0;
      const b = y ? out[(y - 1) * stride + x] : 0;
      const c = x >= channels && y ? out[(y - 1) * stride + x - channels] : 0;
      const [pa, pb, pc] = [Math.abs(b - c), Math.abs(a - c), Math.abs(a + b - 2 * c)];
      const add = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter];
      out[y * stride + x] = (raw[y * (stride + 1) + 1 + x] + add) & 0xff;
    }
  }
  return { width, height, pixel: (x, y) => [...out.subarray(y * stride + x * channels, y * stride + x * channels + 3)] };
}

// A page of the kind lumc.nl was on 2026-12-22: its header is fixed and
// slides out of the screen as the page is scrolled down, in half a second, and
// is still away at scroll position 0; its logo is an SVG that draws a symbol
// of another file, in a link to the home page inside a <nav>; and its footer
// holds the icons of three networks, each with a title that names the brand.
const ICONS = [
  ["https://www.instagram.com/acmeclinic/", "insta", "Go to the Instagram page of Acme"],
  ["https://nl.linkedin.com/company/acme-clinic", "linkedin", "Go to the LinkedIn page of Acme"],
  ["https://www.youtube.com/@acmeclinic", "youtube", "Go to the YouTube page of Acme"],
];
const CLINIC = (away, style = "", foot = "") => `<!doctype html><html lang="nl"><head><title>Acme | Clinic</title><meta property="og:site_name" content="Acme"><style>
    body{margin:0;background:rgb(255,255,255);font-family:Arial}
    .site-header{position:fixed;top:0;left:0;right:0;height:81px;background:rgb(240,240,250);transition:top .5s,transform .5s}
    .site-header.away{top:-81px}
    nav a{position:absolute;left:80px;top:18px}
    main{height:1400px;padding-top:120px}
    footer{height:200px;background:rgb(230,230,230)}
    ${style}
  </style></head><body><div class="page">
  <div class="site-header"><nav><a href="/" title="Acme Home"><svg width="200" height="50"><use href="/sprite.svg#logo"></use></svg></a></nav></div>
  <main><h1>Care for everyone</h1></main>
  <footer>${ICONS.map(([href, name, title]) => `<a href="${href}"><img src="/icon-${name}.svg" title="${title}" width="32" height="32"></a>`).join("")}${foot}</footer></div>
  <script>
    const header = document.querySelector(".site-header");
    let last = 0;
    addEventListener("scroll", () => {
      if (scrollY > last) { ${away} }
      last = scrollY;
    });
  </script></body></html>`;
// ways: what each page's script does to its header, by the page's path.
const clinicSite = (ways) =>
  serve((req, res) => {
    if (Object.hasOwn(ways, req.url)) return html(res, CLINIC(...[].concat(ways[req.url])));
    if (req.url === "/sprite.svg") return res.writeHead(200, { "content-type": "image/svg+xml" }).end('<svg xmlns="http://www.w3.org/2000/svg"><symbol id="logo" viewBox="0 0 200 50"><rect width="200" height="50" fill="rgb(0,46,109)"/></symbol></svg>');
    if (/^\/icon-\w+\.svg$/.test(req.url)) return res.writeHead(200, { "content-type": "image/svg+xml" }).end(svg("rgb(200,0,0)", 32, 32));
    res.writeHead(404).end();
  });

test("a header that slides away as the page is walked down, and stays away at its top, gives its logo and is on the first screen, once also where it comes back by itself, and the icons of the networks the footer links to are no logos", { skip: noBrowser }, async (t) => {
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  // For good, by a style its script sets again on every scroll, which the kit
  // makes once more to cut out the footer's own logo; and until the page has
  // been at its top for longer than the kit waits there, so that it comes back
  // once the kit has put it back.
  const cases = [
    ["for good", ['header.style.top = "-81px";', "", `<a href="/" title="Acme Home">${svg("rgb(0,90,40)", 140, 36)}</a>`], ["header", "footer"]],
    ["for a while", ['header.classList.add("away"); clearTimeout(window.back); window.back = setTimeout(() => header.classList.remove("away"), 3300);'], ["header"]],
  ];
  for (const [what, page, wheres] of cases) {
    const { server, origin } = await clinicSite({ "/": page });
    t.after(() => server.close());
    const dir = path.join(parent, what);
    const { kit } = await makeKit(origin, { dir, stores: false });
    assert.deepEqual(kit.logos.map(({ where, kind }) => [where, kind]), wheres.map((where) => [where, "svg"]), `${what}: ${JSON.stringify(kit.logos)}`);
    const logo = pixelOf(path.join(dir, kit.logos[0].file));
    assert.deepEqual([logo.pixel(logo.width >> 1, logo.height >> 1), logo.pixel(2, 2)], [[0, 46, 109], [240, 240, 250]], what);
    assert.deepEqual(kit.links.map(({ type }) => type).sort(), ["instagram", "youtube"], "the networks are links of the kit's still");
    // At 2x: the header's ground, and the logo on it.
    const screen = pixelOf(path.join(dir, "screen-01.png"));
    assert.deepEqual([screen.pixel(1600, 80), screen.pixel(360, 86)], [[240, 240, 250], [0, 46, 109]], what);
  }
});

// The ways a page's script takes its header away, by a style of its own or by
// a class: each put back alone.
test("a header is put back as the page showed it at first, however the page took it away, and one that is as it was is left alone", { skip: noBrowser }, async (t) => {
  const waysOut = {
    // Its page grows, too, as one that loads more does.
    "a place set by the script": 'header.style.top = "-100px"; document.querySelector("main").style.height = "1600px";',
    "a move": 'header.style.transform = "translateY(-100%)";',
    "the move of a box in it": 'document.querySelector("nav").style.translate = "0 -120px";',
    "no height": 'document.querySelector("nav").style.cssText = "height:0;overflow:hidden;position:relative";',
    "an opacity of 0": 'header.style.opacity = "0";',
    "no display": 'header.style.display = "none";',
    "no visibility": 'header.style.visibility = "hidden";',
    // Its logo as it fades in, and one the page's script shows later.
    "a class, as the logo fades in": ['header.classList.add("away");', "nav a{animation:in 60s linear both} @keyframes in{from{opacity:0}to{opacity:1}}"],
    "a class, once the logo is shown": ['header.classList.add("away"); document.querySelector("nav").classList.add("shown");', "nav{opacity:0} nav.shown{opacity:1}"],
    "nothing": "",
  };
  const { server, origin } = await clinicSite(Object.fromEntries(Object.values(waysOut).map((away, i) => [`/${i}`, away])));
  t.after(() => server.close());
  const chrome = await launch({ width: 1600, height: 900 }, { guard: guardFor(origin) });
  t.after(() => killBrowsers());
  for (const [i, what] of Object.keys(waysOut).entries()) {
    const cdp = await openPage(chrome, { width: 1600, height: 900 });
    await navigate(cdp, `${origin}/${i}`);
    const marks = async () => {
      const m = await metrics(cdp);
      return (await findLogos(cdp, `${origin}/${i}`, m.width, m.height)).marks.map(({ where, x, y, w, h }) => [where, x, y, w, h]);
    };
    const first = [["header", 80, 18, 200, 50]];
    if (!what.startsWith("a class")) assert.deepEqual(await marks(), first, what);
    await noteHeader(cdp);
    await walk(cdp);
    assert.deepEqual(await marks(), what === "nothing" ? first : [], `${what}: after the walk`);
    assert.equal((await putHeaderBack(cdp)) > 0, what !== "nothing", `${what}: put back`);
    assert.deepEqual(await marks(), first, what);
    // The logo whole, and the box around the page left to its own height.
    const { result } = await cdp.send("Runtime.evaluate", { expression: 'getComputedStyle(document.querySelector("nav a")).opacity + document.querySelector(".page").style.cssText', returnByValue: true });
    assert.equal(result.value, "1", what);
  }
});

// A page at an address of the network's, by its <base>: it is read here as
// findLogos is told, and nothing of the network's is asked for.
test("a site that is itself a network keeps its own marks, in links to itself, and gives no icon of another; any other site gives none of a network's or a store's, whatever page of it the link leads to", { skip: noBrowser }, async (t) => {
  const page = (origin, base, header, footer) => `<!doctype html><html><head><base href="${base}"><meta property="og:site_name" content="${base.includes("linkedin") ? "LinkedIn" : "Acme"}"></head><body style="margin:0">
    <header style="height:60px">${header}</header><main style="height:1500px"></main>
    <footer style="height:120px">${footer.map(([href, title], i) => `<a href="${href}"><img src="${origin}/picture-${i}.svg" alt="${title}" width="${40 + i}" height="30"></a>`).join(" ")}</footer></body></html>`;
  const own = (href, title) => `<a href="${href}" title="${title}">${svg("rgb(10,102,194)", 120, 30)}</a>`;
  const cases = [
    ["https://www.linkedin.com/", own("/", "LinkedIn"), [["https://www.linkedin.com/company/linkedin", "LinkedIn"], ["https://www.instagram.com/linkedin", "LinkedIn on Instagram"]], ["header", "LinkedIn"]],
    ["https://about.linkedin.com/", own("https://www.linkedin.com/", "LinkedIn"), [["https://twitter.com/linkedin", "LinkedIn on X"], ["https://linkedin.com/", "LinkedIn"]], ["header", "LinkedIn"]],
    [
      "https://www.acme.com/",
      `${own("/", "Acme")}<a class="logo-linkedin" href="https://linkedin.com/company/acme" title="Acme on LinkedIn" style="position:absolute;left:300px;top:10px;width:40px;height:30px;background:rgb(1,2,3)"></a>`,
      [
        ["https://www.acme.com/", "Acme"],
        ["https://www.linkedin.com/shareArticle?url=https://www.acme.com/", "Share Acme on LinkedIn"],
        ["https://www.facebook.com/", "Acme on Facebook"],
        ["https://apps.apple.com/app/id1234567890", "Get Acme on the App Store"],
        ["https://play.google.com/store/apps/details?id=com.acme.app", "Get Acme on Google Play"],
        ["https://wa.me/31201234567", "Chat with Acme on WhatsApp"],
        ["https://bsky.app/profile/acme.com", "Acme on Bluesky"],
        ["https://developers.acme.com/", "Acme for developers"],
      ],
      ["header", "Acme", "Acme for developers"],
    ],
  ];
  const { server, origin } = await serve((req, res) => {
    const [, picture] = /^\/picture-(\d)\.svg$/.exec(req.url) || [];
    if (picture) return res.writeHead(200, { "content-type": "image/svg+xml" }).end(svg("rgb(9,9,9)", 40 + Number(picture), 30));
    const at = cases[Number(req.url.slice(1))];
    return at ? html(res, page(`http://${req.headers.host}`, at[0], at[1], at[2])) : res.writeHead(404).end();
  });
  t.after(() => server.close());
  const chrome = await launch({ width: 1600, height: 900 }, { guard: guardFor(origin) });
  t.after(() => killBrowsers());
  for (const [i, [address, , , said]] of cases.entries()) {
    const cdp = await openPage(chrome, { width: 1600, height: 900 });
    await navigate(cdp, `${origin}/${i}`);
    const m = await metrics(cdp);
    const { marks } = await findLogos(cdp, address, m.width, m.height);
    assert.deepEqual(marks.map(({ where, alt }) => (where === "footer" ? alt : where)), said, `${address}: ${JSON.stringify(marks)}`);
  }
});
