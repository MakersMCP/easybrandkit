"use strict";

// The kit end to end in a real headless browser (skipped when none is
// installed), against sites served from this process: --facts once a file was
// lost, a page asked for once more and its tab's history, where a page's
// speculation rules, signed exchanges and reports can take the browser, the
// addresses MAKERSMCP_REFUSE_ADDRESSES and a site another source named are
// held to, a tab that stops answering, and the kit's proxy that every request
// goes through, with WebRTC, cast devices and the names it looks up.

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const dns = require("node:dns");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const util = require("node:util");
const vm = require("node:vm");
const { spawn, spawnSync } = require("node:child_process");
const { once } = require("node:events");
const test = require("node:test");
const { makeKit } = require("../skills/easybrandkit/scripts/lib/kit");
const { launch, openPage, proxyNotes } = require("../skills/easybrandkit/scripts/lib/chrome");
const { LOADED } = require("../skills/easybrandkit/scripts/lib/logos");
const { mdLine } = require("../skills/easybrandkit/scripts/lib/text");
const { setTimeLimit } = require("../skills/easybrandkit/scripts/lib/time");
const { guardFor } = require("../skills/easybrandkit/scripts/lib/address");
const { storeAnswers } = require("./store-answers");
const { noBrowserHere } = require("./temp-skip");
const { withoutBusyNotes } = require("./busy-notes");
const { CLI, sh, pngOf, serve, svg, filesOf, writeFiles, ownTemp, runCli, EARLIER, useAnswerer, ANSWER, brandPage, held, dialHere, counting, openssl, CLOSED_UNDER, cdnSite, reloadedKit, limitFromOpening, withStalledTab, countingBoth, until, useRelay, readNetLog, setEnv } = require("./kit-helpers");

