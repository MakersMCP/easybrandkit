"use strict";

// A site behind a sign-in (HTTP Basic), read from an address with the user
// name and the password in it, in a real headless browser (skipped when none
// is installed). The browser opens the address without the two and gives them
// to the site as it asks for them (see chrome.js signInsOf and signin.js), so
// the page is what a person who typed them into the browser's own window sees.

const assert = require("node:assert/strict");
const dns = require("node:dns");
const fs = require("node:fs");
const https = require("node:https");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { once } = require("node:events");
const { spawnSync } = require("node:child_process");
const { makeKit } = require("../skills/easybrandkit/scripts/lib/kit");
const chromeLib = require("../skills/easybrandkit/scripts/lib/chrome");
const { guardFor } = require("../skills/easybrandkit/scripts/lib/address");
const { setTimeLimit } = require("../skills/easybrandkit/scripts/lib/time");
const { noBrowserHere } = require("./temp-skip");
const { withoutBusyNotes } = require("./busy-notes");
const { serve, svg, ownTemp, dialHere, openssl, useRelay, openingTab, pageComes, turn, until } = require("./kit-helpers");

const noBrowser = noBrowserHere();
const noRelay = noBrowser || (process.platform === "win32" && "a shell script stands in for the browser");

// A user name and a password as they are meant, and as an address holds
// them: a percent sign, an @, a colon, a quote and a letter beyond ASCII.
const USER = "ann";
const PASSWORD = "Zq7%25@har:x'é";
const IN_ADDRESS = "ann:Zq7%2525%40har%3Ax'é";
const basic = (user, password) => `Basic ${Buffer.from(`${user}:${password}`, "utf8").toString("base64")}`;
const SIGNED = basic(USER, PASSWORD);

const html = (res, body, headers = {}) => res.writeHead(200, { "content-type": "text/html; charset=utf-8", ...headers }).end(body);
const ask = (res, headers = {}) => res.writeHead(401, { "www-authenticate": 'Basic realm="Acme"', "content-type": "text/html", ...headers }).end("<h1>No</h1>");
const mark = `<header style="height:80px"><a href="/">${svg("rgb(200,30,40)", 120, 30)}</a></header>`;

// A folder for the kits of a test, gone once it is over.
function outFolder(t) {
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  return parent;
}

// Two sites on the public internet, as the run sees them, acme.test and
// evil.test, on servers of the test's own.
async function twoSites(t, acme, evil) {
  const own = await serve(acme);
  const other = await serve(evil);
  t.after(() => {
    own.server.close();
    other.server.close();
  });
  await dialHere(t, (host) => (host === "acme.test" ? own : other).server.address().port);
  t.mock.method(dns.promises, "lookup", async () => [{ address: "93.184.216.34", family: 4 }]);
}

// What every text that holds the password has in it: its first letters, as it
// is meant and percent coded once and more, in one byte a letter or in two,
// or the two as a request to the site has them.
const FORMS = [Buffer.from("Zq7%25"), Buffer.from("Zq7%25", "utf16le"), Buffer.from(SIGNED.slice("Basic ".length))];

// The files under folder that hold one of FORMS. A file can go while it is
// looked for.
function holding(folder) {
  const found = [];
  let names = [];
  try {
    names = fs.readdirSync(folder, { withFileTypes: true });
  } catch {
    // Gone.
  }
  for (const entry of names) {
    const at = path.join(folder, entry.name);
    if (entry.isDirectory()) found.push(...holding(at));
    if (!entry.isFile()) continue;
    try {
      const bytes = fs.readFileSync(at);
      if (FORMS.some((form) => bytes.includes(form))) found.push(at);
    } catch {
      // Gone, or not to be read.
    }
  }
  return found;
}

