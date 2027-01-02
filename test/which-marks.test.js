"use strict";

// Which of a page's drawings are the site's logo, by the shape of the page: a
// table of pages as real sites write them, each read once in a real headless
// browser (skipped when none is installed) and then given to the kit's own
// reader under the address the row names. A wrong logo is worse than none, and
// a rule that keeps a flag or a customer's logo out must not lose the logo of a
// page of one firm whose link home is "#".

const assert = require("node:assert/strict");
const http = require("node:http");
const test = require("node:test");
const { launch, openPage, navigate, killBrowsers } = require("../skills/easybrandkit/scripts/lib/chrome");
const { readSnapshot, STYLES } = require("../skills/easybrandkit/scripts/lib/logos");
const { metrics } = require("../skills/easybrandkit/scripts/lib/page");
const { guardFor } = require("../skills/easybrandkit/scripts/lib/address");
const { setTimeLimit } = require("../skills/easybrandkit/scripts/lib/time");
const { noBrowserHere } = require("./temp-skip");

const noBrowser = noBrowserHere();

const svg = (w, h, more = "") => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" ${more}><rect width="${w}" height="${h}" fill="rgb(10,60,160)"/></svg>`;
// A picture of the size its file's name says.
const img = (file, alt, more = "") => `<img src="${file}" alt="${alt}" ${more}>`;
const header = (inner, more = "") => `<header style="height:90px" ${more}>${inner}</header>`;
const main = '<main style="height:1500px"></main>';
const footer = (inner = "") => `<footer style="height:320px;background:#eee">${inner}</footer>`;
const unseen = "position:absolute;width:1px;height:1px;overflow:hidden";
const icon = (code) => `<style>.fa::before{content:"\\${code}";font-size:20px}</style>`;
const LETTERS = header('<a class="site-title" href="/">Acme</a>');