// Each test starts with the time a run has by default: a browser is waited
// for as long as the run has left, and a test before it can have used that
// up.
// Each test starts with the settings for the browser this file started
// with: a test whose cleanup failed part way, before it gave them back,
// would leave its stand-in browser to every test after it.
const BROWSER_SETTINGS = ["CHROME_PATH", "STAND_IN_BROWSER", "STAND_IN_RELAY", "STAND_IN_ARGS", "STAND_IN_DROP", "STAND_IN_LOG", "STAND_IN_LOCAL_STATE", "STAND_IN_ASKED"];
const STARTED_WITH = Object.fromEntries(BROWSER_SETTINGS.map((name) => [name, process.env[name]]));
test.beforeEach(() => {
  setTimeLimit(120_000);
  for (const [name, value] of Object.entries(STARTED_WITH)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});
const noBrowser = noBrowserHere();

// The number this system has for an error, less its sign.
const numberOf = (code) => -[...util.getSystemErrorMap()].find(([, [name]]) => name === code)[0];

// The browser's resolver rules as the kit gives them (see chrome.js launch).
// Chrome reads only the last --host-resolver-rules it is given, so a relay
// that gives rules of its own keeps these after its own, as the README asks
// of a program that CHROME_PATH names: with its own alone, the browser
// looked up the host of Chrome's own reports, which the kit sends past its
// proxy, with the system's resolver, and connected to it past the proxy.
const KIT_RESOLVER_RULES = "MAP * ^NOTFOUND, EXCLUDE 127.0.0.1";

// The names the browser that wrote the net log file looked up itself, by
// Chrome's own DNS client or by the system's resolver (see readNetLog),
// once the log is seen to name both kinds of event.
function namesLookedUp(file) {
  const log = readNetLog(file);
  for (const name of ["DNS_TRANSACTION", "HOST_RESOLVER_MANAGER_JOB"]) assert.ok(Object.hasOwn(log.constants.logEventTypes, name), `the log of ${log.chrome} names ${name}`);
  const names = [...log.begun("DNS_TRANSACTION").filter((event) => event.params && event.params.hostname).map((event) => event.params.hostname), ...log.begun("HOST_RESOLVER_MANAGER_JOB").map((event) => String(event.params && event.params.host))];
  return names.map((name) => `${name} (${log.chrome})`);
}

// With --facts, a page read for its facts whose own style sheet or script
// the browser lost as its connection was closed under it (see facts.js
// readFactPages) is read all the same, and FACTS.md, facts.json and the
// summary name the page and the file and say to run it again. The pricing
// page's sheet hides an old plan, which its text holds when the sheet is
// lost; the about page's script puts its team in, which its text lacks when
// the script is lost; the home page's script, which the kit's note names as
// well, puts in when the site ships, which its text then lacks. Served, all
// three are read whole and nothing is said.
test("with --facts, a page read whose style sheet or script is lost as its connection is closed under the browser is read all the same, the home page too, and FACTS.md and facts.json name the page and the file and say to run it again", { skip: noBrowser || (process.platform === "win32" && "a shell script stands in for the browser") || (!openssl && "no openssl to make the test site's certificate"), timeout: 240_000 }, async (t) => {
  const { factsNotes } = require("../skills/easybrandkit/scripts/lib/facts");
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const site = await cdnSite(t, parent, {
    "brand.test/": brandPage("rgb(255,0,0)", "rgb(255,255,255)").replace("</header>", `<nav><a href="/pricing">Pricing</a> <a href="/about">About</a></nav></header>`).replace("</body>", `<script src="https://cdn.test/home.js"></script></body>`),
    "brand.test/pricing": `<!doctype html><html><head><title>Pricing</title><link rel="stylesheet" href="https://cdn.test/pricing.css"></head><body><header><a href="/">Acme</a></header><main><h1>Pricing</h1><p>Pro is $12 per month for each seat.</p><p class="old">Legacy is $99 per month.</p></main></body></html>`,
    "brand.test/about": `<!doctype html><html><head><title>About</title></head><body><header><a href="/">Acme</a></header><main><h1>About Acme</h1><div id="team"></div></main><script src="https://cdn.test/about.js"></script></body></html>`,
  }, {
    "/pricing.css": { type: "text/css", body: ".old{display:none}" },
    "/about.js": { type: "text/javascript", body: `document.getElementById("team").innerHTML = "<p>We are 40 people in Lisbon.</p>";` },
    "/home.js": { type: "text/javascript", body: `document.querySelector("main").insertAdjacentHTML("beforeend", "<p>We ship in 3 days.</p>");` },
  });
  const read = async (cut) => {
    site.cut(cut);
    const dir = path.join(parent, cut ? "cut" : "served");
    const { kit, facts } = await makeKit("http://brand.test/", { dir, stores: false, facts: true });
    const text = (role) => fs.readFileSync(path.join(dir, "pages", `${role}.md`), "utf8");
    return { facts, notes: withoutBusyNotes(kit.notes), roles: facts.pages.map((page) => page.role), ship: /We ship in 3 days/.test(text("home")), legacy: /Legacy is \$99/.test(text("pricing")), team: /40 people in Lisbon/.test(text("about")), md: fs.readFileSync(path.join(dir, "FACTS.md"), "utf8"), json: JSON.parse(fs.readFileSync(path.join(dir, "facts.json"), "utf8")) };
  };
  const served = await read(false);
  assert.deepEqual([served.roles, served.ship, served.legacy, served.team, served.notes], [["home", "pricing", "about"], true, false, true, []], JSON.stringify(served.facts.skipped));
  assert.equal("lost" in served.json, false);
  assert.doesNotMatch(served.md, /was read without/);
  const cut = await read(true);
  assert.deepEqual([cut.roles, cut.ship, cut.legacy, cut.team], [["home", "pricing", "about"], false, true, false], JSON.stringify(cut.facts.skipped));
  // The home page is also the page read for the brand, so the kit's note
  // names its script too (see chrome.js lostScriptNotes).
  assert.deepEqual(cut.notes, ["The script https://cdn.test/home.js of http://brand.test/ did not load, as its connection was closed under the browser (net::ERR_CONNECTION_CLOSED), so the kit may lack what that script puts on the page, as a logo, colors or words. Run it again."]);
  const lost = [
    { role: "home", url: "http://brand.test/", files: [{ kind: "script", file: "https://cdn.test/home.js", error: "net::ERR_CONNECTION_CLOSED" }], more: 0 },
    { role: "pricing", url: "http://brand.test/pricing", files: [{ kind: "style sheet", file: "https://cdn.test/pricing.css", error: "net::ERR_CONNECTION_CLOSED" }], more: 0 },
    { role: "about", url: "http://brand.test/about", files: [{ kind: "script", file: "https://cdn.test/about.js", error: "net::ERR_CONNECTION_CLOSED" }], more: 0 },
  ];
  assert.deepEqual(cut.json.lost, lost);
  const said = (kind, file) => `was read without its ${kind} ${file} (net::ERR_CONNECTION_CLOSED), as its connection was closed under the browser, so its facts may lack what that file brings or hold text it hides. Run it again.`;
  // FACTS.md sets each address as a link and the rest as plain text.
  const plain = (text) => text.replace(/https:\/\/\S+|_/g, (one) => (one === "_" ? "\\_" : `<${one}>`));
  assert.ok(cut.md.includes(`The home page, <http://brand.test/>, ${plain(said("script", "https://cdn.test/home.js"))}`), cut.md);
  assert.ok(cut.md.includes(`The pricing page, <http://brand.test/pricing>, ${plain(said("style sheet", "https://cdn.test/pricing.css"))}`), cut.md);
  assert.ok(cut.md.includes(`The about page, <http://brand.test/about>, ${plain(said("script", "https://cdn.test/about.js"))}`), cut.md);
  assert.deepEqual(factsNotes(cut.json), [`The home page, http://brand.test/, ${said("script", "https://cdn.test/home.js")}`, `The pricing page, http://brand.test/pricing, ${said("style sheet", "https://cdn.test/pricing.css")}`, `The about page, http://brand.test/about, ${said("script", "https://cdn.test/about.js")}`]);
});

// With --facts, a menu page whose style sheet the browser lost as its
// connection was closed under it, as the cut begins when the kit opens that
// page, and whose loader asks for it again and gets it before the kit reads
// the page's text: at once, on brand.test, or, on details.test, only as the
// kit opens the page's closed details, which it does before it reads the
// text (see facts.js readModel). The kit marks a page as read just before
// it takes its text, and a sheet got on a page the tab opened after the one
// last marked takes its loss back at once (see chrome.js takeBack): the
// text is read with the sheet, which hides an old plan, and nothing is said
// of it. FACTS.md and facts.json said the page was read without it when
// every take-back was held once a page was marked, and, for the details
// page, when the kit marked the page before it opened its details.
test("with --facts, a menu page whose style sheet is lost as its connection is closed under the browser, and that its loader asks for again and gets before the kit reads its text, is read with it, and nothing is said of it", { skip: noBrowser || (process.platform === "win32" && "a shell script stands in for the browser") || (!openssl && "no openssl to make the test site's certificate"), timeout: 240_000 }, async (t) => {
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const loader = `<script>
    function load(n) {
      const l = document.createElement("link"); l.rel = "stylesheet"; l.href = "https://cdn.test/pricing.css";
      l.onerror = () => { if (n < 3) fetch("/errored").then(() => load(n + 1)); };
      document.head.appendChild(l);
    }
    load(1);
    </script>`;
  // This page's loader asks for its sheet again only as its details open,
  // and tells its site each time they open or close.
  const onOpen = `<script>
    let lost = false;
    const add = () => { const l = document.createElement("link"); l.rel = "stylesheet"; l.href = "https://cdn.test/pricing.css"; l.onerror = () => { lost = true; fetch("/errored"); }; document.head.appendChild(l); };
    add();
    document.addEventListener("DOMContentLoaded", () => {
      const more = document.getElementById("more");
      more.addEventListener("toggle", () => { fetch("/toggled"); if (more.open && lost) { lost = false; add(); } });
    });
    </script>`;
  const home = brandPage("rgb(255,0,0)", "rgb(255,255,255)").replace("</header>", `<nav><a href="/pricing">Pricing</a></nav></header>`);
  let toggled = 0;
  const pages = {
    "brand.test/": home,
    "brand.test/pricing": `<!doctype html><html><head><title>Pricing</title>${loader}</head><body><header><a href="/">Acme</a></header><main><h1>Pricing</h1><p>Pro is $12 per month for each seat.</p><p class="old">Legacy is $99 per month.</p></main></body></html>`,
    "details.test/": home,
    "details.test/pricing": `<!doctype html><html><head><title>Pricing</title>${onOpen}</head><body><header><a href="/">Acme</a></header><main><h1>Pricing</h1><p>Pro is $12 per month for each seat.</p><p class="old">Legacy is $99 per month.</p><details id="more"><summary>Billing</summary><p>Billed each month.</p></details></main></body></html>`,
  };
  Object.defineProperty(pages, "details.test/toggled", { enumerable: true, get: () => ((toggled += 1), "ok") });
  const site = await cdnSite(t, parent, pages, { "/pricing.css": { type: "text/css", body: ".old{display:none}" } });
  const read = async (host, cut) => {
    site.cut(false);
    site.asked.length = 0;
    site.errored = 0;
    toggled = 0;
    const dir = path.join(parent, `${host}-${cut ? "cut" : "served"}`);
    const log = (line) => {
      if (cut && /^Reading the pricing page/.test(line)) site.cut(true);
    };
    const { kit, facts } = await makeKit(`http://${host}/`, { dir, stores: false, facts: true, log });
    const json = JSON.parse(fs.readFileSync(path.join(dir, "facts.json"), "utf8"));
    const pricing = fs.readFileSync(path.join(dir, "pages", "pricing.md"), "utf8");
    return { roles: facts.pages.map((page) => page.role), legacy: /Legacy is \$99/.test(pricing), billed: /Billed each month/.test(pricing), lost: json.lost, without: /was read without/.test(fs.readFileSync(path.join(dir, "FACTS.md"), "utf8")), notes: withoutBusyNotes(kit.notes), asked: site.asked.slice(), errored: site.errored, toggled };
  };
  const served = await read("brand.test", false);
  assert.deepEqual(served, { roles: ["home", "pricing"], legacy: false, billed: false, lost: undefined, without: false, notes: [], asked: ["/pricing.css"], errored: 0, toggled: 0 }, "served");
  // The first ask's connection was closed before it reached cdn.test, so
  // the server got the sheet once, from the loader's second ask.
  assert.deepEqual(await read("brand.test", true), { ...served, errored: 1 }, "lost as the menu page opened, and got again before its text was read");
  // The kit opens the details once, and reads what they hold.
  const open = await read("details.test", false);
  assert.deepEqual(open, { ...served, billed: true, toggled: 1 }, "details: served");
  assert.deepEqual(await read("details.test", true), { ...open, errored: 1 }, "details: lost as the menu page opened, and got again as the kit opened its details, before its text was read");
});

// A site whose first answer is a redirect that sets a cookie, to a page
// whose connections are ended during their handshake while the run asks
// for it the first time. Asked for once more, the page would come with the
// cookie, which a run that was not cut does not send, and this site then
// answers with another page, and another brand. So the page is not asked
// for once more, and the run ends in the words a first failure has.
test("a page whose first try was led on by a redirect that set a cookie is not asked for once more, as that try would send the cookie and read another page than a run that was not cut", { skip: noBrowser || (process.platform === "win32" && "a shell script stands in for the browser") || (!openssl && "no openssl to make the test site's certificate"), timeout: 240_000 }, async (t) => {
  const https = require("node:https");
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const made = spawnSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", "key.pem", "-out", "cert.pem", "-days", "2", "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1"], { cwd: parent, encoding: "utf8" });
  assert.equal(made.status, 0, made.stderr);
  const asked = path.join(parent, "asked.log");
  const tries = () => (fs.existsSync(asked) ? fs.readFileSync(asked, "utf8").split("\n").filter((one) => one === address).length : 0);
  // While the run has asked for the page once, every connection but the
  // first is ended: the first answers / with the redirect and is closed.
  let cut = false;
  let connections = 0;
  const gets = [];
  const server = https.createServer({ key: fs.readFileSync(path.join(parent, "key.pem")), cert: fs.readFileSync(path.join(parent, "cert.pem")) }, (req, res) => {
    const cookie = req.headers.cookie || "";
    if (req.url === "/" || req.url === "/welcome") gets.push(`${req.url} ${cookie || "no cookie"}`);
    if (req.url === "/" && !/(^|;\s*)seen=1/.test(cookie)) return res.writeHead(302, { location: "/welcome", "set-cookie": "seen=1; Path=/", connection: "close", "content-length": "0" }).end();
    if (req.url === "/") return res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(0,0,255)").replace("<title>Acme</title>", "<title>Acme Back</title>"));
    if (req.url === "/welcome") return res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)").replace("<title>Acme</title>", "<title>Acme Welcome</title>"));
    res.writeHead(404).end();
  });
  server.on("connection", (socket) => {
    connections++;
    if (cut && tries() < 2 && connections > 1) socket.destroy();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const address = `https://127.0.0.1:${server.address().port}/`;
  useRelay(t, parent, {}, ["--ignore-certificate-errors"]);
  process.env.STAND_IN_ASKED = asked;
  const { kit } = await makeKit(address, { dir: path.join(parent, "clean"), stores: false });
  assert.equal(kit.url, `${address}welcome`);
  assert.deepEqual(gets, ["/ no cookie", "/welcome seen=1"]);
  cut = true;
  connections = 0;
  gets.length = 0;
  fs.rmSync(asked, { force: true });
  await assert.rejects(makeKit(address, { dir: path.join(parent, "cut"), stores: false }), (err) => err.message === `${address} led to ${address}welcome, which could not be opened (net::ERR_CONNECTION_CLOSED), so no kit was made.`);
  assert.equal(tries(), 1, "the page was asked for once");
  assert.deepEqual(gets, ["/ no cookie"]);
});

// Chrome's error page for a first try that failed stands for the address
// that failed in the tab's history. The page asked for once more once that
// page is in the tab takes its place there, and has the history a page that
// came at once has: what history.length, the Navigation API and the page's
// navigation timing say of it, the tab's own history, and its
// history.back(), which leaves it for the tab's first page and has the site
// asked nothing more. Sent before, the second Page.navigate left the error
// page's entry behind the page, one more in each count, and the page's
// history.back() had Chrome ask the site for it again. The same for a page
// whose address answers a redirect to /next, the first try cut there: its
// error page stands for /next, and the tab goes back to about:blank before
// the second try, so the page takes the entry after it.
test("a page asked for once more has the history in its tab that a page that came at once has, and its history.back() has the site asked nothing more", { skip: noBrowser || (process.platform === "win32" && "a shell script stands in for the browser") || (!openssl && "no openssl to make the test site's certificate"), timeout: 240_000 }, async (t) => {
  const https = require("node:https");
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const made = spawnSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", "key.pem", "-out", "cert.pem", "-days", "2", "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1"], { cwd: parent, encoding: "utf8" });
  assert.equal(made.status, 0, made.stderr);
  const asked = path.join(parent, "asked.log");
  const tries = () => (fs.existsSync(asked) ? fs.readFileSync(asked, "utf8").split("\n").filter((one) => one === address).length : 0);
  let cut = false;
  let back = false;
  let hop = false;
  let redirected = false;
  // The requests for the page itself: / or, after the redirect, /next.
  let gets = 0;
  const server = https.createServer({ key: fs.readFileSync(path.join(parent, "key.pem")), cert: fs.readFileSync(path.join(parent, "cert.pem")) }, (req, res) => {
    if (hop && req.url === "/") {
      redirected = true;
      return res.writeHead(302, { location: "/next", connection: "close", "content-length": "0" }).end();
    }
    if (req.url !== (hop ? "/next" : "/")) return res.writeHead(404).end();
    gets++;
    res.writeHead(200, { "content-type": "text/html" }).end(`<!doctype html><title>Acme</title><h1>Acme</h1>${back ? "<script>setTimeout(() => history.back(), 300)</script>" : ""}`);
  });
  // Cut, each connection of the first try is ended at once, after the
  // redirect's where there is one.
  server.on("connection", (socket) => {
    if (cut && tries() < 2 && (!hop || redirected)) socket.destroy();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const address = `https://127.0.0.1:${server.address().port}/`;
  useRelay(t, parent, {}, ["--ignore-certificate-errors"]);
  process.env.STAND_IN_ASKED = asked;
  const { navigate } = require("../skills/easybrandkit/scripts/lib/chrome");
  // The page's history as it sees it and as the tab keeps it, once it has
  // come, and the tab's history 1.5 s later.
  const read = async (cutting, backing, hopping = false) => {
    cut = cutting;
    back = backing;
    hop = hopping;
    redirected = false;
    gets = 0;
    fs.rmSync(asked, { force: true });
    const chrome = await launch({ width: 1000, height: 700 }, { guard: guardFor(address) });
    try {
      const cdp = await openPage(chrome, { width: 1000, height: 700 });
      await navigate(cdp, address);
      const { result } = await cdp.send("Runtime.evaluate", { expression: "JSON.stringify({ length: history.length, entries: navigation.entries().length, index: navigation.currentEntry.index, type: performance.getEntriesByType('navigation')[0].type, referrer: document.referrer })", returnByValue: true });
      const tab = await cdp.send("Page.getNavigationHistory");
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      const later = await cdp.send("Page.getNavigationHistory");
      const entries = (one) => one.entries.map((entry, i) => `${i === one.currentIndex ? "* " : ""}${entry.url}`);
      return { tries: tries(), page: JSON.parse(result.value), tab: entries(tab), later: entries(later), gets };
    } finally {
      await chrome.close();
    }
  };
  const atOnce = await read(false, false);
  assert.equal(atOnce.tries, 1);
  // On Chrome 155: { length: 2, entries: 1, index: 0, type: "navigate", referrer: "" }.
  assert.equal(atOnce.page.type, "navigate");
  assert.equal(atOnce.tab[atOnce.tab.length - 1], `* ${address}`, "the tab shows the page");
  const again = await read(true, false);
  assert.equal(again.tries, 2, "the page was asked for once more");
  for (const key of ["page", "tab", "later", "gets"]) assert.deepEqual(again[key], atOnce[key], key);
  const backOnce = await read(false, true);
  // On Chrome 155 the tab went back to about:blank.
  assert.ok(!backOnce.later.includes(`* ${address}`), `history.back() left the page: ${backOnce.later.join(", ")}`);
  const backAgain = await read(true, true);
  assert.equal(backAgain.tries, 2, "the page was asked for once more");
  for (const key of ["page", "tab", "later", "gets"]) assert.deepEqual(backAgain[key], backOnce[key], `${key}, with history.back()`);
  const hopOnce = await read(false, false, true);
  assert.equal(hopOnce.tries, 1);
  assert.equal(hopOnce.tab[hopOnce.tab.length - 1], `* ${address}next`, "the tab shows the page the redirect led to");
  const hopAgain = await read(true, false, true);
  assert.equal(hopAgain.tries, 2, "the page was asked for once more after a redirect");
  for (const key of ["page", "tab", "later", "gets"]) assert.deepEqual(hopAgain[key], hopOnce[key], `${key}, after a redirect`);
  const hopBackOnce = await read(false, true, true);
  assert.ok(!hopBackOnce.later.includes(`* ${address}next`), `history.back() left the page: ${hopBackOnce.later.join(", ")}`);
  const hopBackAgain = await read(true, true, true);
  assert.equal(hopBackAgain.tries, 2, "the page was asked for once more after a redirect");
  for (const key of ["page", "tab", "later", "gets"]) assert.deepEqual(hopBackAgain[key], hopBackOnce[key], `${key}, after a redirect, with history.back()`);
});

test("a page's speculation rules, a prefetch and a prerender of another program's address and a move there, take the browser nowhere the run does not open, and that program is asked nothing", { skip: noBrowser }, async (t) => {
  const other = await counting(t);
  const away = `http://127.0.0.1:${other.port}/x`;
  const rules = JSON.stringify({ prefetch: [{ source: "list", urls: [away] }], prerender: [{ source: "list", urls: [away] }] });
  const site = await serve((req, res) => res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)").replace("</body>", `<script type="speculationrules">${rules}</script><script>setTimeout(() => (location.href = ${JSON.stringify(away)}), 2000)</script></body>`)));
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    site.server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const given = `${site.origin}/`;
  await assert.rejects(makeKit(given, { dir: path.join(parent, "kit"), stores: false }), (err) => err.message === `${given} led to ${away}, which is on port ${other.port}, not 80 or 443, so no kit was made.`);
  assert.deepEqual(other.asked, []);
  assert.equal(other.connections, 0, "no connection reached the other program");
});

// A signed exchange (application/signed-exchange;v=b3), as a page, a frame
// or a prefetch can answer with: its magic, its fallback address, its
// signature and its headers in CBOR, keys in their canonical order, then the
// body. The browser that takes one fetches the certificate its signature
// names (cert-url) from that address, whatever its host and port, before it
// checks the signature, which here is made up.
function signedExchange(certUrl) {
  const bytes = (text) => {
    const data = Buffer.from(text);
    return Buffer.concat([Buffer.from(data.length < 24 ? [0x40 + data.length] : [0x58, data.length]), data]);
  };
  const pairs = [[":status", "200"], ["content-type", "text/html"], ["content-encoding", "mi-sha256-03"], ["digest", `mi-sha256-03=${crypto.randomBytes(32).toString("base64")}`]].map(([key, value]) => [bytes(key), bytes(value)]);
  pairs.sort(([a], [b]) => a.length - b.length || Buffer.compare(a, b));
  const headers = Buffer.concat([Buffer.from([0xa0 + pairs.length]), ...pairs.flat()]);
  const now = Math.floor(Date.now() / 1_000);
  const signature = Buffer.from(`sig1;sig=*${crypto.randomBytes(64).toString("base64")}*;integrity="digest/mi-sha256-03";cert-url="${certUrl}";cert-sha256=*${crypto.randomBytes(32).toString("base64")}*;validity-url="https://example.com/v";date=${now - 60};expires=${now + 3_600}`);
  const fallback = Buffer.from("https://example.com/");
  const size = (n, width) => Buffer.from(Array.from({ length: width }, (_, i) => (n >> (8 * (width - 1 - i))) & 255));
  const body = Buffer.from("<!doctype html><title>Signed</title><p>signed</p>");
  return Buffer.concat([Buffer.from("sxg1-b3\0", "latin1"), size(fallback.length, 2), fallback, size(signature.length, 3), size(headers.length, 3), signature, headers, size(0, 4), size(body.length, 4), body]);
}

test("a frame and a prefetch that answer with a signed exchange take the browser nowhere: the program whose port its certificate's address names gets no connection", { skip: noBrowser }, async (t) => {
  const other = await counting(t);
  const signed = [];
  const site = await serve((req, res) => {
    if (req.url === "/signed") {
      signed.push(req.url);
      return res.writeHead(200, { "content-type": "application/signed-exchange;v=b3", "x-content-type-options": "nosniff" }).end(signedExchange(`https://127.0.0.1:${other.port}/cert.cbor`));
    }
    res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)").replace("</body>", `<iframe src="/signed" width="200" height="100"></iframe><link rel="prefetch" href="/signed"></body>`));
  });
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    site.server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const { kit } = await makeKit(site.origin, { dir: path.join(parent, "kit"), stores: false });
  assert.deepEqual(kit.logos.map((logo) => logo.file), ["logo-01.png"]);
  assert.equal(signed.length, 2, "the frame and the prefetch asked for the signed exchange");
  assert.equal(other.connections, 0, "no connection reached the program the certificate's address names");
});

// A page's reports, by Reporting-Endpoints and a policy's report-to, and a
// payment method's manifest, by PaymentRequest's canMakePayment, which the
// browser itself fetches at any https address the page names: it sent a
// CORS preflight and a HEAD there, past the rule and past Chrome's own
// refusal of a public page's requests to this machine, until the kit
// started it with the Reporting API and Web Payments off.
test("a page's reports and a payment method's manifest take the browser nowhere: the program whose port they name is asked nothing", { skip: noBrowser || (process.platform === "win32" && "a shell script stands in for the browser") || (!openssl && "no openssl to make the test program's certificate") }, async (t) => {
  const https = require("node:https");
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const made = spawnSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", "key.pem", "-out", "cert.pem", "-days", "2", "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1"], { cwd: parent, encoding: "utf8" });
  assert.equal(made.status, 0, made.stderr);
  const asked = [];
  const other = https.createServer({ key: fs.readFileSync(path.join(parent, "key.pem")), cert: fs.readFileSync(path.join(parent, "cert.pem")) }, (req, res) => {
    asked.push(`${req.method} ${req.url}`);
    res.writeHead(404).end();
  });
  other.listen(0, "127.0.0.1");
  await once(other, "listening");
  t.after(() => other.close());
  const at = `https://127.0.0.1:${other.address().port}`;
  // The site over https, as the browser takes a page's reports only from
  // one.
  const site = https.createServer({ key: fs.readFileSync(path.join(parent, "key.pem")), cert: fs.readFileSync(path.join(parent, "cert.pem")) }, (req, res) => {
    if (req.url === "/framed") return res.writeHead(200, { "content-type": "text/html" }).end("<!doctype html><p>framed</p>");
    res.writeHead(200, { "content-type": "text/html", "reporting-endpoints": `e="${at}/report"`, "content-security-policy": "frame-src 'none'; report-to e" }).end(brandPage("rgb(255,0,0)").replace("</body>", `<iframe src="/framed" width="200" height="100"></iframe><script>try { new PaymentRequest([{ supportedMethods: "${at}/pay" }], { total: { label: "x", amount: { currency: "USD", value: "1" } } }).canMakePayment().catch(() => {}); } catch {}</script></body>`));
  });
  site.listen(0, "127.0.0.1");
  await once(site, "listening");
  t.after(() => site.close());
  // The browser takes the certificate of the site and of that program, as
  // a machine that trusts it would.
  useRelay(t, parent, {}, ["--ignore-certificate-errors"]);
  const { kit } = await makeKit(`https://127.0.0.1:${site.address().port}/`, { dir: path.join(parent, "kit"), stores: false });
  assert.deepEqual(kit.logos.map((logo) => logo.file), ["logo-01.png"]);
  assert.deepEqual(asked, [], "the program the page named was asked nothing");
});

test("a browser that takes signed exchanges though the kit's profile asks it not to is not used, and the site is not opened", { skip: noBrowser || (process.platform === "win32" && "a shell script stands in for the browser") }, async (t) => {
  let asked = 0;
  const site = await serve((req, res) => {
    asked++;
    res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)"));
  });
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    site.server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const dir = path.join(parent, "kit");
  writeFiles(dir, EARLIER);
  const before = filesOf(dir);
  // Started with a profile of its own, as a program that starts the browser
  // can start it, which preloads no page and takes signed exchanges, as
  // Chrome does by default.
  const own = path.join(parent, "its-own");
  writeFiles(own, { "Default/Preferences": JSON.stringify({ net: { network_prediction_options: 2 } }) });
  useRelay(t, parent, {}, [`--user-data-dir=${own}`]);
  await assert.rejects(makeKit(site.origin, { dir, stores: false }), (err) => err.message === "The browser takes signed exchanges though its profile asks it not to, as a Chrome policy (SignedHTTPExchangeEnabled) or a program that starts it with a profile of its own makes it do, so no kit was made: a page could have it show what a signed exchange holds under another address than the one it came from, past easybrandkit's rule for the pages it opens, which tells where a page led. Lift that policy, or point CHROME_PATH at the browser's own program or at another browser." && err.earlierKit === dir);
  assert.equal(asked, 0, "the site was not opened");
  assert.deepEqual(filesOf(dir), before);
});

test("a browser that preloads pages though the kit's profile asks it not to, or that cannot say whether it does, is not used, and the site is not opened", { skip: noBrowser || (process.platform === "win32" && "a shell script stands in for the browser") }, async (t) => {
  let asked = 0;
  const site = await serve((req, res) => {
    asked++;
    res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)"));
  });
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    site.server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const dir = path.join(parent, "kit");
  writeFiles(dir, EARLIER);
  const before = filesOf(dir);
  const risk = "so no kit was made: a page could have it fetch a page ahead of the page's move there, past easybrandkit's rule for the pages it opens, which tells where a page led.";
  // Started with a profile of its own, as a program that starts the browser
  // can start it, where preloading is on as it is by default.
  useRelay(t, parent, {}, [`--user-data-dir=${path.join(parent, "its-own")}`]);
  await assert.rejects(makeKit(site.origin, { dir, stores: false }), (err) => err.message === `The browser preloads pages though its profile asks it not to, as a Chrome policy (NetworkPredictionOptions) or a program that starts it with a profile of its own makes it do, ${risk} Lift that policy, or point CHROME_PATH at the browser's own program or at another browser.` && err.earlierKit === dir);
  // One that does not know the question.
  process.env.STAND_IN_RELAY = JSON.stringify({ "Preload.enable": "rename" });
  process.env.STAND_IN_ARGS = "[]";
  await assert.rejects(makeKit(site.origin, { dir, stores: false }), (err) => /^The browser cannot say whether it preloads pages \(.*Preload\.enableUnknown.*\), /.test(err.message) && err.message.endsWith(`${risk} Point CHROME_PATH at another browser, such as Google Chrome.`) && err.earlierKit === dir);
  // One that takes the question and tells nothing.
  process.env.STAND_IN_RELAY = JSON.stringify({ "Preload.enable": "silent" });
  await assert.rejects(makeKit(site.origin, { dir, stores: false }), (err) => err.message === `The browser does not say whether it preloads pages, ${risk} Point CHROME_PATH at another browser, such as Google Chrome.` && err.earlierKit === dir);
  assert.equal(asked, 0, "the site was not opened");
  assert.deepEqual(filesOf(dir), before);
});

test("MAKERSMCP_REFUSE_ADDRESSES is refused for the address given before the browser starts, and for an address a site leads to, in words that name it", { skip: noBrowser || (process.platform === "win32" && "a shell script stands in for the browser") }, async (t) => {
  let lead = "";
  const site = await serve((req, res) => {
    if (lead && req.url === "/") return res.writeHead(302, { location: lead }).end();
    res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)"));
  });
  const reached = [];
  site.server.on("connection", () => reached.push(Date.now()));
  const port = new URL(site.origin).port;
  const dials = await dialHere(t, (host, at) => (at === 80 ? Number(port) : null));
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  const temp = ownTemp(t);
  const tmpdir = process.env.TMPDIR;
  if (temp) process.env.TMPDIR = temp;
  t.after(() => {
    if (tmpdir === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = tmpdir;
    site.server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  setEnv(t, { MAKERSMCP_REFUSE_ADDRESSES: "127.0.0.0/8, 185.137.215.163" });
  t.mock.method(dns.promises, "lookup", async (host) => [{ address: host.startsWith("vm.") ? "185.137.215.163" : "93.184.216.34", family: 4 }]);
  const dir = path.join(parent, "kit");
  writeFiles(dir, EARLIER);
  const before = filesOf(dir);
  // The address given, on this machine: refused before anything is opened
  // or started, the user's own site on this machine included. There is no
  // browser to start here, so a refusal that came once a browser started
  // would be told as that, and the folder is not looked at either.
  const chromePath = process.env.CHROME_PATH;
  process.env.CHROME_PATH = path.join(parent, "no-chrome");
  try {
    await assert.rejects(makeKit(`${site.origin}/`, { dir, stores: false }), (err) => err.message === `${site.origin}/ is at 127.0.0.1, an address MAKERSMCP_REFUSE_ADDRESSES refuses, so no kit was made.` && !err.earlierKit);
    await assert.rejects(makeKit(`http://localhost:${port}/`, { dir, stores: false }), (err) => err.message === `http://localhost:${port}/ is at 127.0.0.1, an address MAKERSMCP_REFUSE_ADDRESSES refuses, so no kit was made.` && !err.earlierKit);
    await assert.rejects(makeKit("https://vm.test/", { dir, stores: false }), (err) => err.message === "https://vm.test/ is at 185.137.215.163, an address MAKERSMCP_REFUSE_ADDRESSES refuses, so no kit was made." && !err.earlierKit);
  } finally {
    if (chromePath === undefined) delete process.env.CHROME_PATH;
    else process.env.CHROME_PATH = chromePath;
  }
  assert.equal(reached.length, 0, "the site was not opened");
  assert.deepEqual(filesOf(dir), before);
  if (temp) assert.deepEqual(fs.readdirSync(temp), [], "no browser was started");
  // A site on the web: one it leads to at a refused address is refused at
  // that hop, and never reached.
  lead = "http://vm.test/inside";
  await assert.rejects(makeKit("http://brand.test/", { dir, stores: false }), (err) => err.message === "http://brand.test/ led to http://vm.test/inside, which is at 185.137.215.163, an address MAKERSMCP_REFUSE_ADDRESSES refuses, so no kit was made." && err.earlierKit === dir);
  assert.ok(!dials.to().some((one) => one.startsWith("vm.test")), dials.to().join(" "));
  assert.deepEqual(filesOf(dir), before);
  lead = "";
  const { kit } = await makeKit("http://brand.test/", { dir: path.join(parent, "web"), stores: false });
  assert.equal(kit.url, "http://brand.test/");
});

test("MAKERSMCP_REFUSE_ADDRESSES that refuses 127.0.0.1 and ::1 refuses the address given as 0.0.0.0 or ::, in every way of writing them and as a name found there, before anything is opened", async (t) => {
  // A program on each of this machine's loopback addresses, which a
  // connection to 0.0.0.0 or :: reaches.
  const reached = [];
  const site = await serve((req, res) => {
    reached.push(`127.0.0.1 ${req.url}`);
    res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)"));
  });
  t.after(() => site.server.close());
  const port = new URL(site.origin).port;
  const six = http.createServer((req, res) => {
    reached.push(`::1 ${req.url}`);
    res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)"));
  });
  const sixPort = await new Promise((resolve) => {
    six.once("error", () => resolve(0));
    six.listen(0, "::1", () => resolve(six.address().port));
  });
  t.after(() => six.close());
  for (const server of [site.server, six]) server.on("connection", () => reached.push("connection"));
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  // No browser to start: a refusal that came once one had started would be
  // told as that.
  setEnv(t, { MAKERSMCP_REFUSE_ADDRESSES: "127.0.0.1,::1", CHROME_PATH: path.join(parent, "no-chrome") });
  t.mock.method(dns.promises, "lookup", async (host) => {
    if (host === "zero.test") return [{ address: "0.0.0.0", family: 4 }];
    if (host === "zero6.test") return [{ address: "::", family: 6 }];
    if (host === "zeromap.test") return [{ address: "::ffff:0.0.0.0", family: 6 }];
    throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: "ENOTFOUND" });
  });
  const dir = path.join(parent, "kit");
  writeFiles(dir, EARLIER);
  const before = filesOf(dir);
  const cases = [
    [`http://0:${port}/`, `http://0.0.0.0:${port}/`, "127.0.0.1"],
    [`http://0.0.0.0:${port}/`, `http://0.0.0.0:${port}/`, "127.0.0.1"],
    [`http://0x0:${port}/`, `http://0.0.0.0:${port}/`, "127.0.0.1"],
    [`http://[::ffff:0.0.0.0]:${port}/`, `http://[::ffff:0:0]:${port}/`, "127.0.0.1"],
    [`http://zero.test:${port}/`, `http://zero.test:${port}/`, "127.0.0.1"],
    [`http://zeromap.test:${port}/`, `http://zeromap.test:${port}/`, "127.0.0.1"],
  ];
  if (sixPort) cases.push([`http://[::]:${sixPort}/`, `http://[::]:${sixPort}/`, "::1"], [`http://[0:0:0:0:0:0:0:0]:${sixPort}/`, `http://[::]:${sixPort}/`, "::1"], [`http://zero6.test:${sixPort}/`, `http://zero6.test:${sixPort}/`, "::1"]);
  for (const [given, asked, at] of cases) {
    await assert.rejects(makeKit(given, { dir, stores: false }), (err) => err.message === `${asked} is at ${at}, an address MAKERSMCP_REFUSE_ADDRESSES refuses, so no kit was made.` && !err.earlierKit, given);
  }
  assert.deepEqual(reached, [], "nothing reached this machine's loopback");
  assert.deepEqual(filesOf(dir), before);
});

