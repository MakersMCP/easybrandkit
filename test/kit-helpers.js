"use strict";

// What the tests of the kit end to end (the kit-*.test.js files) share: the
// pages and servers they serve, the stand-in browsers with the answerer and
// the relay they run, and the CLI's runs. They were one file, kit.test.js,
// whose tests ran one after another; split by what they look at, the files
// run side by side.

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const dns = require("node:dns");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const { spawn, spawnSync } = require("node:child_process");
const { once } = require("node:events");
const { findChrome, openPage, tempOf, STAND_INS } = require("../skills/easybrandkit/scripts/lib/chrome");
const { setTimeLimit } = require("../skills/easybrandkit/scripts/lib/time");
const dialLib = require("../skills/easybrandkit/scripts/lib/dial");

const CLI = path.resolve(__dirname, "../skills/easybrandkit/scripts/easybrandkit.js");

// A value written into a shell script as one word, whatever it holds, as a
// temp folder's path with a space, a quote or a $ in it: in single quotes,
// each quote in it closed, escaped and opened again.
const sh = (value) => `'${String(value).replace(/'/g, "'\\''")}'`;

// Minimal PNG writer: 8-bit RGB, each row unfiltered.
function pngOf(width, height, color) {
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const byte of buf) {
      c ^= byte;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, "ascii");
    data.copy(out, 8);
    out.writeUInt32BE(crc(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const raw = Buffer.alloc(height * (width * 3 + 1));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) Buffer.from(color(x, y)).copy(raw, y * (width * 3 + 1) + 1 + x * 3);
  }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

async function serve(handler) {
  const server = http.createServer(handler).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

// Minimal PNG reader for 8-bit RGB/RGBA, non-interlaced (what Chrome writes).
function readPng(file) {
  const buf = fs.readFileSync(file);
  let pos = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString("ascii", pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      channels = data[9] === 6 ? 4 : 3;
    } else if (type === "IDAT") idat.push(data);
    pos += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const pixels = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x];
      const a = x >= channels ? pixels[y * stride + x - channels] : 0;
      const b = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const c = x >= channels && y > 0 ? pixels[(y - 1) * stride + x - channels] : 0;
      let p = v;
      if (filter === 1) p = v + a;
      else if (filter === 2) p = v + b;
      else if (filter === 3) p = v + ((a + b) >> 1);
      else if (filter === 4) {
        const pa = Math.abs(b - c);
        const pb = Math.abs(a - c);
        const pc = Math.abs(a + b - 2 * c);
        p = v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      }
      pixels[y * stride + x] = p & 0xff;
    }
  }
  return { width, height, pixel: (x, y) => [...pixels.subarray(y * stride + x * channels, y * stride + x * channels + 3)] };
}

const svg = (fill, w, h) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${fill}"/></svg>`;

// Every file and folder in dir, hidden ones too, each file with a hash of its
// bytes: what a run left there.
function filesOf(dir) {
  const found = [];
  const walk = (at, rel) => {
    for (const entry of fs.readdirSync(at, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const name = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        found.push(`${name}/`);
        walk(path.join(at, entry.name), name);
      } else {
        found.push(`${name} ${crypto.createHash("sha1").update(fs.readFileSync(path.join(at, entry.name))).digest("hex")}`);
      }
    }
  };
  if (fs.existsSync(dir)) walk(dir, "");
  return found;
}

function writeFiles(dir, files) {
  for (const [file, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), body);
  }
}

// A folder below dir whose path has n bytes, in names of 200 at most.
function deepIn(dir, n) {
  let at = dir;
  for (let left = n - Buffer.byteLength(at); left > 0; left = n - Buffer.byteLength(at)) at += `/${"d".repeat(left > 401 ? 200 : left > 201 ? Math.floor(left / 2) - 1 : left - 1)}`;
  if (Buffer.byteLength(at) !== n) throw new Error(`${dir} is too deep for a folder of ${n} bytes below it`);
  fs.mkdirSync(at, { recursive: true, mode: 0o700 });
  return at;
}

// A temp folder of the test's own, for what a run leaves there, short enough
// for the socket Chrome keeps in it on macOS, whose path holds 104 bytes:
// null, and the temp files not checked, when the system's temp folder is too
// deep for one.
function ownTemp(t) {
  const temp = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "t"));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  if (process.platform === "darwin" && path.join(temp, "com.google.Chrome.XXXXXX", "SingletonSocket").length > 103) {
    t.diagnostic(`${temp} is too deep for Chrome's socket, so what the browser leaves in the temp folder is not checked`);
    return null;
  }
  return temp;
}

