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
const logos = require("../skills/easybrandkit/scripts/lib/logos");
const { metrics, walk } = require("../skills/easybrandkit/scripts/lib/page");
const { guardFor } = require("../skills/easybrandkit/scripts/lib/address");
const { setTimeLimit } = require("../skills/easybrandkit/scripts/lib/time");
const { noBrowserHere } = require("./temp-skip");
const { serve, svg } = require("./kit-helpers");

const { findLogos, noteHeader, headerAway, putHeaderBack } = logos;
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
    assert.deepEqual(kit.links.map(({ type }) => type).sort(), ["instagram", "linkedin", "youtube"], "the networks are links of the kit's still");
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

// Pages whose header is of another kind: led by an animation that the page holds
// still and moves itself as it is scrolled, with a form around the logo whose
// fields have the names the browser has for what an element holds, and with a
// picture under the header that goes as the page is scrolled.
test("a header led by an animation the page holds still is as it was, one with a form of any fields is put back, and what changes below the header is left as the page has it", { skip: noBrowser }, async (t) => {
  const logo = `<nav><a href="/" title="Acme Home">${svg("rgb(0,46,109)", 200, 50)}</a></nav>`;
  const FIELDS = ["parentElement", "parentNode", "localName", "isConnected", "style", "getAttribute", "getBoundingClientRect", "getAnimations"];
  const pages = {
    "held still": [
      ":root{--s:0} header{animation:away 1s linear forwards paused;animation-delay:calc(var(--s) * -1s)} @keyframes away{to{transform:translateY(-120%);opacity:0}}",
      `<header>${logo}</header>`,
      'document.documentElement.style.setProperty("--s", Math.min(1, scrollY / 300));',
      { gone: false },
    ],
    "a form": [
      "",
      `<header><form>${FIELDS.map((name) => `<input type="hidden" name="${name}">`).join("")}${logo}</form></header>`,
      'document.querySelector("form").setAttribute("style", "display:none");',
      { gone: true },
    ],
    "a picture under it": [
      ".hero{margin-top:100px;transition:none}",
      `<header>${logo}</header><div class="hero"><svg class="brand-picture" width="300" height="200"><rect width="300" height="200" fill="rgb(9,9,9)"/></svg></div>`,
      'document.querySelector(".hero").style.opacity = "0.5";',
      { gone: false, left: 'getComputedStyle(document.querySelector(".hero")).opacity === "0.5" && !document.querySelector(".brand-picture").hasAttribute("style")' },
    ],
  };
  const { server, origin } = await serve((req, res) => {
    const [style, body, scrolled] = Object.values(pages)[Number(req.url.slice(1))] || Object.values(pages)[0];
    html(res, `<!doctype html><html><head><title>Acme</title><meta property="og:site_name" content="Acme"><style>
      body{margin:0;background:rgb(255,255,255)} form{margin:0} header{position:fixed;top:0;left:0;right:0;height:81px;background:rgb(240,240,250)}
      nav a{position:absolute;left:80px;top:18px} main{height:1400px;padding-top:120px} ${style}</style></head>
      <body>${body}<main><h1>Care for everyone</h1></main><script>addEventListener("scroll", () => { ${scrolled} });</script></body></html>`);
  });
  t.after(() => server.close());
  const chrome = await launch({ width: 1600, height: 900 }, { guard: guardFor(origin) });
  t.after(() => killBrowsers());
  const first = [["header", 80, 18, 200, 50]];
  for (const [i, [what, [, , , { gone, left }]]] of Object.entries(pages).entries()) {
    const cdp = await openPage(chrome, { width: 1600, height: 900 });
    await navigate(cdp, `${origin}/${i}`);
    const marks = async () => {
      const m = await metrics(cdp);
      return (await findLogos(cdp, `${origin}/${i}`, m.width, m.height)).marks.map(({ where, x, y, w, h }) => [where, x, y, w, h]);
    };
    await noteHeader(cdp);
    assert.deepEqual(await marks(), first, `${what}: noted`);
    await walk(cdp);
    assert.deepEqual(await marks(), gone ? [] : first, `${what}: after the walk`);
    assert.equal((await headerAway(cdp)) > 0, gone, `${what}: away`);
    assert.equal((await putHeaderBack(cdp)) > 0, gone, `${what}: put back`);
    assert.deepEqual(await marks(), first, what);
    if (left) assert.equal((await cdp.send("Runtime.evaluate", { expression: left, returnByValue: true })).result.value, true, what);
  }
});