// localhost is connected to at ::1 first, as this machine's resolver and
// the browser order its addresses: with 127.0.0.1 first, a site under
// development that listens on ::1 alone, as Node.js's own
// listen(port, "localhost") binds on Ubuntu, was passed over for another
// program that listens on 127.0.0.1 on the same port, whose page the kit
// then read, where 0.4.2's browser read the site.
test("a site given as localhost that listens on ::1 alone is read, and not another program that listens on 127.0.0.1 on the same port", { skip: noBrowser }, async (t) => {
  const reached = [];
  const answer = (at, title) => (req, res) => {
    reached.push(`${at} ${req.url}`);
    res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)").replace("<title>Acme</title>", `<title>${title}</title>`));
  };
  // ::1 on a port the system picks, then 127.0.0.1 on that same port, with
  // another port when another program holds that one.
  let six;
  let four;
  for (let tries = 1; ; tries++) {
    six = http.createServer(answer("::1", "Dev site on IPv6"));
    const unbound = await new Promise((resolve) => {
      six.once("error", resolve);
      six.listen(0, "::1", () => resolve(null));
    });
    if (unbound) return t.skip(`no ::1 to listen on here (${unbound.code})`);
    four = http.createServer(answer("127.0.0.1", "Other program on IPv4"));
    const taken = await new Promise((resolve) => {
      four.once("error", resolve);
      four.listen(six.address().port, "127.0.0.1", () => resolve(null));
    });
    if (!taken) break;
    six.close();
    if (taken.code !== "EADDRINUSE" || tries >= 20) throw taken;
  }
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    six.close();
    four.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const { kit } = await makeKit(`http://localhost:${six.address().port}/`, { dir: path.join(parent, "kit"), stores: false });
  assert.equal(kit.name, "Dev site on IPv6");
  assert.ok(reached.length && reached.every((line) => line.startsWith("::1 ")), reached.join("\n"));
});

test("MAKERSMCP_REFUSE_ADDRESSES holds where the kit's own lookup finds the address given, and the browser's own lookup, which finds it elsewhere, is never used", { skip: noBrowser || (process.platform === "win32" && "a shell script stands in for the browser") }, async (t) => {
  const site = await serve((req, res) => res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)")));
  const trap = await counting(t);
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    site.server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  // The kit's own lookup finds the name on the web, which the kit's proxy
  // reaches here (dialHere); the browser's would find it on this machine,
  // on the port of a program that counts what reaches it.
  const netLog = path.join(parent, "net.json");
  useRelay(t, parent, {}, [`--host-resolver-rules=MAP *.test 127.0.0.1:${trap.port}, ${KIT_RESOLVER_RULES}`, `--log-net-log=${netLog}`]);
  await dialHere(t);
  t.mock.method(dns.promises, "lookup", async () => [{ address: "93.184.216.34", family: 4 }]);
  const given = `http://brand.test:${new URL(site.origin).port}/`;
  // Refused there, the site is not opened.
  setEnv(t, { MAKERSMCP_REFUSE_ADDRESSES: "93.184.216.0/24" });
  const dir = path.join(parent, "kit");
  writeFiles(dir, EARLIER);
  const before = filesOf(dir);
  await assert.rejects(makeKit(given, { dir, stores: false }), (err) => err.message === `${given} is at 93.184.216.34, an address MAKERSMCP_REFUSE_ADDRESSES refuses, so no kit was made.` && !err.earlierKit);
  assert.deepEqual(filesOf(dir), before);
  // Refusing this machine, the site is read from where the kit's lookup
  // found it, and nothing reaches this machine's program.
  process.env.MAKERSMCP_REFUSE_ADDRESSES = "127.0.0.0/8";
  const { kit } = await makeKit(given, { dir: path.join(parent, "web"), stores: false });
  assert.equal(kit.url, given);
  assert.equal(trap.connections, 0, "the browser's own lookup was never used");
  assert.deepEqual(namesLookedUp(netLog), [], "the browser looked no name up itself");
});

test("MAKERSMCP_REFUSE_ADDRESSES refuses a store listing given, and one a page links, whose store is at an address it names, in its words, and that store is asked nothing", { skip: noBrowser }, async (t) => {
  const listing = "https://apps.apple.com/us/app/acme/id1234567890";
  const site = await serve((req, res) => res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)", "rgb(255,255,255)").replace("</footer>", `<a href="${listing}">App Store</a></footer>`)));
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    site.server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  setEnv(t, { MAKERSMCP_REFUSE_ADDRESSES: "17.253.144.0/24" });
  await dialHere(t);
  t.mock.method(dns.promises, "lookup", async (host) => [{ address: /(^|\.)apple\.com$/.test(host) ? "17.253.144.10" : "93.184.216.34", family: 4 }]);
  // The store would name the site as the listing's website.
  const asked = storeAnswers(t, () => ({ body: JSON.stringify({ results: [{ trackName: "Acme", sellerUrl: `${site.origin}/` }] }) }));
  const refused = "host itunes.apple.com is at 17.253.144.10, an address MAKERSMCP_REFUSE_ADDRESSES refuses";
  // Given, the listing ends the run, and the earlier kit stays.
  const dir = path.join(parent, "kit");
  writeFiles(dir, EARLIER);
  const before = filesOf(dir);
  await assert.rejects(makeKit(listing, { dir, stores: false }), (err) => err.message === `${listing} could not be read: ${refused}.` && err.earlierKit === dir);
  assert.deepEqual(filesOf(dir), before);
  // Linked from the page, it is named in the kit's notes, which is made
  // from the site.
  const { kit } = await makeKit(`${site.origin}/`, { dir: path.join(parent, "site") });
  assert.deepEqual(kit.logos.map((logo) => logo.file), ["logo-01.png", "logo-02.png"]);
  assert.ok(kit.notes.includes(`https://apps.apple.com/us/app/id1234567890 could not be read: ${refused}.`), kit.notes.join("\n"));
  assert.deepEqual(asked, []);
});

// As the README's Limits, SKILL.md and --help say: the words go into the
// last line for a listing given, and into the kit's notes for one a page
// links, whose run goes on.
test("a store listing given whose store's host answers both with an address on the public internet and with one that is not ends the run with those words in its last line, and one a page links is named in the kit's notes in the same words, the run going on, and that store is asked nothing", { skip: noBrowser }, async (t) => {
  const listing = "https://apps.apple.com/us/app/acme/id1234567890";
  const site = await serve((req, res) => res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)", "rgb(255,255,255)").replace("</footer>", `<a href="${listing}">App Store</a></footer>`)));
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    site.server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  await dialHere(t);
  // The store's names answer with an address on the public internet and
  // with 127.0.0.1, as where a line of the hosts file gives one of them
  // beside the DNS.
  t.mock.method(dns.promises, "lookup", async (host) => (/(^|\.)apple\.com$/.test(host) ? ["17.253.144.10", "127.0.0.1"] : ["93.184.216.34"]).map((address) => ({ address, family: 4 })));
  // The store would name the site as the listing's website.
  const asked = storeAnswers(t, () => ({ body: JSON.stringify({ results: [{ trackName: "Acme", sellerUrl: `${site.origin}/` }] }) }));
  const mixed = "host itunes.apple.com answers with an address on the public internet, 17.253.144.10, and with one that is not, 127.0.0.1";
  // Given, the listing ends the run, and the earlier kit stays.
  const dir = path.join(parent, "kit");
  writeFiles(dir, EARLIER);
  const before = filesOf(dir);
  await assert.rejects(makeKit(listing, { dir, stores: false }), (err) => err.message === `${listing} could not be read: ${mixed}.` && err.earlierKit === dir);
  assert.deepEqual(filesOf(dir), before);
  // Linked from the page, it is named in the kit's notes and BRAND.md, and
  // brand.json lists it as not read, the kit made from the site.
  const { kit } = await makeKit(`${site.origin}/`, { dir: path.join(parent, "site") });
  assert.deepEqual(kit.logos.map((logo) => logo.file), ["logo-01.png", "logo-02.png"]);
  const note = `https://apps.apple.com/us/app/id1234567890 could not be read: ${mixed}.`;
  assert.ok(kit.notes.includes(note), kit.notes.join("\n"));
  assert.ok(fs.readFileSync(path.join(parent, "site", "BRAND.md"), "utf8").includes(mdLine(note)));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(parent, "site", "brand.json"), "utf8")).stores.map(({ type, ok, error }) => ({ type, ok, error })), [{ type: "appstore", ok: false, error: mixed }]);
  assert.deepEqual(asked, []);
});

