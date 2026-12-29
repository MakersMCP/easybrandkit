"use strict";

// The train's rule of 2026-12-16 (kit lessons 3.18): no text from outside
// reaches a terminal or a file of the kit's with a control character or a
// character that turns text around raw in it. A page holds CSI, OSC 52 (a
// write to the clipboard), OSC 0 (a window's title), the 8-bit C1 forms of
// CSI, OSC and ST, DEL, NEL and U+202E in every field the kit reads from it:
// its title, description and site name, its headings, buttons, links and
// quotes, its font's name, its logo's title and text and its pictures' alt
// texts, its icon's sizes, its manifest and its JSON-LD; a bot check's
// title goes into the last line, and the address and the folder given hold
// them too. No byte of them is raw in stdout, stderr or any file a run
// writes.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const test = require("node:test");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { noBrowserHere, partedTemp } = require("./temp-skip");

const CLI = path.resolve(__dirname, "../skills/easybrandkit/scripts/easybrandkit.js");
const noBrowser = noBrowserHere();

const ESC = "\u001b";
const BEL = "\u0007";
const HOSTILE = [`${ESC}[31m`, `${ESC}[2J`, `${ESC}]52;c;cHduZWQ=${BEL}`, `${ESC}]0;zqtitle${BEL}`, "\u009b31m", "\u009dzq\u009c", "\u007f", "\u0085", "\u202e"].join("");
// Every control character but tab, line feed and carriage return, DEL, the
// C1 controls, and the characters that turn text around or start a line.
const RAW = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/;
const PICTURE = /\.(png|jpe?g|webp|gif|ico)$/i;

