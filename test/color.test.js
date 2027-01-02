"use strict";

// A page's colours in every way they are written: what the kit takes one for, held
// against what Chrome paints for it, and the look of a page written in them.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { launch, openPage, navigate, killBrowsers } = require("../skills/easybrandkit/scripts/lib/chrome");
const { rgbaOf, hexOf } = require("../skills/easybrandkit/scripts/lib/color");
const { findLogos } = require("../skills/easybrandkit/scripts/lib/logos");
const { metrics } = require("../skills/easybrandkit/scripts/lib/page");
const { guardFor } = require("../skills/easybrandkit/scripts/lib/address");
const { setTimeLimit } = require("../skills/easybrandkit/scripts/lib/time");
const { noBrowserHere } = require("./temp-skip");
const { serve, readPng } = require("./kit-helpers");

const noBrowser = noBrowserHere();
test.beforeEach(() => setTimeLimit(120_000));

test("a colour is read in every way Chrome tells one", () => {
  const rows = [
    ["rgb(63, 86, 200)", "#3f56c8"],
    ["rgba(63, 86, 200, 0.5)", "#3f56c8"],
    ["rgb(63 86 200 / 50%)", "#3f56c8"],
    ["oklch(0.525 0.12 157.5)", "#0e7e4e"],
    ["oklch(0.6147 0.1986 30.12)", "#e34432"],
    ["oklch(1 0 none)", "#ffffff"],
    ["oklab(0.265394 -0.0104135 -0.0780384 / 0.5)", "#0f234b"],
    ["lab(54.29 80.8 69.89)", "#ff0000"],
    ["lch(10.149 0.689 272)", "#1b1c1d"],
    ["color(srgb 0.9 0.932157 1)", "#e6eeff"],
    ["color(display-p3 1 0 0)", "#ff0000"],
    ["color(srgb-linear 0.5 0.5 0.5)", "#bcbcbc"],
  ];
  assert.deepEqual(rows.map(([css]) => [css, hexOf(css)]), rows);
  assert.deepEqual([rgbaOf("oklab(0.5 0 0 / 0.25)")[3], rgbaOf("rgb(1 2 3 / 25%)")[3], rgbaOf("rgb(1, 2, 3)")[3]], [0.25, 0.25, 1]);
  // Not solid enough, or not to be seen at all.
  assert.deepEqual([hexOf("oklch(0.5 0.1 20 / 0.8)", 0.9), hexOf("rgba(1, 2, 3, 0)"), hexOf("oklch(0.5 0.1 20 / 0)"), hexOf("color(srgb 0 0 0 / 0)")], ["", "", "", ""]);
  for (const none of ["", undefined, null, "transparent", "none", "red", "rgb(1, 2)", "oklch(0.5 0.1)", "oklch(a b c)", "color(rec2020 1 0 0)", "color(constructor 1 0 0)", "rgb(1, 2, 3, 4, 5)", `rgb(${"1 ".repeat(5000)})`]) {
    assert.equal(rgbaOf(none), null, String(none).slice(0, 40));
  }
});

// A page with a header, a heading, a button, a link in its text, a hero and a footer,
// each in the colour given for it.
const look = ({ header, heading, button, link, hero, footer }) => `<header style="height:70px;background:${header}"></header>
  <div style="height:400px;background:${hero}"><h1 style="color:${heading};font-family:Georgia">Berths without a list</h1><a href="/start" style="display:inline-block;width:160px;height:44px;background:${button}">Start</a><p>Read <a href="/how" style="color:${link}">how it works</a>.</p></div>
  <main style="height:900px"></main><footer style="height:160px;background:${footer}"></footer>`;