// As the README's Limits and SKILL.md say: a listing's pictures on a host
// whose answers mix are left out as any picture that does not download is,
// and no last line or note says why, where SKILL.md said that such a host
// is refused with the reason in a last line or a note.
test("a store listing whose pictures are on a host that answers both with an address on the public internet and with one that is not is read without them, given or linked, that host is asked nothing, and no last line or note says why", { skip: noBrowser }, async (t) => {
  const listing = "https://apps.apple.com/us/app/acme/id1234567890";
  const site = await serve((req, res) => res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)", "rgb(255,255,255)").replace("</footer>", `<a href="${listing}">App Store</a></footer>`)));
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    site.server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  // The listing's website by a name of its own on port 80, which the
  // lookup below puts on a public address and the kit's proxy reaches here.
  const web = Number(new URL(site.origin).port);
  await dialHere(t, (host, port) => (port === 80 ? web : null));
  // The pictures' host answers with an address on the public internet and
  // with 127.0.0.1, as where a line of the hosts file gives one beside the
  // DNS; the store and the website are on the public internet alone.
  t.mock.method(dns.promises, "lookup", async (host) => (host === "is1-ssl.mzstatic.com" ? ["17.253.144.20", "127.0.0.1"] : ["17.253.144.10"]).map((address) => ({ address, family: 4 })));
  const png = Buffer.alloc(33);
  png.writeUInt32BE(0x89504e47, 0);
  png.writeUInt32BE(1024, 16);
  png.writeUInt32BE(1024, 20);
  const art = "https://is1-ssl.mzstatic.com/image/thumb";
  let seller = "http://site.test/";
  const asked = storeAnswers(t, (url) => (url.hostname === "itunes.apple.com" ? { body: JSON.stringify({ results: [{ trackName: "Acme", sellerUrl: seller, artworkUrl512: `${art}/a/AppIcon.png/512x512bb.jpg`, screenshotUrls: [`${art}/1.png/392x696bb.jpg`] }] }) } : { body: png }));
  const hosts = () => [...new Set(asked.map(({ url }) => new URL(url).hostname))];
  // Given with a website, the kit comes from the website, and its note
  // says only that no picture of the listing came.
  const given = await makeKit(listing, { dir: path.join(parent, "given"), stores: false });
  assert.deepEqual(given.kit.logos.map((logo) => logo.file), ["logo-01.png", "logo-02.png"]);
  assert.deepEqual(given.kit.stores.map(({ ok, assets, error }) => ({ ok, assets, error })), [{ ok: true, assets: [], error: undefined }]);
  assert.deepEqual(withoutBusyNotes(given.kit.notes), [`${listing} is a store listing none of whose pictures could be downloaded, so the kit comes from the website it names, ${seller}.`]);
  // Given with no website, the run ends with no word of why, and the
  // earlier kit stays.
  seller = "";
  const dir = path.join(parent, "kit");
  writeFiles(dir, EARLIER);
  const before = filesOf(dir);
  await assert.rejects(makeKit(listing, { dir, stores: false }), (err) => err.message === `${listing}: no picture of the listing could be downloaded, and it names no website, so no kit was made.` && err.earlierKit === dir);
  assert.deepEqual(filesOf(dir), before);
  // Linked from the page, brand.json lists it as read, with no pictures,
  // and no note names it.
  const linked = await makeKit(`${site.origin}/`, { dir: path.join(parent, "site") });
  assert.deepEqual(linked.kit.logos.map((logo) => logo.file), ["logo-01.png", "logo-02.png"]);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(parent, "site", "brand.json"), "utf8")).stores.map(({ type, ok, assets, error }) => ({ type, ok, assets, error })), [{ type: "appstore", ok: true, assets: [], error: undefined }]);
  assert.deepEqual(withoutBusyNotes(linked.kit.notes), []);
  assert.deepEqual(hosts(), ["itunes.apple.com"]);
});

test("a MAKERSMCP_REFUSE_ADDRESSES that does not parse stops the run before any work, in words that name it; empty, it changes nothing", async (t) => {
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const dir = path.join(parent, "kit");
  writeFiles(dir, EARLIER);
  const before = filesOf(dir);
  const said = 'MAKERSMCP_REFUSE_ADDRESSES holds "10.0.0.0/33", which is neither an IP address nor a range such as 10.0.0.0/8, so nothing was read. Give IP addresses and ranges parted by commas, or leave it empty.';
  setEnv(t, { MAKERSMCP_REFUSE_ADDRESSES: "185.137.215.163, 10.0.0.0/33", CHROME_PATH: path.join(parent, "no-chrome") });
  await assert.rejects(makeKit("https://acme.com/", { dir, stores: false }), (err) => err.message === said);
  assert.deepEqual(filesOf(dir), before);
  const env = { ...process.env };
  // The command line refuses it as it refuses an option, with exit code 2.
  const cli = await runCli(["https://acme.com/", "--out", dir], env);
  assert.equal(cli.code, 2);
  assert.equal(cli.stderr, `easybrandkit: ${said}\n`);
  const json = await runCli(["https://acme.com/", "--out", dir, "--json"], env);
  assert.equal(json.code, 2);
  assert.deepEqual(JSON.parse(json.stdout), { ok: false, error: said });
  // --help and --version need no setting.
  assert.equal((await runCli(["--version"], env)).code, 0);
  assert.deepEqual(filesOf(dir), before);
  // Empty, the run goes on to the browser, which here is not there.
  for (const value of ["", " , "]) {
    process.env.MAKERSMCP_REFUSE_ADDRESSES = value;
    await assert.rejects(makeKit("https://acme.com/", { dir, stores: false }), /^Error: No Chrome, Chromium, Edge or Brave found|CHROME_PATH/, JSON.stringify(value));
  }
});

// A system that does not let a run read this machine's network
// interfaces, as where a Linux service's RestrictAddressFamilies leaves out
// AF_NETLINK, stops the run before any work: no address could be told from
// one of this machine's (see address.js machineNow). Node.js throws such a
// reading's error with its number alone.
test("a run whose system does not let it read this machine's network interfaces stops before any work, saying why and what to do", async (t) => {
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const dir = path.join(parent, "kit");
  writeFiles(dir, EARLIER);
  const before = filesOf(dir);
  // A browser that keeps a line when it is started, which it is not.
  const started = path.join(parent, "started.txt");
  const chrome = path.join(parent, "chrome");
  fs.writeFileSync(chrome, `#!/bin/sh\necho started >> ${sh(started)}\nexit 1\n`, { mode: 0o755 });
  setEnv(t, { CHROME_PATH: chrome, MAKERSMCP_REFUSE_ADDRESSES: undefined });
  const said = (words, advice) => `This machine's network interfaces could not be read: ${words}. Without them easybrandkit cannot tell this machine's own addresses from those on the public internet, so no kit was made. ${advice}`;
  const cases = [
    [numberOf("EAFNOSUPPORT"), said("address family not supported (EAFNOSUPPORT)", "Run it where the system lets a program read them: on Linux, a service needs AF_NETLINK among its RestrictAddressFamilies.")],
    [numberOf("EMFILE"), said("too many open files (EMFILE)", "This process has as many files open as it may: raise that limit, as ulimit -n does, and run it again.")],
    [numberOf("ENFILE"), said("file table overflow (ENFILE)", "The system has as many files open as it may: close some programs and run it again.")],
  ];
  // Each stand-in is taken back before the next is put in place, so the
  // function this test found is there again for the tests after it: two in
  // place at once, the mock tracker puts the first back in place of the
  // second, and every later run would stop here.
  const real = os.networkInterfaces;
  for (const [errno, words] of cases) {
    const reader = t.mock.method(os, "networkInterfaces", () => {
      throw Object.assign(new Error(`A system error occurred: uv_interface_addresses returned Unknown system error ${errno} (Unknown system error ${errno})`), { code: "ERR_SYSTEM_ERROR", errno, syscall: "uv_interface_addresses" });
    });
    for (const url of ["https://acme.com/", "http://localhost:3000/", "https://apps.apple.com/us/app/acme/id1234567890"]) {
      await assert.rejects(makeKit(url, { dir, stores: false }), (err) => err.message === words, `${errno} ${url}`);
    }
    reader.mock.restore();
  }
  assert.equal(os.networkInterfaces, real);
  assert.deepEqual(filesOf(dir), before);
  assert.equal(fs.existsSync(started), false, "the browser was not started");
  // The command line ends with it, with exit code 1, and so does --json.
  const preload = path.join(parent, "refuse-interfaces.js");
  fs.writeFileSync(preload, `require("os").networkInterfaces = () => { throw Object.assign(new Error("A system error occurred: uv_interface_addresses returned Unknown system error ${cases[0][0]} (Unknown system error ${cases[0][0]})"), { code: "ERR_SYSTEM_ERROR", errno: ${cases[0][0]}, syscall: "uv_interface_addresses" }); };\n`);
  for (const json of [false, true]) {
    const cli = spawnSync(process.execPath, ["--require", preload, CLI, "https://acme.com/", "--out", dir, ...(json ? ["--json"] : [])], { encoding: "utf8", timeout: 60_000 });
    assert.equal(cli.status, 1, cli.stderr);
    assert.equal(cli.stderr.trim().split("\n").pop(), `easybrandkit: ${cases[0][1]}`);
    if (json) assert.deepEqual(JSON.parse(cli.stdout), { ok: false, error: cases[0][1] });
  }
  assert.deepEqual(filesOf(dir), before);
  assert.equal(fs.existsSync(started), false, "the browser was not started");
  // The README's Requirements name it as what a run needs.
  const readme = fs.readFileSync(path.join(__dirname, "..", "README.md"), "utf8");
  const requirements = readme.slice(readme.indexOf("\n## Requirements\n"), readme.indexOf("\n## What you get\n"));
  assert.ok(requirements.includes("\n- A system that lets a program read this machine's network interfaces: on Linux, a service needs AF_NETLINK among its RestrictAddressFamilies. Where they cannot be read, a run stops before any work and says so (see [Limits](#limits)).\n"), requirements);
});

test("a site another source named, given with namedBy or --named-by, is read as a page the kit chose: only on port 80 or 443 and on the public internet, refused before anything is opened", { skip: noBrowser || (process.platform === "win32" && "a shell script stands in for the browser") }, async (t) => {
  const site = await counting(t);
  const dials = await dialHere(t, (host, at) => (at === 80 ? Number(site.port) : null));
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const listing = "https://apps.apple.com/us/app/acme/id1234567890";
  t.mock.method(dns.promises, "lookup", async (host) => [{ address: host.startsWith("intranet.") ? "10.0.0.5" : "93.184.216.34", family: 4 }]);
  const dir = path.join(parent, "kit");
  writeFiles(dir, EARLIER);
  const before = filesOf(dir);
  for (const [named, why] of [
    [`${site.origin}/`, `is on port ${site.port}, not 80 or 443`],
    [`http://localhost:${site.port}/`, `is on port ${site.port}, not 80 or 443`],
    ["http://127.0.0.1/", "is not on the public internet"],
    ["http://intranet.test/", "is at 10.0.0.5, an address not on the public internet"],
    ["https://acme.test:8443/app", "is on port 8443, not 80 or 443"],
  ]) {
    await assert.rejects(makeKit(named, { dir, stores: false, namedBy: listing }), (err) => err.message === `${named}, named by ${listing}, ${why}, so no kit was made.`, named);
  }
  // The source is not opened, so its scheme, host and port are not the
  // run's own: a site there is held to the rule as any other.
  const local = `${site.origin}/listing`;
  await assert.rejects(makeKit(`${site.origin}/`, { dir, stores: false, namedBy: local }), (err) => err.message === `${site.origin}/, named by ${local}, is on port ${site.port}, not 80 or 443, so no kit was made.`);
  assert.equal(site.connections, 0, "nothing was opened");
  assert.deepEqual(dials.to(), []);
  assert.deepEqual(filesOf(dir), before);
  // Given by the user, the same site on this machine is read.
  const mine = await makeKit(`${site.origin}/`, { dir: path.join(parent, "mine"), stores: false });
  assert.equal(mine.kit.url, `${site.origin}/`);
  // A site on the web is read as any page the kit chose.
  const { kit } = await makeKit("http://acme.test/app", { dir: path.join(parent, "named"), stores: false, namedBy: listing });
  assert.equal(kit.url, "http://acme.test/");
  assert.deepEqual(kit.logos.map((logo) => logo.file), ["logo-01.png"]);
  // The command line takes it as --named-by.
  const cli = await runCli([`${site.origin}/`, "--named-by", listing, "--out", dir, "--no-stores"], process.env);
  assert.equal(cli.code, 1);
  assert.equal(cli.stderr, `easybrandkit: ${site.origin}/, named by ${listing}, is on port ${site.port}, not 80 or 443, so no kit was made.\n`);
  for (const args of [["--named-by"], ["--named-by="], ["--named-by", "ftp://x"]]) {
    const refused = await runCli(["acme.com", ...args, "--out", dir], process.env);
    assert.equal(refused.code, 2, args.join(" "));
  }
  assert.deepEqual(filesOf(dir), before);
});

test("a site another source named that leads to the source's own scheme, host and port is refused at that hop, as the run has no address of its own", { skip: noBrowser || (process.platform === "win32" && "a shell script stands in for the browser") }, async (t) => {
  // The site by a name of its own on port 80, which the kit's proxy reaches
  // here (dialHere), sends its visitors on to this machine, on the port of
  // the source.
  const asked = [];
  const site = await serve((req, res) => {
    asked.push(`${req.headers.host}${req.url}`);
    if (String(req.headers.host).startsWith("acme.test")) return res.writeHead(302, { location: `${site.origin}/inside` }).end();
    res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(0,128,0)"));
  });
  const port = new URL(site.origin).port;
  const dials = await dialHere(t, (host, at) => (at === 80 ? Number(port) : null));
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    site.server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  t.mock.method(dns.promises, "lookup", async () => [{ address: "93.184.216.34", family: 4 }]);
  const source = `${site.origin}/listing`;
  await assert.rejects(makeKit("http://acme.test/", { dir: path.join(parent, "kit"), stores: false, namedBy: source }), (err) => err.message === `http://acme.test/ led to ${site.origin}/inside, which is on port ${port}, not 80 or 443, so no kit was made.`);
  assert.ok(!asked.some((one) => one.endsWith("/inside")), asked.join(" "));
  assert.ok(!dials.to().includes(`127.0.0.1:${port}`), dials.to().join(" "));
});