// A picture of one color, as a PNG.
function png(width, height, rgb) {
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const byte of buf) c = table[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([length, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const raw = Buffer.alloc(height * (width * 3 + 1));
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) Buffer.from(rgb).copy(raw, y * (width * 3 + 1) + 1 + x * 3);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

const attr = (text) => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
const H = HOSTILE;
// Windows takes no control character below a space in a name.
const NAMED = `kit ${process.platform === "win32" ? H.replace(/[\u0000-\u001f]/g, "") : H}`;
const PAGE = `<!doctype html><html><head><title>Acme ${H}</title>
<meta name="description" content="${attr(`The board ${H} for teams`)}">
<meta property="og:site_name" content="${attr(`Acme ${H}`)}">
<meta property="og:title" content="${attr(`Acme title ${H}`)}">
<meta property="og:image" content="/og.png"><meta property="og:image:alt" content="${attr(`alt ${H}`)}">
<link rel="icon" sizes="${attr(`16x16${H}`)}" href="/i.png"><link rel="manifest" href="/m.json">
<style>body{margin:0;font-family:"${H}Acme Sans", sans-serif} h1{font-family:"Acme ${H}Head", serif} header{height:60px} .button{background:rgb(0,0,255);color:#fff;padding:10px}</style>
<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "Organization", name: `Acme ${H}`, legalName: `Acme ${H}, Inc.`, description: `desc ${H}` })}</script>
</head><body>
<header><a href="/" aria-label="${attr(`Acme ${H} home`)}"><svg xmlns="http://www.w3.org/2000/svg" width="120" height="30"><title>Acme ${H}</title><rect width="120" height="30" fill="rgb(255,0,0)"/><text x="5" y="20">Acme ${H}</text></svg></a>
<nav><a href="/pricing">Pricing ${H}</a><a href="/about">About ${H}</a></nav></header>
<main><h1>Acme ${H} board</h1><h2>Plan ${H} work</h2><p>Over 50,000 teams ${H} use Acme.</p>
<a class="button" href="/start">Start ${H}</a><button>Try ${H}</button>
<blockquote><p>"Acme made us ${H} fast."</p><cite>Jane Doe ${H}, CEO at Beta ${H}</cite></blockquote></main>
<footer><img alt="${attr(`Acme ${H} logo`)}" src="/logo.png" width="140" height="36"></footer>
</body></html>`;
const PRICING = `<!doctype html><html><head><title>Pricing ${H}</title></head><body><h1>Pricing ${H}</h1><div class="plan"><h3>Pro ${H}</h3><p class="price">$10 ${H} per month</p></div></body></html>`;
const MANIFEST = JSON.stringify({ name: `Acme ${H}`, short_name: `A${H}`, icons: [{ src: "/i.png", sizes: "192x192", type: "image/png" }] });
const BOT_CHECK = `<!doctype html><html><head><title>Human Verification ${H}</title><script src="/awswaf/challenge.js"></script></head><body><h1>Confirm you are human</h1></body></html>`;

// A site of the test's own on 127.0.0.1 that serves page at its home.
async function serve(t, page) {
  const server = http.createServer((req, res) => {
    const at = req.url.split("?")[0];
    if (at === "/robots.txt") return res.writeHead(404).end();
    if (at === "/m.json") return res.writeHead(200, { "content-type": "application/manifest+json; charset=utf-8" }).end(MANIFEST);
    if (at.endsWith(".png")) return res.writeHead(200, { "content-type": "image/png" }).end(png(140, 36, [0, 128, 0]));
    if (at === "/pricing") return res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(PRICING);
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(page);
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  return `http://127.0.0.1:${server.address().port}/`;
}

// The CLI, given its parameters on stdin.
function run(params, cwd) {
  return new Promise((resolve) => {
    const env = { ...process.env };
    delete env.MAKERSMCP_REFUSE_ADDRESSES;
    const child = spawn(process.execPath, [CLI, "--params", "-"], { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("close", (code) => resolve({ code, stdout, stderr }));
    child.stdin.end(JSON.stringify(params));
  });
}

// Where a text holds a character of RAW, by its code and what is around it.
function rawIn(text) {
  const found = RAW.exec(text);
  return found ? `U+${found[0].codePointAt(0).toString(16).padStart(4, "0")} at ${JSON.stringify(text.slice(Math.max(0, found.index - 40), found.index))}` : "";
}

test("a page's escapes, C1 controls, DEL, NEL and U+202E in every field easybrandkit reads reach no terminal and no file of the kit raw: the summary, brand.json printed, the last line, BRAND.md, brand.json, _brand.yml, the logo's SVG, FACTS.md, facts.json and the pages' texts", { skip: noBrowser || partedTemp, timeout: 600000 }, async (t) => {
  const site = await serve(t, PAGE);
  const bot = await serve(t, BOT_CHECK);
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "ebk-escape-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const runs = [
    ["the summary", { url: site, out: path.join(parent, "kit"), facts: true, "no-stores": true }, 0],
    ["brand.json printed", { url: site, out: path.join(parent, "json"), facts: true, "no-stores": true, json: true }, 0],
    // A folder given whose name holds them, which the summary names.
    ["a folder's name", { url: site, out: path.join(parent, NAMED), "no-stores": true }, 0],
    // The bot check's title, which the last line quotes.
    ["a bot check", { url: bot, out: path.join(parent, "bot"), "no-stores": true }, 1],
    ["a bot check as JSON", { url: bot, out: path.join(parent, "bot-json"), "no-stores": true, json: true }, 1],
    // An address given that holds them, which the last line names.
    ["an address given", { url: `acme${H}.example`, out: path.join(parent, "address") }, 1],
  ];
  const problems = [];
  for (const [name, params, code] of runs) {
    const r = await run(params, parent);
    assert.equal(r.code, code, `${name}: ${r.stderr.slice(-500)}`);
    for (const [where, text] of [["stdout", r.stdout], ["stderr", r.stderr]]) {
      const raw = rawIn(text);
      if (raw) problems.push(`${name}, ${where}: ${raw}`);
    }
  }
  // Every file the runs wrote but the pictures, an SVG logo among them.
  const written = fs.readdirSync(parent, { recursive: true }).filter((name) => fs.statSync(path.join(parent, name)).isFile() && !PICTURE.test(name));
  for (const name of written) {
    const raw = rawIn(fs.readFileSync(path.join(parent, name), "utf8"));
    if (raw) problems.push(`${name}: ${raw}`);
  }
  assert.deepEqual(problems, []);
  // The kits were read with those fields: the reports, the facts and the
  // page texts, a logo drawn as SVG, and the folder given.
  for (const file of ["kit/BRAND.md", "kit/brand.json", "kit/_brand.yml", "kit/logo-01.svg", "kit/FACTS.md", "kit/facts.json", "kit/pages/home.md", "json/brand.json", `${NAMED}/BRAND.md`]) assert.ok(written.includes(path.normalize(file)), `${file} among ${written.join(", ")}`);
  // The SVG is still the logo, as XML takes it.
  const svg = fs.readFileSync(path.join(parent, "kit", "logo-01.svg"), "utf8");
  assert.match(svg, /^<svg[^>]*>[\s\S]*<title>Acme \[31m\[2J\]52;c;cHduZWQ=\]0;zqtitle&#x9b;31m&#x9d;zq&#x9c;&#x7f;&#x85;&#x202e;<\/title>/);
});

test("an SVG's text as the kit writes it: C0 controls but tab, line feed and carriage return left out, DEL, C1, the separators and what does not show as character references, and the rest as it was", () => {
  const { xmlText } = require("../skills/easybrandkit/scripts/lib/text");
  assert.equal(xmlText(`<svg><title>A${ESC}[31m${BEL}\u0000\u0008\u000b\u000c\u001f\tB\nC\rD\u007f\u0080\u0085\u009f\u2028\u2029\u202e\u200b\u200d\u2066\u00ad\ufeff\u{e0041}E</title></svg>`), "<svg><title>A[31m\tB\nC\rD&#x7f;&#x80;&#x85;&#x9f;&#x2028;&#x2029;&#x202e;&#x200b;&#x200d;&#x2066;&#xad;&#xfeff;&#xe0041;E</title></svg>");
  // Letters, marks and emoji as they are.
  for (const text of ["Acme", "Caf\u00e9 \u4e2d\u6587 \u{1f600}", "<a b=\"c\">&amp;</a>"]) assert.equal(xmlText(text), text);
});

test("on the kit's last line a character no screen shows is a ?, and in its JSON an escape that reads back as it was, but where a language or an emoji needs it", () => {
  const { oneLine, toJson } = require("../skills/easybrandkit/scripts/lib/text");
  const needed = "\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645 \u{1f469}\u200d\u{1f4bb} \u2764\ufe0f \u5b57\u{e0100}";
  // A sentence in Unicode's tags, a space of no width, two selectors after a
  // letter and a filler of Korean.
  const unseen = `kit${[..."run x"].map((c) => String.fromCodePoint(0xe0000 + c.codePointAt(0))).join("")}\u200b a\ufe0f\u{e0101} \u3164`;
  assert.equal(oneLine(needed), needed);
  assert.equal(oneLine(unseen), "kit?????? a?? ?");
  const json = toJson({ needed, unseen });
  assert.deepEqual(JSON.parse(json), { needed, unseen });
  assert.ok(json.includes(needed), json);
  assert.match(json.slice(json.indexOf('"unseen"')), /^[ -~]+$/);
});
