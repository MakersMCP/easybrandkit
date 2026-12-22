"use strict";
// What a run writes into its part folder, the hidden folder a kit is made
// in: each file under a name that is free there and nowhere else, so
// nothing put there under one of a kit's names, a link among them, leads
// what the run writes to another file, and brand.json and facts.json hold
// no character that acts on a terminal. A real headless browser makes the
// kit, against a site served from this process (skipped when none is
// installed).
const test = require("node:test");
const assert = require("node:assert/strict");
const dns = require("node:dns");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const stores = require("../skills/easybrandkit/scripts/lib/stores");
const { storeAnswers } = require("./store-answers");
const { noBrowserHere, partedTemp } = require("./temp-skip");

const CLI = path.resolve(__dirname, "../skills/easybrandkit/scripts/easybrandkit.js");
const VERSION = path.resolve(__dirname, "../skills/easybrandkit/scripts/lib/version.js");
const noBrowser = noBrowserHere();
// Control characters but the tab and the line's end, and the characters that
// turn a line around or start one.
const RAW = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/;
const posixOnly = process.platform === "win32" && "links are made on POSIX systems here";

const PAGE = `<!doctype html><html><head><title>Acme</title></head><body>
<header style="height:60px"><a href="/" aria-label="Acme home"><svg xmlns="http://www.w3.org/2000/svg" width="120" height="30"><rect width="120" height="30" fill="rgb(255,0,0)"/></svg></a></header>
<main><h1>Acme</h1><p>Over 50,000 teams use Acme.</p></main></body></html>`;

function tempParent(t) {
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "ebk-folder-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  return parent;
}

async function serve(t) {
  const server = http.createServer((req, res) => (req.url === "/" ? res.writeHead(200, { "content-type": "text/html" }).end(PAGE) : res.writeHead(404).end())).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  return `http://127.0.0.1:${server.address().port}/`;
}