// Each row: what the page is, its body between header and footer or as it is,
// the marks wanted, and what differs from an English page of Acme at
// https://www.acme.com/.
const PAGES = {
  "a page of one screen, whose link home is a fragment": [
    ["an icon beside the name", `${header(`<a href="#" class="flex">${svg(32, 32)}<span>Acme</span></a><a href="#pricing">Pricing</a>`)}${main}${footer()}`, "header 32x32"],
    ["the name for a screen reader alone", `${header(`<a href="#"><span style="${unseen}">Acme</span>${svg(120, 32)}</a>`)}${main}${footer()}`, "header 120x32"],
    ["the name behind a picture without a text", `${header(`<a href="/#top">${img("/3f9a_32x32.svg", "")} Acme</a>`)}${main}${footer()}`, "header 32x32"],
    ["a wide drawing that nothing names", `${header(`<a href="#">${svg(140, 36)}</a><a href="#work">Work</a>`)}${main}${footer()}`, "header 140x36"],
    ["the name in the drawing's own title", `${header(`<a href="#">${svg(40, 32).replace("><rect", "><title>Acme</title><rect")}</a>`)}${main}${footer()}`, "header 40x32"],
    ["a class that calls the link a brand's", `${header(`<a class="navbar-brand" href="#page-top">${img("/navbar_50x30.svg", "...")}</a>`)}${main}${footer()}`, "header 50x30"],
    ["a menu's icon is none", `${header(`<a href="#">${svg(24, 24)}</a>`)}${main}${footer()}`, ""],
    ["a query with the name beside it", `${header(`<a href="/?lang=en">${svg(32, 32)} Acme</a>`)}${main}${footer()}`, "header 32x32"],
  ],
  "a language or a country in the address": [
    ["/uk on a page in British English", `${header(`<a href="/uk/">${svg(140, 36)}</a>`)}${main}${footer()}`, "header 140x36", { lang: "en-GB" }],
    ["/tr on a Turkish page whose template says English", `${header(`<a href="/tr">${svg(140, 36)}</a>`)}${main}${footer()}`, "header 140x36", { lang: "en" }],
    ["the flag of a switch is none", `${header(`<a href="/en">${img("/en_24x16.png", "")}</a>`)}${main}${footer()}`, "", { lang: "tr" }],
    ["the flag of the page's own language is none beside the logo", `${header(`<a href="/de/">${img("/acme-logo_160x40.png", "Acme")}</a><a href="/de/">${img("/de_18x12.png", "Deutsch")}</a><a href="/en/">${img("/en_18x12.png", "English")}</a>`)}${main}${footer()}`, "header 160x40", { lang: "de", at: "https://www.acme.com/de/" }],
    ["nor is one drawn in the page, without a name", `${header(`<a href="/de_DE">${img("/acme-logo_160x40.png", "Acme")}</a><a href="/de_DE">${svg(20, 14)}</a><a href="/en_US">${svg(20, 14)}</a>`)}${main}${footer()}`, "header 160x40", { lang: "de-DE", at: "https://www.acme.com/de_DE" }],
    ["a product at /su is none beside the logo", `${header(`<a href="/">${img("/a_35x16.png", "Acme")}</a><a href="/su/">${img("/b_53x16.png", "AcmeSu")}</a>`)}${main}${footer()}`, "header 35x16", { lang: "tr" }],
    ["the logo of a page at /tr/bireysel leads to /tr", `${header(`<a href="/tr" title="Acme">${img("/x_180x40.svg", "")}</a>`)}${main}${footer()}`, "header 180x40", { lang: "tr", at: "https://www.acme.com/tr/bireysel" }],
  ],
  "a logo that does not lead home": [
    ["to the firm's main site, a house beside it", `${header(`<a href="https://www.acme.com/">${img("/acme-logo_160x40.svg", "Acme")}</a><nav><a href="/" aria-label="Home">${svg(20, 20)}</a></nav>`)}${main}${footer()}`, "header 160x40", { at: "https://help.acme.com/" }],
    ["to /tr/ana-sayfa, a search icon in a link home", `${header(`<a href="/tr/ana-sayfa">${img("/acme-logo_160x40.svg", "Acme")}</a><a href="/tr">${svg(20, 20)}</a>`)}${main}${footer()}`, "header 160x40", { lang: "tr", at: "https://www.acme.com/tr" }],
    ["the footer's, beside an arrow to the top", `${header(`<a href="/">${svg(160, 40)}</a>`)}${main}${footer(`<a href="/about">${img("/acme_160x40.svg", "Acme")}</a><a href="/">${svg(16, 16)}</a>`)}`, "header 160x40, footer 160x40"],
    ["to the firm's main site, the word Docs beside it leads home", `${header(`<a href="https://www.acme.com/" aria-label="Acme">${svg(100, 24)}</a><a href="/">${svg(70, 24)}</a>`)}${main}${footer()}`, "header 70x24, header 100x24", { at: "https://docs.acme.com/" }],
    ["products' beside a small sign that leads home", `${header(`<a href="/water">${img("/w_53x16.svg", "AcmeWater")}</a><a href="/">${svg(32, 32)}</a>`)}${main}${footer()}`, "header 32x32, header 53x16"],
    ["a product's beside the logo is none", `${header(`<a href="/">${svg(140, 36)}</a><a href="/releases/8.6">${img("/acme-8.6-logo_120x36.svg", "Acme 8.6")}</a>`)}${main}${footer()}`, "header 140x36"],
    ["to www. on a page without it, nothing said of it", `${header(`<a href="https://www.acme.com/">${svg(140, 36)}</a>`)}${main}${footer()}`, "header 140x36", { at: "https://acme.com/", name: "Things" }],
    ["to another firm's site is that firm's", `${header(`<a href="/">${svg(140, 36)}</a><a href="https://www.nordic.example/">${img("/nordic-logo_100x30.svg", "")}</a>`)}${main}${footer()}`, "header 140x36"],
    ["to another firm's site, the brand's name on the link alone", `${header(`${img("/acme-logo_140x36.svg", "Acme")}<a href="https://www.nordic.example/" title="Acme on Nordic">${img("/nordic-logo_100x30.svg", "Nordic")}</a>`)}${main}${footer()}`, "header 140x36"],
    ["to another firm's site, on a page whose own logo is in the footer alone", `${header(`<a href="/">Acme</a><a href="https://www.nordic.example/">${img("/nordic-logo_100x30.svg", "")}</a>`)}${main}${footer(`<a href="/">${svg(140, 36)}</a>`)}`, "footer 140x36"],
    ["the same with the brand's name on the link", `${header(`<a href="/">Acme</a><a href="https://www.nordic.example/" title="Acme on Nordic">${img("/nordic-logo_100x30.svg", "Nordic")}</a>`)}${main}${footer(`<a href="/">${svg(140, 36)}</a>`)}`, "footer 140x36"],
    ["in no link, with more than the name", `${header(img("/kopf_300x80.jpg", "Hotel Acme"))}${main}${footer(img("/f_160x40.png", "Company logo of Acme"))}`, "header 300x80, footer 160x40"],
    ["in no link, with a sentence behind the name", `${header(img("/f_160x40.png", "Acme - Family dentistry and orthodontics in downtown Springfield, IL"))}${main}${footer()}`, "header 160x40"],
    ["in a button", `${header(`<button>${img("/3fa9_140x36.svg", "Acme")}</button><button aria-label="Open the Acme menu">${svg(24, 24)}</button>`)}${main}${footer()}`, "header 140x36"],
    ["in a button that says home", `${header(`<button aria-label="Acme home">${svg(140, 30)}</button>`)}${main}${footer()}`, "header 140x30"],
  ],
  // As four of sixty new products' sites of 2026 have it, apps of one page whose
  // name leads nowhere.
  "a sign beside the name, in no link": [
    ["in a paragraph of the header", `${header(`<p class="brand">${svg(36, 36)}Acme</p><nav><a href="#courses">Courses</a></nav>`)}${main}${footer()}`, "header 36x36"],
    ["in the page's <h1>, a picture without a text", `${header(`<h1>${img("/3f9a_26x26.svg", "")}Acme</h1><button>Install</button>`)}${main}${footer()}`, "header 26x26"],
    ["each in a box of its own", `${header(`<div><div><i>${svg(28, 28)}</i><span><b>Acme</b></span></div></div><button>Sign in</button>`)}${main}${footer()}`, "header 28x28"],
    ["in a button that opens what the app says of itself, where nothing says header", `<div style="display:flex;height:76px"><button title="About Acme">${img("/3f9a_38x38.png", "")}Acme</button><button>Camera</button></div>${main}${footer()}`, "header 38x38"],
    ["in the footer", `${LETTERS}${main}${footer(`<div>${svg(32, 32)} Acme</div>`)}`, "footer 32x32"],
    ["an arrow behind the name is none", `${header(`<button>Acme ${svg(16, 16)}</button>`)}${main}${footer()}`, ""],
    ["beside another name it is none", `${header(`<p>${svg(36, 36)}Nordic</p>`)}${main}${footer()}`, ""],
    ["beside a sentence on the brand it is none", `${header(`<p>${svg(24, 24)}<b>Acme</b> is hiring</p>`)}${main}${footer()}`, ""],
    ["beside a button of the header that names the brand it is none", `${header(`<button>${svg(20, 20)} Try Acme</button>`)}${main}${footer()}`, ""],
    ["a small one where nothing says header is none", `<div style="height:40px">${svg(14, 14)} Acme</div>${main}${footer()}`, ""],
    ["in a card further down the page it is none", `${LETTERS}<main style="height:1500px"><div style="padding-top:300px">${svg(40, 40)} Acme</div></main>${footer()}`, ""],
  ],
  "what stands around it": [
    ["a header whose class tells where the logo is", `${header(`<a href="/">${svg(140, 36)}</a><div class="search">${svg(20, 20)}</div><div class="cart">${svg(22, 22)}</div>`, 'class="header header--logo-left"')}${main}${footer()}`, "header 140x36"],
    ["a crest beside the name of a public body in letters", `${header(`<a href="/">${img("/arma_60x60.png", "")}<span>Ministry of Public Works</span></a><a href="https://jubilee.example/">${img("/100-logo_80x60.png", "100 years logo")}</a>${img("/founder-logo_70x60.png", "")}`)}${main}${footer()}`, "header 60x60, header 70x60", { at: "https://www.mpw.gov.tr/", name: "" }],
    ["an icon beside a word of the menu, the logo in no link", `${header(`${img("/acme-logo_160x40.svg", "Acme")}<nav><a href="/">${svg(20, 20)} Overview</a><a href="/b">${svg(20, 20)} Products</a></nav>`)}${main}${footer()}`, "header 160x40"],
    ["an icon beside a word of the menu, the logo drawn by CSS", `${header(`<a href="/" style="display:inline-block;width:150px;height:40px;background:url(/x_150x40.png)"></a><nav><a href="/">${svg(20, 20)} Overview</a></nav>`)}${main}${footer()}`, "header 150x40"],
    ["an arrow in a link to a page of the site's, with the brand's name in its title", `${header('<a class="site-title" href="/">Acme</a>')}${main}${footer(`<a href="/games/" title="Acme Games">Games ${svg(12, 12)}</a>`)}`, ""],
    ["an arrow beside words of the footer's link home", `${header(`<a href="/">${svg(140, 36)}</a>`)}${main}${footer(`<a href="/">${svg(16, 16)} Back to top</a>`)}`, "header 140x36"],
    ["a second link home that draws its picture by CSS", `${header(`<a href="/">${img("/acme-logo_160x40.svg", "Acme")}</a><a href="/" style="display:inline-block;width:80px;height:40px;background:url(/x_80x40.png)"></a>`)}${main}${footer()}`, "header 160x40"],
    ["a phone's icon in the box called logo", `${header(`<div class="logo-area"><a href="/">${svg(140, 36)}</a><p>${svg(16, 16)} 0212 000 00 00</p></div>`)}${main}${footer()}`, "header 140x36"],
    ["an icon alone in the box called logo", `${header(`<div class="logo">${svg(32, 32)} Acme</div>`)}${main}${footer()}`, "header 32x32"],
    ["a component called a wordmark", `${header(`<acme-wordmark style="display:block">${svg(210, 14)}</acme-wordmark>`)}${main}${footer()}`, "header 210x14"],
    ["a class logotype, in no link", `${header(`<div class="site-logotype">${svg(90, 30)}</div>`)}${main}${footer()}`, "header 90x30"],
    ["a sign and a word in one link", `${header(`<a href="/">${svg(30, 30)}${svg(90, 20)}</a>`)}${main}${footer()}`, "header 30x30, header 90x20"],
    ["Home for a screen reader, two boxes deep", `${header(`<a href="/">${svg(140, 36)}<span style="${unseen}"><span>Home</span></span></a>`)}${main}${footer(`<a href="/">${svg(90, 24)}</a>`)}`, "header 140x36, footer 90x24"],
    ["a <base> on another host", `${header(`<a href="https://www.acme.com/">${svg(140, 30)}</a>`)}${main}${footer()}`, "header 140x30", { head: '<base href="https://cdn.other.net/site/">' }],
  ],
  "a page where nothing says header": [
    ["flags above the logo, all in links home", `<div><a href="/de/">${img("/de_16x11.gif", "")}</a></div><div><a href="/">${img("/l_220x80.png", "Acme Logo")}</a></div>${main}${footer()}`, "header 220x80", { lang: "de" }],
    ["an icon above the logo", `<div><a href="/" title="Private">${svg(24, 24)}</a></div><div><a href="/">${svg(220, 80)}</a></div>${main}${footer()}`, "header 220x80"],
    ["flags alone are none", `<div><a href="/de/">${img("/de_16x11.gif", "")}</a></div>${main}${footer()}`, "", { lang: "de" }],
  ],
  "a name in letters is all the header has": [
    ["a hero's picture in a link home is none", `${LETTERS}<a href="/">${img("/hero_800x400.jpg", "")}</a>${main}${footer()}`, ""],
    ["a slide in a link to the page itself is none", `${LETTERS}<a href="">${img("/slide_600x260.jpg", "")}</a>${main}${footer()}`, ""],
    ["customers' logos in links to # are none", `${LETTERS}<a href="#">${img("/logos/shell_90x30.svg", "Shell logo")}</a><a href="#">${img("/logos/bosch_91x30.svg", "bosch")}</a>${main}${footer()}`, ""],
    ["the house of an icon font is none", `${icon("f015")}${header('<a href="/">Acme</a><nav><a href="/"><i class="fa fa-home"></i></a><a href="/b">Products</a></nav>')}${main}${footer()}`, ""],
    ["nor is a house drawn in the page, by its class", `${header(`<a href="/">Acme</a><nav><a href="/">${svg(36, 36, 'class="icon-home"')}</a><a href="/b">Products</a></nav>`)}${main}${footer()}`, ""],
    ["a picture larger than an icon counts for one by its file only where the page has no other", `${header(`<a href="/">Acme</a><a href="/">${img("/house_90x90.png", "")}</a>`)}${main}${footer(`<a href="/">${svg(140, 36)}</a>`)}`, "footer 140x36"],
    ["nor is one a component of its own draws", `${header('<a href="/">Acme</a><nav><a href="/" aria-label="Home"><span style="display:inline-block;width:20px;height:20px;background:url(/house_20x20.svg)"></span></a></nav>')}${main}${footer()}`, ""],
  ],
  "a name that is an address": [
    ["another firm's with the same end", `${header(`<a href="/">${svg(140, 36)}</a>`)}${main}${footer(`${img("/a_96x16.png", "Acme.com")}${img("/n_69x16.png", "Nordic.com")}${img("/w_90x90.png", "Our company")}`)}`, "header 140x36, footer 96x16", { name: "Acme.com" }],
  ],
  "a slogan for a name": [
    ["the name behind it", `${header(img("/x_160x40.png", "Acme"))}${main}${footer()}`, "header 160x40", { at: "https://getapp.io/", name: "The best way to ship your agents | Acme" }],
    ["the name before it, a picture of an agent", `${header(`<a href="/">${svg(140, 36)}</a>`)}${main}${footer(img("/agents_90x90.png", "Agents"))}`, "header 140x36", { at: "https://getapp.io/", name: "Acme: the best way to ship your agents" }],
  ],
};