test("a tab that stops answering is told in words, and more time is advised only to a run that used up its own", { skip: noBrowser }, async (t) => {
  const page = brandPage("rgb(255,0,0)");
  const endless = page.replace("</body>", "<script>for (;;);</script></body>");
  let html = page;
  const site = await serve((req, res) => {
    if (req.url === "/deep") return res.writeHead(200, { "content-type": "text/html" }).end(page);
    res.writeHead(200, { "content-type": "text/html" }).end(html);
  });
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  const dir = path.join(parent, "kit");
  t.after(() => {
    site.server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  writeFiles(dir, EARLIER);
  const before = filesOf(dir);
  const url = `${site.origin}/`;
  // One call's own limit passed, with time to spare.
  const stalledTab = withStalledTab(t, "Page.getLayoutMetrics");
  await assert.rejects(stalledTab(site.origin, { dir, stores: false }), (err) => err.message === `The browser tab stopped answering while it read ${url}, so no kit was made. Try again.` && err.earlierKit === dir);
  assert.deepEqual(filesOf(dir), before, "a call's own limit");
  // A page whose script never ends, which stops the tab, in a run that has
  // no time left for the next call.
  html = endless;
  await assert.rejects(makeKit(site.origin, { dir, stores: false, log: limitFromOpening(12_000) }), (err) => err.message === `The browser tab stopped answering while it read ${url}, so no kit was made. Try again, or give it more time with --timeout.` && err.earlierKit === dir);
  assert.deepEqual(filesOf(dir), before, "the run's own limit");

  // A home page that stalls the tab is a page that failed like any other.
  t.mock.restoreAll();
  html = page;
  const stalledOnce = withStalledTab(t, "Page.getLayoutMetrics", 1);
  const asked = `${url}deep`;
  const { kit } = await stalledOnce(asked, { dir: path.join(parent, "deep"), stores: false });
  assert.deepEqual(withoutBusyNotes(kit.notes), [`The home page, ${url}, could not be read: it stopped answering. ${asked} was read as given, and its name, header and colors can differ from the home page's.`]);
});

// kit.js with the browser tab's calls passed through change first: what it
// gives back, a promise, takes the place of the call's own answer, and
// nothing lets the call go on as it is.
function withTab(t, change) {
  const chrome = require("../skills/easybrandkit/scripts/lib/chrome");
  const realOpen = chrome.openPage;
  t.mock.method(chrome, "openPage", async (...args) => {
    const cdp = await realOpen(...args);
    const send = cdp.send;
    cdp.send = (name, params = {}, ...rest) => change(name, params, (...again) => send(...again)) || send(name, params, ...rest);
    return cdp;
  });
  return reloadedKit().makeKit;
}

test("a page's words are read once the run's time is up, and those the tab did not give are told in the kit's notes", { skip: noBrowser }, async (t) => {
  const page = brandPage("rgb(255,0,0)").replace("<main><h1>Acme</h1></main>", "<main><h1>Acme</h1><h2>Plans for teams</h2><h2>Ship every day</h2></main>");
  const site = await serve((req, res) => res.writeHead(200, { "content-type": "text/html" }).end(page));
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    site.server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  // The run's time is up once the page's snapshot has been read, right
  // before its words: they are read all the same.
  let spent = false;
  const late = withTab(t, (name, params, send) => {
    if (name !== "DOMSnapshot.captureSnapshot" || spent || !(params.computedStyles || []).includes("font-family")) return null;
    return send(name, params).then((snap) => {
      spent = true;
      setTimeLimit(1_500);
      return snap;
    });
  });
  const { kit } = await late(site.origin, { dir: path.join(parent, "late"), stores: false });
  assert.ok(spent);
  assert.deepEqual(kit.text.headings.map((heading) => heading.text), ["Acme", "Plans for teams", "Ship every day"]);
  assert.ok(!kit.notes.some((note) => /headings and button labels/.test(note)), kit.notes.join("\n"));
  // A tab that does not give them: the kit is made without them, and its
  // notes say so.
  t.mock.restoreAll();
  setTimeLimit(120_000);
  const mute = withTab(t, (name, params) => (name === "Runtime.callFunctionOn" && /innerText/.test(params.functionDeclaration) ? Promise.reject(Object.assign(new Error(`${name} timed out`), { timedOut: true })) : null));
  const dir = path.join(parent, "mute");
  const { kit: muted } = await mute(site.origin, { dir, stores: false });
  assert.deepEqual(muted.text.headings, []);
  const note = "The page's headings and button labels were not read: the browser tab stopped answering.";
  assert.ok(muted.notes.includes(note), muted.notes.join("\n"));
  assert.ok(fs.readFileSync(path.join(dir, "BRAND.md"), "utf8").includes(`\n- ${mdLine(note)}\n`));
});

test("with --facts, the page the kit read is read for its claims only while it is still that page, and the card's tab does not tell it that it is hidden", { skip: noBrowser }, async (t) => {
  const other = await serve((req, res) => res.writeHead(200, { "content-type": "text/html" }).end(`<!doctype html><title>Internal console</title><header><a href="/">${svg("rgb(0,0,255)", 120, 30)}</a></header><main><h1>Admin console</h1><p>SECRET-TOKEN-4242 is the password of the staging database.</p></main>`));
  let home = "";
  const when = held();
  const site = await serve((req, res) => {
    if (req.url === "/when") return when.ask(res);
    res.writeHead(200, { "content-type": "text/html" }).end(home);
  });
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    other.server.close();
    site.server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const away = `${other.origin}/`;
  const url = `${site.origin}/`;
  // A page that moves on to another program once it is hidden stays where it
  // is: the card is drawn in a tab in the background.
  home = brandPage("rgb(255,0,0)").replace("</body>", `<script>document.addEventListener("visibilitychange", () => { if (document.hidden) location.replace("${away}"); })</script></body>`);
  const hidden = path.join(parent, "hidden");
  const { facts } = await makeKit(site.origin, { dir: hidden, stores: false, facts: true });
  assert.deepEqual(facts.pages.map((one) => [one.role, one.url, one.title]), [["home", url, "Acme"]]);
  assert.deepEqual(facts.skipped, []);
  // A page that moves on there once the kit has read it, here as the card is
  // drawn, is not read for its claims, and FACTS.md says where it went.
  home = brandPage("rgb(255,0,0)").replace("</body>", `<script>fetch("/when").then(() => location.replace("${away}"))</script></body>`);
  const moved = path.join(parent, "moved");
  const { kit, facts: left } = await makeKit(site.origin, { dir: moved, stores: false, facts: true, log: (line) => line === "Drawing the card" && when.release() });
  assert.deepEqual(kit.logos.map((logo) => logo.file), ["logo-01.png"]);
  assert.deepEqual(left.pages, []);
  const why = `it led to ${away}, which is on port ${new URL(away).port}, not 80 or 443`;
  assert.deepEqual(left.skipped, [{ role: "home", url, reason: why }]);
  assert.ok(fs.readFileSync(path.join(moved, "FACTS.md"), "utf8").includes(`Not read: the home page, <${url}>: ${why.replace(away, "<$&>")}.`));
  // Nothing of the other program's page is in either kit.
  for (const dir of [hidden, moved]) {
    for (const entry of filesOf(dir).filter((one) => !one.endsWith("/"))) {
      const file = entry.slice(0, entry.lastIndexOf(" "));
      assert.doesNotMatch(fs.readFileSync(path.join(dir, file), "latin1"), /SECRET-TOKEN|Admin console|Internal console/, `${dir}: ${file}`);
    }
  }
});

test("a kit's folder removed while a run makes its kit is told as that, not as a file the run could not write", { skip: noBrowser }, async (t) => {
  const site = await serve((req, res) => res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)")));
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    site.server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  // Removed as the logos are cut, as someone cleaning up might.
  const removing = (...folders) => (line) => {
    if (!line.startsWith("Cutting out")) return;
    for (const folder of folders.flatMap((one) => (typeof one === "function" ? one() : [one]))) fs.rmSync(folder, { recursive: true, force: true });
  };
  // The kit's folder, with an earlier kit in it: that kit is gone too. In the
  // words the run has where it finds so as it puts the kit in.
  const dir = path.join(parent, "kit");
  writeFiles(dir, EARLIER);
  await assert.rejects(makeKit(site.origin, { dir, stores: false, log: removing(dir) }), (err) => {
    assert.equal(err.message, `The new kit was not put in ${dir}: it was moved or removed while the run worked. Nothing there was changed.`);
    assert.equal(err.earlierKit, undefined);
    return true;
  });
  assert.equal(fs.existsSync(dir), false);
  // The folder a new kit's folder was to be made in.
  const above = path.join(parent, "new");
  await assert.rejects(makeKit(site.origin, { dir: path.join(above, "kit"), stores: false, log: removing(above) }), (err) => err.message === `${above} was removed while the kit was made, so no kit was saved.` && err.earlierKit === undefined);
  // Only the hidden folder the new kit was made in: the earlier kit is as it
  // was, and the run says so.
  writeFiles(dir, EARLIER);
  const before = filesOf(dir);
  const parts = () => fs.readdirSync(dir).filter((name) => name.startsWith(".easybrandkit-part-")).map((name) => path.join(dir, name));
  await assert.rejects(makeKit(site.origin, { dir, stores: false, log: removing(parts) }), (err) => {
    assert.equal(err.message, `The hidden folder the new kit was made in was removed from ${dir} while the kit was made, so no kit was saved.`);
    assert.equal(err.earlierKit, dir);
    return true;
  });
  assert.deepEqual(filesOf(dir), before);
});

test("every page comes through the kit's proxy, which connects only where the kit's own lookup found the name, and the browser looks no name up itself", { skip: noBrowser || (process.platform === "win32" && "a shell script stands in for the browser") }, async (t) => {
  let lead = "";
  const site = await serve((req, res) => {
    if (String(req.headers.host || "").startsWith("brand.test") && req.url === "/") return res.writeHead(302, { location: lead }).end();
    res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)"));
  });
  const port = new URL(site.origin).port;
  // Where the browser's own lookup would find each name: a program of this
  // machine, which counts what reaches it.
  const trap = await counting(t);
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    site.server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  // The test's own names first, then the kit's rules: a rule that maps
  // every host to the program would map the proxy's own address too.
  const netLog = path.join(parent, "net.json");
  useRelay(t, parent, {}, [`--host-resolver-rules=MAP *.test 127.0.0.1:${trap.port}, ${KIT_RESOLVER_RULES}`, `--log-net-log=${netLog}`]);
  const dials = await dialHere(t, (host, at) => (at === 80 ? Number(port) : null));
  t.mock.method(dns.promises, "lookup", async (host) => [{ address: host.startsWith("intranet.") ? "10.0.0.5" : "93.184.216.34", family: 4 }]);
  const given = `http://brand.test:${port}/`;
  // A page on a name found on the web is read, from where the kit's lookup
  // found it,
  lead = "http://www.brand.test/";
  const { kit } = await makeKit(given, { dir: path.join(parent, "www"), stores: false });
  assert.equal(kit.url, lead);
  const www = dials.find((one) => one.to === "www.brand.test:80");
  assert.deepEqual(www && www.handed, ["93.184.216.34"]);
  assert.deepEqual(namesLookedUp(netLog), [], "the browser looked no name up itself");
  // and one on a name found on a private network, or at such an address, is
  // not, nor reached by the proxy.
  for (const [to, why] of [["http://intranet.test/inside", "is at 10.0.0.5, an address not on the public internet"], ["http://127.0.0.1/inside", "is not on the public internet"]]) {
    lead = to;
    await assert.rejects(makeKit(given, { dir: path.join(parent, "kit"), stores: false }), (err) => err.message === `${given} led to ${to}, which ${why}, so no kit was made.`, to);
    assert.ok(!dials.to().includes(new URL(to).host), dials.to().join(" "));
    assert.deepEqual(namesLookedUp(netLog), [], `${to}: the browser looked no name up itself`);
  }
  assert.equal(trap.connections, 0, "the browser's own lookup was never used");
});

test("every request the browser sends, whatever makes it, goes through the kit's proxy: a page's picture, style, font, data, beacon, WebSocket and service worker's fetch on another port or address reach nothing, and the kit's notes name them", { skip: noBrowser }, async (t) => {
  const other = await countingBoth(t);
  const at = `127.0.0.1:${other.port}`;
  const site = await serve((req, res) => {
    if (req.url === "/sw.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(`fetch("http://${at}/from-worker").catch(() => {});`);
    res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)").replace("</body>", `<img src="http://${at}/pic.png"><link rel="stylesheet" href="http://${at}/s.css"><link rel="stylesheet" href="https://${at}/tls.css"><script>
      new FontFace("x", "url(http://${at}/f.woff2)").load().catch(() => {});
      fetch("http://far.test/data").catch(() => {});
      navigator.sendBeacon("http://${at}/beacon", "x");
      new WebSocket("ws://${at}/socket").onerror = () => {};
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    </script></body>`));
  });
  t.after(() => site.server.close());
  await dialHere(t);
  t.mock.method(dns.promises, "lookup", async (host) => [{ address: host === "far.test" ? "10.0.0.5" : "93.184.216.34", family: 4 }]);
  const given = `${site.origin}/`;
  const chrome = await launch({ width: 1000, height: 700 }, { guard: guardFor(given) });
  t.after(() => chrome.close());
  const cdp = await openPage(chrome, { width: 1000, height: 700 });
  const { navigate } = require("../skills/easybrandkit/scripts/lib/chrome");
  await navigate(cdp, given);
  const wanted = [`http://${at}/pic.png`, `http://${at}/s.css`, `http://${at}/f.woff2`, "http://far.test/data", `http://${at}/beacon`, at, `http://${at}/from-worker`];
  await until(() => wanted.every((what) => chrome.proxy.refused.some((one) => one.what === what)));
  const why = `is on port ${other.port}, not 80 or 443`;
  for (const what of wanted) {
    const one = chrome.proxy.refused.find((kept) => kept.what === what);
    assert.ok(one, `${what} was asked of the proxy: ${JSON.stringify(chrome.proxy.refused)}`);
    assert.equal(one.why, what === "http://far.test/data" ? "is at 10.0.0.5, an address not on the public internet" : why, what);
    assert.equal(one.page, given, what);
  }
  assert.equal(other.connections, 0, "nothing reached the other program");
  // The kit's notes name the first three, and count the rest.
  const { proxyNotes } = require("../skills/easybrandkit/scripts/lib/chrome");
  const notes = proxyNotes(chrome.proxy.refused, chrome.proxy.refusedMore);
  assert.equal(notes.length, 4, notes.join("\n"));
  for (const note of notes.slice(0, 3)) assert.match(note, new RegExp(`^While easybrandkit read ${given.replace(/[.]/g, "\\.")}, the browser asked for \\S+, which (is on port ${other.port}, not 80 or 443|is at 10\\.0\\.0\\.5, an address not on the public internet): it was not reached\\.$`), note);
  assert.equal(notes[3], `${chrome.proxy.refused.length - 3} more addresses the browser asked for were not reached either.`);
  // The https style sheet the proxy refused, by its tunnel to that host and
  // port, did not load, and is named there alone, not once more as a sheet
  // that did not load (see chrome.js keptOut).
  const { lostSheets, lostSheetNotes } = require("../skills/easybrandkit/scripts/lib/chrome");
  await until(() => lostSheets(cdp.answer).length > 0);
  assert.deepEqual(lostSheets(cdp.answer), [{ sheet: `https://${at}/tls.css`, error: "net::ERR_TUNNEL_CONNECTION_FAILED" }]);
  assert.deepEqual(lostSheetNotes(lostSheets(cdp.answer), given, chrome.proxy.refused), []);
});

test("a run's notes name what the kit's proxy refused while it read the page, and a run that reaches what it may is read as before", { skip: noBrowser }, async (t) => {
  const other = await countingBoth(t);
  // A picture on another port, and one on a name the lookup does not find,
  // which the notes leave out: a page's trackers on names that are gone
  // would fill them, and such a name reaches nothing anyway.
  const site = await serve((req, res) => res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)").replace("</body>", `<img src="http://127.0.0.1:${other.port}/pic.png"><img src="http://pixel.gone.test/p.png"></body>`)));
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    site.server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const looked = [];
  t.mock.method(dns.promises, "lookup", async (host) => {
    looked.push(host);
    throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: "ENOTFOUND" });
  });
  const given = `${site.origin}/`;
  const { kit } = await makeKit(given, { dir: path.join(parent, "kit"), stores: false });
  assert.deepEqual(kit.logos.map((logo) => logo.file), ["logo-01.png"]);
  assert.ok(looked.includes("pixel.gone.test"), "the proxy looked the picture's name up");
  assert.deepEqual(withoutBusyNotes(kit.notes), [`While easybrandkit read ${given}, the browser asked for http://127.0.0.1:${other.port}/pic.png, which is on port ${other.port}, not 80 or 443: it was not reached.`]);
  assert.ok(fs.readFileSync(path.join(parent, "kit", "BRAND.md"), "utf8").includes(`- ${mdLine(kit.notes[0])}\n`));
  assert.equal(other.connections, 0);
});

test("the notes of what the kit's proxy refused leave out a name that could not be looked up and what the browser asked for before any page, and count the rest past the first three", () => {
  const page = "https://acme.com/";
  const refused = [
    { what: "http://update.example:8080/check", why: "is on port 8080, not 80 or 443", page: "" },
    { what: "http://pixel.gone.example/p.png", why: "is on a host whose name could not be looked up", page },
    ...["10.0.0.5", "10.0.0.6", "10.0.0.7", "10.0.0.8", "10.0.0.9"].map((ip) => ({ what: `http://${ip}/p.png`, why: "is not on the public internet", page })),
  ];
  const named = (ip) => `While easybrandkit read ${page}, the browser asked for http://${ip}/p.png, which is not on the public internet: it was not reached.`;
  assert.deepEqual(proxyNotes(refused.slice(0, 3)), [named("10.0.0.5")]);
  assert.deepEqual(proxyNotes(refused), [named("10.0.0.5"), named("10.0.0.6"), named("10.0.0.7"), "2 more addresses the browser asked for were not reached either."]);
  assert.deepEqual(proxyNotes(refused.slice(0, 6)), [named("10.0.0.5"), named("10.0.0.6"), named("10.0.0.7"), "1 more address the browser asked for was not reached either."]);
  // Past the 50 the proxy keeps, at least one more.
  assert.deepEqual(proxyNotes(refused.slice(0, 3), true), [named("10.0.0.5"), "At least 1 more address the browser asked for was not reached either."]);
  assert.deepEqual(proxyNotes(refused, true), [named("10.0.0.5"), named("10.0.0.6"), named("10.0.0.7"), "At least 3 more addresses the browser asked for were not reached either."]);
  assert.deepEqual(proxyNotes(refused.slice(0, 2)), []);
});

test("a page's WebRTC and WebTransport send no UDP past the kit's proxy, and WebRTC's TURN over TCP goes through the proxy, which refuses it", { skip: noBrowser }, async (t) => {
  const other = await countingBoth(t);
  const site = await serve((req, res) => res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)").replace("</body>", `<script>
    const peer = new RTCPeerConnection({ iceServers: [{ urls: "stun:127.0.0.1:${other.port}" }, { urls: "turn:127.0.0.1:${other.port}?transport=tcp", username: "u", credential: "p" }] });
    peer.createDataChannel("x");
    peer.createOffer().then((offer) => peer.setLocalDescription(offer));
    try { new WebTransport("https://127.0.0.1:${other.port}/").ready.catch(() => {}); } catch {}
  </script></body>`)));
  t.after(() => site.server.close());
  const given = `${site.origin}/`;
  const chrome = await launch({ width: 1000, height: 700 }, { guard: guardFor(given) });
  t.after(() => chrome.close());
  const cdp = await openPage(chrome, { width: 1000, height: 700 });
  const { navigate } = require("../skills/easybrandkit/scripts/lib/chrome");
  await navigate(cdp, given);
  await until(() => chrome.proxy.refused.some((one) => one.what === `127.0.0.1:${other.port}`));
  // STUN goes out at once; a moment more for one that would come.
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  assert.ok(chrome.proxy.refused.some((one) => one.what === `127.0.0.1:${other.port}`), JSON.stringify(chrome.proxy.refused));
  assert.equal(other.packets, 0, "no UDP reached this machine's port");
  assert.equal(other.connections, 0);
});

// The processes of the trees under `roots`, by the parent /proc names for
// each process: a process of a tree is its root or a child of one of its
// processes.
function treesOf(roots) {
  const parents = new Map();
  for (const name of fs.readdirSync("/proc")) {
    if (!/^\d+$/.test(name)) continue;
    try {
      const stat = fs.readFileSync(`/proc/${name}/stat`, "utf8");
      // The parent comes after the state, past the command's name in
      // parentheses, which can hold spaces of its own.
      parents.set(Number(name), Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]));
    } catch {
      // Gone meanwhile.
    }
  }
  const tree = new Set(roots.filter((pid) => parents.has(pid)));
  for (let grew = true; grew; ) {
    grew = false;
    for (const [pid, parent] of parents) {
      if (!tree.has(pid) && tree.has(parent)) {
        tree.add(pid);
        grew = true;
      }
    }
  }
  return tree;
}

// The inodes of the UDP sockets bound to a port, as /proc/net/udp and udp6
// list them: the port in hex after the local address, the inode tenth.
function udpSocketsOn(port) {
  const hex = port.toString(16).toUpperCase().padStart(4, "0");
  const inodes = new Set();
  for (const table of ["/proc/net/udp", "/proc/net/udp6"]) {
    let lines = [];
    try {
      lines = fs.readFileSync(table, "utf8").split("\n").slice(1);
    } catch {
      continue;
    }
    for (const line of lines) {
      const fields = line.trim().split(/\s+/);
      if (fields.length > 9 && fields[1].split(":")[1] === hex) inodes.add(fields[9]);
    }
  }
  return inodes;
}

// Whether a process of `tree` holds one of the sockets, by the links of its
// open descriptors in /proc.
function heldIn(tree, inodes) {
  for (const pid of tree) {
    let fds = [];
    try {
      fds = fs.readdirSync(`/proc/${pid}/fd`);
    } catch {
      continue;
    }
    for (const fd of fds) {
      try {
        const link = /^socket:\[(\d+)\]$/.exec(fs.readlinkSync(`/proc/${pid}/fd/${fd}`));
        if (link && inodes.has(link[1])) return true;
      } catch {
        // Closed meanwhile.
      }
    }
  }
  return false;
}

test("a page that looks for cast devices has the browser send nothing on this machine's networks, which no proxy holds", { skip: noBrowser || (process.platform !== "linux" && "multicast is listened for on Linux only") }, async (t) => {
  const dgram = require("node:dgram");
  const { findChrome } = require("../skills/easybrandkit/scripts/lib/chrome");
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  // The run's browser starts through a wrapper in its place, which notes its
  // pid, the browser's once it hands over to it, and from a process of its
  // own, in the browser's tree, sends a DIAL search with a word of this
  // run's: the control, which the test has to hear and tell as the tree's.
  const roots = path.join(parent, "browser-pids");
  const control = `easybrandkit-control-${crypto.randomBytes(6).toString("hex")}`;
  const sender = path.join(parent, "control-search.js");
  fs.writeFileSync(sender, `const socket = require("node:dgram").createSocket("udp4");
socket.bind(0, () => {
  socket.setMulticastLoopback(true);
  // Kept open a while, so the test finds whose socket sent it.
  socket.send(${JSON.stringify(`M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nMX: 1\r\nST: urn:dial-multiscreen-org:service:dial:1\r\nUSER-AGENT: ${control}\r\n\r\n`)}, 1900, "239.255.255.250", () => setTimeout(() => socket.close(), 5_000));
});
`);
  const wrapper = path.join(parent, "chrome");
  fs.writeFileSync(wrapper, `#!/bin/sh\necho $$ >> ${sh(roots)}\n${sh(process.execPath)} ${sh(sender)} 3>&- 4>&- </dev/null >/dev/null 2>&1 &\nexec ${sh(findChrome())} "$@"\n`, { mode: 0o755 });
  setEnv(t, { CHROME_PATH: wrapper });
  // Whether a packet came from a process of the run's browser, by its
  // source port: the sockets on that port and the processes that hold them,
  // looked up at once, while the sender's socket is still open. Other
  // browsers of this machine search too, as a desktop's Chrome does for
  // DIAL devices every two minutes, and a search of theirs is not the run's.
  const fromBrowser = (port) => {
    let pids = [];
    try {
      pids = fs.readFileSync(roots, "utf8").split("\n").filter(Boolean).map(Number);
    } catch {
      return false;
    }
    return heldIn(treesOf(pids), udpSocketsOn(port));
  };
  // What this machine itself sends to the groups a search for cast devices
  // asks on, SSDP and mDNS, as the browser's media router did.
  const own = new Set(Object.values(os.networkInterfaces()).flat().filter((one) => one && one.family === "IPv4").map((one) => one.address));
  const heard = [];
  const groups = [];
  for (const [port, group] of [[1900, "239.255.255.250"], [5353, "224.0.0.251"]]) {
    const socket = dgram.createSocket({ type: "udp4", reuseAddr: true });
    socket.on("error", () => {});
    socket.on("message", (message, from) => own.has(from.address) && heard.push({ said: `${port} ${message.toString("latin1")}`, browser: fromBrowser(from.port) }));
    const joined = await new Promise((resolve) => {
      socket.once("error", () => resolve(false));
      socket.bind(port, () => {
        try {
          socket.addMembership(group);
          resolve(true);
        } catch {
          resolve(false);
        }
      });
    });
    t.after(() => socket.close());
    if (joined) groups.push([port, group, socket]);
  }
  if (groups.length < 2) return t.skip("the test cannot listen to the groups a search for cast devices asks on");
  // A search of the test's own, to show that what this machine sends there
  // comes back to the test, with a word of this run's own, as another run
  // of the suite on this machine sends one too.
  const word = `easybrandkit-test-${crypto.randomBytes(6).toString("hex")}`;
  groups[0][2].setMulticastLoopback(true);
  groups[0][2].send(`M-SEARCH * HTTP/1.1\r\nST: ${word}\r\n\r\n`, 1900, "239.255.255.250");
  await until(() => heard.some((one) => one.said.includes(word)), 3_000);
  if (!heard.some((one) => one.said.includes(word))) return t.skip("what this machine sends to a multicast group does not come back to it here");
  // The test's own search came from no browser.
  assert.ok(heard.filter((one) => one.said.includes(word)).every((one) => !one.browser));
  heard.length = 0;
  const site = await serve((req, res) => res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)").replace("</body>", `<script>try { new PresentationRequest(["https://cast.example/receiver"]).getAvailability().catch(() => {}); } catch {}</script></body>`)));
  t.after(() => site.server.close());
  const { kit } = await makeKit(`${site.origin}/`, { dir: path.join(parent, "kit"), stores: false });
  assert.deepEqual(kit.logos.map((logo) => logo.file), ["logo-01.png"]);
  await new Promise((resolve) => setTimeout(resolve, 2_000));
  // The control, sent from the browser's tree, was heard and told as the
  // browser's, so the test does not pass by hearing nothing.
  assert.ok(heard.some((one) => one.browser && one.said.includes(control)), `the control's search was not heard from the browser's tree: ${JSON.stringify(heard.filter((one) => one.said.includes(control)))}`);
  // A browser's search for cast devices: DIAL's over SSDP, and Cast's own
  // over mDNS, from the run's browser. The control is not one.
  const searches = heard.filter((one) => one.browser && !one.said.includes(control) && ((/M-SEARCH/.test(one.said) && /urn:dial-multiscreen-org:service:dial:1/i.test(one.said)) || /_googlecast/i.test(one.said))).map((one) => one.said);
  assert.deepEqual(searches, [], "the browser searched for no cast device");
});

test("the fetch of a site certificate's issuer, from the address the certificate names on a port of this machine, reaches nothing but the kit's proxy, which refuses it", { skip: noBrowser || (!openssl && "no openssl to make the test site's certificates") }, async (t) => {
  const https = require("node:https");
  const other = await countingBoth(t);
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  // The browser ends before its folder goes, as one still at work writes
  // into it.
  let chrome = null;
  t.after(async () => {
    if (chrome) await chrome.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  // A site whose certificate an issuer of its own signed, which it does not
  // send, so the browser fetches it from the address the certificate names.
  fs.writeFileSync(path.join(parent, "ext.cnf"), `[inter]\nbasicConstraints = critical,CA:true\nkeyUsage = critical,keyCertSign,cRLSign\n[leaf]\nbasicConstraints = CA:false\nkeyUsage = critical,digitalSignature\nextendedKeyUsage = serverAuth\nsubjectAltName = IP:127.0.0.1\nauthorityInfoAccess = caIssuers;URI:http://127.0.0.1:${other.port}/issuer.crt\n`);
  const run = (...args) => {
    const made = spawnSync("openssl", args, { cwd: parent, encoding: "utf8" });
    assert.equal(made.status, 0, made.stderr);
  };
  const key = ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes"];
  run("req", "-x509", ...key, "-keyout", "root-key.pem", "-out", "root.pem", "-days", "2", "-subj", "/CN=Root");
  run("req", ...key, "-keyout", "inter-key.pem", "-out", "inter.csr", "-subj", "/CN=Issuer");
  run("x509", "-req", "-in", "inter.csr", "-CA", "root.pem", "-CAkey", "root-key.pem", "-CAcreateserial", "-out", "inter.pem", "-days", "2", "-extfile", "ext.cnf", "-extensions", "inter");
  run("req", ...key, "-keyout", "leaf-key.pem", "-out", "leaf.csr", "-subj", "/CN=127.0.0.1");
  run("x509", "-req", "-in", "leaf.csr", "-CA", "inter.pem", "-CAkey", "inter-key.pem", "-CAcreateserial", "-out", "leaf.pem", "-days", "2", "-extfile", "ext.cnf", "-extensions", "leaf");
  const site = https.createServer({ key: fs.readFileSync(path.join(parent, "leaf-key.pem")), cert: fs.readFileSync(path.join(parent, "leaf.pem")) }, (req, res) => res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)")));
  site.listen(0, "127.0.0.1");
  await once(site, "listening");
  t.after(() => site.close());
  const given = `https://127.0.0.1:${site.address().port}/`;
  chrome = await launch({ width: 1000, height: 700 }, { guard: guardFor(given) });
  const cdp = await openPage(chrome, { width: 1000, height: 700 });
  const { navigate } = require("../skills/easybrandkit/scripts/lib/chrome");
  await assert.rejects(navigate(cdp, given), (err) => err.message === `Could not open ${given}: net::ERR_CERT_AUTHORITY_INVALID`);
  assert.deepEqual(chrome.proxy.refused.map(({ what, why }) => [what, why]), [[`http://127.0.0.1:${other.port}/issuer.crt`, `is on port ${other.port}, not 80 or 443`]]);
  assert.equal(other.connections, 0, "nothing reached the program the certificate's address names");
});

test("a page's WebAuthn check of another name, which the browser asks for at its well-known address, goes through the kit's proxy, which refuses a name that answers 127.0.0.1", { skip: noBrowser || (process.platform === "win32" && "a shell script stands in for the browser") || (!openssl && "no openssl to make the test site's certificate") }, async (t) => {
  const https = require("node:https");
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  // The browser ends before its folder goes, as one still at work writes
  // into it.
  let chrome = null;
  t.after(async () => {
    if (chrome) await chrome.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const made = spawnSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", "key.pem", "-out", "cert.pem", "-days", "2", "-subj", "/CN=site.test", "-addext", "subjectAltName=DNS:site.test"], { cwd: parent, encoding: "utf8" });
  assert.equal(made.status, 0, made.stderr);
  const site = https.createServer({ key: fs.readFileSync(path.join(parent, "key.pem")), cert: fs.readFileSync(path.join(parent, "cert.pem")) }, (req, res) => res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)").replace("</body>", `<script>navigator.credentials.get({ publicKey: { challenge: new Uint8Array(16), rpId: "rp.test", timeout: 5000 } }).catch(() => {});</script></body>`)));
  site.listen(0, "127.0.0.1");
  await once(site, "listening");
  t.after(() => site.close());
  // The site on the web, which the kit's proxy reaches here; rp.test is
  // found at this machine's address. The browser takes the site's
  // certificate as a machine that trusts it would.
  useRelay(t, parent, {}, ["--ignore-certificate-errors"]);
  await dialHere(t);
  t.mock.method(dns.promises, "lookup", async (host) => [{ address: host === "rp.test" ? "127.0.0.1" : "93.184.216.34", family: 4 }]);
  const given = `https://site.test:${site.address().port}/`;
  chrome = await launch({ width: 1000, height: 700 }, { guard: guardFor(given) });
  const cdp = await openPage(chrome, { width: 1000, height: 700 });
  const { navigate } = require("../skills/easybrandkit/scripts/lib/chrome");
  await navigate(cdp, given);
  await until(() => chrome.proxy.refused.some((one) => one.what === "rp.test:443"));
  assert.deepEqual(chrome.proxy.refused.filter((one) => one.what === "rp.test:443").map(({ why }) => why), ["is at 127.0.0.1, an address not on the public internet"]);
});

test("a page's speculation rules reach nothing but the kit's proxy's refusal, also in a browser that preloads pages", { skip: noBrowser || (process.platform === "win32" && "a shell script stands in for the browser") || (!openssl && "no openssl to make the test site's certificate") }, async (t) => {
  const https = require("node:https");
  const other = await countingBoth(t);
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  // The browser ends before its folder goes, as one still at work writes
  // into it.
  let chrome = null;
  t.after(async () => {
    if (chrome) await chrome.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const made = spawnSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", "key.pem", "-out", "cert.pem", "-days", "2", "-subj", "/CN=site.test", "-addext", "subjectAltName=DNS:site.test"], { cwd: parent, encoding: "utf8" });
  assert.equal(made.status, 0, made.stderr);
  // Another port of the site's own name, which the browser preloads as a
  // page of the same site.
  const away = `https://site.test:${other.port}`;
  const rules = JSON.stringify({ prefetch: [{ source: "list", urls: [`${away}/x`] }], prerender: [{ source: "list", urls: [`${away}/y`] }] });
  const site = https.createServer({ key: fs.readFileSync(path.join(parent, "key.pem")), cert: fs.readFileSync(path.join(parent, "cert.pem")) }, (req, res) => res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)").replace("</body>", `<script type="speculationrules">${rules}</script></body>`)));
  site.listen(0, "127.0.0.1");
  await once(site, "listening");
  t.after(() => site.close());
  // A profile of its own, where preloading is on as it is by default, and
  // signed exchanges off, as the kit asks; the tab is not asked whether it
  // preloads, as the kit's own tabs ask. The browser takes the site's
  // certificate as a machine that trusts it would, and the kit's proxy
  // reaches the site here (dialHere).
  const own = path.join(parent, "its-own");
  writeFiles(own, { "Default/Preferences": JSON.stringify({ web_package: { signed_exchange: { enabled: false } } }) });
  useRelay(t, parent, {}, [`--user-data-dir=${own}`, "--ignore-certificate-errors"]);
  await dialHere(t);
  t.mock.method(dns.promises, "lookup", async () => [{ address: "93.184.216.34", family: 4 }]);
  const given = `https://site.test:${site.address().port}/`;
  chrome = await launch({ width: 1000, height: 700 }, { guard: guardFor(given) });
  const targetId = await chrome.newTab(30_000);
  const cdp = await chrome.attach(targetId, 30_000);
  await cdp.send("Page.enable");
  chrome.proxy.reading = given;
  await cdp.send("Page.navigate", { url: given });
  await until(() => chrome.proxy.refused.some((one) => one.what === `site.test:${other.port}`), 20_000);
  assert.deepEqual(chrome.proxy.refused.filter((one) => one.what === `site.test:${other.port}`).map(({ why }) => why), [`is on port ${other.port}, not 80 or 443`]);
  assert.equal(other.connections, 0, "nothing reached the other program");
});

test("a name whose DNS answer changes between two lookups is looked up once: every connection goes to the first answer, which the rule judged, and the browser's own lookup is never used", { skip: noBrowser || (process.platform === "win32" && "a shell script stands in for the browser") }, async (t) => {
  // The name's first answer is on the web, where a server of the test's
  // own stands for it (dialHere); its later answers would be this machine,
  // as would the browser's own lookup, where a program counts what reaches
  // it.
  const trap = await counting(t);
  const web = await serve((req, res) => res.writeHead(200, { "content-type": req.url.endsWith(".png") ? "image/png" : "text/html" }).end(req.url.endsWith(".png") ? pngOf(4, 4, () => [0, 0, 255]) : "<!doctype html><p>frame</p>"));
  t.after(() => web.server.close());
  const site = await serve((req, res) => res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)").replace("</body>", `<img src="http://rebind.test/a.png"><iframe src="http://rebind.test/frame"></iframe><img src="http://rebind.test/b.png"></body>`)));
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    site.server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const netLog = path.join(parent, "net.json");
  useRelay(t, parent, {}, [`--host-resolver-rules=MAP rebind.test 127.0.0.1:${trap.port}, ${KIT_RESOLVER_RULES}`, `--log-net-log=${netLog}`]);
  const dials = await dialHere(t, (host) => (host === "rebind.test" ? Number(new URL(web.origin).port) : null));
  let answers = 0;
  const found = t.mock.method(dns.promises, "lookup", async (host) => [{ address: host === "rebind.test" && answers++ ? "127.0.0.1" : "93.184.216.34", family: 4 }]);
  const { kit } = await makeKit(`${site.origin}/`, { dir: path.join(parent, "kit"), stores: false });
  assert.deepEqual(kit.logos.map((logo) => logo.file), ["logo-01.png"]);
  const rebound = dials.filter((one) => one.to === "rebind.test:80");
  assert.ok(rebound.length >= 1, dials.to().join(" "));
  for (const one of rebound) assert.deepEqual(one.handed, ["93.184.216.34"]);
  assert.equal(found.mock.calls.filter((call) => call.arguments[0] === "rebind.test").length, 1);
  assert.equal(trap.connections, 0, "the browser's own lookup was never used");
  assert.deepEqual(namesLookedUp(netLog), [], "the browser looked no name up itself");
});

test("a local site under development given as http://localhost:<port> is read through the kit's proxy with its own pictures, scripts and WebSocket, and so is the same site at 127.0.0.1", { skip: noBrowser }, async (t) => {
  const asked = [];
  const net = require("node:net");
  const site = await serve((req, res) => {
    asked.push(`${req.headers.host} ${req.url}`);
    if (req.url === "/app.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(`new WebSocket("ws://" + location.host + "/hot").onopen = () => fetch("/opened");`);
    if (req.url === "/opened") return res.writeHead(204).end();
    res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)").replace("</body>", `<img src="/pic.png"><script src="/app.js"></script></body>`));
  });
  // A WebSocket that opens, as a dev server's for its reloads.
  site.server.on("upgrade", (req, socket) => {
    asked.push(`${req.headers.host} upgrade ${req.url}`);
    const accept = crypto.createHash("sha1").update(`${req.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    socket.on("error", () => {});
  });
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    site.server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const port = new URL(site.origin).port;
  for (const host of ["localhost", "127.0.0.1"]) {
    asked.length = 0;
    const { kit } = await makeKit(`http://${host}:${port}/`, { dir: path.join(parent, host), stores: false });
    assert.equal(kit.url, `http://${host}:${port}/`);
    assert.deepEqual(kit.logos.map((logo) => logo.file), ["logo-01.png"], host);
    assert.deepEqual(withoutBusyNotes(kit.notes), [], host);
    for (const want of [`${host}:${port} /pic.png`, `${host}:${port} /app.js`, `${host}:${port} upgrade /hot`, `${host}:${port} /opened`]) assert.ok(asked.includes(want), `${want}: ${asked.join(", ")}`);
  }
  assert.ok(net.isIP("127.0.0.1"));
});

test("a local site whose page takes its styles and its logo from another port of this machine, as a dev server of assets serves them, is read without them, with no broken picture for a logo, and the kit's notes name what was not reached", { skip: noBrowser }, async (t) => {
  // The assets on a port of their own, which counts what it is asked, as
  // Vite's dev server serves a backend's styles and pictures.
  const assets = [];
  const other = await serve((req, res) => {
    assets.push(req.url);
    if (req.url.endsWith(".css")) return res.writeHead(200, { "content-type": "text/css" }).end("body { background: #073b4c; color: #ffd166; font-family: Georgia; }");
    res.writeHead(200, { "content-type": "image/svg+xml" }).end(svg("#ffd166", 300, 90));
  });
  const at = `localhost:${new URL(other.origin).port}`;
  const site = await serve((req, res) => res.writeHead(200, { "content-type": "text/html" }).end(`<!doctype html><html><head><title>Brightside</title><link rel="stylesheet" href="http://${at}/app.css"></head><body><header><a href="/"><img src="http://${at}/logo.svg" alt="Brightside logo"></a></header><main><h1>Brightside</h1><p>${"Words of the page. ".repeat(40)}</p></main></body></html>`));
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    site.server.close();
    other.server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const given = `http://localhost:${new URL(site.origin).port}/`;
  const { kit } = await makeKit(given, { dir: path.join(parent, "kit"), stores: false });
  assert.deepEqual(kit.logos, [], "the picture that did not load is no logo");
  assert.equal(fs.existsSync(path.join(parent, "kit", "logo-01.png")), false);
  const port = new URL(other.origin).port;
  // The browser asks for the two in either order.
  assert.equal(kit.notes[0], "No logo was found on the page itself.");
  assert.match(fs.readFileSync(path.join(parent, "kit", "BRAND.md"), "utf8"), /\nNo logo found on the page\. The icons and images below may still show it\.\n/);
  assert.deepEqual(withoutBusyNotes(kit.notes).slice(1).sort(), ["app.css", "logo.svg"].map((file) => `While easybrandkit read ${given}, the browser asked for http://${at}/${file}, which is on port ${port}, not 80 or 443: it was not reached.`));
  assert.deepEqual(assets, [], "the other port was asked nothing");
});

test("a picture whose load has failed shows no logo, and one still loading is taken as it stands", () => {
  // The function the kit asks an <img> mark in its own world (see
  // logos.js pictureShown), on what the browser says of the picture: made
  // from the same text in a context of its own, as the page's world has
  // none of this process's names.
  const shown = (picture) => vm.runInNewContext(`(${LOADED})`).call(picture);
  assert.equal(shown({ complete: true, naturalWidth: 0 }), false, "a picture the browser could not load or draw");
  assert.equal(shown({ complete: true, naturalWidth: 120 }), true);
  assert.equal(shown({ complete: false, naturalWidth: 0 }), true, "a picture still loading");
});

test("an address given with no scheme is read as https, and when that fails as a site that speaks plain http makes it fail, the last line says to give it with http://", { skip: noBrowser }, async (t) => {
  const site = await serve((req, res) => res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)")));
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    site.server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const port = new URL(site.origin).port;
  const read = `https://localhost:${port}/`;
  await assert.rejects(makeKit(`localhost:${port}`, { dir: path.join(parent, "kit"), stores: false }), (err) => err.message === `Could not open ${read}: net::ERR_SSL_PROTOCOL_ERROR. It was given with no http:// or https://, so it was read as https://: if the site speaks plain http, as a server under development often does, give it as http://localhost:${port}/.`);
  // Given with https:// itself, the address is as the user wrote it.
  await assert.rejects(makeKit(read, { dir: path.join(parent, "kit"), stores: false }), (err) => err.message === `Could not open ${read}: net::ERR_SSL_PROTOCOL_ERROR`);
  const { kit } = await makeKit(`http://localhost:${port}`, { dir: path.join(parent, "kit"), stores: false });
  assert.deepEqual(kit.logos.map((logo) => logo.file), ["logo-01.png"]);
  // What the browser says where the site closes the connection in its
  // handshake: the second on Windows.
  const chrome = require("../skills/easybrandkit/scripts/lib/chrome");
  const { openPage } = chrome;
  let errorText;
  t.mock.method(chrome, "openPage", async (...args) => {
    const cdp = await openPage(...args);
    const { send } = cdp;
    cdp.send = (name, ...rest) => (name === "Page.navigate" ? Promise.resolve({ errorText }) : send(name, ...rest));
    return cdp;
  });
  for (errorText of ["net::ERR_CONNECTION_CLOSED", "net::ERR_CONNECTION_ABORTED"]) {
    await assert.rejects(reloadedKit().makeKit(`localhost:${port}`, { dir: path.join(parent, "closed"), stores: false }), (err) => err.message === `Could not open ${read}: ${errorText}. It was given with no http:// or https://, so it was read as https://: if the site speaks plain http, as a server under development often does, give it as http://localhost:${port}/.`, errorText);
  }
});

test("the name of the address given is looked up by the kit's proxy, as every name: one not found is told as the browser tells it, and a site that takes no connection on either scheme as well", { skip: noBrowser }, async (t) => {
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  t.mock.method(dns.promises, "lookup", async (host) => {
    if (host === "gone.test") throw Object.assign(new Error("getaddrinfo ENOTFOUND gone.test"), { code: "ENOTFOUND" });
    return [{ address: "93.184.216.34", family: 4 }];
  });
  // closed.test takes no connection on either port.
  await dialHere(t, () => 9);
  const dir = path.join(parent, "kit");
  writeFiles(dir, EARLIER);
  const before = filesOf(dir);
  for (const url of ["https://gone.test/", "http://gone.test:8080/"]) {
    await assert.rejects(makeKit(url, { dir, stores: false }), (err) => err.message === `Could not open ${url}: net::ERR_NAME_NOT_RESOLVED` && err.earlierKit === dir, url);
  }
  await assert.rejects(makeKit("https://closed.test/", { dir, stores: false }), (err) => err.message === "Could not open https://closed.test/: net::ERR_CONNECTION_REFUSED" && err.earlierKit === dir);
  await assert.rejects(makeKit("http://closed.test:8080/", { dir, stores: false }), (err) => err.message === "Could not open http://closed.test:8080/: net::ERR_CONNECTION_REFUSED" && err.earlierKit === dir);
  assert.deepEqual(filesOf(dir), before);
});

test("a plain http site whose answers the browser takes though Node's strict reading does not is read through the kit's proxy, and one whose answer is not HTTP even so is told as that, with no https tried in its place", { skip: noBrowser }, async (t) => {
  const net = require("node:net");
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  // A server that answers each request with the page, its lines ended by a
  // line feed alone and a header folded, with a header name holding a
  // space when bad is set, as hand written servers and devices do.
  const page = brandPage("rgb(255,0,0)");
  const rawSite = async (bad) => {
    const server = net.createServer((socket) => {
      let held = "";
      socket.on("error", () => {});
      socket.on("data", (chunk) => {
        held += chunk.toString("latin1");
        for (let end = held.indexOf("\r\n\r\n"); end !== -1; end = held.indexOf("\r\n\r\n")) {
          const first = held.slice(0, held.indexOf("\r\n"));
          held = held.slice(end + 4);
          const body = / \/ /.test(first) ? page : "";
          socket.write(`HTTP/1.1 ${body ? 200 : 404} OK\nContent-Type: text/html\nX-Folded: a\n b\n${bad ? "X-Bad : v\n" : ""}Content-Length: ${Buffer.byteLength(body)}\n\n${body}`, "latin1");
        }
      });
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => server.close());
    return server.address().port;
  };
  const plain = await rawSite(false);
  const { kit } = await makeKit(`http://127.0.0.1:${plain}/`, { dir: path.join(parent, "kit"), stores: false });
  assert.deepEqual(kit.logos.map((logo) => logo.file), ["logo-01.png"]);
  // A public site on port 80 whose answer holds a header name with a space:
  // it answered, so its https address is not tried in its place.
  const bad = await rawSite(true);
  t.mock.method(dns.promises, "lookup", async () => [{ address: "93.184.216.34", family: 4 }]);
  const dials = await dialHere(t, (host, port) => (port === 80 ? bad : 9));
  await assert.rejects(makeKit("http://acme.test/", { dir: path.join(parent, "bad"), stores: false }), (err) => err.message === "Could not open http://acme.test/: net::ERR_INVALID_HTTP_RESPONSE");
  assert.ok(dials.to().includes("acme.test:80"), dials.to().join(" "));
  assert.ok(!dials.to().includes("acme.test:443"), "no https was tried in its place");
});

test("a proxy that HTTPS_PROXY or another such setting names is not used, and a run that cannot reach the address given says so, naming the setting; one that reaches it is read as before", { skip: noBrowser }, async (t) => {
  const net = require("node:net");
  // The proxy such a setting names, which counts what it is asked.
  let asked = 0;
  const named = net.createServer((socket) => {
    asked++;
    socket.destroy();
  });
  named.listen(0, "127.0.0.1");
  await once(named, "listening");
  t.after(() => named.close());
  const site = await serve((req, res) => res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)")));
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    site.server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const settings = ["https_proxy", "HTTPS_PROXY", "http_proxy", "HTTP_PROXY", "all_proxy", "ALL_PROXY"];
  setEnv(t, Object.fromEntries(settings.map((name) => [name, undefined])));
  t.mock.method(dns.promises, "lookup", async (host) => {
    if (["gone.test", "itunes.apple.com", "gone.local", "gone"].includes(host)) throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: "ENOTFOUND" });
    return [{ address: "93.184.216.34", family: 4 }];
  });
  await dialHere(t, () => 9);
  // Windows has one setting for the two spellings of its name, which the kit
  // finds by the first.
  const said = (name) => `easybrandkit does not use the proxy ${process.platform === "win32" ? name.toLowerCase() : name} names: its browser and its own requests connect to each site themselves, so on a network that reaches the web only through that proxy, no site can be read.`;
  // With no such setting, the last line is as it was.
  await assert.rejects(makeKit("https://gone.test/", { dir: path.join(parent, "kit"), stores: false }), (err) => err.message === "Could not open https://gone.test/: net::ERR_NAME_NOT_RESOLVED");
  process.env.HTTPS_PROXY = `http://user:secret@127.0.0.1:${named.address().port}`;
  await assert.rejects(makeKit("https://gone.test/", { dir: path.join(parent, "kit"), stores: false }), (err) => err.message === `Could not open https://gone.test/: net::ERR_NAME_NOT_RESOLVED. ${said("HTTPS_PROXY")}` && !err.message.includes("secret"));
  await assert.rejects(makeKit("https://closed.test/", { dir: path.join(parent, "kit"), stores: false }), (err) => err.message === `Could not open https://closed.test/: net::ERR_CONNECTION_REFUSED. ${said("HTTPS_PROXY")}`);
  // A store listing whose store cannot be reached is told the same way.
  const listing = "https://apps.apple.com/us/app/acme/id1234567890";
  await assert.rejects(makeKit(listing, { dir: path.join(parent, "kit") }), (err) => err.message === `${listing} could not be read: host itunes.apple.com could not be looked up. ${said("HTTPS_PROXY")}`);
  delete process.env.HTTPS_PROXY;
  // ALL_PROXY and all_proxy name such a proxy as well.
  for (const name of ["ALL_PROXY", "all_proxy"]) {
    process.env[name] = `socks5://127.0.0.1:${named.address().port}`;
    await assert.rejects(makeKit("https://gone.test/", { dir: path.join(parent, "kit"), stores: false }), (err) => err.message === `Could not open https://gone.test/: net::ERR_NAME_NOT_RESOLVED. ${said(name)}`, name);
    delete process.env[name];
  }
  process.env.http_proxy = `http://127.0.0.1:${named.address().port}`;
  setEnv(t, { MAKERSMCP_REFUSE_ADDRESSES: "192.0.2.1" });
  await assert.rejects(makeKit("https://gone.test/", { dir: path.join(parent, "kit"), stores: false }), (err) => err.message === `https://gone.test/ is on a host whose name could not be looked up, so no kit was made. ${said("http_proxy")}`);
  delete process.env.MAKERSMCP_REFUSE_ADDRESSES;
  // A site of this machine that takes no connection, as a server under
  // development that is not running, is no proxy's business.
  const gone = net.createServer();
  gone.listen(0, "127.0.0.1");
  await once(gone, "listening");
  const down = `http://127.0.0.1:${gone.address().port}/`;
  gone.close();
  await once(gone, "close");
  await assert.rejects(makeKit(down, { dir: path.join(parent, "kit"), stores: false }), (err) => err.message === `Could not open ${down}: net::ERR_CONNECTION_REFUSED`);
  // Nor is a site at a name under .local or of one label, as a server under
  // development on this machine's own network or a service of Docker
  // Compose, that takes no connection or is not found, whatever the lookup
  // here finds for it: such a name is not on the public internet by its
  // form either.
  for (const name of ["devbox.local", "devbox", "gone.local", "gone"]) {
    const local = `http://${name}:3000/`;
    const word = name.startsWith("gone") ? "NAME_NOT_RESOLVED" : "CONNECTION_REFUSED";
    await assert.rejects(makeKit(local, { dir: path.join(parent, "kit"), stores: false }), (err) => err.message === `Could not open ${local}: net::ERR_${word}`, name);
  }
  // A site it reaches is read, and the setting changes nothing there.
  const { kit } = await makeKit(`${site.origin}/`, { dir: path.join(parent, "kit"), stores: false });
  assert.deepEqual(kit.logos.map((logo) => logo.file), ["logo-01.png"]);
  assert.equal(asked, 0, "the proxy the setting names was asked nothing");
});

test("a browser that does not send every request through the kit's proxy, as one a program starts with switches of its own, is not used, and the site is not opened", { skip: noBrowser || (process.platform === "win32" && "a shell script stands in for the browser") }, async (t) => {
  let asked = 0;
  const site = await serve((req, res) => {
    asked++;
    res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)"));
  });
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    site.server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const dir = path.join(parent, "kit");
  writeFiles(dir, EARLIER);
  const before = filesOf(dir);
  const risk = "so no kit was made: a page could have it reach an address easybrandkit does not open without easybrandkit judging that address. Lift that policy, or point CHROME_PATH at the browser's own program or at another browser.";
  const policy = "as a Chrome policy (ProxyMode, ProxySettings or ProxyBypassList) or a program that starts it with switches of its own makes it do";
  // No proxy at all.
  useRelay(t, parent, {}, ["--no-proxy-server"]);
  await assert.rejects(makeKit(site.origin, { dir, stores: false }), (err) => err.message === `The browser does not send its requests through easybrandkit's proxy, ${policy}, ${risk}` && err.earlierKit === dir);
  // This machine's own addresses past it, as Chrome sends them unless it is
  // told otherwise.
  process.env.STAND_IN_ARGS = JSON.stringify(["--proxy-bypass-list=*.example"]);
  await assert.rejects(makeKit(site.origin, { dir, stores: false }), (err) => err.message === `The browser sends its requests for this machine's own addresses past easybrandkit's proxy, ${policy}, ${risk}` && err.earlierKit === dir);
  // A proxy it cannot reach.
  process.env.STAND_IN_ARGS = JSON.stringify(["--proxy-server=http://127.0.0.1:9"]);
  await assert.rejects(makeKit(site.origin, { dir, stores: false }), (err) => /^The browser could not connect to the proxy its requests go through \(net::ERR_PROXY_CONNECTION_FAILED\), so no kit was made\. easybrandkit gives it a proxy of its own at 127\.0\.0\.1:\d+: /.test(err.message) && err.earlierKit === dir);
  // WebRTC's switch left out: the profile's own setting holds its UDP to a
  // proxy's, and the site is read.
  process.env.STAND_IN_ARGS = "[]";
  process.env.STAND_IN_DROP = JSON.stringify(["--webrtc-ip-handling-policy"]);
  const { kit } = await makeKit(site.origin, { dir: path.join(parent, "dropped"), stores: false });
  assert.deepEqual(kit.logos.map((logo) => logo.file), ["logo-01.png"]);
  assert.ok(asked > 0, "the site was read");
  asked = 0;
  delete process.env.STAND_IN_DROP;
  // WebRTC's UDP, which goes around a proxy, turned back on.
  process.env.STAND_IN_ARGS = JSON.stringify(["--webrtc-ip-handling-policy=default"]);
  await assert.rejects(makeKit(site.origin, { dir, stores: false }), (err) => err.message === "The browser's WebRTC sends UDP past easybrandkit's proxy, as a Chrome policy (WebRtcIPHandling) or a program that starts it with switches of its own makes it do, so no kit was made: a page could have it send UDP to an address easybrandkit does not open without easybrandkit judging that address. Lift that policy, or point CHROME_PATH at the browser's own program or at another browser." && err.earlierKit === dir);
  assert.equal(asked, 0, "the site was not opened");
  assert.deepEqual(filesOf(dir), before);
});

// The kit's check that the browser sends its requests through the kit's
// proxy (see chrome.js throughProxy), with a stand-in for the browser that
// answers each of the check's asks as a case says (see ANSWERER). An
// address the browser answers with one of the five errors of a connection
// closed under it, and that the proxy did not see, is asked once more,
// and only what the proxy sees passes. An address the proxy saw passes
// however the browser answered it. A request that came to the proxy's port
// as an address of its own, which Chrome 155 answered with
// net::ERR_HTTP_RESPONSE_CODE_FAILURE there, any other error, a second
// failure and a datagram past the proxy end the run at once, in the words
// the run had for them before, with no address asked again.
test("the kit's check that the browser sends its requests through the kit's proxy asks an address once more when the browser closed that connection itself before the proxy saw it, and nothing else passes or is asked again", { skip: process.platform === "win32" && "a shell script stands in for the browser", timeout: 120_000 }, async (t) => {
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  const chromePath = process.env.CHROME_PATH;
  t.after(() => {
    if (chromePath === undefined) delete process.env.CHROME_PATH;
    else process.env.CHROME_PATH = chromePath;
    fs.rmSync(parent, { recursive: true, force: true });
  });
  useAnswerer(t, parent);
  const chrome = path.join(parent, "chrome");
  fs.writeFileSync(chrome, `#!/bin/sh\nexec ${ANSWER}\n`, { mode: 0o755 });
  process.env.CHROME_PATH = chrome;
  const asked = path.join(parent, "asked.log");
  process.env.STAND_IN_ASKED = asked;
  // A browser started for a run, the check's asks answered in turn as
  // navigate says and its WebRTC as webrtc says: how the start ended, and
  // the numbers of the check's addresses in the order they were asked. It
  // refuses to quit, so that the kit ends it at once.
  const check = async (navigate, webrtc = 0) => {
    fs.rmSync(asked, { force: true });
    process.env.STAND_IN_ANSWERS = JSON.stringify({ "Browser.close": "error", "Page.navigate": navigate, "Runtime.evaluate": webrtc });
    let ended = "used";
    try {
      await (await launch({ width: 800, height: 600 })).close();
    } catch (err) {
      ended = err.message;
    }
    const asks = fs.existsSync(asked) ? fs.readFileSync(asked, "utf8").trim().split("\n").map((url) => Number(url.slice(-1))) : [];
    return { ended, asks };
  };
  const risk = "so no kit was made: a page could have it reach an address easybrandkit does not open without easybrandkit judging that address. Lift that policy, or point CHROME_PATH at the browser's own program or at another browser.";
  const policy = "as a Chrome policy (ProxyMode, ProxySettings or ProxyBypassList) or a program that starts it with switches of its own makes it do";
  const notThrough = `The browser does not send its requests through easybrandkit's proxy, ${policy}, ${risk}`;
  const ownPast = `The browser sends its requests for this machine's own addresses past easybrandkit's proxy, ${policy}, ${risk}`;
  const noProxy = /^The browser could not connect to the proxy its requests go through \(net::ERR_PROXY_CONNECTION_FAILED\), so no kit was made\. easybrandkit gives it a proxy of its own at 127\.0\.0\.1:\d+: /;
  // Each of the five at the first ask of each address: that address is
  // asked once more, the proxy sees it, and the browser is used.
  for (const errorText of CLOSED_UNDER) {
    for (let n = 1; n <= 4; n++) {
      const told = await check([...Array(n - 1).fill(0), errorText, 0]);
      assert.deepEqual(told, { ended: "used", asks: [1, 2, 3, 4].flatMap((one) => (one === n ? [one, one] : [one])) }, `${errorText} at the first ask of address ${n}`);
    }
  }
  // A second failure with one of the five ends the run, as the proxy saw
  // nothing, in words that say the browser closed that connection itself
  // twice, not that a policy or a program sends its requests elsewhere,
  // which no browser that went past the proxy was seen to answer so. One
  // answered otherwise at the second ask is told by what it was answered
  // with, as a first failure is.
  const closedTwice = (errorText) => `easybrandkit could not check that the browser sends its requests through easybrandkit's proxy: the browser closed the connection of the check's request twice before the proxy saw it (${errorText}), as Chrome does when it builds its certificate verifier anew or when an address of this machine changes, so no kit was made. Try again.`;
  for (const [i, errorText] of CLOSED_UNDER.entries()) {
    const second = CLOSED_UNDER[(i + 1) % CLOSED_UNDER.length];
    assert.deepEqual(await check([errorText, second]), { ended: closedTwice(second), asks: [1, 1] }, `${errorText} then ${second} at address 1`);
    assert.deepEqual(await check([0, 0, errorText, second]), { ended: closedTwice(second), asks: [1, 2, 3, 3] }, `${errorText} then ${second} at address 3`);
  }
  assert.deepEqual(await check(["net::ERR_CONNECTION_CLOSED", "net::ERR_NAME_NOT_RESOLVED"]), { ended: notThrough, asks: [1, 1] });
  assert.deepEqual(await check([0, "net::ERR_NETWORK_CHANGED", "past:net::ERR_HTTP_RESPONSE_CODE_FAILURE"]), { ended: ownPast, asks: [1, 2, 2] });
  const unreached = await check(["net::ERR_CONNECTION_CLOSED", "net::ERR_PROXY_CONNECTION_FAILED"]);
  assert.match(unreached.ended, noProxy);
  assert.deepEqual(unreached.asks, [1, 1]);
  // The second ask of the first address waits for the proxy as the first
  // ask did: a browser whose connection to the proxy then gets no answer,
  // as behind a firewall that drops it, is told so once the proxy has had
  // no connection for 15 s.
  const started = Date.now();
  let timer;
  const deaf = await Promise.race([
    check(["net::ERR_CERT_VERIFIER_CHANGED", "never"]),
    new Promise((resolve) => (timer = setTimeout(() => resolve({ ended: "no end in 45 s: the second ask of the first address waited for the browser alone", asks: null }), 45_000))),
  ]).finally(() => clearTimeout(timer));
  assert.match(deaf.ended, /^The browser could not connect to the proxy its requests go through \(its connection to 127\.0\.0\.1:\d+ got no answer in 15 s\), so no kit was made\. /);
  assert.deepEqual(deaf.asks, [1, 1]);
  assert.ok(Date.now() - started >= 14_000, `told after ${Date.now() - started} ms`);
  // An address the proxy saw passes whatever the browser answered.
  assert.deepEqual(await check(["through:net::ERR_CONNECTION_CLOSED", 0]), { ended: "used", asks: [1, 2, 3, 4] });
  assert.deepEqual(await check([0, 0, 0, "through:net::ERR_NETWORK_CHANGED"]), { ended: "used", asks: [1, 2, 3, 4] });
  // A request that came past the proxy, to its port as an address of its
  // own, is not asked again.
  assert.deepEqual(await check([0, "past:net::ERR_HTTP_RESPONSE_CODE_FAILURE"]), { ended: ownPast, asks: [1, 2] });
  // Nor is an address answered with any other error.
  for (const [navigate, ended, asks] of [
    [["net::ERR_NAME_NOT_RESOLVED"], notThrough, [1]],
    [["net::ERR_EMPTY_RESPONSE"], notThrough, [1]],
    ...(process.platform === "darwin" ? [] : [[["net::ERR_CONNECTION_RESET"], notThrough, [1]]]),
    [[0, "net::ERR_ABORTED"], ownPast, [1, 2]],
    [[0, 0, 0, "net::ERR_CONNECTION_REFUSED"], ownPast, [1, 2, 3, 4]],
  ]) {
    assert.deepEqual(await check(navigate), { ended, asks }, navigate.join(" "));
  }
  const refused = await check(["net::ERR_PROXY_CONNECTION_FAILED"]);
  assert.match(refused.ended, noProxy);
  assert.deepEqual(refused.asks, [1]);
  // A datagram past the proxy ends the run once the four have passed.
  assert.deepEqual(await check(0, "udp"), { ended: "The browser's WebRTC sends UDP past easybrandkit's proxy, as a Chrome policy (WebRtcIPHandling) or a program that starts it with switches of its own makes it do, so no kit was made: a page could have it send UDP to an address easybrandkit does not open without easybrandkit judging that address. Lift that policy, or point CHROME_PATH at the browser's own program or at another browser.", asks: [1, 2, 3, 4] });
});

test("a run where the kit cannot listen for UDP on 127.0.0.1, which it checks the browser's WebRTC with, stops before the site is opened, and says why and what to do", { skip: noBrowser }, async (t) => {
  const dgram = require("node:dgram");
  let asked = 0;
  const site = await serve((req, res) => {
    asked++;
    res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)"));
  });
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    site.server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const dir = path.join(parent, "kit");
  writeFiles(dir, EARLIER);
  const before = filesOf(dir);
  let failing = null;
  const bind = dgram.Socket.prototype.bind;
  t.mock.method(dgram.Socket.prototype, "bind", function (...args) {
    if (!failing) return bind.apply(this, args);
    process.nextTick(() => this.emit("error", failing));
    return this;
  });
  for (const [err, said] of [
    [Object.assign(new Error("bind EMFILE 127.0.0.1"), { code: "EMFILE", errno: -numberOf("EMFILE"), syscall: "bind" }), "easybrandkit could not check that the browser's WebRTC sends no UDP past its proxy, as it could not listen for UDP on 127.0.0.1: too many open files (EMFILE), so no kit was made. This process has as many files open as it may: raise that limit, as ulimit -n does, and run it again."],
    [Object.assign(new Error("bind EPERM 127.0.0.1"), { code: "EPERM", errno: -numberOf("EPERM"), syscall: "bind" }), "easybrandkit could not check that the browser's WebRTC sends no UDP past its proxy, as it could not listen for UDP on 127.0.0.1: operation not permitted (EPERM), so no kit was made. Try again."],
  ]) {
    failing = err;
    await assert.rejects(makeKit(site.origin, { dir, stores: false }), (got) => got.message === said && got.earlierKit === dir, err.code);
  }
  assert.equal(asked, 0, "the site was not opened");
  assert.deepEqual(filesOf(dir), before);
});

// A port of this machine whose connections get no answer, as behind a
// firewall that drops them: a listener whose queue of connections is full,
// held by a process that takes none, so the system drops the next one.
async function noAnswerPort(t) {
  const net = require("node:net");
  const hold = `const s = require("net").createServer(); s.listen({ port: 0, host: "127.0.0.1", backlog: 1 }, () => { process.stdout.write(s.address().port + "\\n"); setTimeout(() => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 600000), 50); });`;
  const child = spawn(process.execPath, ["-e", hold], { stdio: ["ignore", "pipe", "ignore"] });
  t.after(() => child.kill("SIGKILL"));
  const [line] = await once(child.stdout, "data");
  const port = Number(String(line).trim());
  await new Promise((resolve) => setTimeout(resolve, 300));
  const queued = [];
  t.after(() => queued.forEach((one) => one.destroy()));
  for (let i = 0; i < 4; i++) queued.push(net.connect(port, "127.0.0.1").on("error", () => {}));
  await new Promise((resolve) => setTimeout(resolve, 300));
  return port;
}

test("a browser that connects to the kit's proxy at once but answers the kit's first check after more than 15 s, as on a busy machine, is not told as one that cannot connect to the proxy, and the site is read", { skip: noBrowser || (process.platform === "win32" && "a shell script stands in for the browser") }, async (t) => {
  const site = await serve((req, res) => res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)")));
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    site.server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  // The first address of the kit's check is the browser's first page: its
  // answer comes 16 s late, past the 15 s in which a browser that has not
  // connected to the proxy is told as one that cannot.
  useRelay(t, parent, { "Page.navigate": ["late", "pass"] });
  const started = Date.now();
  const { kit } = await makeKit(`${site.origin}/`, { dir: path.join(parent, "kit"), stores: false });
  assert.ok(Date.now() - started >= 16_000, `${Date.now() - started} ms: the check's first answer came late`);
  assert.deepEqual(kit.logos.map((logo) => logo.file), ["logo-01.png"]);
});

test("a browser whose connection to the kit's proxy gets no answer, as behind a firewall that drops it, ends the run within seconds of its first request, in the words for a proxy it cannot connect to", { skip: noBrowser || (process.platform === "win32" && "a shell script stands in for the browser") || (process.platform !== "linux" && "a full queue of connections is dropped on Linux") }, async (t) => {
  let asked = 0;
  const site = await serve((req, res) => {
    asked++;
    res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)"));
  });
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    site.server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const port = await noAnswerPort(t);
  useRelay(t, parent, {}, [`--proxy-server=http://127.0.0.1:${port}`]);
  const started = Date.now();
  await assert.rejects(makeKit(site.origin, { dir: path.join(parent, "kit"), stores: false, timeLimit: 90_000 }), (err) => /^The browser could not connect to the proxy its requests go through \((net::ERR_TIMED_OUT|its connection to 127\.0\.0\.1:\d+ got no answer in 15 s)\), so no kit was made\. easybrandkit gives it a proxy of its own at 127\.0\.0\.1:\d+: let the browser connect to 127\.0\.0\.1, which a firewall of this machine can keep it from/.test(err.message));
  assert.ok(Date.now() - started < 60_000, `${Date.now() - started} ms`);
  assert.equal(asked, 0, "the site was not opened");
});