// The same, one that on macOS the browser is given as its own temp folder too,
// so what it leaves there is seen: on Linux it is given its profile there,
// which goes with all it holds (see chrome.js tempOf). null, and nothing
// checked, when the system's temp folder is too deep for one. Of the mode 700, as in each temp folder a test
// makes: one that a umask of 002 leaves open to its group is one where others
// may change names (temp.js), which test/temp-shared.test.js looks at.
const inProfile = STAND_INS;
function sharedTemp(t) {
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "t"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const temp = path.join(parent, "s".repeat(Math.max(1, 40 - Buffer.byteLength(parent) - 1)));
  fs.mkdirSync(temp, { mode: 0o700 });
  if ((inProfile || tempOf(path.join(temp, "easybrandkit-chrome-XXXXXX"), temp).TMPDIR === temp) && !(process.platform === "darwin" && path.join(temp, "com.google.Chrome.XXXXXX", "SingletonSocket").length > 103)) return temp;
  t.diagnostic(`${temp} is too deep for the browser to make its own folders in it, so what it leaves there is not checked`);
  return null;
}

// The CLI's answer, and how long its process went on after it printed it.
// cwd: the folder it starts in, this process's where none is given.
function runCli(args, env, { cwd } = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, ...args], { env, cwd, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let printedAt = 0;
    child.stdout.on("data", (chunk) => {
      printedAt = Date.now();
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("close", (code) => resolve({ code, stdout, stderr, lingered: Date.now() - printedAt }));
  });
}

// An earlier kit as a run leaves it, with facts and two files of the user's own.
const EARLIER = {
  "brand.json": JSON.stringify({ version: 1, logos: [{ file: "logo-01.png", svg: "logo-01.svg" }, { file: "logo-02.png" }], screenshots: [{ file: "screen-01.png" }], card: { file: "card.png" } }),
  "BRAND.md": "# Acme brand kit\n",
  "_brand.yml": "meta:\n  name: Acme\n",
  "logo-01.png": "png",
  "logo-01.svg": "<svg/>",
  "logo-02.png": "png",
  "screen-01.png": "png",
  "card.png": "png",
  "FACTS.md": "# Acme facts\n",
  "facts.json": "{}",
  "pages/home.md": "home",
  "pages/mine.txt": "mine",
  "notes.txt": "mine",
};