test("logos: which of a page's drawings are the site's", { skip: noBrowser }, async (t) => {
  let page = "";
  const server = http.createServer((req, res) => {
    const size = /(\d+)x(\d+)/.exec(req.url);
    if (size) return res.writeHead(200, { "content-type": "image/svg+xml" }).end(svg(size[1], size[2]));
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(page);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  setTimeLimit(120_000);
  const chrome = await launch({ width: 1600, height: 900 }, { guard: guardFor(origin) });
  try {
    const cdp = await openPage(chrome, { width: 1600, height: 900 });
    for (const [kind, rows] of Object.entries(PAGES)) {
      await t.test(kind, async () => {
        const wrong = [];
        for (const [what, body, wanted, { at = "https://www.acme.com/", lang = "en", name = "Acme", head = "" } = {}] of rows) {
          const site = new URL(at);
          page = `<!doctype html><html lang="${lang}"><head><title>Page</title><meta property="og:site_name" content="${name}">${head}</head><body style="margin:0;background:#fff">${body}</body></html>`;
          await navigate(cdp, origin + site.pathname);
          const { width, height, viewportHeight } = await metrics(cdp);
          const snap = await cdp.send("DOMSnapshot.captureSnapshot", { computedStyles: STYLES, includePaintOrder: true });
          snap.strings = snap.strings.map((s) => s.split(origin).join(site.origin));
          const { marks } = readSnapshot({ snap, pageUrl: site.href, pageWidth: width, pageHeight: height, alsoNamed: "", screenHeight: viewportHeight });
          const got = marks.map((mark) => `${mark.where} ${Math.round(mark.w)}x${Math.round(mark.h)}`).join(", ");
          if (got !== wanted) wrong.push(`${what}: ${got || "none"} instead of ${wanted || "none"}`);
        }
        assert.deepEqual(wrong, []);
      });
    }
  } finally {
    await killBrowsers();
    server.close();
  }
});