test("a page's colours are found in every way it writes them, and a link's are those of its words", { skip: noBrowser }, async (t) => {
  let shown = "";
  const { server, origin } = await serve((req, res) => (req.url === "/" ? res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(`<!doctype html><html><head><title>Acme</title></head><body style="margin:0;background:rgb(255,255,255)">${shown}</body></html>`) : res.writeHead(404).end()));
  t.after(() => server.close());
  const chrome = await launch({ width: 1600, height: 900 }, { guard: guardFor(origin) });
  t.after(() => killBrowsers());
  const cdp = await openPage(chrome, { width: 1600, height: 900 });
  const lookOf = async (html) => {
    shown = html;
    await navigate(cdp, `${origin}/`);
    const { width, height, viewportHeight } = await metrics(cdp);
    return (await findLogos(cdp, `${origin}/`, width, height, "Acme", viewportHeight)).brand;
  };
  const WANTED = [{ hex: "#0e7e4e", role: "button" }, { hex: "#1b1c1d", role: "heading" }, { hex: "#e34432", role: "link" }, { hex: "#fff6f0", role: "header" }, { hex: "#0f234b", role: "footer" }, { hex: "#ffffff", role: "surface" }, { hex: "#e6eeff", role: "surface" }];
  const ways = {
    "hex": { button: "#0e7e4e", heading: "#1b1c1d", link: "#e34432", header: "#fff6f0", footer: "#0f234b", hero: "#e6eeff" },
    "the newer ways": { button: "oklch(0.525 0.12 157.5)", heading: "lch(10.149 0.689 272)", link: "oklch(0.6147 0.1986 30.12)", header: "oklch(0.978484 0.012562 56.2563)", footer: "oklab(0.265394 -0.0104135 -0.0780384)", hero: "color(srgb 0.9 0.932157 1)" },
  };
  for (const [way, colors] of Object.entries(ways)) assert.deepEqual((await lookOf(look(colors))).colors, WANTED, way);

  const linkOf = async (link) => (await lookOf(`<p style="color:rgb(20,20,20)">Read ${link} first.</p>`)).colors.filter((c) => c.role === "link").map((c) => c.hex);
  assert.deepEqual(await linkOf('<a href="/how"><span style="color:rgb(0,140,90)">how it works</span></a>'), ["#008c5a"], "the words in it have a colour of their own");
  assert.deepEqual(await linkOf('<a href="/how"><span style="color:rgb(20,20,20)">how it works</span></a>'), [], "its words are black, and its own blue is not seen");
  assert.deepEqual(await linkOf('<a href="/how"><i style="display:inline-block;width:40px;height:40px;background:rgb(0,0,0)"></i></a>'), [], "a picture alone");
  assert.deepEqual(await linkOf('<a href="/how">how it works</a>'), ["#0000ee"], "a page that leaves its links as they come");

  // What Chrome paints, for colours out of what a screen can show too.
  let seed = 11;
  const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const made = { oklch: () => `oklch(${next()} ${next() * 0.37} ${next() * 360})`, oklab: () => `oklab(${next()} ${next() * 0.8 - 0.4} ${next() * 0.8 - 0.4})`, lab: () => `lab(${next() * 100} ${next() * 200 - 100} ${next() * 200 - 100})`, lch: () => `lch(${next() * 100} ${next() * 130} ${next() * 360})`, srgb: () => `color(srgb ${next()} ${next()} ${next()})`, p3: () => `color(display-p3 ${next()} ${next()} ${next()})`, linear: () => `color(srgb-linear ${next()} ${next()} ${next()})` };
  const list = Object.values(made).flatMap((make) => Array.from({ length: 60 }, make));
  shown = `<div style="width:1500px;line-height:0">${list.map((css) => `<i style="display:inline-block;width:50px;height:20px;background:${css}"></i>`).join("")}</div>`;
  await navigate(cdp, `${origin}/`);
  const told = (await cdp.send("Runtime.evaluate", { expression: '[...document.querySelectorAll("i")].map((i) => getComputedStyle(i).backgroundColor)', returnByValue: true })).result.value;
  const dir = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "painted.png"), Buffer.from((await cdp.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
  const painted = readPng(path.join(dir, "painted.png"));
  const far = told.map((css, i) => [css, [...painted.pixel((i % 30) * 50 + 25, Math.floor(i / 30) * 20 + 10)], rgbaOf(css)]).filter(([, seen, said]) => !said || seen.some((v, c) => Math.abs(v - said[c]) > 1));
  assert.equal(told.length, 420);
  assert.deepEqual(far, []);
});