// Stands in for the browser's end of its DevTools pipe, for the stand-in
// browsers of the tests: it reads the calls on file descriptor 3 and answers
// on 4, as Chrome does with --remote-debugging-pipe. STAND_IN_ANSWERS says
// how, as JSON: for a method, "never", "error", "exit" (answer, then end), a
// delay in ms, or a list of these for its calls in turn, the last of them for
// all calls after; any other call is answered at once. STAND_IN_LOG names a
// file each call's method is added to, with " session" after one sent to a
// tab. A page it is told to open is asked for through the proxy its arguments
// name, as a browser asks for it, and the call answered once that is done.
// For a Page.navigate a rule can also be the browser's error text, as
// "net::ERR_CONNECTION_CLOSED": the page is not asked for, as when the
// browser's own connection was closed before it reached the proxy, and the
// call is answered with that text; "through:" and the text, for a page asked
// for through the proxy and then answered with it; or "past:" and the text,
// for one asked of the proxy's port as an address of its own, as a browser
// that goes past the proxy asks it. A Runtime.evaluate whose rule is "udp"
// sends a datagram to the STUN port its expression names before it is
// answered, as a browser whose WebRTC sends UDP past the proxy does.
// STAND_IN_ASKED names a file the address of each Page.navigate is added to.
// Each Page.navigate is told as a request the tab sends
// (Network.requestWillBeSent) as it comes, also one never answered, as a
// browser tells the request of a navigation it starts. It reads its calls as
// a socket, which its process can end beside: read as a file, on Node 22,
// the read waited in a thread that process.exit waits for, so "exit" ended
// nothing, and each close of a stand-in waited the kit's 9 s for a browser
// to quit before the kit killed it.
const ANSWERER = `"use strict";
const dgram = require("dgram");
const fs = require("fs");
const http = require("http");
const rules = JSON.parse(process.env.STAND_IN_ANSWERS || "{}");
const log = process.env.STAND_IN_LOG;
const proxied = process.argv.find((arg) => arg.startsWith("--proxy-server="));
const proxy = proxied ? new URL(proxied.slice("--proxy-server=".length)) : null;
const results = { "Browser.getVersion": { product: "StandIn/1", userAgent: "StandIn/1" }, "Target.createTarget": { targetId: "x" }, "Target.attachToTarget": { sessionId: "s" } };
const out = fs.createWriteStream(null, { fd: 4 });
const asked = {};
let rest = "";
new (require("net").Socket)({ fd: 3, readable: true, writable: false }).on("data", (chunk) => {
  const parts = (rest + chunk).split("\\0");
  rest = parts.pop();
  for (const part of parts) {
    const { id, method, sessionId, params } = JSON.parse(part);
    if (log) fs.appendFileSync(log, method + (sessionId ? " session" : "") + "\\n");
    if (method === "Page.navigate" && process.env.STAND_IN_ASKED) fs.appendFileSync(process.env.STAND_IN_ASKED, String(params && params.url) + "\\n");
    const rule = [].concat(method in rules ? rules[method] : 0);
    asked[method] = (asked[method] || 0) + 1;
    if (method === "Page.navigate") out.write(JSON.stringify({ method: "Network.requestWillBeSent", sessionId, params: { requestId: "r" + asked[method], loaderId: "r" + asked[method], type: "Document", frameId: "x", request: { url: String(params && params.url) } } }) + "\\0");
    const now = rule[Math.min(asked[method], rule.length) - 1];
    if (now === "never") continue;
    // It preloads no page, as a browser started with the kit's profile does.
    if (method === "Preload.enable" && now !== "error") out.write(JSON.stringify({ method: "Preload.preloadEnabledStateUpdated", sessionId, params: { disabledByPreference: true } }) + "\\0");
    const said = typeof now === "string" && /^(through:|past:)?net::/.test(now) ? now : "";
    const errorText = said.replace(/^(through|past):/, "");
    const reply = () => out.write(JSON.stringify(now === "error" ? { id, error: { code: -32000, message: "Not allowed" } } : { id, result: errorText ? { frameId: "x", loaderId: "l", errorText } : results[method] || {} }) + "\\0", () => now === "exit" && process.exit(0));
    const opens = method === "Page.navigate" && proxy && params && /^https?:/.test(String(params.url || "")) && !said.startsWith("net::");
    const stun = now === "udp" && /stun:127\\.0\\.0\\.1:(\\d+)/.exec(String(params && params.expression));
    if (stun) {
      const udp = dgram.createSocket("udp4");
      udp.send("stand-in", Number(stun[1]), "127.0.0.1", () => {
        udp.close();
        reply();
      });
      continue;
    }
    const answer = !opens ? reply : () => {
      const page = new URL(params.url);
      const req = http.request({ host: proxy.hostname.replace(/^\\[|\\]$/g, ""), port: proxy.port, path: said.startsWith("past:") ? page.pathname + page.search : params.url, headers: { host: page.host }, agent: false }, (res) => {
        res.resume();
        res.on("end", reply);
        res.on("error", reply);
      });
      req.on("error", reply);
      req.end();
    };
    if (typeof now === "number" && now > 0) setTimeout(answer, now);
    else answer();
  }
});
`;

