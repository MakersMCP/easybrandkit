"use strict";

// What a kit says of a site, in a real headless browser (skipped when none is
// installed): the ground its page stands on, each logo once, and its address
// without a user name and a password, and the card's names of its fonts.

const assert = require("node:assert/strict");
const dns = require("node:dns");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { spawnSync } = require("node:child_process");
const { makeKit, normalizeUrl } = require("../skills/easybrandkit/scripts/lib/kit");
const { withoutUser, unsigned, unsignedIn, line, told } = require("../skills/easybrandkit/scripts/lib/signed");
const { brandLink, findLogos } = require("../skills/easybrandkit/scripts/lib/logos");
const { launch, openPage, navigate, killBrowsers } = require("../skills/easybrandkit/scripts/lib/chrome");
const { metrics } = require("../skills/easybrandkit/scripts/lib/page");
const { guardFor } = require("../skills/easybrandkit/scripts/lib/address");
const { readArgv, readObject, build } = require("../skills/easybrandkit/scripts/easybrandkit");
const { setTimeLimit } = require("../skills/easybrandkit/scripts/lib/time");
const { noBrowserHere } = require("./temp-skip");
const { withoutBusyNotes } = require("./busy-notes");
const { CLI, serve, svg, pngOf, readPng } = require("./kit-helpers");
const { storeAnswers } = require("./store-answers");
const { blockFont } = require("./fixtures/font");
const { JAPANESE, lacking } = require("./computers");

const noBrowser = noBrowserHere();
test.beforeEach(() => setTimeLimit(120_000));

// A site of the pages given, by their paths, and a folder for its kits.
async function site(t, pages) {
  const served = await serve((req, res) => {
    const body = pages[req.url.split("?")[0]];
    if (body === undefined) return res.writeHead(404).end();
    res.writeHead(200, { "content-type": req.url.endsWith(".svg") ? "image/svg+xml" : req.url.endsWith(".png") ? "image/png" : "text/html; charset=utf-8" }).end(body);
  });
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    served.server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  let count = 0;
  return {
    origin: served.origin,
    pages,
    async kit(body) {
      pages["/"] = body;
      return this.at("/");
    },
    async at(where, options = {}) {
      const dir = path.join(parent, `kit-${++count}`);
      const { kit } = await makeKit(new URL(where, served.origin).href, { dir, stores: false, ...options });
      return { kit, dir, read: (name) => fs.readFileSync(path.join(dir, name), "utf8"), files: fs.readdirSync(dir).sort() };
    },
  };
}

const page = ({ style = "", header = "", footer = "" }) => `<!doctype html><html><head><title>Acme</title><meta property="og:site_name" content="Acme"><style>
    body{margin:0} header{height:80px;display:flex;align-items:center;padding-left:20px}
    main{height:1400px} h1{margin:0} footer{height:200px;display:flex;align-items:center;gap:60px;padding-left:20px} ${style}
  </style></head><body><header><a href="/">${header}</a></header><main><h1>Acme</h1></main><footer>${footer && `<a href="/">${footer}</a>`}</footer></body></html>`;

// Japanese and Chinese draw both signs of the name in different ways. The page's own words are plain,
// so that its picture on the card is the same in each language.
test("a name in signs alone stands on the card as the page's language draws them", { skip: noBrowser || lacking(JAPANESE, "Noto Sans CJK SC") }, async (t) => {
  const shop = await site(t, {});
  const cards = [];
  for (const lang of ["ja", "zh-CN", "ja"]) {
    const { kit, dir } = await shop.kit(page({ header: svg("rgb(200,30,40)", 120, 30) }).replace("<html>", `<html lang="${lang}">`).replace('content="Acme"', 'content="直骨"'));
    assert.equal(kit.name, "直骨");
    cards.push(fs.readFileSync(path.join(dir, "card.png")));
  }
  assert.ok(cards[0].equals(cards[2]), "one language, one card");
  assert.ok(!cards[0].equals(cards[1]), "each language in its own shapes");
});