// The CLI with `code` run in it first.
function run(parent, code, args) {
  const preload = path.join(parent, "preload.js");
  fs.writeFileSync(preload, code);
  const env = { ...process.env };
  delete env.MAKERSMCP_REFUSE_ADDRESSES;
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["-r", preload, CLI, ...args], { cwd: parent, env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

// Another program that puts a link under a name in the part folder right
// before the run writes there: `names`, or each name but a logo's. With
// `on`, a run the link stopped goes on, the link taken away, so that one run
// tells of every name; `asked` gets each name it was tried on.
const planting = (elsewhere, { names = null, on = false, asked = "" } = {}) => `"use strict";
const fs = require("fs");
const path = require("path");
const tried = new Set();
for (const call of ["writeFileSync", "mkdirSync"]) {
  const real = fs[call];
  fs[call] = function (at, ...rest) {
    const name = (/[\\\\/]\\.easybrandkit-part-\\d+-[0-9a-f]{8}[\\\\/]\\.work-[0-9a-f]{16}[\\\\/]([^.].*)$/.exec(String(at)) || [])[1];
    const names = ${JSON.stringify(names)};
    if (!name || (names && !names.includes(name)) || tried.has(name)) return real.call(this, at, ...rest);
    tried.add(name);
    if (${JSON.stringify(asked)}) fs.appendFileSync(${JSON.stringify(asked)}, name + "\\n");
    fs.symlinkSync(path.join(${JSON.stringify(elsewhere)}, call === "mkdirSync" ? "folder" : "file"), at);
    if (!${on}) return real.call(this, at, ...rest);
    try {
      return real.call(this, at, ...rest);
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
      fs.unlinkSync(at);
      return real.call(this, at, ...rest);
    }
  };
}
`;

test("a link another program puts under a kit file's name in the part folder leads no write elsewhere, whichever file it is: the run stops there, says so in plain words and leaves nothing", { skip: noBrowser || partedTemp || posixOnly, timeout: 300_000 }, async (t) => {
  const site = await serve(t);
  const parent = tempParent(t);
  const elsewhere = path.join(parent, "elsewhere");
  fs.mkdirSync(path.join(elsewhere, "folder"), { recursive: true });
  fs.writeFileSync(path.join(elsewhere, "file"), "mine");
  const untouched = () => {
    assert.deepEqual(fs.readdirSync(elsewhere).sort(), ["file", "folder"]);
    assert.equal(fs.readFileSync(path.join(elsewhere, "file"), "utf8"), "mine");
    assert.deepEqual(fs.readdirSync(path.join(elsewhere, "folder")), []);
  };
  const args = (dir) => [site, "--no-stores", "--facts", "--out", dir];
  const asked = path.join(parent, "asked");
  const all = await run(parent, planting(elsewhere, { on: true, asked }), args("all"));
  assert.equal(all.code, 0, all.stderr);
  untouched();
  assert.deepEqual(fs.readFileSync(asked, "utf8").trim().split("\n").sort(), ["BRAND.md", "FACTS.md", "_brand.yml", "brand.json", "card.png", "facts.json", "logo-01.png", "logo-01.svg", "pages", "pages/home.md", "screen-01.png"]);
  const one = await run(parent, planting(elsewhere, { names: ["BRAND.md"] }), args("one"));
  assert.equal(one.code, 1, one.stderr);
  assert.equal(one.stderr.trim().split("\n").pop(), "easybrandkit: Another program put BRAND.md in the hidden folder the new kit was made in, so no kit was saved. Try again.");
  untouched();
  assert.deepEqual(fs.readdirSync(parent).sort(), ["all", "asked", "elsewhere", "preload.js"]);
});

test("a store's picture is written under a name that is free alone, so a link there leads it nowhere", { skip: posixOnly }, async (t) => {
  const parent = tempParent(t);
  const dir = path.join(parent, "part");
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(parent, "mine"), "mine");
  fs.symlinkSync("../mine", path.join(dir, "appstore-icon.png"));
  const png = Buffer.alloc(33);
  png.writeUInt32BE(0x89504e47, 0);
  png.writeUInt32BE(1024, 16);
  png.writeUInt32BE(1024, 20);
  storeAnswers(t, (url) => (url.hostname === "itunes.apple.com" ? { body: JSON.stringify({ results: [{ trackName: "Acme", artworkUrl512: "https://is1-ssl.mzstatic.com/image/thumb/a/AppIcon.png/512x512bb.jpg" }] }) } : { body: png }));
  t.mock.method(dns.promises, "lookup", async () => [{ address: "17.253.144.10", family: 4 }]);
  await assert.rejects(stores.readSource(stores.classify("https://apps.apple.com/us/app/acme/id1234567890"), dir), (err) => err.code === "EEXIST");
  assert.equal(fs.readFileSync(path.join(parent, "mine"), "utf8"), "mine");
});

test("brand.json, in its file and printed by --json, and facts.json hold a control character or one that turns the line around as its \\u code, over as many lines as before, and read back as they were", { skip: noBrowser || partedTemp, timeout: 300_000 }, async (t) => {
  const site = await serve(t);
  const parent = tempParent(t);
  // The kit takes them out of what it reads, so they come in here by the one
  // text of the kit's own that is in both: its version.
  const version = "9\u009b31m\u202eb\u2066c\u007f\u0085";
  const r = await run(parent, `require.cache[${JSON.stringify(VERSION)}] = Object.assign(new module.constructor(${JSON.stringify(VERSION)}), { exports: ${JSON.stringify(version)}, loaded: true });\n`, [site, "--no-stores", "--facts", "--json", "--out", "kit"]);
  assert.equal(r.code, 0, r.stderr);
  const texts = { "--json": r.stdout, "brand.json": fs.readFileSync(path.join(parent, "kit", "brand.json"), "utf8"), "facts.json": fs.readFileSync(path.join(parent, "kit", "facts.json"), "utf8") };
  for (const [name, text] of Object.entries(texts)) {
    assert.equal(RAW.exec(text), null, name);
    const read = JSON.parse(text);
    assert.equal(read.generator, `easybrandkit ${version}`, name);
    assert.equal(text.split("\n").length, JSON.stringify(read, null, 2).split("\n").length + 1, name);
  }
});