// The answerer above, for the stand-in browsers of a test: written into dir,
// and named by STAND_IN_NODE and STAND_IN_ANSWERER, which the stand-ins run.
// STAND_IN_ANSWERS, STAND_IN_LOG and STAND_IN_ASKED start unset.
function useAnswerer(t, dir) {
  const file = path.join(dir, "answerer.js");
  fs.writeFileSync(file, ANSWERER);
  const names = ["STAND_IN_NODE", "STAND_IN_ANSWERER", "STAND_IN_ANSWERS", "STAND_IN_LOG", "STAND_IN_ASKED"];
  const env = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  t.after(() => {
    for (const [name, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  Object.assign(process.env, { STAND_IN_NODE: process.execPath, STAND_IN_ANSWERER: file });
  delete process.env.STAND_IN_ANSWERS;
  delete process.env.STAND_IN_LOG;
  delete process.env.STAND_IN_ASKED;
}

// What a stand-in runs to answer on its pipe, with its own arguments, which
// name its profile as a browser's processes do.
const ANSWER = `"$STAND_IN_NODE" "$STAND_IN_ANSWERER" "$@"`;

// A page with a header logo, and a footer logo when given its color.
const brandPage = (header, footer) => `<!doctype html><html><head><title>Acme</title><style>
    body{margin:0;background:#fff} header{height:60px;display:flex;align-items:center;padding-left:20px}
    main{height:1400px} footer{height:200px;background:rgb(29,36,62);display:flex;align-items:center;padding-left:20px}
  </style></head><body>
  <header><a href="/">${svg(header, 120, 30)}</a></header><main><h1>Acme</h1></main>
  ${footer ? `<footer><a href="/">${svg(footer, 140, 36)}</a></footer>` : ""}
  </body></html>`;
const BOT_CHECK = `<!doctype html><html><head><title>Human Verification</title><script src="/awswaf/challenge.js"></script></head><body><h1>Confirm you are human</h1></body></html>`;

// An address a page asks for that is answered when the test says so, for a
// page that moves on at a step of the run the test picks: whichever comes
// first, the page's request or the test's word.
function held() {
  let waiting = null;
  let released = false;
  return {
    ask(res) {
      if (released) res.writeHead(200).end();
      else waiting = res;
    },
    release() {
      released = true;
      if (waiting) waiting.writeHead(200).end();
      waiting = null;
    },
    reset() {
      released = false;
      waiting = null;
    },
  };
}

// Every connection of a run, the kit's proxy's and the kit's own requests',
// goes to the addresses the kit's own lookup judged (see lib/dial.js), which
// the lookups the tests mock put on the public internet. Here a name of
// the test's own (names, every name under .test by default) stands for a
// server of the test's own on this machine: each connection to one goes to
// 127.0.0.1, on the port at gives for its name and port, the port asked by
// default, as a browser with --host-resolver-rules=MAP *.test 127.0.0.1
// went; "close" for a server that takes the connection and closes it with
// no answer once it was asked something, as a site down on that port (macOS
// tells a connection closed before it is read as reset), and 9 where nothing
// listens.
// This machine's own names, as localhost, and an IP address are connected
// to at the address the attempt is for; any other name the proxy is asked
// for goes to port 9, so that none reaches a server of the test's. dials
// keeps each attempt as host:port, and the address it was for, none for a
// host that is an IP address.
async function dialHere(t, at = () => null, names = /(^|\.)test$/) {
  const net = require("node:net");
  const closing = net.createServer((socket) => socket.on("error", () => {}).once("data", () => socket.destroy()));
  closing.listen(0, "127.0.0.1");
  await once(closing, "listening");
  t.after(() => closing.close());
  const dials = [];
  t.mock.method(dialLib.wire, "dial", (address, port, name) => {
    dials.push({ to: `${name}:${port}`, handed: name === address ? [] : [address] });
    if (net.isIP(name) || /(^|\.)localhost$/i.test(name)) return net.connect({ host: address, port });
    const to = names.test(name) ? at(name, port) || port : 9;
    return net.connect({ host: "127.0.0.1", port: to === "close" ? closing.address().port : to });
  });
  return Object.assign(dials, { to: () => dials.map((one) => one.to) });
}

// A server that counts each connection to it, and each request, as an
// address the run must not reach would.
async function counting(t) {
  const site = { connections: 0, asked: [] };
  const served = await serve((req, res) => {
    site.asked.push(req.url);
    res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(0,128,0)"));
  });
  served.server.on("connection", () => site.connections++);
  t.after(() => served.server.close());
  return Object.assign(site, { origin: served.origin, port: new URL(served.origin).port });
}

// openssl, which makes the certificate of a test site served over https.
const openssl = spawnSync("openssl", ["version"], { encoding: "utf8" }).status === 0;

// What the browser answers for an address whose connection was closed under
// it before anything came, by the browser itself: as it builds its
// certificate verifier anew, or as an address of the machine changes; or by
// the site in its handshake, which on Windows is the fifth of them and on macOS
// the sixth (see CLOSED_UNDER in chrome.js).
const CLOSED_UNDER = ["net::ERR_CONNECTION_CLOSED", "net::ERR_SOCKET_NOT_CONNECTED", "net::ERR_CERT_VERIFIER_CHANGED", "net::ERR_NETWORK_CHANGED", "net::ERR_CONNECTION_ABORTED", ...(process.platform === "darwin" ? ["net::ERR_CONNECTION_RESET"] : [])];

// A turn of the event loop, in which navigate goes on with what it was
// answered or told.
const turn = () => new Promise((resolve) => setImmediate(resolve));

// A tab that navigate opens address in, standing in for the browser's. The
// kit's own openPage sets it up, as for a browser that preloads nothing, so
// that the kit's own watch of the tab keeps what its page came from
// (cdp.answer). The test answers each Page.navigate (reply, noAnswer) and
// has the browser tell what it would (tell). A call that is not one of the
// setup's, Page.navigate of address or Page.getNavigationHistory fails, in
// words that name it, and so does a third Page.navigate; each is kept in
// unexpected, but for a call a test answers itself (answers, by method).
// open() starts navigate: outcome is how it ended, { now } or { error },
// and ended whether it has; sent is the calls since, and given each
// Page.navigate's time to answer. errorPage() has Chrome's error page for a
// try come into the tab, standing for address or the address given, which
// a second try waits for. histories are the answers of the next
// Page.getNavigationHistory calls, an Error for a call that fails and a
// promise for one answered when it settles, before the tab's usual one: the
// page at address after about:blank.
async function openingTab(address, { proxy = null } = {}) {
  const { navigate } = require("../skills/easybrandkit/scripts/lib/chrome");
  const listeners = {};
  const waiting = [];
  const setup = {
    "Preload.enable": {},
    "Preload.disable": {},
    "Page.enable": {},
    "Page.addScriptToEvaluateOnNewDocument": { identifier: "1" },
    "Target.setAutoAttach": {},
    "Page.getFrameTree": { frameTree: { frame: { id: "main", loaderId: "blank", url: "about:blank" } } },
    "Network.enable": {},
    "Emulation.setDeviceMetricsOverride": {},
    "Browser.getVersion": { userAgent: "Mozilla/5.0 Chrome/155.0.0.0" },
    "Page.getNavigationHistory": { currentIndex: 1, entries: [{ url: "about:blank" }, { url: address }] },
  };
  const tell = (method, params = {}) => {
    for (const listener of listeners[method] || []) listener(params);
  };
  const tab = {
    sent: [],
    given: [],
    unexpected: [],
    histories: [],
    answers: {},
    ended: false,
    tell,
    closed: new Promise(() => {}),
    on(method, listener) {
      (listeners[method] ||= []).push(listener);
    },
    send(method, params = {}, timeoutMs) {
      tab.sent.push(method);
      if (method === "Preload.enable") tell("Preload.preloadEnabledStateUpdated", { disabledByPreference: true });
      if (method === "Page.getNavigationHistory" && tab.histories.length) {
        const history = tab.histories.shift();
        return history instanceof Error ? Promise.reject(history) : Promise.resolve(history);
      }
      if (method in setup) return Promise.resolve(setup[method]);
      if (method in tab.answers) return tab.answers[method](params);
      if (method === "Page.navigate" && params.url === address && tab.given.length < 2) {
        tab.given.push(timeoutMs);
        return new Promise((resolve, reject) => waiting.push({ resolve, reject }));
      }
      const what = method === "Page.navigate" ? `a Page.navigate of ${params.url} after ${tab.given.length}` : method;
      tab.unexpected.push(what);
      return Promise.reject(new Error(`the stand-in tab was not to get ${what}`));
    },
    async reply(errorText = "", loaderId = `try${tab.given.length}`) {
      if (!waiting.length) assert.fail(`no Page.navigate waits for an answer; sent: ${tab.sent.join(", ")}`);
      waiting.shift().resolve({ frameId: "main", loaderId, ...(errorText ? { errorText } : {}), isDownload: false });
      await turn();
    },
    async noAnswer() {
      waiting.shift().reject(Object.assign(new Error("Page.navigate timed out"), { timedOut: true }));
      await turn();
    },
    // Chrome's error page for the navigation of loaderId comes into the
    // tab, by default for the try answered last, standing for the address
    // that failed (unreachable).
    async errorPage(loaderId = `try${tab.given.length}`, unreachable = address) {
      tell("Page.frameNavigated", { frame: { id: "main", loaderId, url: "chrome-error://chromewebdata/", unreachableUrl: unreachable } });
      await turn();
    },
    open() {
      tab.sent.length = 0;
      tab.outcome = navigate(tab, address).then(
        (now) => ({ now }),
        (error) => ({ error }),
      );
      tab.outcome.then(() => (tab.ended = true));
      return tab;
    },
  };
  await openPage({ newTab: async () => "main", attach: async () => tab, proxy }, { width: 800, height: 600 });
  return tab;
}

// The page of the tab's main frame comes, as the browser tells it: its
// document's request and answer, and its commit.
function pageComes(tab, address, loaderId) {
  tab.tell("Network.requestWillBeSent", { requestId: loaderId, loaderId, type: "Document", frameId: "main", request: { url: address } });
  tab.tell("Network.responseReceived", { requestId: loaderId, type: "Document", frameId: "main", response: { status: 200, url: address } });
  tab.tell("Page.frameNavigated", { frame: { id: "main", loaderId, url: address } });
}

// A site of its own names, which the lookup puts on a public address and the
// kit's proxy reaches here (see dialHere): its pages over http, by host and
// path, and the files they take from cdn.test over https, served by a server
// of the test's own, or, when cut, taken and closed at once, which the
// browser tells as net::ERR_CONNECTION_CLOSED. A page that asks its own
// site for /errored, as the loaders of some pages in the tests do when a file
// did not load, ends the cut, and the site answers it with no content; held,
// the site answers it, and ends the cut, only once release() is called. A
// file given as a function answers by what it is asked: the request's body.
// A file given with endFrom: n is taken and has its connection ended with
// no answer from its nth request on, as asked counts them, and is served
// with no-store, so that the browser asks cdn.test for it again rather than
// take the copy it has.
// Resolves to { cut(on), hold(on), release(), asked, posted, errored }: what
// cdn.test was asked for, the bodies posted to it, and how many times a
// page asked for /errored.
async function cdnSite(t, parent, pages, files) {
  const https = require("node:https");
  const made = spawnSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", "key.pem", "-out", "cert.pem", "-days", "2", "-subj", "/CN=cdn.test", "-addext", "subjectAltName=DNS:cdn.test"], { cwd: parent, encoding: "utf8" });
  assert.equal(made.status, 0, made.stderr);
  let cut = false;
  let holding = false;
  const held = [];
  const seen = { asked: [], posted: [], errored: 0 };
  const site = await serve((req, res) => {
    if (req.url === "/errored") {
      seen.errored += 1;
      const answer = () => {
        cut = false;
        res.writeHead(204).end();
      };
      return holding ? held.push(answer) : answer();
    }
    const page = pages[`${req.headers.host}${req.url}`];
    if (!page) return res.writeHead(404).end();
    res.writeHead(200, { "content-type": "text/html" }).end(page);
  });
  t.after(() => site.server.close());
  const cdn = https.createServer({ key: fs.readFileSync(path.join(parent, "key.pem")), cert: fs.readFileSync(path.join(parent, "cert.pem")) }, (req, res) => {
    seen.asked.push(req.url);
    const file = files[req.url];
    if (!file) return res.writeHead(404).end();
    if (file.endFrom && seen.asked.filter((one) => one === req.url).length >= file.endFrom) return req.socket.destroy();
    if (typeof file !== "function") return res.writeHead(200, { "content-type": file.type, "access-control-allow-origin": "*", ...(file.endFrom ? { "cache-control": "no-store" } : {}) }).end(file.body);
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      seen.posted.push(body);
      const { type, body: answer } = file(body);
      res.writeHead(200, { "content-type": type, "access-control-allow-origin": "*" }).end(answer);
    });
  });
  cdn.listen(0, "127.0.0.1");
  await once(cdn, "listening");
  t.after(() => cdn.close());
  await dialHere(t, (host) => (host === "cdn.test" ? (cut ? "close" : cdn.address().port) : site.server.address().port));
  useRelay(t, parent, {}, ["--ignore-certificate-errors"]);
  t.mock.method(dns.promises, "lookup", async () => [{ address: "93.184.216.34", family: 4 }]);
  return Object.assign(seen, {
    cut: (on) => (cut = on),
    hold: (on) => (holding = on),
    release: () => {
      holding = false;
      while (held.length) held.shift()();
    },
  });
}

// kit.js loaded afresh, for what the test has mocked of the modules it takes
// its functions from.
function reloadedKit() {
  const file = require.resolve("../skills/easybrandkit/scripts/lib/kit");
  const loaded = require.cache[file];
  delete require.cache[file];
  const reloaded = require(file);
  require.cache[file] = loaded;
  return reloaded;
}

// A short time limit for a run, set once its browser is up and its first
// page is being opened, where makeKit's own, set as the run starts, also
// has to cover the browser's start and the kit's checks of it before any
// page, which on a busy machine can take most of a short limit. Gives the
// log option of makeKit that sets it.
function limitFromOpening(ms) {
  let set = false;
  return (line) => {
    if (set || !line.startsWith("Opening ")) return;
    set = true;
    setTimeLimit(ms);
  };
}

// kit.js with a browser tab whose calls of method time out, for the first
// stalled tabs opened or for all: a real wait for one takes half a minute.
function withStalledTab(t, method, stalled = Infinity) {
  const chrome = require("../skills/easybrandkit/scripts/lib/chrome");
  const realOpen = chrome.openPage;
  let opened = 0;
  t.mock.method(chrome, "openPage", async (...args) => {
    const cdp = await realOpen(...args);
    if (++opened > stalled) return cdp;
    const send = cdp.send;
    cdp.send = (name, ...rest) => (name === method ? Promise.reject(Object.assign(new Error(`${name} timed out`), { timedOut: true })) : send(name, ...rest));
    return cdp;
  });
  return reloadedKit().makeKit;
}

// A program of this machine that counts each connection to it over TCP,
// and each UDP packet to the same port, as an address the run must not
// reach would.
async function countingBoth(t) {
  const net = require("node:net");
  const dgram = require("node:dgram");
  const program = { connections: 0, packets: 0 };
  // UDP first, on a port the system picks, then TCP on that same port, with
  // another port when another program holds that one for TCP: a bind of
  // either that fails is told, not waited for.
  for (let tries = 1; ; tries++) {
    const udp = dgram.createSocket("udp4");
    const unbound = await new Promise((resolve) => {
      udp.once("error", resolve);
      udp.bind(0, "127.0.0.1", () => resolve(null));
    });
    if (unbound) throw unbound;
    const port = udp.address().port;
    const tcp = net.createServer((socket) => {
      program.connections++;
      socket.on("error", () => {});
      socket.destroy();
    });
    const unheard = await new Promise((resolve) => {
      tcp.once("error", resolve);
      tcp.listen(port, "127.0.0.1", () => resolve(null));
    });
    if (unheard) {
      udp.close();
      if (unheard.code === "EADDRINUSE" && tries < 20) continue;
      throw unheard;
    }
    udp.on("message", () => program.packets++);
    udp.on("error", () => {});
    t.after(() => {
      tcp.close();
      udp.close();
    });
    return Object.assign(program, { port });
  }
}

// Waits until has() holds, a few seconds at most.
async function until(has, ms = 20_000) {
  for (const end = Date.now() + ms; !has() && Date.now() < end; ) await new Promise((resolve) => setTimeout(resolve, 100));
}

// Stands in for the browser between the kit and a real one: it starts the
// browser STAND_IN_BROWSER names with its own arguments and passes the calls
// on the pipe to it, and its answers back. STAND_IN_RELAY says, as JSON,
// what becomes of a method's calls: "drop", as a browser too busy to answer
// them, "rename", as one that does not know them and answers so, "end", as
// one that ends when it is sent one, the relay with it at once, as its own
// exit would wait for its read of the kit's pipe, "silent", as one that
// answers them and does nothing, the relay answering each in its place,
// "late", as one that answers them 16 s after the browser did, as a busy
// machine can, or "pass", or a list of these for its calls in turn, the
// last of them for all calls after. Where a rule says "silent" or "late",
// the browser's own messages are passed on whole, one by one, so that an
// answer of the relay's comes between two of them.
// STAND_IN_ARGS, a JSON list, is added to the browser's arguments, and an
// argument that starts with one of STAND_IN_DROP, a JSON list, is left out,
// as a program that starts the browser with switches of its own can do.
// STAND_IN_LOCAL_STATE, when given, is written into the profile as the
// browser's Local State before the browser starts, as a program that starts
// it with settings of its own can do.
// STAND_IN_LOG names a file each call's method is added to, with " session"
// after one sent to a tab, and STAND_IN_ASKED one the address of each
// Page.navigate is added to, before the browser gets the call.
const RELAY = `"use strict";
const fs = require("fs");
const { spawn } = require("child_process");
const rules = JSON.parse(process.env.STAND_IN_RELAY || "{}");
const log = process.env.STAND_IN_LOG;
const counts = {};
const dropped = JSON.parse(process.env.STAND_IN_DROP || "[]");
const args = [...process.argv.slice(2).filter((arg) => !dropped.some((start) => arg.startsWith(start))), ...JSON.parse(process.env.STAND_IN_ARGS || "[]")];
const profile = (args.find((arg) => arg.startsWith("--user-data-dir=")) || "").slice("--user-data-dir=".length);
if (process.env.STAND_IN_LOCAL_STATE && profile) fs.writeFileSync(require("path").join(profile, "Local State"), process.env.STAND_IN_LOCAL_STATE);
const browser = spawn(process.env.STAND_IN_BROWSER, args, { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
browser.on("exit", (code) => process.exit(code === null ? 1 : code));
const back = fs.createWriteStream(null, { fd: 4 });
const answers = Object.values(rules).some((rule) => [].concat(rule).some((one) => one === "silent" || one === "late"));
// The calls whose answers come late, by their session and id.
const late = new Set();
const callOf = (msg) => (msg.sessionId || "") + " " + msg.id;
if (answers) {
  let told = "";
  browser.stdio[4].setEncoding("utf8");
  browser.stdio[4].on("data", (chunk) => {
    const parts = (told + chunk).split("\\0");
    told = parts.pop();
    for (const part of parts) {
      const msg = JSON.parse(part);
      if (msg.id !== undefined && late.delete(callOf(msg))) setTimeout(() => back.write(part + "\\0"), 16000);
      else back.write(part + "\\0");
    }
  });
} else {
  browser.stdio[4].pipe(back);
}
let rest = "";
fs.createReadStream(null, { fd: 3, encoding: "utf8" })
  .on("data", (chunk) => {
    const parts = (rest + chunk).split("\\0");
    rest = parts.pop();
    for (const part of parts) {
      const msg = JSON.parse(part);
      if (log) fs.appendFileSync(log, msg.method + (msg.sessionId ? " session" : "") + "\\n");
      if (msg.method === "Page.navigate" && process.env.STAND_IN_ASKED) fs.appendFileSync(process.env.STAND_IN_ASKED, String(msg.params && msg.params.url) + "\\n");
      counts[msg.method] = (counts[msg.method] || 0) + 1;
      const rule = [].concat(rules[msg.method] || "pass");
      const now = rule[Math.min(counts[msg.method], rule.length) - 1];
      if (now === "drop") continue;
      if (now === "end") {
        browser.kill("SIGKILL");
        process.kill(process.pid, "SIGKILL");
      }
      if (now === "rename") msg.method += "Unknown";
      if (now === "silent") {
        back.write(JSON.stringify({ id: msg.id, ...(msg.sessionId ? { sessionId: msg.sessionId } : {}), result: {} }) + "\\0");
        continue;
      }
      if (now === "late") late.add(callOf(msg));
      browser.stdio[3].write(JSON.stringify(msg) + "\\0");
    }
  })
  .on("end", () => browser.stdio[3].end());
`;

// The browser of the tests run through the relay above, with these rules
// and these more arguments, for the rest of the test.
function useRelay(t, dir, rules = {}, args = []) {
  const real = findChrome();
  const relay = path.join(dir, "relay.js");
  const chrome = path.join(dir, "chrome");
  fs.writeFileSync(relay, RELAY);
  fs.writeFileSync(chrome, `#!/bin/sh\nexec ${sh(process.execPath)} ${sh(relay)} "$@"\n`, { mode: 0o755 });
  const names = ["CHROME_PATH", "STAND_IN_BROWSER", "STAND_IN_RELAY", "STAND_IN_ARGS", "STAND_IN_DROP", "STAND_IN_LOG", "STAND_IN_LOCAL_STATE", "STAND_IN_ASKED"];
  const env = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  t.after(() => {
    for (const [name, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  Object.assign(process.env, { CHROME_PATH: chrome, STAND_IN_BROWSER: real, STAND_IN_RELAY: JSON.stringify(rules), STAND_IN_ARGS: JSON.stringify(args) });
  delete process.env.STAND_IN_DROP;
  delete process.env.STAND_IN_LOG;
  delete process.env.STAND_IN_LOCAL_STATE;
  delete process.env.STAND_IN_ASKED;
}

// Chrome's log of its network: each request the browser began, with how it
// ended, its events by their names, and the Chrome that wrote it. A request
// still under way as the browser closes ends with no error and is
// cancelled, and a browser that was killed leaves the log's list of events
// open, which is closed here.
function readNetLog(file) {
  let text = fs.readFileSync(file, "utf8");
  try {
    JSON.parse(text);
  } catch {
    text = `${text.trimEnd().replace(/,$/, "")}]}`;
  }
  const { constants, events } = JSON.parse(text);
  const type = Object.fromEntries(Object.entries(constants.logEventTypes).map(([name, number]) => [number, name]));
  const error = Object.fromEntries(Object.entries(constants.netError).map(([name, number]) => [number, name]));
  const of = (name) => events.filter((event) => type[event.type] === name);
  const begun = (name) => of(name).filter((event) => event.phase === 1);
  const ends = of("REQUEST_ALIVE").filter((event) => event.phase === 2);
  const cancelled = new Set(of("CANCELLED").map((event) => event.source.id));
  const requests = begun("REQUEST_ALIVE").map((begin) => {
    const end = ends.find((event) => event.source.id === begin.source.id);
    let how = "answered";
    if (!end) how = "not ended when the browser closed";
    else if (end.params && end.params.net_error) how = error[end.params.net_error] || `error ${end.params.net_error}`;
    else if (cancelled.has(begin.source.id)) how = "cancelled";
    return { url: String(begin.params && begin.params.url), how };
  });
  const chrome = `Chrome ${(constants.clientInfo && constants.clientInfo.version) || "of a version the log does not name"}`;
  return { constants, of, begun, requests, chrome };
}

// Environment variables of this process set for a test, and put back once
// it ends.
function setEnv(t, values) {
  const saved = Object.fromEntries(Object.keys(values).map((name) => [name, process.env[name]]));
  t.after(() => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}

module.exports = { CLI, sh, pngOf, readPng, serve, svg, filesOf, writeFiles, ownTemp, inProfile, sharedTemp, deepIn, runCli, EARLIER, ANSWERER, useAnswerer, ANSWER, brandPage, BOT_CHECK, held, dialHere, counting, openssl, CLOSED_UNDER, turn, openingTab, pageComes, cdnSite, reloadedKit, limitFromOpening, withStalledTab, countingBoth, until, RELAY, useRelay, readNetLog, setEnv };