test("the ground of the page stands in brand.json right behind its colors, in BRAND.md in its part on them, and is told as it is where no text color reads on it and _brand.yml leaves it out; a page that gives no color for it has an empty one", { skip: noBrowser }, async (t) => {
  const shop = await site(t, {});
  const mark = svg("rgb(200,30,40)", 120, 30);
  const dark = await shop.kit(page({ style: "body{background:rgb(11,12,14)} h1{color:rgb(238,238,240)}", header: mark }));
  assert.equal(dark.kit.background, "#0b0c0e");
  const saved = JSON.parse(dark.read("brand.json"));
  assert.equal(saved.background, "#0b0c0e");
  const names = Object.keys(saved);
  assert.equal(names[names.indexOf("colors") + 1], "background", names.join(" "));
  assert.match(dark.read("BRAND.md"), /\n## Colors\n\n(\|.*\n)+\nThe page itself stands on `#0b0c0e`\.\n\n## Fonts\n/);
  assert.match(dark.read("_brand.yml"), /\n {2}background: "#0b0c0e"\n/);
  // A middle grey, on which neither the heading's grey nor Bootstrap's own text color reads.
  const grey = await shop.kit(page({ style: "body{background:rgb(119,119,119)} h1{color:rgb(150,150,150)}", header: mark }));
  assert.equal(grey.kit.background, "#777777");
  assert.match(grey.read("BRAND.md"), /\nThe page itself stands on `#777777`\.\n/);
  assert.doesNotMatch(grey.read("_brand.yml"), /^ {2}background:/m);
  for (const [what, style] of [["the browser's own white", ""], ["a gradient", "body{background:linear-gradient(rgb(10,20,30),rgb(200,210,220))}"]]) {
    const bare = await shop.kit(page({ style, header: mark }));
    assert.equal(bare.kit.background, "", what);
    assert.equal(JSON.parse(bare.read("brand.json")).background, "", what);
    assert.match(bare.read("BRAND.md"), /\nNo solid color was found for the page itself to stand on\.\n\n## Fonts\n/, what);
  }
});

test("the ground is the color of what lies over the whole page, whatever is painted under it, beside it or unseen above it, and a band across a page of no color is none, however many boxes it is built of", { skip: noBrowser }, async (t) => {
  let served = "";
  const { server, origin } = await serve((req, res) => res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(served));
  t.after(() => server.close());
  const chrome = await launch({ width: 1600, height: 900 }, { guard: guardFor(origin) });
  t.after(() => killBrowsers());
  const top = `<header style="height:80px"><a href="/">${svg("rgb(200,30,40)", 120, 30)}</a></header><h1>Acme</h1>`;
  const long = `${top}<main style="height:1500px"></main>`;
  const band = (deep) => (deep ? `<div style="background:rgb(64,32,160);height:500px">${band(deep - 1)}</div>` : "");
  for (const [what, ground, style, body] of [
    ["a dark body on a white <html>", "#101014", "html{background:rgb(255,255,255)} body{background:rgb(16,16,20)}", long],
    ["a dark theme's own box on a white body", "#101014", "body{background:rgb(255,255,255)} #app{background:rgb(16,16,20)}", `<div id="app">${long}</div>`],
    ["a dark header, main part and footer on a white body", "#101014", "body{background:rgb(255,255,255)} header,main,footer,h1{background:rgb(16,16,20)} footer{height:200px}", `${long}<footer></footer>`],
    ["a tall grey part of a white page", "#ffffff", "body{background:rgb(255,255,255)} main{background:rgb(240,240,240)}", long],
    ["a band of five boxes across a page of no color", "", "", `${long}${band(5)}`],
    ["the same band across a grey page", "#f0f0f0", "body{background:rgb(240,240,240)}", `${long}${band(5)}`],
    ["a white column on a grey page", "#f0f0f0", "body{background:rgb(240,240,240)} #app{background:rgb(255,255,255);width:70%;margin:auto}", `<div id="app">${long}</div>`],
    ["a menu that waits beside the page", "#f0f0f0", "body{background:rgb(240,240,240);overflow-x:hidden} #menu{position:absolute;top:0;left:100%;width:100%;height:3000px;background:rgb(16,16,20)}", `${long}<div id="menu"></div>`],
    ["a menu nobody sees", "#f0f0f0", "body{background:rgb(240,240,240)} #menu{position:fixed;inset:0;opacity:0} #menu div{height:100%;background:rgb(16,16,20)}", `${top}<div id="menu"><div></div></div>`],
    ["a backdrop under the page's own box", "#f0f0f0", "#app{position:relative;background:rgb(240,240,240);min-height:100vh} #back{position:fixed;inset:0;z-index:-1;background:rgb(16,16,20)}", `<div id="app">${top}</div><div id="back"></div>`],
    ["a dark page shorter than the window", "#101014", "body{background:rgb(16,16,20)}", top],
  ]) {
    served = `<!doctype html><html><head><title>Acme</title><style>body{margin:0} h1{margin:0} ${style}</style></head><body>${body}</body></html>`;
    const cdp = await openPage(chrome, { width: 1600, height: 900 });
    await navigate(cdp, `${origin}/`);
    const m = await metrics(cdp);
    assert.equal((await findLogos(cdp, `${origin}/`, m.width, m.height)).brand.background, ground, what);
  }
});

test("a logo the page shows twice is saved once, by its vector on a ground of the same kind and by its cut where it has none: the first stays, the others' files have no gap in their numbers, and no note is made of one left out; on the other kind of ground, or on a plain one after a picture, it is saved again", { skip: noBrowser }, async (t) => {
  const picture = pngOf(176, 44, (x) => (x % 40 < 20 ? [30, 60, 200] : [240, 180, 20]));
  const shop = await site(t, { "/acme-logo.png": picture, "/logo-of-acme.png": picture });
  const mark = svg("rgb(200,30,40)", 120, 30);
  const other = svg("rgb(20,120,90)", 60, 60);
  const cuts = (made) => made.kit.logos.map((logo) => [logo.file, logo.svg, logo.where, logo.background]);
  const drawn = (made) => made.files.filter((name) => name.startsWith("logo-"));

  // The footer's is a shade darker, light all the same, and another mark follows it.
  const twice = await shop.kit(page({ style: "footer{background:rgb(240,240,240)}", header: mark, footer: `${mark}</a><a href="/">${other}` }));
  assert.deepEqual(cuts(twice), [["logo-01.png", "logo-01.svg", "header", "#ffffff"], ["logo-02.png", "logo-02.svg", "footer", "#f0f0f0"]]);
  assert.deepEqual(drawn(twice), ["logo-01.png", "logo-01.svg", "logo-02.png", "logo-02.svg"]);
  assert.ok(twice.read("logo-02.svg").includes("#14785a"), twice.read("logo-02.svg"));
  assert.deepEqual(withoutBusyNotes(twice.kit.notes), []);
  assert.doesNotMatch(twice.read("BRAND.md") + twice.read("_brand.yml") + twice.read("brand.json"), /logo-03/);

  const dark = await shop.kit(page({ style: "footer{background:rgb(20,20,30)}", header: mark, footer: mark }));
  assert.deepEqual(cuts(dark), [["logo-01.png", "logo-01.svg", "header", "#ffffff"], ["logo-02.png", "logo-02.svg", "footer", "#14141e"]]);
  assert.equal(dark.read("logo-01.svg"), dark.read("logo-02.svg"));

  // One file under two names, which has no vector: the same cut, byte for
  // byte, as both stand on whole pixels at the scale of the cut, 5.
  const img = (name) => `<img src="/${name}.png" alt="Acme" width="176" height="44" style="display:block;margin-left:20px">`;
  const flat = await shop.kit(page({ header: img("acme-logo"), footer: img("logo-of-acme") }));
  assert.deepEqual(cuts(flat), [["logo-01.png", "", "header", "#ffffff"]]);
  const larger = await shop.kit(page({ header: img("acme-logo"), footer: img("logo-of-acme").replace('"176" height="44"', '"188" height="47"') }));
  assert.equal(larger.kit.logos.length, 2, "another size is another cut");

  // One whose drawing gives no vector says so once, for the one that stays.
  const moving = svg("rgb(200,30,40)", 176, 44).replace("/></svg>", '><animate attributeName="width" from="10" to="176" dur="60s" fill="freeze"/></rect><rect width="176" height="44" fill="rgb(200,30,40)"/></svg>').replace("<svg", '<svg style="display:block;margin-left:20px"');
  const noted = await shop.kit(page({ header: moving, footer: moving }));
  assert.deepEqual(cuts(noted), [["logo-01.png", "", "header", "#ffffff"]]);
  assert.deepEqual(withoutBusyNotes(noted.kit.notes).map((note) => note.split(":")[0]), ["logo-01.png has no vector beside it"]);

  // Over a picture, the cut has a part of that in it: the plain one after it stays too.
  const striped = "header{background:repeating-linear-gradient(90deg,rgb(200,200,200) 0 6px,rgb(250,250,250) 6px 12px)}";
  const over = await shop.kit(page({ style: striped, header: mark, footer: mark }));
  assert.deepEqual(over.kit.logos.map((logo) => [logo.file, logo.onPicture, logo.where]), [["logo-01.png", true, "header"], ["logo-02.png", false, "footer"]]);
});

test("a name the logo's alternative text gives is taken from every logo of the page, one that is saved already and left out included", { skip: noBrowser }, async (t) => {
  const picture = pngOf(176, 44, (x) => (x % 40 < 20 ? [30, 60, 200] : [240, 180, 20]));
  const shop = await site(t, { "/acme-logo.png": picture, "/logo-of-acme.png": picture });
  const img = (name, alt) => `<img src="/${name}.png" alt="${alt}" width="176" height="44" style="display:block;margin-left:20px">`;
  shop.pages["/features"] = page({ header: img("acme-logo", ""), footer: img("logo-of-acme", "Acme Bikes logo") }).replace(/<title>.*?<\/title><meta[^>]*>/, "<title>Features</title>");
  const { kit } = await shop.at("/features");
  assert.equal(kit.logos.length, 1);
  assert.equal(kit.name, "Acme Bikes");
});

test("an address is told without the user name and the password in it: as an address, in a line of the kit's own, where it was refused as it was written, and in what the kit read of the page, whose own words stay as they are but for the ones given", () => {
  for (const [given, gives] of [
    ["https://ann:s3cret@acme.example/a?b=c@d#e@f", "https://acme.example/a?b=c@d#e@f"],
    ["http://ann@127.0.0.1:8080", "http://127.0.0.1:8080/"],
    ["https://:s3cret@acme.example/", "https://acme.example/"],
    // An address with none stays as it is written.
    ["https://acme.example", "https://acme.example"],
    ["https://cdn.example/logo@2x.png", "https://cdn.example/logo@2x.png"],
    ["mailto:ann@acme.example", "mailto:ann@acme.example"],
    ["", ""],
  ]) assert.equal(withoutUser(given), gives, given);
  assert.equal(line("http://ann:s3cret@acme.example/a led to https://b@c@other.example/, which answered 404: write to ann@acme.example"), "http://acme.example/a led to https://other.example/, which answered 404: write to ann@acme.example");
  for (const [given, gives] of [
    ["https://ann:s3/cret@acme.example/x", "https://...@acme.example/x"],
    ["https:\\\\ann:s3cret@acme.example", "https:\\\\...@acme.example"],
    ["ann:s3cret@acme.example:x", "...@acme.example:x"],
    ["not an address", "not an address"],
    // The name before the @ of these is the address's own, and no one signs in with it.
    ["mailto:ann@acme.example", "mailto:ann@acme.example"],
  ]) assert.equal(unsigned(given), gives, given);
  for (const [given, gives] of [
    ["--url=https://ann:s3/cret@acme.example", "--url=https://...@acme.example"],
    ["--icon@2x", "--icon@2x"],
    ["ann@acme.example:/x", "ann@acme.example:/x"],
  ]) assert.equal(unsignedIn(given), gives, given);
  // One address in another, as it is and percent coded, once and more.
  const signed = "https://ann:s3%20cr%40t@acme.example/a";
  const bare = "https://acme.example/a";
  const code = (text, times) => (times ? code(encodeURIComponent(text), times - 1) : text);
  for (const times of [0, 1, 2, 3, 4]) {
    for (const before of ["https://img.example/make?u=", "it led to ", "/login?to=a%3D"]) {
      assert.equal(line(before + code(signed, times)), before + code(bare, times), `${before}${times}`);
      assert.equal(told({ words: before + code(signed, times) }, signed).words, before + code(bare, times), `${before}${times}`);
    }
    assert.equal(withoutUser(`https://bob:pw@img.example/make?u=${code(signed, times)}`), `https://img.example/make?u=${code(bare, times)}`);
  }
  assert.equal(line("https%3A//ann%3As3cret%40acme.example/a"), "https%3A//acme.example/a", "the slashes left as they are");
  assert.equal(line("https://acme.example/ tried to open ftp://ann:s3cret@acme.example/"), "https://acme.example/ tried to open ftp://acme.example/");
  // What only stands near an address is no part of it.
  for (const text of ["to=https%3A%2F%2Facme.example&mail=ann%40acme.example", "https%3A%2F%2Facme.example%2F%40ann", "https://acme.example/@ann", "Not a web address: https://...@acme.example/"]) assert.equal(line(text), text);
  // With no https: before the two, in the page's words, and never a mail address.
  assert.equal(told("//ann:s3%20cr%40t@acme.example, ann:s3 cr@t@acme.example or ann@acme.example", signed), "//acme.example, acme.example or ann@acme.example");
  assert.equal(told("//ann@acme.example or ann@acme.example", "https://ann@acme.example/"), "//acme.example or ann@acme.example");
  // Of the address asked for and of the one it led to.
  assert.equal(told("https://ann:a@a.example https://bob:b@b.example https://eve:e@e.example", "https://ann:a@a.example/", "https://bob:b@b.example/"), "https://a.example https://b.example https://eve:e@e.example");
  // An option the kit does not have, or a value of another kind, can hold one,
  // and a refusal cuts it short of its @.
  const secret = `ann:${"s3cret".repeat(20)}`;
  for (const refused of [
    () => readArgv([`--url=https://${secret}@acme.example`]),
    () => readObject({ [`https://${secret}@acme.example`]: true }),
    () => readObject({ url: [`https://${secret}@acme.example`] }),
    () => readObject({ url: "acme.com", facts: `https://${secret}@acme.example` }),
    () => build(readObject({ url: `https://${secret}@acme.example:99999/?to=${encodeURIComponent(`https://${secret}@acme.example`)}` })),
    () => build(readObject({ url: "acme.com", "named-by": `https://${secret}@acme.example:99999/` })),
    () => build(readObject({ url: `https://${secret}@acme.example/${"a".repeat(9000)}` })),
    () => build(readObject({ url: "acme.com", "named-by": `https://${secret}@acme.example/${"a".repeat(9000)}` })),
  ]) assert.throws(refused, (err) => !/ann|s3cret/.test(err.message) && /acme\.example/.test(err.message));
  // One given where a file's name is due.
  for (const [given, quoted] of [["https://ann:s3cret@acme.example", "https://acme.example"], ["https://ann:s3/cret@acme.example", "https://...@acme.example"], ["https//ann:s3cret@acme.example", "...@acme.example"], ["https://ann:a,s3cret x@acme.example/", "https://acme.example/"], ["ann:s3cret@acme.example/", "...@acme.example/"]]) {
    for (const args of [["--params", given], [`--params-once=${given}`]]) {
      const run = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", timeout: 60_000 });
      assert.deepEqual([run.status, run.stderr], [2, `easybrandkit: Cannot read ${quoted}: no such file\n`]);
    }
  }
  const page = {
    url: "https://ann:s3%20cr@acme.example/",
    links: [{ url: "https://bob@other.example/a", from: "footer" }],
    text: { title: "Run curl https://user:pass@api.example/", headings: ["At https://ann:s3%20cr@acme.example/x, or https://ann:s3 cr@acme.example"] },
    count: 3,
    none: null,
  };
  assert.deepEqual(told(page, "https://ann:s3%20cr@acme.example/pricing"), {
    url: "https://acme.example/",
    links: [{ url: "https://other.example/a", from: "footer" }],
    text: { title: "Run curl https://user:pass@api.example/", headings: ["At https://acme.example/x, or https://acme.example"] },
    count: 3,
    none: null,
  });
  // As deep as a page may be, and what it was given is left as it was.
  let deep = { url: "https://ann:s3cret@acme.example/", kids: [] };
  for (let i = 0; i < 20_000; i++) deep = { tag: "div", kids: [deep] };
  let at = told(deep, "https://ann:s3cret@acme.example/");
  while (at.kids.length) at = at.kids[0];
  assert.equal(at.url, "https://acme.example/");
  assert.equal(page.url, "https://ann:s3%20cr@acme.example/");
  assert.throws(() => normalizeUrl("https://ann:s3/cret@acme.example/"), { message: "Not a web address: https://...@acme.example/" });
  // One typed with a slash or its colon short is no page of a host named http.
  for (const [typed, quoted] of [["http:/ann:s3cret@acme.example/", "http:/...@acme.example/"], ["https:\\\\ann:s3cret@acme.example", "https:\\\\...@acme.example"], ["http//ann:s3cret@acme.example", "...@acme.example"], ["https/ann:s3cret@acme.example", "...@acme.example"], ["https:/acme.example", "https:/acme.example"]]) {
    assert.throws(() => normalizeUrl(typed), { message: `Not a web address: ${quoted}` });
  }
  for (const [typed, read] of [["http.example/a", "https://http.example/a"], ["https.example", "https://https.example/"], ["http://http/a", "http://http/a"]]) assert.equal(normalizeUrl(typed), read);
});

test("a site that asks for a user name and a password is read with those in the address given, and no file, no line and no picture's words of the kit hold either", { skip: noBrowser }, async (t) => {
  const mark = svg("rgb(200,30,40)", 120, 30).replace("<rect", '<defs><linearGradient id="g"><stop stop-color="rgb(200,30,40)"/></linearGradient></defs><rect style="fill:url(#g)"');
  // Its own address with the two in it, as the site's server writes it into a
  // page: the page's scripts do not see them (see kit-signin.test.js).
  let own = "";
  const home = () => `<!doctype html><html><head><title>Acme</title><meta property="og:site_name" content="Acme"><meta property="og:image" content="/og.png">
      <link rel="icon" href="/favicon.png"><link rel="manifest" href="/site.webmanifest"><link rel="stylesheet" href="/lost.css"></head>
    <body style="margin:0"><header style="height:80px"><a href="/">${mark}</a></header>
    <main style="height:900px"><h1>Acme</h1><p id="at"></p><p>Trusted by 1,200 teams.</p><a href="/pricing">Pricing</a> <a href="/about">About</a> <a href="https://bob:pw@www.instagram.com/acme">Instagram</a></main>
    <footer style="height:200px;background:rgb(20,20,30)"><a href="/"><img src="/acme-logo.svg" alt="Acme"></a></footer>
    <script>document.getElementById("at").textContent = "Read at ${own}/";</script></body></html>`;
  const pages = {
    "/": home,
    "/pricing": () => `<!doctype html><title>Pricing</title><header><a href="/">${mark}</a></header><h1>Pricing</h1><p>$12 a month for each person.</p><script>document.title = "${own}/pricing"</script>`,
    "/acme-logo.svg": () => svg("rgb(255,255,255)", 140, 36),
  };
  const known = `Basic ${Buffer.from("ann:s3 cr@t").toString("base64")}`;
  const served = await serve((req, res) => {
    if (req.url === "/robots.txt") return res.writeHead(404).end();
    if (req.headers.authorization !== known) return res.writeHead(401, { "www-authenticate": 'Basic realm="Acme"' }).end("no");
    const body = pages[req.url] && pages[req.url]();
    if (body === undefined) return res.writeHead(404, { "content-type": "text/html" }).end("<h1>None</h1>");
    res.writeHead(200, { "content-type": req.url.endsWith(".svg") ? "image/svg+xml" : "text/html; charset=utf-8" }).end(body);
  });
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    served.server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const host = served.origin.slice("http://".length);
  own = `http://ann:s3%20cr%40t@${host}`;
  const dir = path.join(parent, "kit");
  const lines = [];
  const holds = /ann(:|%3a)|s3( |%20|\+)?cr|bob:|pw@/i;
  const { kit } = await makeKit(`http://ann:s3%20cr%40t@${host}/`, { dir, facts: true, stores: false, log: (one) => lines.push(one) });
  assert.equal(kit.url, `${served.origin}/`);
  assert.deepEqual(kit.logos.map((logo) => logo.src), ["", `${served.origin}/acme-logo.svg`]);
  assert.deepEqual(kit.icons.map((icon) => icon.href), [`${served.origin}/favicon.png`]);
  assert.equal(kit.manifest, `${served.origin}/site.webmanifest`);
  assert.deepEqual(kit.links.map((link) => link.url), ["https://instagram.com/acme"]);
  assert.ok(fs.existsSync(path.join(dir, "logo-02.svg")), "the footer's drawing is read as the browser has it");
  assert.match(fs.readFileSync(path.join(dir, "_brand.yml"), "utf8"), new RegExp(`\\n {2}link: "${served.origin}/"\\n`));
  const texts = [];
  const look = (folder) => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const at = path.join(folder, entry.name);
      if (entry.isDirectory()) look(at);
      else texts.push([entry.name, fs.readFileSync(at, /\.png$/.test(entry.name) ? "latin1" : "utf8")]);
    }
  };
  look(dir);
  assert.ok(texts.some(([name, text]) => name === "home.md" && text.includes(`Read at ${served.origin}/`)), "the page's own words, without the two");
  for (const [name, text] of [...texts, ["the lines", lines.join("\n")], ["the kit", JSON.stringify(kit)]]) assert.doesNotMatch(text, holds, name);
  assert.ok(lines.includes(`Opening ${served.origin}/`), lines.join("\n"));

  // A refusal and a page that fails, and a page past the home page, told in the notes.
  await assert.rejects(makeKit(`http://ann:s3%20cr%40t@${host}/en`, { dir: path.join(parent, "none"), stores: false }), (err) => {
    assert.match(err.message, new RegExp(`^${served.origin}/en answered 404`));
    assert.doesNotMatch(err.message + err.stack, holds);
    return true;
  });
  // The home page is read in its place, or the page itself, in a browser of
  // its own, where the home page fails.
  for (const [name, at, note] of [
    ["deep", `${served.origin}/`, `${served.origin}/pricing is not the home page, so ${served.origin}/ was read instead`],
    ["given", `${served.origin}/pricing`, `The home page, ${served.origin}/, could not be read: it answered 404. ${served.origin}/pricing was read as given`],
  ]) {
    const { kit: deep } = await makeKit(`http://ann:s3%20cr%40t@${host}/pricing`, { dir: path.join(parent, name), stores: false });
    assert.doesNotMatch(JSON.stringify(deep), holds);
    assert.equal(deep.url, at);
    assert.ok(deep.notes.some((one) => one.startsWith(note)), deep.notes.join("\n"));
    delete pages["/"];
  }
});

test("an address that shares another one is read, told and opened again as it was given, and a user name and a password with letters that end one there are told nowhere, however the page hands them on", { skip: noBrowser }, async (t) => {
  const asked = [];
  const known = `Basic ${Buffer.from("ann+x:p,w;a&b+c").toString("base64")}`;
  const server = http.createServer((req, res) => {
    if (req.headers.authorization !== known) return res.writeHead(401, { "www-authenticate": 'Basic realm="Acme"' }).end("no");
    asked.push(req.url);
    if (req.url.startsWith("/lost.css")) return res.destroy();
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(`<!doctype html><html><head><title>Acme</title></head><body><h1>Acme</h1><p>Body text of the page.</p>
      <script>
        // The site's server writes it into the page: a script that asks the
        // browser for the page's address gets it without the two.
        const own = ${JSON.stringify(new URL(req.url, signed).href)};
        document.title = "Acme at " + own;
        const form = new URLSearchParams({ of: own }).toString();
        for (const of of ["of=" + encodeURIComponent(own), form, "of=" + encodeURIComponent(encodeURIComponent(own))]) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/lost.css?" + of }));
        document.body.append(Object.assign(document.createElement("img"), { src: "http://10.0.0.1/a.png?" + form }));
      </script></body></html>`);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    server.closeAllConnections();
    server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const bare = `http://127.0.0.1:${server.address().port}`;
  const signed = bare.replace("//", "//ann+x:p,w;a&b+c@");
  const shared = "/?text=https%3A%2F%2Facme.com%20by%20%40acme&via=@acme";
  for (const [name, given] of [["given", `${signed}${shared}`], ["again", ""]]) {
    const lines = [];
    const dir = path.join(parent, name);
    // Again from the address the first kit names, with the two put back.
    const from = given || JSON.parse(fs.readFileSync(path.join(parent, "given", "brand.json"), "utf8")).url.replace("//", "//ann+x:p,w;a&b+c@");
    asked.length = 0;
    const { kit } = await makeKit(from, { dir, stores: false, log: (one) => lines.push(one) });
    assert.equal(kit.url, `${bare}${shared}`);
    assert.ok(asked.includes(shared), asked.join("\n"));
    assert.ok(lines.includes(`Opening ${bare}${shared}`), lines.join("\n"));
    const notes = kit.notes.join("\n");
    for (const of of [encodeURIComponent(`${bare}${shared}`), encodeURIComponent(encodeURIComponent(`${bare}${shared}`))]) assert.ok(notes.includes(`/lost.css?of=${of}`), `${of}\n${notes}`);
    const names = fs.readdirSync(dir, { recursive: true }).map(String);
    for (const [what, text] of [["the names", names.join("\n")], ["the lines", lines.join("\n")], ["the kit", JSON.stringify(kit)], ...["brand.json", "BRAND.md", "_brand.yml"].map((file) => [file, fs.readFileSync(path.join(dir, file), "utf8")])]) assert.doesNotMatch(text, /ann(?:\+|%)|p(?:,|%(?:25)*2C)w|b(?:\+|%(?:25)*2B)c/i, `${name}: ${what}`);
  }
});

test("a page that gives its own address as its name, or hands it on in another address, percent coded, is told without the user name and the password there too, on the card as well, and so is one the site itself led to with two of its own, and one a note or a reason names", { skip: noBrowser }, async (t) => {
  const mark = svg("rgb(200,30,40)", 120, 30);
  // The page's address with the two of the address given, which its server
  // writes into it, or as the browser has it: with two of its own, where the
  // site led to itself by an address with them.
  let own = "";
  const home = () => `<!doctype html><html><head><title>Acme</title></head><body style="margin:0"><header style="height:80px"><a href="/">${mark}</a></header><main style="height:900px"><h1>Acme</h1><p id="at"></p><a href="/pricing">Pricing</a><iframe src="ftp://eve:key@files.example/"></iframe></main>
    <script>
      const own = ${JSON.stringify(own)} || document.baseURI;
      document.title = own;
      document.getElementById("at").textContent = "Read at " + encodeURIComponent(own) + " and " + own.replace("http:", "");
      document.head.append(Object.assign(document.createElement("link"), { rel: "icon", href: "/icon.png?of=" + encodeURIComponent(own) }), Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/lost.css?of=" + encodeURIComponent(own) }));
    </script></body></html>`;
  let origin = "";
  let leads = false;
  const served = await serve((req, res) => {
    if (req.url.startsWith("/lost.css")) return res.destroy();
    if (req.url === "/pricing") return res.writeHead(302, { location: "http://eve:key@10.255.0.1/" }).end();
    // The page leads to itself once, by an address with two of its own.
    if (req.url === "/" && leads && !(leads = false)) return res.writeHead(302, { location: `${origin.replace("//", "//bob:pw@")}/` }).end();
    res.writeHead(req.url === "/" ? 200 : 404, { "content-type": "text/html; charset=utf-8" }).end(req.url === "/" ? home() : "");
  });
  origin = served.origin;
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    served.server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const names = {};
  for (const [name, address] of [["none", `${origin}/`], ["given", `${origin.replace("//", "//ann:s3%20cr%40t@")}/`], ["led", `${origin}/`]]) {
    const dir = path.join(parent, name);
    leads = name === "led";
    own = name === "given" ? address : "";
    const { kit } = await makeKit(address, { dir, stores: false, facts: true });
    assert.equal(kit.name, `${origin}/`, name);
    assert.ok(kit.icons[0].href.endsWith(`?of=${encodeURIComponent(`${origin}/`)}`), kit.icons[0].href);
    assert.ok(kit.notes.some((note) => note.includes("/lost.css?of=http%3A%2F%2F127.")), kit.notes.join("\n"));
    assert.ok(fs.readFileSync(path.join(dir, "pages", "home.md"), "utf8").includes(`Read at ${encodeURIComponent(`${origin}/`)} and ${origin.slice(5)}/`), name);
    for (const file of ["brand.json", "BRAND.md", "_brand.yml", "FACTS.md", "facts.json"]) assert.doesNotMatch(fs.readFileSync(path.join(dir, file), "utf8"), /ann(:|%)|s3( |%|\+)|bob(:|%)|pw(@|%)|eve:|key@/i, `${name}: ${file}`);
    assert.match(kit.notes.join("\n"), /tried to open ftp:\/\/files\.example\//);
    assert.match(fs.readFileSync(path.join(dir, "FACTS.md"), "utf8"), /it led to <?http:\/\/10\.255\.0\.1\//);
    // The card's first lines, where the name stands.
    const card = readPng(path.join(dir, "card.png"));
    let last = 0;
    for (let y = 0; y < 220; y++) for (let x = last; x < card.width; x++) if (card.pixel(x, y).every((v) => v < 90)) last = x;
    names[name] = last;
  }
  assert.ok(names.none > 600, "the name is there");
  assert.deepEqual(names, { none: names.none, given: names.none, led: names.none });
});

test("a store that sends the kit on to an address with a user name and a password is told without them, in brand.json and in the notes", { skip: noBrowser }, async (t) => {
  const shop = await site(t, { "/": page({ header: svg("rgb(200,30,40)", 120, 30), footer: `${svg("rgb(20,120,90)", 60, 60)}</a><a href="https://apps.apple.com/app/id1234567890">App` }) });
  storeAnswers(t, () => ({ status: 302, headers: { location: "https://eve:key@itunes.apple.com/lookup" } }));
  t.mock.method(dns.promises, "lookup", async () => [{ address: "17.253.144.10", family: 4 }]);
  const { kit } = await shop.at("/", { stores: true });
  assert.match(kit.stores[0].error, /https:\/\/itunes\.apple\.com\/lookup/);
  assert.doesNotMatch(JSON.stringify(kit), /eve:|key@/);
});

test("a store listing read alone has an empty background in brand.json, and BRAND.md says nothing of a page's ground", { skip: noBrowser }, async (t) => {
  const shop = await site(t, {});
  storeAnswers(t, (url) => (url.hostname === "itunes.apple.com" ? { body: JSON.stringify({ results: [{ trackName: "Acme", artworkUrl512: "https://is1-ssl.mzstatic.com/image/thumb/a/AppIcon.png/512x512bb.jpg" }] }) } : { headers: { "content-type": "image/png" }, body: pngOf(64, 64, () => [200, 30, 40]) }));
  t.mock.method(dns.promises, "lookup", async () => [{ address: "17.253.144.10", family: 4 }]);
  const { kit, read } = await shop.at("https://apps.apple.com/us/app/acme/id1234567890");
  assert.equal(kit.background, "");
  assert.match(read("BRAND.md"), /\nNo solid colors found\.\n\n## Fonts\n/);
  assert.doesNotMatch(read("BRAND.md"), /page itself/);
});

test("the card tells the address of a public site alone: one on this computer or in a private network is left off, and the name stands by itself", () => {
  const { cardHtml } = require("../skills/easybrandkit/scripts/lib/card");
  const html = (url) => cardHtml({ url, name: "Acme", logos: [], colors: [], fonts: {}, screenshots: [] }, os.tmpdir());
  assert.match(html("https://www.acme.example/a"), /<h1>Acme<\/h1><div class="host">acme\.example<\/div><\/div>/);
  for (const url of ["http://127.0.0.1:3000/", "http://localhost/", "http://192.168.1.20/", "http://[::1]:8080/", "http://nas.local/", "http://intranet/"]) assert.match(html(url), /<h1>Acme<\/h1><\/div>/, url);
});

test("the card draws the names of the page's fonts in those fonts where the page had loaded them, with no request more and no font file in the kit, and as its other words where a font is not to be had, has no form for a letter of the name, or the two are over 2 MB", { skip: noBrowser, timeout: 240_000 }, async (t) => {
  const asked = [];
  const letters = blockFont();
  const few = blockFont("Few");
  const large = blockFont(undefined, { pad: 1_200_000 });
  const files = { "/block.ttf": letters, "/few.ttf": few, "/large1.ttf": large, "/large2.ttf": Buffer.concat([large, Buffer.alloc(4)]) };
  let html = "";
  let css = "";
  const served = await serve((req, res) => {
    asked.push(req.url);
    if (req.url === "/") return res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(html);
    if (req.url === "/site.css") return res.writeHead(200, { "content-type": "text/css", "cache-control": "no-store" }).end(css);
    if (files[req.url]) return res.writeHead(200, { "content-type": "font/ttf", "cache-control": "no-store" }).end(files[req.url]);
    res.writeHead(404).end();
  });
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    served.server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  // How many lines of the card's part on the fonts hold blocks: ten rows of
  // pixels and more, one below the other, each with 15 dark ones side by side,
  // where a letter has a bar at most.
  const blocks = (file) => {
    const card = readPng(file);
    let [lines, rows] = [0, 0];
    for (let y = 870; y < 1100; y++) {
      let [run, most] = [0, 0];
      for (let x = card.width >> 1; x < card.width; x++) {
        run = card.pixel(x, y).every((v) => v < 90) ? run + 1 : 0;
        most = Math.max(most, run);
      }
      rows = most >= 15 ? rows + 1 : 0;
      if (rows === 10) lines++;
    }
    return lines;
  };
  let count = 0;
  const made = async (heading, body, sheet) => {
    css = `${sheet} h1{font-family:${heading}} p{font-family:${body}}`;
    html = `<!doctype html><html><head><title>Acme</title><link rel="stylesheet" href="/site.css"></head><body style="margin:0"><header style="height:80px"><a href="/">${svg("rgb(200,30,40)", 120, 30)}</a></header><h1>Acme for teams</h1><p>Read by many people every day of the week.</p><main style="height:1200px"></main></body></html>`;
    asked.length = 0;
    const dir = path.join(parent, `kit-${++count}`);
    const { kit } = await makeKit(served.origin, { dir, stores: false });
    assert.deepEqual(withoutBusyNotes(kit.notes), []);
    assert.ok(!fs.readdirSync(dir).some((name) => /ttf|woff|otf/.test(name)));
    assert.equal(new Set(asked).size, asked.length, `each file once: ${asked.join(" ")}`);
    return { lines: blocks(path.join(dir, "card.png")), kit };
  };
  const face = (name, file, more = "") => `@font-face{font-family:"${name}";src:url(${file});${more}}`;
  const both = await made('"Acme Block"', '"Acme Text"', face("Acme Block", "/block.ttf", "font-weight:100 900") + face("Acme Text", `data:font/ttf;base64,${letters.toString("base64")}`));
  assert.deepEqual(both.kit.fonts, { heading: "Acme Block", body: "Acme Text" });
  assert.equal(both.lines, 2, "both names in blocks");
  // One a system has or not, that no sheet of the page's brings, and one the page did not get.
  assert.equal((await made('"Acme Block"', "Verdana", face("Acme Block", "/block.ttf"))).lines, 1);
  assert.equal((await made('"Acme Block"', "Verdana", face("Acme Block", "/none.ttf"))).lines, 0);
  // The page draws its heading in the bold alone, so the browser has that one.
  assert.equal((await made('"Acme Block"', "Verdana", face("Acme Block", "/none.ttf", "font-weight:400") + face("Acme Block", "/block.ttf", "font-weight:700"))).lines, 1);
  // Of two weights the page has, the card's own, whichever comes first in the
  // sheet: the bold one here has no form for most letters.
  assert.equal((await made('"Acme Block"', '"Acme Block"', face("Acme Block", "/few.ttf", "font-weight:700") + face("Acme Block", "/block.ttf", "font-weight:400"))).lines, 2);
  assert.equal((await made('"Few Letters"', "Verdana", face("Few Letters", "/few.ttf"))).lines, 0, "no form for some of its letters");
  assert.equal((await made('"Acme Block"', '"Acme Text"', face("Acme Block", "/large1.ttf") + face("Acme Text", "/large2.ttf"))).lines, 1, "one alone is within 2 MB");
});

test("while the browser is asked for the page's fonts, what a script of the page asks for goes on, so the page's text with --facts holds no word of a failure, and no style sheet is asked for again", { skip: noBrowser }, async (t) => {
  const asked = [];
  const served = await serve((req, res) => {
    if (req.url !== "/data") asked.push(req.url);
    const [type, body] = {
      "/": ["text/html; charset=utf-8", `<!doctype html><html><head><title>Acme</title><link rel="stylesheet" href="/site.css?v=1"><link rel="manifest" href="/site.webmanifest"></head><body style="margin:0"><header style="height:80px"><a href="/">${svg("rgb(200,30,40)", 120, 30)}</a></header><h1>Acme</h1><p id="says">All is well here.</p><p>Read by many.</p>
        <script>setInterval(() => fetch("/data", { cache: "no-store" }).catch(() => (document.getElementById("says").textContent = "Something went wrong.")), 8)</script></body></html>`],
      "/site.css?v=1": ["text/css", '@import url("/more.css"); @font-face{font-family:"Acme Block";src:url(/block.ttf)} h1{font-family:"Acme Block"}'],
      "/more.css": ["text/css", "p{margin:0}"],
      "/site.webmanifest": ["application/json", '{"name":"Acme"}'],
      "/block.ttf": ["font/ttf", blockFont()],
      "/data": ["text/plain", "1"],
    }[req.url] || [];
    res.writeHead(body ? 200 : 404, { "content-type": type || "text/plain", "cache-control": "no-store" }).end(body || "");
  });
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    served.server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const dir = path.join(parent, "kit");
  await makeKit(served.origin, { dir, stores: false, facts: true });
  assert.match(fs.readFileSync(path.join(dir, "pages", "home.md"), "utf8"), /\nAll is well here\.\n/);
  for (const one of ["/site.css?v=1", "/more.css", "/block.ttf"]) assert.equal(asked.filter((url) => url === one).length, 1, `${one} in ${asked.join(" ")}`);
});

test("a network's host of a country is the site's link to it, told as the site gives it, and its share links, home page and other hosts are none still", () => {
  for (const [raw, type, url] of [
    ["https://nl.linkedin.com/company/acme/", "linkedin", "https://nl.linkedin.com/company/acme"],
    ["https://www.linkedin.com/company/acme", "linkedin", "https://linkedin.com/company/acme"],
    ["https://de.pinterest.com/acme", "pinterest", "https://de.pinterest.com/acme"],
    ["https://nl-nl.facebook.com/acme", "facebook", "https://nl-nl.facebook.com/acme"],
  ]) assert.deepEqual(brandLink(raw, "https://acme.test/"), { type, url }, raw);
  for (const raw of ["https://nl.linkedin.com/", "https://nl.linkedin.com/shareArticle?url=a", "https://business.linkedin.com/acme", "https://ab.medium.com/acme", "https://ab.t.me/acme", "https://nl.linkedin.com.acme.test/company/acme", "https://a.nl.linkedin.com/company/acme"]) assert.equal(brandLink(raw, "https://acme.test/"), null, raw);
});