test("a page behind a sign-in whose words come by a relative fetch, of its own and of a worker's, is read with those words, on the home page and on one past it, its scripts see no user name and no password, and the two go to the site alone", { skip: noBrowser }, async (t) => {
  const asked = [];
  const elsewhere = [];
  const saw = [];
  // Its words, as the page's script asks for them and as a worker does, and
  // what its scripts see of its address.
  const script = (words) => `<img src="http://evil.test/picture.png">
    <script>
      const tell = (id, text) => (document.getElementById(id).textContent = text);
      fetch("${words}").then((answer) => answer.text()).then((text) => tell("words", text), (err) => tell("words", "Not loaded"));
      const worker = new Worker("/worker.js");
      worker.onmessage = ({ data }) => tell("try", data);
      new Image().src = "/saw?at=" + encodeURIComponent([document.URL, document.baseURI, location.href].join(" "));
    </script>`;
  const pages = {
    "/": `<!doctype html><title>Acme</title><body style="margin:0">${mark}<main style="height:900px"><h1 id="words">...</h1><button id="try" style="background:rgb(20,90,200);color:#fff;padding:12px 20px">...</button><a href="/pricing">Pricing</a></main>${script("/api/words")}`,
    "/pricing": `<!doctype html><title>Pricing</title>${mark}<main><h1 id="words">...</h1><p id="try">...</p></main>${script("api/price")}`,
    "/api/words": "Notes that light the way",
    "/api/price": "Every plan has a free month",
  };
  await twoSites(
    t,
    (req, res) => {
      asked.push([req.url, req.headers.authorization || ""]);
      if (req.url === "/robots.txt") return res.writeHead(404).end();
      if (req.headers.authorization !== SIGNED) return ask(res);
      if (req.url.startsWith("/saw?")) saw.push(new URLSearchParams(req.url.split("?")[1]).get("at"));
      if (req.url === "/worker.js") return res.writeHead(200, { "content-type": "text/javascript" }).end('fetch("/api/try").then((answer) => answer.text()).then(postMessage, () => postMessage("Not loaded"));');
      if (req.url === "/api/try") return res.writeHead(200, { "content-type": "text/plain" }).end("Try it for free");
      if (pages[req.url]) return html(res, pages[req.url]);
      res.writeHead(404).end();
    },
    (req, res) => {
      elsewhere.push([req.url, req.headers.authorization || ""]);
      ask(res);
    },
  );
  const dir = path.join(outFolder(t), "kit");
  const temp = ownTemp(t);
  const tmpdir = process.env.TMPDIR;
  if (temp) process.env.TMPDIR = temp;
  // The run's temp folder, looked through for as long as the run goes.
  const kept = new Set();
  const look = () => temp && holding(temp).forEach((file) => kept.add(path.relative(temp, file)));
  const looking = setInterval(look, 500);
  let made;
  try {
    made = await makeKit(`http://${IN_ADDRESS}@acme.test/`, { dir, facts: true, stores: false });
  } finally {
    clearInterval(looking);
    if (tmpdir === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = tmpdir;
  }
  const { kit, facts } = made;
  assert.deepEqual(kit.text.headings.map((heading) => heading.text), ["Notes that light the way"]);
  assert.ok(kit.text.ctas.includes("Try it for free"), kit.text.ctas.join(", "));
  assert.equal(kit.url, "http://acme.test/");
  assert.deepEqual(facts.pages.map((page) => page.url), ["http://acme.test/", "http://acme.test/pricing"]);
  const pricing = fs.readFileSync(path.join(dir, "pages", "pricing.md"), "utf8");
  assert.match(pricing, /Every plan has a free month/);
  assert.match(pricing, /Try it for free/);
  assert.deepEqual([...new Set(saw)], ["http://acme.test/ http://acme.test/ http://acme.test/", "http://acme.test/pricing http://acme.test/pricing http://acme.test/pricing"]);
  // The browser asked for the page without them, was asked, and signed what
  // it asked for from then on, the second page among it.
  assert.deepEqual(asked.filter(([url, given]) => url !== "/robots.txt" && given !== SIGNED), [["/", ""]]);
  assert.ok(elsewhere.some(([url]) => url === "/picture.png"), JSON.stringify(elsewhere));
  assert.deepEqual(elsewhere.filter(([, given]) => given), [], "another site that asks for a sign-in gets none");
  assert.deepEqual([...kept], [], "no file of the run holds the password while it goes");
  assert.deepEqual(holding(dir), []);
});

test("a site behind a sign-in that leads to another one that asks for its own ends the run as before, and the other gets neither the user name nor the password", { skip: noBrowser }, async (t) => {
  const elsewhere = [];
  await twoSites(
    t,
    (req, res) => (req.headers.authorization === SIGNED ? res.writeHead(302, { location: "http://evil.test/" }).end() : ask(res)),
    (req, res) => {
      elsewhere.push(req.headers.authorization || "");
      ask(res);
    },
  );
  await assert.rejects(makeKit(`http://${IN_ADDRESS}@acme.test/`, { dir: path.join(outFolder(t), "kit"), stores: false }), { message: "http://acme.test/ led to http://evil.test/, which answered 401, so no kit was made." });
  assert.ok(elsewhere.length > 0);
  assert.deepEqual(elsewhere.filter(Boolean), []);
});

// A frame at an address that asks for a sign-in keeps the load of its page
// from ending on Chrome 155, also where no address had one, and is waited
// for as any page's load, a second here: what the time limit leaves.
test("a frame of another site that asks for a sign-in gets neither the user name nor the password of the page's, and one of the page's own site is signed", { skip: noBrowser }, async (t) => {
  const asked = [];
  const elsewhere = [];
  await twoSites(
    t,
    (req, res) => {
      asked.push([req.url, req.headers.authorization || ""]);
      if (req.headers.authorization !== SIGNED) return ask(res);
      html(res, req.url === "/" ? '<h1>Acme</h1><iframe src="/own"></iframe><iframe src="http://evil.test/frame"></iframe>' : "<p>Acme</p>");
    },
    (req, res) => {
      elsewhere.push([req.url, req.headers.authorization || ""]);
      ask(res);
    },
  );
  setTimeLimit(120_000);
  const chrome = await chromeLib.launch({ width: 800, height: 600 }, { guard: guardFor("http://acme.test/") });
  try {
    const cdp = await chromeLib.openPage(chrome, { width: 800, height: 600 });
    setTimeLimit(61_000);
    await chromeLib.navigate(cdp, `http://${IN_ADDRESS}@acme.test/`);
    await until(() => elsewhere.length > 0);
    // A page more, by whose end the question of the frame has its answer.
    await chromeLib.navigate(cdp, "http://acme.test/after");
  } finally {
    await chrome.close();
    setTimeLimit(120_000);
  }
  assert.ok(asked.some(([url]) => url === "/own"));
  assert.deepEqual(asked.filter(([, given]) => given !== SIGNED), [["/", ""]]);
  assert.ok(elsewhere.some(([url]) => url === "/frame"));
  assert.deepEqual(elsewhere.filter(([, given]) => given), []);
});

test("a wrong password ends the run in the words of a page that answered 401, and the site is asked for its page twice, once without it and once with it", { skip: noBrowser }, async (t) => {
  const asked = [];
  const site = await serve((req, res) => {
    if (req.url === "/") asked.push(req.headers.authorization || "");
    ask(res);
  });
  t.after(() => site.server.close());
  const parent = outFolder(t);
  const said = (address) => makeKit(address, { dir: path.join(parent, "kit"), stores: false }).then(() => assert.fail("a kit was made"), (err) => err.message);
  assert.equal(await said(site.origin.replace("//", "//ann:wrong@")), `${site.origin}/ answered 401, so no kit was made.`);
  assert.deepEqual(asked, ["", basic("ann", "wrong")]);
  // The same words as for a run with none.
  assert.equal(await said(site.origin), `${site.origin}/ answered 401, so no kit was made.`);
  assert.equal(asked.length, 3);
});

// The site's port 80 ends each connection with no answer. On its port 443,
// once the browser was asked for the two, each connection is ended before
// anything was sent on it until the kit has the browser open the address once
// more, which the browser tells as closed under it.
test("a site behind a sign-in read over https in the place of an http address, and one whose signed request lost its connection and is made once more, get the user name and the password there too", { skip: noRelay || (!openssl && "no openssl for a certificate") }, async (t) => {
  const parent = outFolder(t);
  const made = spawnSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", "key.pem", "-out", "cert.pem", "-days", "2", "-subj", "/CN=acme.test", "-addext", "subjectAltName=DNS:acme.test"], { cwd: parent, encoding: "utf8" });
  assert.equal(made.status, 0, made.stderr);
  const asked = [];
  const log = path.join(parent, "asked.log");
  const opened = () => fs.readFileSync(log, "utf8").trim().split("\n").filter((url) => url.includes("acme.test"));
  const server = https.createServer({ key: fs.readFileSync(path.join(parent, "key.pem")), cert: fs.readFileSync(path.join(parent, "cert.pem")) }, (req, res) => {
    if (req.url === "/") asked.push(req.headers.authorization || "");
    if (req.headers.authorization !== SIGNED) return ask(res, { connection: "close" });
    html(res, `<!doctype html><title>Acme</title><body style="margin:0">${mark}<h1>Acme</h1>`);
  });
  let ended = 0;
  server.on("connection", (socket) => {
    if (!asked.length || opened().length > 2) return;
    ended++;
    socket.destroy();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  await dialHere(t, (host, port) => (Number(port) === 443 ? server.address().port : "close"));
  useRelay(t, parent, {}, ["--ignore-certificate-errors"]);
  process.env.STAND_IN_ASKED = log;
  t.mock.method(dns.promises, "lookup", async () => [{ address: "93.184.216.34", family: 4 }]);
  const { kit } = await makeKit(`http://${IN_ADDRESS}@acme.test/`, { dir: path.join(parent, "kit"), stores: false });
  assert.equal(kit.url, "https://acme.test/");
  assert.deepEqual(withoutBusyNotes(kit.notes), ["http://acme.test/ could not be opened (net::ERR_EMPTY_RESPONSE), so https://acme.test/ was read in its place."]);
  assert.ok(ended > 0, "the signed request lost its connection");
  assert.deepEqual([asked[0], asked[asked.length - 1]], ["", SIGNED]);
  // What the browser was told to open: the http address, and the https one
  // twice, none with the two in it.
  assert.deepEqual(opened(), ["http://acme.test/", "https://acme.test/", "https://acme.test/"]);
});

test("a browser is told to ask for a sign-in once, right before the first address with one opens, and one that gets none is told what it was told before", { skip: noRelay }, async (t) => {
  const site = await serve((req, res) => (req.headers.authorization === SIGNED || req.url === "/open" ? html(res, `<!doctype html><title>Acme</title>${mark}<h1>Acme</h1>`) : ask(res)));
  t.after(() => site.server.close());
  const parent = outFolder(t);
  useRelay(t, parent);
  const calls = async (addresses) => {
    const log = path.join(parent, "calls.log");
    fs.rmSync(log, { force: true });
    process.env.STAND_IN_LOG = log;
    const chrome = await chromeLib.launch({ width: 800, height: 600 }, { guard: guardFor(`${site.origin}/`) });
    try {
      const cdp = await chromeLib.openPage(chrome, { width: 800, height: 600 });
      for (const address of addresses) {
        assert.equal(await chromeLib.navigate(cdp, address), address.replace(/\/\/.*@/, "//"));
        assert.equal(cdp.answer.status, 200);
      }
    } finally {
      await chrome.close();
    }
    return fs.readFileSync(log, "utf8").trim().split("\n");
  };
  const own = (list) => list.filter((call) => /^(Fetch\.enable|Fetch\.continueWithAuth|Page\.navigate session)$/.test(call)).slice(4);
  const signed = site.origin.replace("//", `//${IN_ADDRESS}@`);
  assert.deepEqual(own(await calls([`${site.origin}/open`, `${site.origin}/open`])), ["Fetch.enable", "Page.navigate session", "Page.navigate session"]);
  assert.deepEqual(own(await calls([`${site.origin}/open`, `${signed}/`, `${signed}/open`, `${site.origin}/`])), ["Fetch.enable", "Page.navigate session", "Fetch.enable", "Page.navigate session", "Fetch.continueWithAuth", "Page.navigate session", "Page.navigate session"]);
});

// The browser asks the kit about all that is asked of the site (see
// signin.js). Told of its documents alone it waited for the files of an open
// page that ask for a sign-in without end, as nobody answered it.
test("a page open to all whose style sheet, picture and words are behind the sign-in is read with them", { skip: noBrowser }, async (t) => {
  const asked = [];
  const behind = {
    "/s.css": ["text/css", "body { margin: 0; } button { background: rgb(20,90,200); color: #fff; padding: 12px 20px; }"],
    "/i.svg": ["image/svg+xml", svg("rgb(200,30,40)", 320, 200)],
    "/words.js": ["text/javascript", 'fetch("/api/words").then((answer) => answer.text()).then((words) => { document.querySelector("h1").textContent = words; });'],
    "/api/words": ["text/plain", "Notes that light the way"],
  };
  await twoSites(
    t,
    (req, res) => {
      asked.push([req.url, req.headers.authorization || ""]);
      if (req.url === "/") return html(res, `<!doctype html><title>Acme</title><link rel="stylesheet" href="/s.css">${mark}<main style="height:900px"><h1></h1><img src="/i.svg" width="320" height="200" alt=""><button>Try it for free</button></main><script src="/words.js"></script>`);
      if (!behind[req.url]) return res.writeHead(404).end();
      if (req.headers.authorization !== SIGNED) return ask(res);
      res.writeHead(200, { "content-type": behind[req.url][0] }).end(behind[req.url][1]);
    },
    (req, res) => ask(res),
  );
  const { kit } = await makeKit(`http://${IN_ADDRESS}@acme.test/`, { dir: path.join(outFolder(t), "kit"), stores: false });
  assert.deepEqual(kit.text.headings.map((heading) => heading.text), ["Notes that light the way"]);
  assert.deepEqual(withoutBusyNotes(kit.notes), []);
  for (const at of Object.keys(behind)) assert.ok(asked.some(([url, authorization]) => url === at && authorization === SIGNED), at);
});

test("the browser is told to ask with the documents it holds already and for all of the site, an address with no sign-in tells it nothing, and an answer it does not take is passed over", async () => {
  const { holdDocuments, signInsOf } = chromeLib;
  const sent = [];
  const listeners = new Map();
  const pipe = {
    on: (method, listener) => listeners.set(method, listener),
    send: (method, params) => {
      sent.push([method, params]);
      return method === "Fetch.continueWithAuth" ? Promise.reject(new Error("Invalid InterceptionId.")) : Promise.resolve({});
    },
  };
  await holdDocuments(pipe, new Map(), async () => "refused", 1_000);
  const openAs = signInsOf(pipe);
  assert.equal(await openAs("https://acme.example/"), "https://acme.example/");
  assert.deepEqual(sent, [["Fetch.enable", { patterns: ["Request", "Response"].map((requestStage) => ({ urlPattern: "*", resourceType: "Document", requestStage })) }]]);
  assert.equal(await openAs("https://ann:pw@acme.example/a"), "https://acme.example/a");
  assert.equal(await openAs("https://ann:pw@acme.example/b"), "https://acme.example/b");
  const all = { urlPattern: "https://acme.example/*", requestStage: "Request" };
  assert.deepEqual(sent.slice(1), [["Fetch.enable", { patterns: [...sent[0][1].patterns, all], handleAuthRequests: true }]]);
  // What is no document is let on at once, unjudged: the rule here refuses all
  // that it is asked about.
  listeners.get("Fetch.requestPaused")({ requestId: "0", resourceType: "Stylesheet", request: { url: "https://acme.example/s.css" } });
  assert.deepEqual(sent.splice(2), [["Fetch.continueRequest", { requestId: "0" }]]);
  const question = { requestId: "1", authChallenge: { source: "Server", origin: "https://acme.example", scheme: "basic", realm: "Acme" } };
  listeners.get("Fetch.authRequired")(question);
  listeners.get("Fetch.authRequired")(question);
  await turn();
  assert.deepEqual(sent.splice(2), [
    ["Fetch.continueWithAuth", { requestId: "1", authChallengeResponse: { response: "ProvideCredentials", username: "ann", password: "pw" } }],
    ["Fetch.continueWithAuth", { requestId: "1", authChallengeResponse: { response: "Default" } }],
  ]);
  // A second site with the two in its address: it is told once more, of both.
  assert.equal(await openAs("https://bob:pw@other.example/"), "https://other.example/");
  assert.deepEqual(sent.slice(2), [["Fetch.enable", { patterns: [...sent[1][1].patterns, { ...all, urlPattern: "https://other.example/*" }], handleAuthRequests: true }]]);
});

test("a browser that does not take the word to ask for a sign-in, or gives no answer to it, is told as the browser's doing and the site is not opened", async () => {
  const { navigate, signInsOf } = chromeLib;
  const cases = [
    [() => new Error("Not allowed"), "The browser refused the kit's request to ask for the user name and the password of the address"],
    [() => Object.assign(new Error("Fetch.enable timed out"), { timedOut: true }), /^The browser did not answer the kit's request to ask for the user name and the password of the address (in \d+ s|before the run's time ran out)$/],
  ];
  for (const [fails, message] of cases) {
    const cdp = { openAs: signInsOf({ on: () => {}, send: () => Promise.reject(fails()) }), send: (method) => assert.fail(method) };
    await assert.rejects(navigate(cdp, "https://ann:pw@acme.example/"), (err) => {
      assert.ok(err.browserSaid);
      if (typeof message === "string") assert.equal(err.message, message);
      else assert.match(err.message, message);
      return true;
    });
  }
});

// The tab as the browser tells it of an address with a sign-in, by the
// address without it: the page's address, its history and its error page.
test("a page behind a sign-in whose first answer is an error of a closed connection is asked for once more, in the place of Chrome's error page for it", async () => {
  const bare = "https://acme.example/";
  const tab = await openingTab(bare);
  tab.openAs = chromeLib.signInsOf({ on: () => {}, send: async () => ({}) });
  tab.sent.length = 0;
  const opened = chromeLib.navigate(tab, "https://ann:pw@acme.example/");
  await turn();
  tab.histories.push({ currentIndex: 1, entries: [{ url: "about:blank", id: 1 }, { url: bare, id: 2 }] });
  await tab.reply("net::ERR_CONNECTION_CLOSED");
  await tab.errorPage();
  await turn();
  await turn();
  await tab.reply();
  pageComes(tab, bare, "try2");
  tab.tell("Page.loadEventFired");
  assert.equal(await opened, bare);
  assert.deepEqual(tab.unexpected, []);
  // Not taken back to about:blank first, as for a page a redirect led on.
  assert.deepEqual(tab.sent, ["Page.navigate", "Page.getNavigationHistory", "Page.navigate", "Page.getNavigationHistory"]);
});