// As on a slow machine, where the look for the logos takes long: the header was
// away as the look began and is back by itself once the kit is to put it back.
test("a header that comes back by itself after the look that missed it gives its logo", { skip: noBrowser }, async (t) => {
  const { server, origin } = await clinicSite({ "/": 'header.style.top = "-81px";' });
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  const kitAt = require.resolve("../skills/easybrandkit/scripts/lib/kit");
  const loaded = require.cache[kitAt];
  t.after(() => {
    server.close();
    fs.rmSync(parent, { recursive: true, force: true });
    logos.putHeaderBack = putHeaderBack;
    require.cache[kitAt] = loaded;
  });
  logos.putHeaderBack = async (cdp) => {
    await cdp.send("Runtime.evaluate", { expression: 'header.style.transition = "none"; header.style.top = ""' });
    return putHeaderBack(cdp);
  };
  delete require.cache[kitAt];
  const { kit } = await require(kitAt).makeKit(origin, { dir: path.join(parent, "kit"), stores: false });
  assert.deepEqual(kit.logos.map(({ where, kind }) => [where, kind]), [["header", "svg"]], JSON.stringify(kit.logos));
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
      ["header", "Acme"],
    ],
    // The same without a logo that leads home beside it.
    ["https://www.acme.com/", own("/", "Acme"), [["https://www.facebook.com/", "Acme on Facebook"], ["https://developers.acme.com/", "Acme for developers"]], ["header", "Acme for developers"]],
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

// The logo of an app's page can lead to its listing, and a tool's to its
// repository: with every mark in such a link left out, which no release had, the
// kit of such a site said that no logo was found on the page.
test("the site's own logo in a link to a store, a repository or a network is its logo, and one of an icon's size or without the brand's name only where the page has no other; what names that network, its badge, and a photo of the footer's feed are none", { skip: noBrowser }, async (t) => {
  const [STORE, PLAY, REPO, LINKEDIN] = ["https://apps.apple.com/us/app/acme/id1234567890", "https://play.google.com/store/apps/details?id=com.acme.app", "https://github.com/acme/acme", "https://www.linkedin.com/company/acme"];
  const img = (file, alt, w, h) => `<img src="/${file}" alt="${alt}" width="${w}" height="${h}">`;
  const drawn = (w, h, more = "") => svg("rgb(10,60,160)", w, h).replace("<svg", `<svg ${more}`);
  const link = (href, inner, more = "") => `<a href="${href}" ${more}>${inner}</a>`;
  const own = link("/", img("home.svg", "Acme", 160, 40));
  const cases = [
    ...[STORE, PLAY, REPO, LINKEDIN].map((href) => [`a link to ${href}`, { header: link(href, img("acme-logo.svg", "Acme logo", 200, 50)) }, ["header Acme logo 200x50"]]),
    ["a link whose title names the network", { header: link(REPO, img("mark.svg", "Acme", 200, 50), 'title="Acme on GitHub"') }, ["header Acme 200x50"]],
    ["a link that names the brand of a logo drawn in the page", { header: link(REPO, drawn(200, 50), 'aria-label="Acme"') }, ["header 200x50"]],
    ["the page's own part", { main: link(REPO, img("acme-logo.svg", "Acme logo", 200, 50)) }, ["page Acme logo 200x50"]],
    ["a footer with a logo that leads home", { header: link(REPO, img("mark.svg", "Acme", 200, 50)), footer: own }, ["header Acme 200x50", "footer Acme 160x40"]],
    ["a file whose name holds a network's in a word", { header: link(STORE, img("pineapple.svg", "Acme", 160, 40)) + link("https://x.com/acme", img("box@2x.svg", "Acme box", 160, 40)) }, ["header Acme 160x40", "header Acme box 160x40"]],
    ["a footer alone", { footer: link(LINKEDIN, img("mark.svg", "Acme", 160, 40)) }, ["footer Acme 160x40"]],
    // Its own, or the network's icon: the site's own logo tells.
    ["a small logo", { header: link(REPO, img("mark.svg", "Acme", 40, 40)) }, ["header Acme 40x40"]],
    ["a small one beside the logo", { header: own + link(REPO, img("mark.svg", "Acme", 40, 40)) }, ["header Acme 160x40"]],
    ["a small one over a footer's logo", { header: link(REPO, img("mark.svg", "Acme", 40, 40)), footer: own }, ["footer Acme 160x40"]],
    ["a small one in the page's own part", { main: link(REPO, img("acme-logo.svg", "Acme logo", 48, 48)) }, ["page Acme logo 48x48"]],
    ["a small one there under a header's logo", { header: own, main: link(REPO, img("acme-logo.svg", "Acme logo", 48, 48)) }, ["header Acme 160x40"]],
    ["a logo without the name", { header: link(REPO, img("logo.svg", "", 200, 50)) }, ["header 200x50"]],
    ["one without the name beside the logo", { header: own + link(REPO, img("logo.svg", "", 200, 50)) }, ["header Acme 160x40"]],
    ["a logo in letters", { header: link(REPO, "Acme", 'class="navbar-brand" style="display:block;width:90px;height:30px"') }, ["header 90x30"]],
    ["a brand that is the network", { name: "The GitHub Blog", header: link("https://github.com/", drawn(40, 40), 'aria-label="GitHub"') }, ["header 40x40"]],
    ["a brand that is the network, in the footer too", { name: "The GitHub Blog", header: link("https://github.com/", drawn(40, 40), 'aria-label="GitHub"'), footer: link("https://github.com/", drawn(120, 32), 'aria-label="GitHub"') }, ["header 40x40", "footer 120x32"]],
    // None of the site's, also where it has no other.
    ["an icon whose class names the network", { header: link(REPO, drawn(24, 24, 'class="icon-tabler-brand-github"'), 'title="Acme source code"') }, []],
    ["a wide icon whose link names the network", { header: link(LINKEDIN, drawn(84, 21), 'title="Acme on LinkedIn"') }, []],
    ["a file with the network's name", { header: link("https://x.com/acme", img("logo_x.svg", "Acme", 90, 30)) }, []],
    ["a store's badge", { header: link(STORE, img("get.svg", "Download Acme on the App Store", 135, 40)), footer: link(PLAY, img("get.svg", "Acme on Google Play", 135, 40)) }, []],
    // migros.com.tr's badge of Huawei's store, on 2026-12-25.
    ["badges of other stores among the page's logos", { header: own, main: link("https://appgallery.huawei.com/#/app/C1", img("logos/app-gallery.svg", "Acme App Gallery", 140, 52)) + link("https://chromewebstore.google.com/detail/acme/abc", img("logos/chrome.svg", "Add Acme to Chrome", 140, 52)) }, ["header Acme 160x40"]],
    ["a badge of a brand with a word of the store's name", { name: "Acme Store", footer: link(STORE, img("get.svg", "Download on the App Store", 135, 40)) }, []],
    ["icons in the footer that say the brand's name alone", { footer: link(LINKEDIN, img("in.svg", "Acme", 32, 32)) + link(REPO, img("gh.svg", "Acme", 32, 32)) }, []],
    ["a photo of a feed", { header: own, footer: link("https://www.instagram.com/p/C1a2b3/", img("photo.svg", "Photo by Acme", 300, 300)) }, ["header Acme 160x40"]],
  ];
  const { server, origin } = await serve((req, res) => {
    if (req.url.endsWith(".svg")) return res.writeHead(200, { "content-type": "image/svg+xml" }).end('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 50"><rect width="200" height="50" fill="rgb(10,60,160)"/></svg>');
    const [, { name = "Acme", header = "", main = "", footer = "" }] = cases[Number(req.url.slice(1))] || cases[0];
    html(res, `<!doctype html><html><head><title>${name}</title><meta property="og:site_name" content="${name}"></head><body style="margin:0;background:rgb(255,255,255)">
      <header style="height:60px">${header}</header><main style="height:1500px">${main}</main><footer style="height:320px">${footer}</footer></body></html>`);
  });
  t.after(() => server.close());
  const chrome = await launch({ width: 1600, height: 900 }, { guard: guardFor(origin) });
  t.after(() => killBrowsers());
  const cdp = await openPage(chrome, { width: 1600, height: 900 });
  for (const [i, [what, , said]] of cases.entries()) {
    await navigate(cdp, `${origin}/${i}`);
    const m = await metrics(cdp);
    const { marks } = await findLogos(cdp, `${origin}/${i}`, m.width, m.height);
    assert.deepEqual(marks.map(({ where, alt, w, h }) => [where, alt, `${w}x${h}`].filter(Boolean).join(" ")), said, what);
  }
  // The first of them in a kit: the logo's cut, its vector and its color.
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const { kit } = await makeKit(`${origin}/`, { dir: path.join(parent, "kit"), stores: false });
  assert.deepEqual(kit.logos.map(({ where, kind, svg: vector }) => [where, kind, vector]), [["header", "img", "logo-01.svg"]], JSON.stringify(kit.logos));
  assert.ok(kit.colors.some(({ hex }) => hex === "#0a3ca0"), JSON.stringify(kit.colors));
});

// What some hundred known sites showed on 2026-12-25: the logo everybody sees was
// missing on eight of them, and on twelve a button, a flag, a gift or another
// firm's icon came back as one.
const BLUE = "rgb(10,60,160)";
const drawing = (w, h, more = "") => svg(BLUE, w, h).replace("<svg", `<svg ${more}`);
const anchor = (href, inner, more = "") => `<a href="${href}" ${more}>${inner}</a>`;
const DOT = `url(&quot;data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><rect width="9" height="9" fill="rgb(10,60,160)"/></svg>')}&quot;)`;
// Reads each case's page, { lang, name, at, main, footer, ... }, at an address
// of its own, and compares its marks with what the case says.
async function marksOf(t, cases) {
  const { server, origin } = await serve((req, res) => {
    if (/\.(svg|png)$/.test(req.url)) return res.writeHead(200, { "content-type": "image/svg+xml" }).end(svg(BLUE, 200, 50));
    const number = /^\/(?:[a-z]{2}\/)?(\d+)(?:\/|$)/.exec(req.url);
    const one = number && cases[Number(number[1])];
    if (!one) return res.writeHead(404).end();
    const { lang = "", name = "Acme", top = "", main = "", footer = "" } = one[1];
    html(res, `<!doctype html><html${lang && ` lang="${lang}"`}><head><title>${name}</title><meta property="og:site_name" content="${name}"></head><body style="margin:0;background:rgb(255,255,255)">
      ${top}<main style="height:1500px">${main}</main><footer style="height:320px">${footer}</footer></body></html>`);
  });
  t.after(() => server.close());
  const chrome = await launch({ width: 1600, height: 900 }, { guard: guardFor(origin) });
  t.after(() => killBrowsers());
  const cdp = await openPage(chrome, { width: 1600, height: 900 });
  for (const [i, [what, { path: at = "" }, said]] of cases.entries()) {
    const address = `${origin}${at}/${i}`;
    await navigate(cdp, address);
    const m = await metrics(cdp);
    const { marks } = await findLogos(cdp, address, m.width, m.height);
    assert.deepEqual(marks.map(({ where, kind, alt, w, h }) => [where, kind, alt, `${Math.round(w)}x${Math.round(h)}`].filter(Boolean).join(" ")), said, `${what}: ${JSON.stringify(marks)}`);
  }
}

test("the logo in a link home is the header's where nothing around it says header, where the header stands below an advertisement, and where the link draws it by CSS or on a canvas", { skip: noBrowser }, async (t) => {
  const bar = (inner) => `<div style="height:64px">${inner}</div>`;
  const header = (inner) => `<header style="height:64px">${inner}</header>`;
  const logo = drawing(160, 20);
  const styled = (style, more = "") => `<a href="/" ${more} style="display:inline-block;width:132px;height:60px;${style}"></a>`;
  await marksOf(t, [
    // tailwindcss.com, posthog.com, theguardian.com.
    ["a bar that no name says is one", { top: bar(anchor("/", logo, 'aria-label="Home"')) }, ["header svg 160x20"]],
    ["the same one with a second logo further down", { top: bar(anchor("/", logo)), main: `<div style="height:900px"></div>${anchor("/", drawing(90, 30))}` }, ["header svg 160x20"]],
    ["a logo further down than any header's alone", { main: `<div style="height:900px"></div>${anchor("/", drawing(90, 30))}` }, []],
    // bbc.com.
    ["a header below an advertisement", { top: `<div style="height:578px"></div>${header(anchor("/", logo))}` }, ["header svg 160x20"]],
    ["a bar beside a header without a logo", { top: header('<a href="/pricing">Pricing</a>') + bar(anchor("/", logo)) }, ["header svg 160x20"]],
    ["a header with its logo over a page's own link home", { top: header(anchor("/", logo)) + bar(anchor("/", drawing(100, 40))) }, ["header svg 160x20"]],
    // svelte.dev, framer.com, basecamp.com.
    ["a background", { top: header(styled(`background:${DOT}`, 'aria-label="Acme"')) }, ["header css 132x60"]],
    ["a link that its class calls home", { top: header(styled(`background:${DOT}`, 'class="home-link"')), footer: anchor("/", drawing(90, 30)) }, ["header css 132x60", "footer svg 90x30"]],
    ["a link that draws a house", { top: header(styled(`background:${DOT}`, 'class="icon-home"')), footer: anchor("/", drawing(90, 30)) }, ["footer svg 90x30"]],
    ["a mask", { top: header(styled(`background:${BLUE};-webkit-mask-image:${DOT};mask-image:${DOT}`)) }, ["header css 132x60"]],
    ["a mask beside the name", { top: header(`<a href="./" style="display:inline-block;width:90px;height:26px"><i style="display:inline-block;width:16px;height:24px;background:${BLUE};mask-image:${DOT}"></i>Acme</a>`) }, ["header css 90x26"]],
    ["a canvas", { top: header(anchor("/", '<canvas width="68" height="57"></canvas>', 'aria-label="Acme" style="display:inline-block;width:68px;height:57px"')) }, ["header css 68x57"]],
    ["a background beside other words", { top: header(`<a href="/" style="display:inline-block;width:132px;height:30px;background:${DOT}">See what is new</a>`) }, []],
    ["a gradient", { top: header(styled("background:linear-gradient(red,blue)")) }, []],
    // bombas.com: a glyph of an icon font, which stands in no alphabet. No font
    // here has it, and the box drawn for it is as wide as the font makes it: at
    // 16 px under the 12 of a sign on Ubuntu 22.04, so it is set large.
    ["a glyph", { top: `<style>.g::before{content:"\\e901";display:block;width:107px;height:22px;font:40px/22px monospace}</style>${header(anchor("/", '<span class="g" style="display:block"></span>', 'aria-label="Acme" style="display:inline-block;width:107px;height:22px"'))}` }, ["header css 107x22"]],
    ["a glyph as text", { top: header(anchor("/", '<i style="font:40px/22px monospace">&#xe901;</i>', 'aria-label="Acme" style="display:inline-block;width:107px;height:22px"')) }, ["header css 107x22"]],
    ["a letter", { top: header(anchor("/", '<i style="font:20px/22px monospace">A</i>', 'aria-label="Acme" style="display:inline-block;width:107px;height:22px"')) }, []],
    ["a background beside a drawn logo", { top: header(styled(`background:${DOT}`) + anchor("/", logo)) }, ["header svg 160x20"]],
  ]);
});

test("a link leads home at the site's root, at the root of the page's own language, at the page's own address and at an index page, and with a query, a fragment or another language only where something says so or what stands in it is larger than an icon", { skip: noBrowser }, async (t) => {
  const drawn = (w, h) => (href, more = "", rest = {}) => ({ top: `<header style="height:64px">${anchor(href, drawing(w, h), more)}</header>`, ...rest });
  const [page, icon] = [drawn(160, 20), drawn(24, 24)];
  const [yes, small, no] = [["header svg 160x20"], ["header svg 24x24"], []];
  await marksOf(t, [
    ["the root", page("/"), yes],
    ["the root of another host", page("//acme.example/"), no],
    ["a page", page("/pricing"), no],
    ["the page itself", page("/3"), yes],
    ["an icon that leads to the root", icon("/"), small],
    ["an index page", page("/index.html"), yes],
    ["a page called home", page("/home"), yes],
    ["another page of one word", page("/homes"), no],
    // The page's language by its <html>, by its address, or not said.
    ["the page's language", page("/tr", "", { lang: "tr-TR" }), yes],
    ["the page's country", page("/en-tr/", "", { lang: "tr" }), yes],
    ["another language", icon("/en", "", { lang: "tr" }), no],
    ["another language, larger than an icon", page("/en", "", { lang: "tr" }), yes],
    ["a language where the page names none", page("/en"), yes],
    ["the language of the page's address", page("/de/", "", { lang: "en", path: "/de" }), yes],
    ["another language than its address's", icon("/fr/", "", { lang: "en", path: "/de" }), no],
    // webflow.com, shopify.com.
    ["a query alone", icon("/?ref=nav"), no],
    ["a query, larger than an icon", page("/?ref=nav"), yes],
    ["a query of a link that says home", icon("/?ref=nav", 'aria-label="Home Page"'), small],
    ["a query of a link that says logo", icon("/?ref=nav", 'class="nav-logo_link"'), small],
    ["a query of a link with the brand's name", icon("/?ref=nav", 'title="Acme"'), small],
    ["a jump on the page", icon("#main", 'title="Back to the top"'), no],
    ["no address", { top: `<header style="height:64px"><a>${drawing(160, 20)}</a></header>` }, no],
  ]);
});

test("a button, a flag, a house, a sentence and another firm's icon are no logos, and what stands beside a word of the menu is one only where the page has no other", { skip: noBrowser }, async (t) => {
  const header = (inner) => `<header style="height:64px">${inner}</header>`;
  const logo = anchor("/", drawing(160, 20));
  const box = "display:inline-block;width:102px;height:36px";
  const img = (file, alt, w, h, more = "") => `<img src="/${file}" alt="${alt}" width="${w}" height="${h}" ${more}>`;
  await marksOf(t, [
    // github.com, zapier.com.
    ["a button whose class says brand", { top: header(logo + anchor("/signup", "Sign up", `class="Primer_Brand__Button-module__Button btn-brand" style="${box}"`)) }, ["header svg 160x20"]],
    ["that button alone", { top: header(anchor("/signup", "Sign up", `class="btn-brand" style="${box}"`) + `<button class="btn-brand" style="${box}">Log in</button>`) }, []],
    ["a link of the menu whose class says logo", { top: header(anchor("/about", "Acme", `class="logo" style="${box}"`)) }, ["header css 102x36"]],
    ["the name in a class that says brand, in a link to a page", { top: header(anchor("/docs", "Acme Docs", `class="navbar-brand" style="${box}"`)) }, ["header css 102x36"]],
    ["a button with the brand's name in it", { top: header(anchor("/signup", "Sign up for Acme", `class="btn-brand" style="${box}"`)) }, []],
    ["the name in a class that says brand, in no link", { top: header(`<div class="navbar-brand" style="${box}">Acme</div>`) }, ["header css 102x36"]],
    // grafana.com.
    ["an icon in a button", { top: header(logo + `<button aria-label="Search Acme">${img("search-ai.svg", "Search icon", 40, 24)}</button>`) }, ["header svg 160x20"]],
    ["a logo in a button", { top: header(`<button aria-label="Menu">${img("acme-logo.svg", "", 120, 24)}</button>`) }, ["header img 120x24"]],
    // webflow.com.
    ["another firm's icon in a link that names the brand", { top: header(logo), footer: anchor("https://chat.example/?q=acme", drawing(24, 24), 'aria-label="Ask AI about Acme"') }, ["header svg 160x20"]],
    ["that icon alone", { footer: anchor("https://chat.example/?q=acme", drawing(24, 24), 'aria-label="Ask AI about Acme"') }, []],
    ["the brand's logo in a link to its other site", { top: header(anchor("https://shop.acme-store.example/", drawing(150, 30), 'aria-label="Acme"')) }, ["header svg 150x30"]],
    // gitlab.com.
    ["a sentence", { top: header(logo), main: img("tiles.png", "Nine tiles that stand for what Acme does, arranged around the Acme logo", 267, 267) }, ["header svg 160x20"]],
    ["a name", { main: img("tiles.png", "Acme logo", 267, 67) }, ["page img Acme logo 267x67"]],
    // trendyol.com.
    ["a flag and an arrow in a link home", { lang: "en", top: header(logo), footer: anchor("/en", `${img("tr.svg", "Türkiye flag", 32, 22, 'class="country-flag"')}Türkiye${img("chevron_17.svg", "", 14, 14)}`) }, ["header svg 160x20"]],
    ["a house beside Home", { top: header(anchor("/", `${drawing(24, 24, 'class="icon-home"')}Home`) + logo) }, ["header svg 160x20"]],
    ["a drawing beside Ana sayfa", { lang: "tr", top: header(anchor("/", `${drawing(24, 24)}Ana sayfa`) + logo) }, ["header svg 160x20"]],
    ["the word Home for a screen reader alone", { top: header(anchor("/", `${drawing(160, 20)}<span style="position:absolute;width:1px;height:1px;overflow:hidden">Home</span>`)) }, ["header svg 160x20"]],
    ["a drawing beside the brand's name", { name: "Vue-js", top: header(anchor("/", `${drawing(24, 24)}Vue.js`)) }, ["header svg 24x24"]],
    ["a drawing beside other words", { top: header(anchor("/", `${drawing(40, 40)}The best of everything`)) }, ["header svg 40x40"]],
    // rubyonrails.org.
    ["a customer's logo with a word of a slogan", { name: "Acme: get your agents to work for the whole team", top: header(logo), main: img("logo-freeagents.svg", "Freeagents", 190, 70) }, ["header svg 160x20"]],
    // calendly.com, deathwishcoffee.com, lemonde.fr, excalidraw.com.
    ["another firm's logo whose text names the brand after it", { top: header(logo), main: img("google-logo.svg", "Google logo, an Acme integration", 32, 32) }, ["header svg 160x20"]],
    ["a magazine's logo in a link to it", { top: header(logo), main: anchor("https://taste.example/best", img("Taste_Logo_White.png", "Learn more about Acme on Taste.", 148, 148)) }, ["header svg 160x20"]],
    ["the brand's logo, called by a sentence's first words", { main: img("mark.svg", "The Acme logo on a dark ground", 148, 48) + img("mark-2.svg", "Logo of Acme, white", 140, 48) }, ["page img The Acme logo on a dark ground 148x48", "page img Logo of Acme, white 140x48"]],
    ["a gift beside its offer", { top: header(logo + anchor("/gift", drawing(24, 24), 'aria-label="Offer Acme"')) }, ["header svg 160x20"]],
    ["that gift alone", { top: header(anchor("/gift", drawing(24, 24), 'aria-label="Offer Acme"')) }, []],
    ["a lock whose link names the brand at its end", { footer: anchor("/blog/keys", drawing(19, 19), 'aria-label="Blog post on encryption in Acme"') }, []],
    // getir.com, php.net.
    ["a product's logo beside the link home", { top: header(logo + anchor("/water", img("w.svg", "AcmeWater", 53, 16)) + anchor("/8", img("logo-8.svg", "Acme 8.6", 77, 22))), footer: anchor("/", drawing(90, 30)) + anchor("/life", img("life-logo.svg", "Acme Life", 50, 50)) }, ["header svg 160x20", "footer svg 90x30"]],
    ["products' logos where no link leads home", { top: header(anchor("/water", img("w.svg", "AcmeWater", 53, 16)) + anchor("/8", img("logo-8.svg", "Acme 8.6", 77, 22))) }, ["header img Acme 8.6 77x22", "header img AcmeWater 53x16"]],
    // An app without a header.
    ["a logo that its class alone names", { main: `<div class="center"><div class="AcmeLogo small">${drawing(40, 40, 'class="AcmeLogo-icon"')}${drawing(229, 28, 'class="AcmeLogo-text"')}</div></div>` }, ["page svg 40x40", "page svg 229x28"]],
    ["such a logo where the header has one", { top: header(logo), main: `<div class="acme-logo">${drawing(40, 40)}</div>` }, ["header svg 160x20"]],
    ["such a logo down the page", { main: `<div style="height:1000px"></div><div class="acme-logo">${drawing(40, 40)}</div>` }, []],
    ["a wall of customers' logos under the site's own prefix", { main: `<div class="acme-logo-grid">${[60, 70, 80].map((w) => `<div class="acme-logo-item">${drawing(w, 30)}</div>`).join("")}</div>` }, []],
    ["three with a class that says logo", { main: [60, 70, 80].map((w) => `<div class="acme-logo">${drawing(w, 30)}</div>`).join("") }, []],
    ["a customer's name under such a class", { main: `<div class="acme-logo">${img("c.svg", "Shell", 60, 30)}</div>` }, []],
    ["the link home before what stands left of it", { top: header(img("acme-group-logo.svg", "Acme Group logo", 52, 20) + logo) }, ["header svg 160x20", "header img Acme Group logo 52x20"]],
  ]);
});

// As reddit.com and adobe.com were read on 2026-12-25: the turn of the wheel
// that brings a page back to its top went to a list at its left edge, so the
// page stood at its end, or some way down, and its header was not the page's.
test("a page whose list at the left edge takes the wheel is read from its top again", { skip: noBrowser }, async (t) => {
  const { server, origin } = await serve((req, res) =>
    html(res, `<!doctype html><html lang="en"><head><title>Acme</title><meta property="og:site_name" content="Acme"></head><body style="margin:0;background:#fff">
      <header style="position:sticky;top:0;height:60px;background:#fff"><a href="/" aria-label="Acme">${svg("rgb(10,60,160)", 120, 30)}</a></header>
      <nav style="position:fixed;left:0;top:60px;bottom:0;width:200px;overflow-y:auto;overscroll-behavior:contain"><div style="height:3000px">Topics</div></nav>
      <main style="margin-left:200px;height:4000px"><h1>First words</h1></main></body></html>`),
  );
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const { kit } = await makeKit(origin, { dir: path.join(parent, "kit"), stores: false });
  assert.deepEqual(kit.logos.map(({ where, kind }) => [where, kind]), [["header", "svg"]], JSON.stringify(kit.logos));
});

// As salesforce.com was: one of a row of icons that change places, faded out
// as it was cut, came as a blue square.
test("a picture that shows nothing but the ground it stands on is no logo", { skip: noBrowser }, async (t) => {
  const { server, origin } = await serve((req, res) => {
    if (req.url === "/acme-logo-white.svg") return res.writeHead(200, { "content-type": "image/svg+xml" }).end(svg("#fff", 160, 40));
    html(res, `<!doctype html><html lang="en"><head><title>Acme</title><meta property="og:site_name" content="Acme"></head><body style="margin:0;background:#fff">
      <header style="height:60px"><a href="/" aria-label="Acme">${svg("rgb(10,60,160)", 120, 30)}</a></header>
      <main style="height:1500px"><img src="/acme-logo-white.svg" alt="Acme logo"><div style="width:300px;padding:40px;background:linear-gradient(90deg,#0358e6,#0a6cff)"><img src="/acme-logo-white.svg" alt="Acme logo, white" style="opacity:0"></div></main></body></html>`);
  });
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const { kit } = await makeKit(origin, { dir: path.join(parent, "kit"), stores: false });
  assert.deepEqual(kit.logos.map(({ file, where }) => [file, where]), [["logo-01.png", "header"]], JSON.stringify(kit.logos));
  assert.deepEqual(kit.notes, []);
});
