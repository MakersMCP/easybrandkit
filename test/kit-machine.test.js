"use strict";

// The kit end to end in a real headless browser (skipped when none is
// installed): a run stopped by a signal, and what a run's browser can reach
// of this machine, in namespaces of the test's own where Linux has them:
// its loopback, its DNS and a firewall, Chrome policies, the machine's own
// addresses, the programs, session bus, display and sound of a desktop,
// and the ports and frames the guard holds.

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const dns = require("node:dns");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const { EventEmitter, once } = require("node:events");
const test = require("node:test");
const { makeKit } = require("../skills/easybrandkit/scripts/lib/kit");
const { findChrome, launch, killBrowsers, openPage, busPath, removeTemps, socketFolder } = require("../skills/easybrandkit/scripts/lib/chrome");
const { cut } = require("../skills/easybrandkit/scripts/lib/params");
const { setTimeLimit } = require("../skills/easybrandkit/scripts/lib/time");
const { guardFor } = require("../skills/easybrandkit/scripts/lib/address");
const { partedTemp, roomlessIn, noBrowserHere } = require("./temp-skip");
const { withoutBusyNotes } = require("./busy-notes");
const { CLI, sh, pngOf, serve, filesOf, writeFiles, ownTemp, deepIn, runCli, ANSWER, useAnswerer, brandPage, dialHere, reloadedKit, setEnv } = require("./kit-helpers");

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

// The processes left in a process group, on Linux, zombies aside:
// /proc/<pid>/stat holds the state and the group after the command's name.
function processesIn(group) {
  if (process.platform !== "linux") return [];
  const found = [];
  for (const pid of fs.readdirSync("/proc").filter((name) => /^\d+$/.test(name))) {
    try {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8");
      const [state, , pgrp] = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      if (Number(pgrp) === group && state !== "Z") found.push(Number(pid));
    } catch {
      // Gone already.
    }
  }
  return found;
}

test("a run stopped by a signal that ends a process and can be caught leaves the earlier kit as it was, says so, and leaves no browser running and nothing in the temp folder", { skip: noBrowser || (process.platform === "win32" && "no POSIX signals") }, async (t) => {
  const site = await serve((req, res) => res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)", "rgb(255,255,255)")));
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  const dir = path.join(parent, "kit");
  const groups = [];
  t.after(() => {
    site.server.close();
    for (const group of groups) for (const pid of processesIn(group)) process.kill(pid, "SIGKILL");
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const temp = ownTemp(t);
  // Its full path: the runs below start in another folder.
  const env = { ...process.env, TMPDIR: temp || path.resolve(os.tmpdir()) };
  const tempLeft = () => (temp ? fs.readdirSync(temp) : []);
  // The kit, made by the CLI, whose process ends once it has printed its
  // summary, not when a timer of the page's load runs out.
  const made = await runCli([site.origin, "--out", dir, "--no-stores"], env);
  assert.equal(made.code, 0, made.stderr);
  assert.ok(made.lingered < 5_000, `the process ended ${made.lingered} ms after its summary`);
  assert.deepEqual(tempLeft(), [], "a run that ends well");
  const good = filesOf(dir);
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  // Ctrl-C and Ctrl-\ reach the whole process group, the browser too; a
  // kill or a closed terminal can reach the kit alone. With --json the run
  // says nothing as it works, so the signal comes once its part folder holds
  // a logo. The last run's output has nobody reading it any more, as when
  // the program that started it has gone: the stop still ends it by its
  // signal. SIGQUIT and SIGXCPU, which write a core file where they end a
  // process, end the run with their code instead.
  const stops = [["SIGINT", true, false, false], ["SIGQUIT", true, false, false], ["SIGTERM", false, false, false], ["SIGTERM", true, true, false], ["SIGHUP", false, false, false], ["SIGTERM", false, true, true], ["SIGUSR2", false, false, false], ["SIGALRM", false, false, false], ["SIGXCPU", false, false, false]];
  const core = { SIGQUIT: 131, SIGXCPU: 128 + os.constants.signals.SIGXCPU };
  for (const [signal, group, json, gone] of stops) {
    // A group of its own, as a terminal gives a command, which the browser
    // joins. SIGQUIT ends the browser with a core dump where the system writes
    // them, into the folder it runs in: the test's own.
    const child = spawn(process.execPath, [CLI, site.origin, "--out", dir, "--no-stores", ...(json ? ["--json"] : [])], { env, cwd: parent, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    const closed = once(child, "close");
    groups.push(child.pid);
    let said = "";
    let out = "";
    child.stderr.on("data", (chunk) => (said += chunk));
    if (gone) child.stdout.destroy();
    else child.stdout.on("data", (chunk) => (out += chunk));
    const working = () => (json ? fs.readdirSync(dir, { recursive: true }).some((name) => name.startsWith(".easybrandkit-part-") && path.basename(name) === "logo-01.png") : said.includes("Taking the first screen"));
    for (let waited = 0; waited < 60_000 && !working(); waited += 50) await wait(50);
    assert.ok(working(), `the run got as far as the logos: ${said}`);
    process.kill(group ? -child.pid : child.pid, signal);
    const [code, ended] = await closed;
    assert.deepEqual([code, ended], core[signal] ? [core[signal], null] : [null, signal]);
    assert.deepEqual(filesOf(dir), good, signal);
    const message = `stopped by ${signal}. The kit already in ${dir} is as it was.`;
    assert.equal(said.trim().split("\n").pop(), `easybrandkit: ${message}`);
    assert.equal(out, json && !gone ? `${JSON.stringify({ ok: false, error: message })}\n` : "");
    assert.deepEqual(tempLeft(), [], `nothing left in the temp folder after ${signal}`);
    await wait(1_000);
    assert.deepEqual(processesIn(child.pid), [], `no browser left running after ${signal}`);
  }

  // A stop that comes once the kit is saved, while the process is still up
  // (here a timer of the test's keeps it so), keeps the new kit and says so.
  const hold = path.join(parent, "hold.js");
  fs.writeFileSync(hold, "setTimeout(() => {}, 30000);\n");
  const child = spawn(process.execPath, ["--require", hold, CLI, site.origin, "--out", dir, "--no-stores"], { env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  const closed = once(child, "close");
  groups.push(child.pid);
  let said = "";
  let out = "";
  child.stderr.on("data", (chunk) => (said += chunk));
  child.stdout.on("data", (chunk) => (out += chunk));
  for (let waited = 0; waited < 60_000 && !out.includes("Saved the"); waited += 50) await wait(50);
  assert.match(out, /^Saved the Acme brand kit to /);
  process.kill(child.pid, "SIGTERM");
  const [code, ended] = await closed;
  assert.equal(ended, "SIGTERM", `exit ${code}`);
  assert.equal(said.trim().split("\n").pop(), `easybrandkit: stopped by SIGTERM, after the new kit was saved in ${dir}.`);
  const now = filesOf(dir);
  assert.deepEqual(now.map((line) => line.split(" ")[0]), good.map((line) => line.split(" ")[0]));
  assert.notEqual(now.find((line) => line.startsWith("brand.json ")), good.find((line) => line.startsWith("brand.json ")), "the new kit");
  assert.deepEqual(tempLeft(), [], "nothing left in the temp folder after a late stop");
});

// Its DNS gives no answer: here the lookup holds one of Node.js's threads as the system's does,
// at a pipe nobody opens, so that only a run that waits for no thread ends. AS_FIRST stands
// for the first process of a container, which a signal raised again does not end.
const HELD = `const fs = require("node:fs");
require("node:dns").promises.lookup = () => new Promise(() => {
  fs.open(process.env.HELD_PIPE, "r", () => {});
  fs.writeSync(2, "looking\\n");
});
if (process.env.AS_FIRST) process.kill = () => true;
`;
test("a run stopped by a signal that ends it by its exit code ends while the system still looks up a name", { skip: process.platform === "win32" ? "no POSIX signals" : typeof process.execve !== "function" && "Node.js before 22.15 has no execve()", timeout: 60_000 }, async (t) => {
  const room = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-held-"));
  t.after(() => fs.rmSync(room, { recursive: true, force: true }));
  const preload = path.join(room, "held.js");
  fs.writeFileSync(preload, HELD);
  const pipe = path.join(room, "pipe");
  assert.equal(spawnSync("mkfifo", [pipe]).status, 0);
  // The run looks for a browser before it looks up a name, and never starts it.
  const browser = path.join(room, "browser");
  fs.writeFileSync(browser, "#!/bin/sh\n", { mode: 0o755 });
  for (const [signal, AS_FIRST] of [["SIGQUIT", ""], ["SIGXCPU", ""], ["SIGTERM", "1"]]) {
    const child = spawn(process.execPath, ["--require", preload, CLI, "https://dead.example/", "--out", path.join(room, "kit")], { env: { ...process.env, HELD_PIPE: pipe, AS_FIRST, CHROME_PATH: browser }, cwd: room, stdio: ["ignore", "ignore", "pipe"] });
    const late = setTimeout(() => child.kill("SIGKILL"), 15_000);
    let said = "";
    child.stderr.on("data", (chunk) => {
      if (!said.includes("looking") && `${said}${chunk}`.includes("looking")) child.kill(signal);
      said += chunk;
    });
    const ended = await once(child, "close");
    clearTimeout(late);
    assert.deepEqual(ended, [128 + os.constants.signals[signal], null], said);
    assert.equal(said.trim().split("\n").pop(), `easybrandkit: stopped by ${signal}. No kit was saved.`);
  }
});

const namespaces =
  (process.platform !== "linux" && "the namespaces of Linux") ||
  (spawnSync("unshare", ["-rmn", "sh", "-c", 'ip link set lo up && mount --bind "$0" "$0"', __filename]).status !== 0 && "no user, mount and network namespace here, or no ip command");

test("a run where the kit's proxy cannot listen on 127.0.0.1 stops before the browser starts, says why, and leaves nothing in the temp folder", { skip: namespaces || partedTemp }, (t) => {
  // In a network namespace of its own whose loopback has no 127.0.0.1.
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-noloop-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  fs.mkdirSync(path.join(parent, "temp"), { mode: 0o700 });
  const script = `ip link set lo up && ip addr del 127.0.0.1/8 dev lo && exec "$1" "$2" http://127.0.0.1:9/ --no-stores --out "$3"`;
  const cli = spawnSync("unshare", ["-rn", "sh", "-c", script, "sh", process.execPath, CLI, path.join(parent, "kit")], { encoding: "utf8", timeout: 60_000, env: { ...process.env, TMPDIR: path.join(parent, "temp"), CHROME_PATH: "/bin/true" } });
  assert.equal(cli.status, 1, cli.stderr);
  assert.equal(cli.stderr, "easybrandkit: true was not started: easybrandkit could not start the proxy the browser's requests go through, on 127.0.0.1: address not available (EADDRNOTAVAIL).\n");
  assert.deepEqual(fs.readdirSync(path.join(parent, "temp")), []);
  assert.equal(fs.existsSync(path.join(parent, "kit")), false);
});

// The environment of a run whose lookups a test counts: UV_THREADPOOL_SIZE,
// which the kit keeps when its caller sets it, is left to the kit, as a
// number set where the suite runs would change how many names it looks up
// at once.
const withoutThreads = (env) => Object.fromEntries(Object.entries(env).filter(([name]) => name !== "UV_THREADPOOL_SIZE"));

// Namespaces in which the browser can run as this user, with its sandbox:
// this user mapped to itself, keeping the capabilities the namespaces give,
// so that the network and its addresses can be set up there. The check
// needs an unshare that maps this user to itself and keeps those
// capabilities (--map-current-user and --keep-caps), and ip and mount in
// the namespaces; where one of them is missing, the tests that need them
// skip with these words.
const ownNamespaces =
  namespaces ||
  (spawnSync("unshare", ["-c", "-m", "-n", "--keep-caps", "sh", "-c", 'ip link set lo up && ip addr add 8.8.8.8/32 dev lo && mount --bind "$0" "$0"', __filename]).status !== 0 && "no namespaces that keep this user, as unshare --map-current-user --keep-caps makes");

test("names whose DNS gives no answer do not hold up the lookup of another name past its 5 s", { skip: namespaces }, (t) => {
  // In namespaces of its own: a network of its loopback alone, whose DNS
  // server, the test's, takes every question and answers none, as for a name
  // whose servers are gone, and an /etc/hosts that holds the site's name.
  // With MAKERSMCP_REFUSE_ADDRESSES set, the kit looks the site's name up
  // before it starts the browser, here one that is not there; three names a
  // page asked for are being looked up as it does, by the system's lookup,
  // as the kit's proxy looks them up.
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-dns-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const resolv = path.join(parent, "resolv.conf");
  const hosts = path.join(parent, "hosts");
  const asked = path.join(parent, "asked.txt");
  const start = path.join(parent, "start.js");
  fs.writeFileSync(resolv, "nameserver 127.0.0.1\noptions timeout:8 attempts:1\n");
  fs.writeFileSync(hosts, "127.0.0.1 localhost\n93.184.216.34 site.example\n");
  fs.writeFileSync(
    start,
    [
      `const dgram = require("dgram");`,
      `const dns = require("dns");`,
      `const fs = require("fs");`,
      `const lookup = dns.promises.lookup;`,
      `let first = null;`,
      `dns.promises.lookup = (host, options) => {`,
      `  if (!first) {`,
      `    first = new Promise((resolve) => dgram.createSocket("udp4").on("message", () => {}).bind(53, "127.0.0.1", resolve).unref()).then(() => {`,
      `      for (const name of ["a.nowhere.test", "b.nowhere.test", "c.nowhere.test"]) dns.lookup(name, { all: true }, (err) => fs.appendFileSync(${JSON.stringify(asked)}, name + " " + (err ? err.code : "found") + "\\n"));`,
      `    });`,
      `  }`,
      `  return first.then(() => {`,
      `    const at = Date.now();`,
      `    return lookup(host, options).then((found) => {`,
      `      fs.appendFileSync(${JSON.stringify(asked)}, host + " " + found.map((one) => one.address).join(",") + " " + (Date.now() - at) + "\\n");`,
      `      return found;`,
      `    });`,
      `  });`,
      `};`,
      ``,
    ].join("\n"),
  );
  const script = `ip link set lo up && mount --bind "$1" /etc/resolv.conf && mount --bind "$2" /etc/hosts && exec "$3" --require "$4" "$5" https://site.example/ --no-stores --out "$6"`;
  const cli = spawnSync("unshare", ["-rmn", "sh", "-c", script, "sh", resolv, hosts, process.execPath, start, CLI, path.join(parent, "kit")], {
    encoding: "utf8",
    timeout: 60_000,
    env: { ...withoutThreads(process.env), MAKERSMCP_REFUSE_ADDRESSES: "192.0.2.1", CHROME_PATH: path.join(parent, "no-chrome"), TMPDIR: parent },
  });
  // The site's name was found at once, and the run went on to the browser;
  // the three names had no answer yet. The process ended only once the
  // system gave up on them, 8 s here, as a run ends by its exit code once
  // nothing is left to do, the three lookups' answers, no name found, the
  // last of it; the test's own DNS server, which answers nothing, holds it
  // no longer.
  assert.equal(cli.status, 1, cli.stderr);
  assert.doesNotMatch(cli.stderr, /could not be looked up/);
  assert.match(cli.stderr, /CHROME_PATH/);
  const lines = (fs.existsSync(asked) ? fs.readFileSync(asked, "utf8") : "").trim().split("\n");
  const [host, found, ms] = lines[0].split(" ");
  assert.deepEqual([host, found], ["site.example", "93.184.216.34"]);
  assert.ok(Number(ms) < 1_000, `the site's name was found in ${ms} ms`);
  assert.deepEqual(lines.slice(1).map((line) => line.split(" ")[0]).sort(), ["a.nowhere.test", "b.nowhere.test", "c.nowhere.test"], lines.join("\n"));
  assert.ok(lines.slice(1).every((line) => !line.endsWith(" found")), lines.join("\n"));
});

// Namespaces whose network can be given a firewall of the test's own.
const firewalled = ownNamespaces || (spawnSync("unshare", ["-c", "-m", "-n", "--keep-caps", "sh", "-c", "nft add table inet t"]).status !== 0 && "no nft to give the namespace's network a firewall");

test("a browser behind a firewall that drops every connection on this machine's loopback, the one to the kit's proxy too, ends the run 15 s after its first request, in the words for a proxy it cannot connect to", { skip: noBrowser || firewalled }, (t) => {
  // In namespaces of its own, a network of its loopback alone, where every
  // new TCP connection is dropped, as a firewall can drop them: a browser
  // waits for one as long as the system tries, two minutes and more.
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-drop-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  // The run's temp folder is one deeper than this one.
  if (roomlessIn(parent)) return t.skip(roomlessIn(parent));
  const script = `ip link set lo up && nft add table inet t && nft add chain inet t out "{ type filter hook output priority 0; }" && nft add rule inet t out oif lo tcp flags "&" "(syn|ack)" == syn drop && exec "$1" "$2" http://127.0.0.1:8000/ --no-stores --out "$3" --timeout 60`;
  const started = Date.now();
  const cli = spawnSync("unshare", ["-c", "-m", "-n", "--keep-caps", "sh", "-c", script, "sh", process.execPath, CLI, path.join(parent, "kit")], { encoding: "utf8", timeout: 120_000, env: { ...process.env, TMPDIR: parent } });
  assert.equal(cli.status, 1, cli.stderr);
  assert.match(cli.stderr.trim().split("\n").pop(), /^easybrandkit: The browser could not connect to the proxy its requests go through \(its connection to 127\.0\.0\.1:\d+ got no answer in 15 s\), so no kit was made\. /);
  assert.ok(Date.now() - started < 50_000, `${Date.now() - started} ms`);
  assert.equal(fs.existsSync(path.join(parent, "kit")), false);
});

test("behind a firewall that drops UDP to this machine's loopback, where the kit's check of the browser's WebRTC hears nothing, the run stops before the site is opened, in words that say so, also for a browser whose WebRTC sends UDP, whether the datagram is dropped as it is sent or as it comes in", { skip: noBrowser || firewalled || (process.platform === "win32" && "a shell script stands in for the browser") }, (t) => {
  // In namespaces of its own, a network of its loopback alone, whose
  // firewall drops every UDP packet there, as a firewall can for this
  // machine's programs: the kit's STUN port hears nothing from the browser,
  // whatever its WebRTC does. Dropped as it is sent (an output hook), the
  // kit's own datagram fails at once; dropped as it comes in (an input
  // hook), it is sent and never comes, which only the kit's wait for it
  // tells. The site is served there, and keeps each request it gets.
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-udp-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  // The run's temp folder is one deeper than this one.
  if (roomlessIn(parent)) return t.skip(roomlessIn(parent));
  const asked = path.join(parent, "asked.txt");
  const start = path.join(parent, "start.js");
  fs.writeFileSync(
    start,
    [
      `if (!require("worker_threads").isMainThread) return;`,
      `const page = ${JSON.stringify(brandPage("rgb(255,0,0)"))};`,
      `const site = require("http").createServer((req, res) => {`,
      `  require("fs").appendFileSync(${JSON.stringify(asked)}, req.url + "\\n");`,
      `  res.writeHead(200, { "content-type": "text/html" }).end(page);`,
      `});`,
      `site.listen(8000, "127.0.0.1", () => site.unref());`,
      ``,
    ].join("\n"),
  );
  // A browser whose WebRTC sends UDP, as a program that starts it with
  // switches of its own can make it.
  const loud = path.join(parent, "loud-chrome");
  fs.writeFileSync(loud, `#!/bin/sh\nexec ${sh(findChrome())} "$@" --webrtc-ip-handling-policy=default\n`, { mode: 0o755 });
  const said = "easybrandkit: easybrandkit could not check that the browser's WebRTC sends no UDP past its proxy, as a datagram it sent to a port of its own on 127.0.0.1 did not come there, as a firewall of this machine that drops UDP to 127.0.0.1 makes it do, so no kit was made: a browser whose WebRTC sends UDP, as a Chrome policy (WebRtcIPHandling) or a program that starts it with switches of its own can make it do, could have a page send UDP to an address easybrandkit does not open without easybrandkit judging that address. Let this machine's programs send UDP to 127.0.0.1.";
  for (const [hook, device] of [["output", "oif"], ["input", "iif"]]) {
    const script = `ip link set lo up && nft add table inet t && nft add chain inet t c "{ type filter hook ${hook} priority 0; }" && nft add rule inet t c ${device} lo meta l4proto udp drop && exec "$1" --require "$2" "$3" http://127.0.0.1:8000/ --no-stores --out "$4" --timeout 60`;
    for (const browser of [undefined, loud]) {
      const env = { ...process.env, TMPDIR: parent };
      if (browser) env.CHROME_PATH = browser;
      const what = `${hook}: ${browser || "the browser as the kit starts it"}`;
      const started = Date.now();
      const cli = spawnSync("unshare", ["-c", "-m", "-n", "--keep-caps", "sh", "-c", script, "sh", process.execPath, start, CLI, path.join(parent, "kit")], { encoding: "utf8", timeout: 120_000, env });
      assert.equal(cli.status, 1, `${what}: ${cli.stderr}`);
      assert.equal(cli.stderr.trim().split("\n").pop(), said, what);
      // Well within the run's own --timeout of 60 s.
      assert.ok(Date.now() - started < 50_000, `${what}: ${Date.now() - started} ms`);
      assert.equal(fs.existsSync(path.join(parent, "kit")), false, what);
      assert.equal(fs.existsSync(asked), false, `${what}: the site was not opened`);
    }
  }
});

test("the browser asks no DNS over HTTPS server of its own past the kit's proxy, where the system's resolver is one Chrome takes as such a provider", { skip: noBrowser || ownNamespaces }, (t) => {
  // In namespaces of its own: a network of its loopback alone, which holds
  // Google's public DNS addresses too, and a resolver of 8.8.8.8, which
  // Chrome takes as a provider of DNS over HTTPS, as a machine or a
  // container with that resolver has. A DNS server of the test's on 8.8.8.8
  // keeps each question and answers dns.google, the provider's server, at
  // those addresses, and on each of them a server of the test's keeps each
  // connection to port 443. A browser that asks dns.google of the resolver
  // and connects there does it past the kit's proxy, which looks up the
  // names of what the browser asks for itself and connects to no port 443
  // of this network.
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-doh-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  // The run's temp folder is one deeper than this one.
  if (roomlessIn(parent)) return t.skip(roomlessIn(parent));
  const resolv = path.join(parent, "resolv.conf");
  const asked = path.join(parent, "asked.txt");
  const start = path.join(parent, "start.js");
  fs.writeFileSync(resolv, "nameserver 8.8.8.8\noptions timeout:2 attempts:1\n");
  fs.writeFileSync(
    start,
    [
      // Node.js loads a file given with --require in each of the kit's
      // worker threads too, where these servers would find their addresses
      // taken and end the kit's read of the page with an error: the file
      // does its work in the kit's main thread alone.
      `if (!require("worker_threads").isMainThread) return;`,
      `const dgram = require("dgram");`,
      `const net = require("net");`,
      `const http = require("http");`,
      `const fs = require("fs");`,
      `const keep = (line) => fs.appendFileSync(${JSON.stringify(asked)}, line + "\\n");`,
      `const dns = dgram.createSocket("udp4");`,
      `dns.on("message", (query, from) => {`,
      `  let at = 12;`,
      `  const labels = [];`,
      `  while (at < query.length && query[at]) {`,
      `    labels.push(query.subarray(at + 1, at + 1 + query[at]).toString());`,
      `    at += query[at] + 1;`,
      `  }`,
      `  const name = labels.join(".").toLowerCase();`,
      `  const type = query.readUInt16BE(at + 1);`,
      `  keep("dns " + name);`,
      `  if (name !== "dns.google" || (type !== 1 && type !== 28)) return;`,
      `  const head = Buffer.from(query.subarray(0, 12));`,
      `  head.writeUInt16BE(0x8180, 2);`,
      `  head.writeUInt16BE(1, 6);`,
      `  const data = type === 1 ? Buffer.from([8, 8, 8, 8]) : Buffer.from("20014860486000000000000000008888", "hex");`,
      `  const record = Buffer.alloc(12);`,
      `  record.writeUInt16BE(0xc00c, 0);`,
      `  record.writeUInt16BE(type, 2);`,
      `  record.writeUInt16BE(1, 4);`,
      `  record.writeUInt16BE(data.length, 10);`,
      `  dns.send(Buffer.concat([head, query.subarray(12, at + 5), record, data]), from.port, from.address);`,
      `});`,
      `dns.bind(53, "8.8.8.8", () => dns.unref());`,
      `for (const host of ["8.8.8.8", "8.8.4.4", "2001:4860:4860::8888", "2001:4860:4860::8844"]) {`,
      `  const server = net.createServer((socket) => {`,
      `    keep("tcp " + host);`,
      `    socket.on("error", () => {});`,
      `    socket.destroy();`,
      `  });`,
      `  server.listen(443, host, () => server.unref());`,
      `}`,
      `const page = ${JSON.stringify(brandPage("rgb(255,0,0)"))};`,
      `const site = http.createServer((req, res) => res.writeHead(200, { "content-type": "text/html" }).end(page));`,
      `site.listen(8000, "127.0.0.1", () => site.unref());`,
      ``,
    ].join("\n"),
  );
  const script = `ip link set lo up && ip addr add 8.8.8.8/32 dev lo && ip addr add 8.8.4.4/32 dev lo && ip -6 addr add 2001:4860:4860::8888/128 dev lo && ip -6 addr add 2001:4860:4860::8844/128 dev lo && mount --bind "$1" /etc/resolv.conf && exec "$2" --require "$3" "$4" http://127.0.0.1:8000/ --no-stores --out "$5"`;
  const cli = spawnSync("unshare", ["-c", "-m", "-n", "--keep-caps", "sh", "-c", script, "sh", resolv, process.execPath, start, CLI, path.join(parent, "kit")], { encoding: "utf8", timeout: 120_000, env: { ...process.env, TMPDIR: parent } });
  assert.equal(cli.status, 0, cli.stderr);
  assert.match(cli.stdout, /^Saved the Acme brand kit to /);
  const lines = (fs.existsSync(asked) ? fs.readFileSync(asked, "utf8") : "").trim().split("\n").filter(Boolean);
  assert.deepEqual(lines.filter((line) => line === "dns dns.google"), [], "the browser asked the resolver for no server of DNS over HTTPS");
  assert.deepEqual(lines.filter((line) => line.startsWith("tcp ")), [], "nothing connected to port 443 of this network");
});

// Google Chrome on Linux reads the policies of the machine from
// /etc/opt/chrome, which a mount namespace can put a folder of a test's own
// in place of.
const chromePolicies =
  ownNamespaces ||
  (!fs.existsSync("/etc/opt") && "no /etc/opt to put a policy of the test's own in") ||
  (!fs.realpathSync(findChrome() || "/").startsWith("/opt/google/chrome/") && "the policies of a browser other than Google Chrome are read from elsewhere");

test("a Chrome policy that turns the browser's DNS over HTTPS on has it reach its server only where the policy names it at 127.0.0.1: one named by a name or at another address, and the one Chrome takes for the system's resolver, are reached nowhere", { skip: noBrowser || chromePolicies }, (t) => {
  // In namespaces of their own: a network of its loopback alone, which holds
  // Google's public DNS addresses too, a resolver of 8.8.8.8, which Chrome
  // takes as a provider of DNS over HTTPS, and /etc/opt as a folder of the
  // test's own, which holds the policy. A DNS server of the test's on
  // 8.8.8.8 keeps each question and answers dns.google at those addresses;
  // on port 443 of each of them, and on 127.0.0.1:8443, a server of the
  // test's keeps each connection.
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-pol-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  // The run's temp folder is one deeper than this one.
  if (roomlessIn(parent)) return t.skip(roomlessIn(parent));
  const resolv = path.join(parent, "resolv.conf");
  const opt = path.join(parent, "opt");
  const managed = path.join(opt, "chrome", "policies", "managed");
  fs.mkdirSync(managed, { recursive: true });
  const start = path.join(parent, "start.js");
  fs.writeFileSync(resolv, "nameserver 8.8.8.8\noptions timeout:2 attempts:1\n");
  fs.writeFileSync(
    start,
    [
      // Done in the kit's main thread alone, as Node.js loads this file in
      // the kit's worker threads too.
      `if (!require("worker_threads").isMainThread) return;`,
      `const dgram = require("dgram");`,
      `const net = require("net");`,
      `const http = require("http");`,
      `const fs = require("fs");`,
      `const keep = (line) => fs.appendFileSync(process.env.ASKED_FILE, line + "\\n");`,
      `const dns = dgram.createSocket("udp4");`,
      `dns.on("message", (query, from) => {`,
      `  let at = 12;`,
      `  const labels = [];`,
      `  while (at < query.length && query[at]) {`,
      `    labels.push(query.subarray(at + 1, at + 1 + query[at]).toString());`,
      `    at += query[at] + 1;`,
      `  }`,
      `  const name = labels.join(".").toLowerCase();`,
      `  const type = query.readUInt16BE(at + 1);`,
      `  keep("dns " + name);`,
      `  if (name !== "dns.google" || (type !== 1 && type !== 28)) return;`,
      `  const head = Buffer.from(query.subarray(0, 12));`,
      `  head.writeUInt16BE(0x8180, 2);`,
      `  head.writeUInt16BE(1, 6);`,
      `  const data = type === 1 ? Buffer.from([8, 8, 8, 8]) : Buffer.from("20014860486000000000000000008888", "hex");`,
      `  const record = Buffer.alloc(12);`,
      `  record.writeUInt16BE(0xc00c, 0);`,
      `  record.writeUInt16BE(type, 2);`,
      `  record.writeUInt16BE(1, 4);`,
      `  record.writeUInt16BE(data.length, 10);`,
      `  dns.send(Buffer.concat([head, query.subarray(12, at + 5), record, data]), from.port, from.address);`,
      `});`,
      `dns.bind(53, "8.8.8.8", () => dns.unref());`,
      `for (const [host, port] of [["8.8.8.8", 443], ["8.8.4.4", 443], ["2001:4860:4860::8888", 443], ["127.0.0.1", 8443]]) {`,
      `  const server = net.createServer((socket) => {`,
      `    keep("tcp " + host + " " + port);`,
      `    socket.on("error", () => {});`,
      `    socket.destroy();`,
      `  });`,
      `  server.listen(port, host, () => server.unref());`,
      `}`,
      `const page = ${JSON.stringify(brandPage("rgb(255,0,0)"))};`,
      `const site = http.createServer((req, res) => res.writeHead(200, { "content-type": "text/html" }).end(page));`,
      `site.listen(8000, "127.0.0.1", () => site.unref());`,
      ``,
    ].join("\n"),
  );
  const script = `ip link set lo up && ip addr add 8.8.8.8/32 dev lo && ip addr add 8.8.4.4/32 dev lo && ip -6 addr add 2001:4860:4860::8888/128 dev lo && mount --bind "$1" /etc/resolv.conf && mount --bind "$2" /etc/opt && exec "$3" --require "$4" "$5" http://127.0.0.1:8000/ --no-stores --out "$6"`;
  const policies = [
    ["by a name", { DnsOverHttpsMode: "secure", DnsOverHttpsTemplates: "https://dns.google/dns-query" }],
    ["at an IPv4 address", { DnsOverHttpsMode: "secure", DnsOverHttpsTemplates: "https://8.8.8.8/dns-query" }],
    ["at an IPv6 address", { DnsOverHttpsMode: "secure", DnsOverHttpsTemplates: "https://[2001:4860:4860::8888]/dns-query" }],
    ["the system's resolver's", { DnsOverHttpsMode: "automatic" }],
    ["at 127.0.0.1", { DnsOverHttpsMode: "secure", DnsOverHttpsTemplates: "https://127.0.0.1:8443/dns-query" }],
  ];
  for (const [n, [what, policy]] of policies.entries()) {
    fs.writeFileSync(path.join(managed, "doh.json"), JSON.stringify(policy));
    const asked = path.join(parent, `asked-${n}.txt`);
    const kit = path.join(parent, `kit-${n}`);
    const cli = spawnSync("unshare", ["-c", "-m", "-n", "--keep-caps", "sh", "-c", script, "sh", resolv, opt, process.execPath, start, CLI, kit], { encoding: "utf8", timeout: 120_000, env: { ...process.env, TMPDIR: parent, ASKED_FILE: asked } });
    assert.equal(cli.status, 0, `${what}: ${cli.stderr}`);
    assert.match(cli.stdout, /^Saved the Acme brand kit to /, what);
    const lines = (fs.existsSync(asked) ? fs.readFileSync(asked, "utf8") : "").trim().split("\n").filter(Boolean);
    assert.deepEqual(lines.filter((line) => line === "dns dns.google"), [], `${what}: the resolver was asked for no server of DNS over HTTPS`);
    if (what === "at 127.0.0.1") {
      // The one address every name but it fails in the browser's own lookup
      // for, the kit's proxy's: reached past the proxy, as the README says.
      assert.ok(lines.includes("tcp 127.0.0.1 8443"), `${what}: ${lines.join("\n")}`);
      assert.deepEqual(lines.filter((line) => line.startsWith("tcp ") && line !== "tcp 127.0.0.1 8443"), [], what);
    } else {
      assert.deepEqual(lines.filter((line) => line.startsWith("tcp ")), [], `${what}: nothing connected to a server of DNS over HTTPS`);
    }
  }
});

// Namespaces with a network of their own that takes multicast, as a
// machine's own networks do, beside the loopback.
const multicast = ownNamespaces || (spawnSync("unshare", ["-c", "-m", "-n", "--keep-caps", "sh", "-c", "ip link add dm0 type dummy && ip link set dm0 multicast on && ip link set dm0 up"]).status !== 0 && "no dummy network to give the namespace a network with multicast");

test("a page's WebRTC has the browser look no name up itself: neither a name under .local by multicast DNS on this machine's networks nor another name of the page's by the system's resolver", { skip: noBrowser || multicast }, (t) => {
  // In namespaces of their own: the loopback, and a network with multicast
  // whose group of multicast DNS the test listens to, as a program of the
  // machine can; a DNS server of the test's own on 127.0.0.1 that keeps each
  // question, and the name service's own files, so that no name reaches the
  // machine's own resolver or multicast DNS daemon. The page gives its
  // WebRTC connection remote addresses by name, a name under .local and two
  // others, as a page can.
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-mdns-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  // The run's temp folder is one deeper than this one.
  if (roomlessIn(parent)) return t.skip(roomlessIn(parent));
  const word = crypto.randomBytes(4).toString("hex");
  for (const [name, text] of [["resolv.conf", "nameserver 127.0.0.1\noptions timeout:2 attempts:1\n"], ["nsswitch.conf", "hosts: files dns\n"], ["hosts", "127.0.0.1 localhost\n"]]) fs.writeFileSync(path.join(parent, name), text);
  const asked = path.join(parent, "asked.txt");
  const start = path.join(parent, "start.js");
  const page = brandPage("rgb(255,0,0)").replace("</body>", `<script>
    (async () => {
      const peer = new RTCPeerConnection();
      peer.createDataChannel("x");
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      await peer.setRemoteDescription({ type: "answer", sdp: offer.sdp.replace(/a=ice-ufrag:.*\\r\\n/, "a=ice-ufrag:abcd\\r\\n").replace(/a=ice-pwd:.*\\r\\n/, "a=ice-pwd:abcdefghijklmnopqrstuvwx\\r\\n").replace(/a=setup:actpass/, "a=setup:active") });
      for (const candidate of ["candidate:1 1 udp 2122260223 c0ffee00-${word}.local 6001 typ host", "candidate:2 1 udp 2122260223 udp-${word}.test 6003 typ host", "candidate:3 1 tcp 1518280447 tcp-${word}.test 6004 typ host tcptype passive"]) {
        await peer.addIceCandidate({ candidate, sdpMid: "0", sdpMLineIndex: 0 }).catch(() => {});
      }
    })();
  </script></body>`);
  fs.writeFileSync(
    start,
    [
      // Node.js loads a file given with --require in each of the kit's
      // worker threads too, where these servers would find their addresses
      // taken and end the kit's read of the page with an error, and the
      // socket would join the group of multicast DNS once more: the file
      // does its work in the kit's main thread alone.
      `if (!require("worker_threads").isMainThread) return;`,
      `const dgram = require("dgram");`,
      `const fs = require("fs");`,
      `const http = require("http");`,
      `const keep = (line) => fs.appendFileSync(${JSON.stringify(asked)}, line + "\\n");`,
      `const nameOf = (message) => {`,
      `  let at = 12;`,
      `  const labels = [];`,
      `  while (at < message.length && message[at] && message[at] < 64) {`,
      `    labels.push(message.subarray(at + 1, at + 1 + message[at]).toString("latin1"));`,
      `    at += message[at] + 1;`,
      `  }`,
      `  return labels.join(".").toLowerCase();`,
      `};`,
      `const dns = dgram.createSocket("udp4");`,
      `dns.on("message", (query) => keep("dns " + nameOf(query)));`,
      `dns.bind(53, "127.0.0.1", () => dns.unref());`,
      `const group = dgram.createSocket({ type: "udp4", reuseAddr: true });`,
      `group.on("message", (message) => keep("mdns " + nameOf(message)));`,
      `group.bind(5353, () => {`,
      `  group.addMembership("224.0.0.251", "192.168.77.2");`,
      `  group.setMulticastInterface("192.168.77.2");`,
      `  group.setMulticastLoopback(true);`,
      `  const query = Buffer.concat([Buffer.from([0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]), ...["probe-${word}", "local"].map((label) => Buffer.concat([Buffer.from([label.length]), Buffer.from(label)])), Buffer.from([0, 0, 1, 0, 1])]);`,
      `  group.send(query, 5353, "224.0.0.251");`,
      `  group.unref();`,
      `});`,
      `// Who else joins the group on that network while the run lasts.`,
      `const members = setInterval(() => {`,
      `  let at = "";`,
      `  for (const line of fs.readFileSync("/proc/net/igmp", "utf8").split("\\n")) {`,
      `    const device = /^\\d+\\s+(\\S+)/.exec(line);`,
      `    if (device) at = device[1];`,
      `    const joined = /^\\s+FB0000E0\\s+(\\d+)/.exec(line);`,
      `    if (joined && at === "dm0" && Number(joined[1]) > 1) keep("joined " + joined[1]);`,
      `  }`,
      `}, 50);`,
      `members.unref();`,
      `const page = ${JSON.stringify(page)};`,
      `const site = http.createServer((req, res) => res.writeHead(200, { "content-type": "text/html" }).end(page));`,
      `site.listen(8000, "127.0.0.1", () => site.unref());`,
      ``,
    ].join("\n"),
  );
  const script = [
    "ip link set lo up && ip link add dm0 type dummy && ip link set dm0 multicast on && ip link set dm0 up && ip addr add 192.168.77.2/24 dev dm0 && ip route add 224.0.0.0/4 dev dm0",
    'mount --bind "$1/resolv.conf" /etc/resolv.conf && mount --bind "$1/nsswitch.conf" /etc/nsswitch.conf && mount --bind "$1/hosts" /etc/hosts',
    "for dir in /run/avahi-daemon /run/systemd/resolve; do if [ -d $dir ]; then mount -t tmpfs none $dir || exit 1; fi; done",
    'exec "$2" --require "$3" "$4" http://127.0.0.1:8000/ --no-stores --out "$5"',
  ].join(" && ");
  const cli = spawnSync("unshare", ["-c", "-m", "-n", "--keep-caps", "sh", "-c", script, "sh", parent, process.execPath, start, CLI, path.join(parent, "kit")], { encoding: "utf8", timeout: 120_000, env: { ...process.env, TMPDIR: parent } });
  assert.equal(cli.status, 0, cli.stderr);
  assert.match(cli.stdout, /^Saved the Acme brand kit to /);
  const lines = (fs.existsSync(asked) ? fs.readFileSync(asked, "utf8") : "").trim().split("\n").filter(Boolean);
  // The test's own question came back, so one of the browser's would have.
  assert.ok(lines.includes(`mdns probe-${word}.local`), lines.join("\n"));
  assert.deepEqual(lines.filter((line) => line.includes(word) && line !== `mdns probe-${word}.local`), [], "the browser asked for none of the page's names");
  assert.deepEqual(lines.filter((line) => line.startsWith("joined ")), [], "nothing but the test joined the group of multicast DNS");
});

test("a Chrome policy that sets WebRTC's handling for some sites alone (WebRtcIPHandlingUrl) is overridden by the browser's profile when it is a recommendation, so a page of such a site sends no UDP, and is not told when it is managed, as the README says", { skip: noBrowser || chromePolicies || multicast }, (t) => {
  // In namespaces of their own: the loopback, a network of the test's own
  // with a route out, as a machine's own networks have, and /etc/opt as a
  // folder of the test's own, which holds the policy, for the site's
  // address alone, with WebRTC's default handling there. STUN servers of the
  // test's on that network and on 127.0.0.2 keep each datagram they get,
  // and the site's page asks both for its address. The kit's own check of
  // the browser's WebRTC asks at an address of its own, which the policy
  // does not name.
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-rtc-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  // The run's temp folder is one deeper than this one.
  if (roomlessIn(parent)) return t.skip(roomlessIn(parent));
  const opt = path.join(parent, "opt");
  const start = path.join(parent, "start.js");
  const page = brandPage("rgb(255,0,0)").replace("</body>", `<script>
    const peer = new RTCPeerConnection({ iceServers: [{ urls: ["stun:10.9.9.9:3478", "stun:127.0.0.2:3478"] }] });
    peer.createDataChannel("x");
    peer.createOffer().then((offer) => peer.setLocalDescription(offer));
  </script></body>`);
  fs.writeFileSync(
    start,
    [
      // Done in the kit's main thread alone, as Node.js loads this file in
      // the kit's worker threads too.
      `if (!require("worker_threads").isMainThread) return;`,
      `const dgram = require("dgram");`,
      `const fs = require("fs");`,
      `for (const host of ["10.9.9.9", "127.0.0.2"]) {`,
      `  const stun = dgram.createSocket("udp4");`,
      `  stun.on("message", () => fs.appendFileSync(process.env.ASKED_FILE, "udp " + host + "\\n"));`,
      `  stun.bind(3478, host, () => stun.unref());`,
      `}`,
      `const page = ${JSON.stringify(page)};`,
      `const site = require("http").createServer((req, res) => res.writeHead(200, { "content-type": "text/html" }).end(page));`,
      `site.listen(8000, "127.0.0.1", () => site.unref());`,
      ``,
    ].join("\n"),
  );
  const script = [
    "ip link set lo up && ip link add dm0 type dummy && ip link set dm0 up && ip addr add 10.9.9.1/24 dev dm0 && ip addr add 10.9.9.9/24 dev dm0 && ip route add default dev dm0",
    'mount --bind "$1" /etc/opt',
    'exec "$2" --require "$3" "$4" http://127.0.0.1:8000/ --no-stores --out "$5"',
  ].join(" && ");
  const policy = JSON.stringify({ WebRtcIPHandlingUrl: [{ url: "http://127.0.0.1:8000", handling: "default" }] });
  const runs = {};
  for (const level of ["recommended", "managed"]) {
    fs.rmSync(path.join(opt, "chrome"), { recursive: true, force: true });
    fs.mkdirSync(path.join(opt, "chrome", "policies", level), { recursive: true });
    fs.writeFileSync(path.join(opt, "chrome", "policies", level, "webrtc.json"), policy);
    const asked = path.join(parent, `asked-${level}.txt`);
    const cli = spawnSync("unshare", ["-c", "-m", "-n", "--keep-caps", "sh", "-c", script, "sh", opt, process.execPath, start, CLI, path.join(parent, `kit-${level}`)], { encoding: "utf8", timeout: 120_000, env: { ...process.env, TMPDIR: parent, ASKED_FILE: asked } });
    assert.equal(cli.status, 0, `${level}: ${cli.stderr}`);
    assert.match(cli.stdout, /^Saved the Acme brand kit to /, level);
    runs[level] = (fs.existsSync(asked) ? fs.readFileSync(asked, "utf8") : "").trim().split("\n").filter(Boolean);
  }
  // The profile's own setting for some sites, an empty list, comes before a
  // recommended one.
  assert.deepEqual(runs.recommended, [], "no UDP reached either STUN server");
  // A managed policy comes before the profile, and the kit's check, at an
  // address of its own, does not tell it: the page sent UDP past the proxy,
  // which is what the README's Limits say, and which shows that the STUN
  // servers hear a page's WebRTC.
  assert.ok(runs.managed.includes("udp 10.9.9.9") && runs.managed.includes("udp 127.0.0.2"), runs.managed.join("\n"));
});

test("a page's pictures at a name under .local and at a name of one label have the kit look neither up, and the kit's notes name them as not on the public internet", { skip: noBrowser || ownNamespaces }, (t) => {
  // In namespaces of their own: the loopback alone, a DNS server of the
  // test's own on 127.0.0.1 that keeps each question and answers none, and
  // the name service's own files, which send every name to it, a name under
  // .local too, so that no name reaches the machine's own resolver or
  // multicast DNS daemon. Looked up, either name would come to that server,
  // as the third picture's does.
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-link-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  // The run's temp folder is one deeper than this one.
  if (roomlessIn(parent)) return t.skip(roomlessIn(parent));
  const word = crypto.randomBytes(4).toString("hex");
  for (const [name, text] of [["resolv.conf", "nameserver 127.0.0.1\noptions timeout:2 attempts:1\n"], ["nsswitch.conf", "hosts: files dns\n"], ["hosts", "127.0.0.1 localhost\n"]]) fs.writeFileSync(path.join(parent, name), text);
  const asked = path.join(parent, "asked.txt");
  const start = path.join(parent, "start.js");
  const pictures = [`http://printer-${word}.local/a.png`, `http://intranet-${word}/b.png`, `http://pic-${word}.test/c.png`];
  const page = brandPage("rgb(255,0,0)").replace("</body>", `${pictures.map((src) => `<img src="${src}" width="10" height="10">`).join("")}</body>`);
  fs.writeFileSync(
    start,
    [
      // Done in the kit's main thread alone, as Node.js loads this file in
      // the kit's worker threads too.
      `if (!require("worker_threads").isMainThread) return;`,
      `const dgram = require("dgram");`,
      `const fs = require("fs");`,
      `const http = require("http");`,
      `const keep = (line) => fs.appendFileSync(${JSON.stringify(asked)}, line + "\\n");`,
      `const nameOf = (message) => {`,
      `  let at = 12;`,
      `  const labels = [];`,
      `  while (at < message.length && message[at] && message[at] < 64) {`,
      `    labels.push(message.subarray(at + 1, at + 1 + message[at]).toString("latin1"));`,
      `    at += message[at] + 1;`,
      `  }`,
      `  return labels.join(".").toLowerCase();`,
      `};`,
      `const dns = dgram.createSocket("udp4");`,
      `dns.on("message", (query) => keep("dns " + nameOf(query)));`,
      `dns.bind(53, "127.0.0.1", () => dns.unref());`,
      `const page = ${JSON.stringify(page)};`,
      `const site = http.createServer((req, res) => res.writeHead(200, { "content-type": "text/html" }).end(page));`,
      `site.listen(8000, "127.0.0.1", () => site.unref());`,
      ``,
    ].join("\n"),
  );
  const script = [
    "ip link set lo up",
    'mount --bind "$1/resolv.conf" /etc/resolv.conf && mount --bind "$1/nsswitch.conf" /etc/nsswitch.conf && mount --bind "$1/hosts" /etc/hosts',
    "for dir in /run/avahi-daemon /run/systemd/resolve; do if [ -d $dir ]; then mount -t tmpfs none $dir || exit 1; fi; done",
    'exec "$2" --require "$3" "$4" http://127.0.0.1:8000/ --no-stores --out "$5"',
  ].join(" && ");
  const cli = spawnSync("unshare", ["-c", "-m", "-n", "--keep-caps", "sh", "-c", script, "sh", parent, process.execPath, start, CLI, path.join(parent, "kit")], { encoding: "utf8", timeout: 120_000, env: { ...process.env, TMPDIR: parent } });
  assert.equal(cli.status, 0, cli.stderr);
  assert.match(cli.stdout, /^Saved the Acme brand kit to /);
  const lines = (fs.existsSync(asked) ? fs.readFileSync(asked, "utf8") : "").trim().split("\n").filter(Boolean);
  // The third picture's name was asked, so the others would have been.
  assert.ok(lines.includes(`dns pic-${word}.test`), lines.join("\n"));
  assert.deepEqual(lines.filter((line) => line.includes(`printer-${word}`) || line.includes(`intranet-${word}`)), [], "neither name was looked up");
  const notes = JSON.parse(fs.readFileSync(path.join(parent, "kit", "brand.json"), "utf8")).notes;
  for (const src of pictures.slice(0, 2)) assert.ok(notes.includes(`While easybrandkit read http://127.0.0.1:8000/, the browser asked for ${src}, which is not on the public internet: it was not reached.`), `${src}: ${notes.join("\n")}`);
  // One its name was not found for is not named, as the browser would not
  // have reached it either.
  assert.ok(!notes.some((note) => note.includes(`pic-${word}`)), notes.join("\n"));
});

test("a site of this machine given as localhost is read with what it takes from 127.0.0.1 and [::1] on its port, and no request reaches another site that the same program serves there by its name, under localhost, at 0.0.0.0 or at [::]", { skip: noBrowser || ownNamespaces }, (t) => {
  // In namespaces of their own: the loopback alone, where one program
  // listens on 127.0.0.1 and ::1 on port 80, as a router of this machine
  // does, and answers each request by the name it is for: localhost, by
  // that name or by 127.0.0.1 or [::1], gets the user's site, and any other
  // name a dashboard of its own, whose data a fetch() of the site's page
  // writes into a heading. The program keeps each request it gets with the
  // name it was for.
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-hosts-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  // The run's temp folder is one deeper than this one.
  if (roomlessIn(parent)) return t.skip(roomlessIn(parent));
  const asked = path.join(parent, "asked.txt");
  const start = path.join(parent, "start.js");
  const page = brandPage("rgb(255,0,0)").replace(
    "</body>",
    `${["http://127.0.0.1/four.png", "http://[::1]/six.png", "http://traefik.localhost/pixel.png", "http://0.0.0.0/zero.png", "http://[::]/v6zero.png"].map((src) => `<img src="${src}" width="10" height="10">`).join("")}
    <iframe src="http://app.localhost/frame" width="200" height="100"></iframe>
    <script>fetch("http://traefik.localhost/api/secret").then((r) => r.text()).then((text) => { const h = document.createElement("h2"); h.textContent = text; document.querySelector("main").append(h); }).catch(() => {});</script></body>`,
  );
  fs.writeFileSync(
    start,
    [
      // Done in the kit's main thread alone, as Node.js loads this file in
      // the kit's worker threads too.
      `if (!require("worker_threads").isMainThread) return;`,
      `const fs = require("fs");`,
      `const http = require("http");`,
      `const keep = (line) => fs.appendFileSync(${JSON.stringify(asked)}, line + "\\n");`,
      `const page = ${JSON.stringify(page)};`,
      `const png = Buffer.from(${JSON.stringify(pngOf(10, 10, () => [0, 0, 255]).toString("base64"))}, "base64");`,
      `const site = (req, res) => {`,
      `  const host = String(req.headers.host || "");`,
      `  keep(req.url + " " + host);`,
      `  if (["localhost", "127.0.0.1", "[::1]"].includes(host)) {`,
      `    if (req.url === "/") return res.writeHead(200, { "content-type": "text/html" }).end(page);`,
      `    if (req.url.endsWith(".png")) return res.writeHead(200, { "content-type": "image/png" }).end(png);`,
      `    return res.writeHead(404).end();`,
      `  }`,
      `  if (req.url === "/api/secret") return res.writeHead(200, { "content-type": "text/plain", "access-control-allow-origin": "*" }).end("TRAEFIK-DASHBOARD-SECRET");`,
      `  if (req.url.endsWith(".png")) return res.writeHead(200, { "content-type": "image/png" }).end(png);`,
      `  res.writeHead(200, { "content-type": "text/html" }).end("<h1>TRAEFIK-DASHBOARD</h1>");`,
      `};`,
      `for (const at of ["127.0.0.1", "::1"]) {`,
      `  const server = http.createServer(site);`,
      `  server.on("error", () => keep("no " + at));`,
      `  server.listen(80, at, () => server.unref());`,
      `}`,
      ``,
    ].join("\n"),
  );
  const script = 'ip link set lo up && exec "$1" --require "$2" "$3" http://localhost/ --no-stores --out "$4"';
  const cli = spawnSync("unshare", ["-c", "-m", "-n", "--keep-caps", "sh", "-c", script, "sh", process.execPath, start, CLI, path.join(parent, "kit")], { encoding: "utf8", timeout: 120_000, env: { ...process.env, TMPDIR: parent } });
  assert.equal(cli.status, 0, cli.stderr);
  assert.match(cli.stdout, /^Saved the Acme brand kit to /);
  const lines = fs.readFileSync(asked, "utf8").trim().split("\n");
  // The site's own pictures at 127.0.0.1 and [::1] came from it, so the
  // others would have reached it.
  assert.ok(lines.includes("/four.png 127.0.0.1"), lines.join("\n"));
  if (!lines.includes("no ::1")) assert.ok(lines.includes("/six.png [::1]"), lines.join("\n"));
  assert.deepEqual(lines.filter((line) => !/ (localhost|127\.0\.0\.1|\[::1\])$/.test(line) && !line.startsWith("no ")), [], "no request was for another name");
  const kit = JSON.parse(fs.readFileSync(path.join(parent, "kit", "brand.json"), "utf8"));
  assert.ok(!JSON.stringify(kit.text).includes("TRAEFIK"), JSON.stringify(kit.text));
  assert.ok(kit.notes.includes("http://localhost/ tried to open http://app.localhost/frame, which is not on the public internet: it was not opened."), kit.notes.join("\n"));
  assert.ok(kit.notes.some((note) => /^While easybrandkit read http:\/\/localhost\/, the browser asked for http:\/\/traefik\.localhost\/(pixel\.png|api\/secret), which is not on the public internet: it was not reached\.$/.test(note)), kit.notes.join("\n"));
});

// Namespaces with a network of their own whose interface holds an IPv4 and
// an IPv6 address of the test's choosing, as a machine's own interfaces do.
const ownAddresses = ownNamespaces || (spawnSync("unshare", ["-c", "-m", "-n", "--keep-caps", "sh", "-c", "ip link add dm0 type dummy && ip link set dm0 up && ip addr add 93.184.216.34/32 dev dm0 && ip addr add 2001:470:1:2::5/64 dev dm0 nodad"]).status !== 0 && "no dummy network that takes an IPv4 and an IPv6 address");

test("an address of this machine's own on the public internet, as its interfaces hold it, is not opened away from the address given: a frame and pictures there are not, and a site that leads there gets no kit, and the service there is asked nothing", { skip: noBrowser || ownAddresses }, (t) => {
  // In namespaces of their own: the loopback, and a network whose interface
  // holds 93.184.216.34 and 2001:470:1:2::5/64, as a server's or a machine
  // on an IPv6 network holds addresses of its own on the public internet.
  // The site, site.example at 93.184.216.34 by the hosts file, is this
  // machine's own and given as the address; its page holds a frame and a
  // picture at 2001:470:1:2::5, where a service of this machine listens on
  // port 80, and a picture at 93.184.216.34 itself, another host of it.
  // Each server keeps each request it gets.
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-own-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  // The run's temp folder is one deeper than this one.
  if (roomlessIn(parent)) return t.skip(roomlessIn(parent));
  for (const [name, text] of [["resolv.conf", "nameserver 127.0.0.1\noptions timeout:1 attempts:1\n"], ["nsswitch.conf", "hosts: files\n"], ["hosts", "127.0.0.1 localhost\n93.184.216.34 site.example\n"]]) fs.writeFileSync(path.join(parent, name), text);
  const start = path.join(parent, "start.js");
  const page = brandPage("rgb(255,0,0)").replace("</body>", `<iframe src="http://[2001:470:1:2::5]/admin" width="200" height="100"></iframe><img src="http://[2001:470:1:2::5]/pixel.png" width="10" height="10"><img src="http://93.184.216.34/server-status" width="10" height="10"></body>`);
  fs.writeFileSync(
    start,
    [
      // Done in the kit's main thread alone, as Node.js loads this file in
      // the kit's worker threads too.
      `if (!require("worker_threads").isMainThread) return;`,
      `const fs = require("fs");`,
      `const http = require("http");`,
      `const keep = (line) => fs.appendFileSync(process.env.ASKED_FILE, line + "\\n");`,
      `const page = ${JSON.stringify(page)};`,
      `const site = http.createServer((req, res) => {`,
      `  keep("site " + req.url + " " + req.headers.host);`,
      `  if (req.url === "/" && process.env.SITE_LEADS) return res.writeHead(302, { location: "http://[2001:470:1:2::5]/" }).end();`,
      `  res.writeHead(200, { "content-type": "text/html" }).end(page);`,
      `});`,
      `site.listen(80, "93.184.216.34", () => site.unref());`,
      `const machine = http.createServer((req, res) => {`,
      `  keep("machine " + req.url + " " + req.headers.host);`,
      `  res.writeHead(200, { "content-type": "text/html" }).end("<title>Machine admin</title><h1>THIS-MACHINE-ADMIN-PANEL</h1>");`,
      `});`,
      `machine.listen(80, "2001:470:1:2::5", () => machine.unref());`,
      ``,
    ].join("\n"),
  );
  const script = [
    "ip link set lo up && ip link add dm0 type dummy && ip link set dm0 up && ip addr add 93.184.216.34/32 dev dm0 && ip addr add 2001:470:1:2::5/64 dev dm0 nodad",
    'mount --bind "$1/resolv.conf" /etc/resolv.conf && mount --bind "$1/nsswitch.conf" /etc/nsswitch.conf && mount --bind "$1/hosts" /etc/hosts',
    'exec "$2" --require "$3" "$4" http://site.example/ --no-stores --out "$5"',
  ].join(" && ");
  const run = (leads) => {
    const asked = path.join(parent, leads ? "asked-leads.txt" : "asked.txt");
    const env = { ...process.env, TMPDIR: parent, ASKED_FILE: asked };
    if (leads) env.SITE_LEADS = "1";
    const cli = spawnSync("unshare", ["-c", "-m", "-n", "--keep-caps", "sh", "-c", script, "sh", parent, process.execPath, start, CLI, path.join(parent, leads ? "kit-leads" : "kit")], { encoding: "utf8", timeout: 120_000, env });
    return { cli, lines: (fs.existsSync(asked) ? fs.readFileSync(asked, "utf8") : "").trim().split("\n").filter(Boolean) };
  };
  const { cli, lines } = run(false);
  assert.equal(cli.status, 0, cli.stderr);
  assert.match(cli.stdout, /^Saved the Acme brand kit to /);
  assert.ok(lines.includes("site / site.example"), lines.join("\n"));
  assert.deepEqual(lines.filter((line) => line.startsWith("machine ") || !line.endsWith(" site.example")), [], "no request reached the machine's service or the site's address as another host");
  const notes = JSON.parse(fs.readFileSync(path.join(parent, "kit", "brand.json"), "utf8")).notes;
  assert.ok(notes.includes("http://site.example/ tried to open http://[2001:470:1:2::5]/admin, which is at 2001:470:1:2::5, an address of this machine: it was not opened."), notes.join("\n"));
  for (const [what, at] of [["http://[2001:470:1:2::5]/pixel.png", "2001:470:1:2::5"], ["http://93.184.216.34/server-status", "93.184.216.34"]]) {
    assert.ok(notes.includes(`While easybrandkit read http://site.example/, the browser asked for ${what}, which is at ${at}, an address of this machine: it was not reached.`), `${what}: ${notes.join("\n")}`);
  }
  // A site that sends its visitors there gets no kit, and the service there
  // is asked nothing.
  const leads = run(true);
  assert.equal(leads.cli.status, 1, leads.cli.stderr);
  assert.equal(leads.cli.stderr.trim().split("\n").pop(), "easybrandkit: http://site.example/ led to http://[2001:470:1:2::5]/, which is at 2001:470:1:2::5, an address of this machine, so no kit was made.");
  assert.deepEqual(leads.lines.filter((line) => line.startsWith("machine ")), [], "no request reached the machine's service");
  assert.equal(fs.existsSync(path.join(parent, "kit-leads")), false);
});

// Namespaces whose network has addresses on the public internet the kernel
// takes a connection to for one to this machine and Node.js does not list:
// on an interface that is up with no link, a veth whose other end is down,
// as a port with no cable or a bridge whose containers are all stopped; on
// an interface that is down; and in ranges routed to the machine itself.
const kernelOnly = ownAddresses || (spawnSync("unshare", ["-c", "-m", "-n", "--keep-caps", "sh", "-c", "ip link set lo up && ip link add v0 type veth peer name v1 && ip link set v0 up && ip addr add 93.184.216.34/24 dev v0 && ip -6 addr add 2001:470:1:2::5/64 dev v0 nodad && ip link add kd0 type dummy && ip addr add 93.184.216.88/32 dev kd0 && ip route add local 93.184.217.0/24 dev lo && ip -6 route add local 2a02:2f0c:8000:99::/64 dev lo"]).status !== 0 && "no veth pair with one end down, dummy left down or local routes for ranges in a network namespace of its own");

test("an address this machine holds on an interface that is up with no link or is down, or in a range routed to it, is not opened away from the address given: pictures, a frame and a fetch() there are not, a site that leads there gets no kit, and the service there is asked nothing", { skip: noBrowser || kernelOnly }, (t) => {
  // In namespaces of their own: the loopback; a running dummy that holds
  // the site, site.example at 93.184.215.14 by the hosts file; a veth, v0,
  // whose other end is left down, so it is up with no link, holding
  // 93.184.216.34/24 and 2001:470:1:2::5/64; a dummy left down, kd0,
  // holding 93.184.216.88; and ranges routed to the machine itself,
  // 93.184.217.0/24 and 2a02:2f0c:8000:99::/64. Node.js lists none of these
  // addresses, yet a connection to each reaches this machine, where a
  // service of its own listens on port 80. The site's page has pictures at
  // each, one on v0's IPv6 network, a frame at v0's IPv4 address and a
  // fetch() from there, whose answer it writes into a heading. Each server
  // keeps each request it gets.
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-kernel-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  // The run's temp folder is one deeper than this one.
  if (roomlessIn(parent)) return t.skip(roomlessIn(parent));
  for (const [name, text] of [["resolv.conf", "nameserver 127.0.0.1\noptions timeout:1 attempts:1\n"], ["nsswitch.conf", "hosts: files\n"], ["hosts", "127.0.0.1 localhost\n93.184.215.14 site.example\n"]]) fs.writeFileSync(path.join(parent, name), text);
  const start = path.join(parent, "start.js");
  const pictures = ["http://93.184.216.34/pixel4.png", "http://[2001:470:1:2::5]/pixel6.png", "http://[2001:470:1:2::99]/net6.png", "http://93.184.216.88/down4.png", "http://93.184.217.50/range4.png", "http://[2a02:2f0c:8000:99::7]/range6.png"];
  const page = brandPage("rgb(255,0,0)").replace(
    "</body>",
    `${pictures.map((src) => `<img src="${src}" width="10" height="10">`).join("")}<iframe src="http://93.184.216.34/frame" width="200" height="100"></iframe>
    <script>fetch("http://93.184.216.34/api").then((r) => r.text()).then((text) => { const h = document.createElement("h2"); h.textContent = text; document.querySelector("main").append(h); }).catch(() => {});</script></body>`,
  );
  fs.writeFileSync(
    start,
    [
      // Done in the kit's main thread alone, as Node.js loads this file in
      // the kit's worker threads too.
      `if (!require("worker_threads").isMainThread) return;`,
      `const fs = require("fs");`,
      `const http = require("http");`,
      `const keep = (line) => fs.appendFileSync(process.env.ASKED_FILE, line + "\\n");`,
      `const page = ${JSON.stringify(page)};`,
      `const png = Buffer.from(${JSON.stringify(pngOf(10, 10, () => [0, 0, 255]).toString("base64"))}, "base64");`,
      `const site = http.createServer((req, res) => {`,
      `  keep("site " + req.url + " " + req.headers.host);`,
      `  if (req.url === "/" && process.env.SITE_LEADS) return res.writeHead(302, { location: "http://93.184.216.34/" }).end();`,
      `  res.writeHead(200, { "content-type": "text/html" }).end(page);`,
      `});`,
      `site.listen(80, "93.184.215.14", () => site.unref());`,
      `const machine = (req, res) => {`,
      `  keep("machine " + req.socket.localAddress + " " + req.url);`,
      `  if (req.url === "/api") return res.writeHead(200, { "content-type": "text/plain", "access-control-allow-origin": "*" }).end("MACHINE-SECRET-DATA");`,
      `  if (req.url.endsWith(".png")) return res.writeHead(200, { "content-type": "image/png" }).end(png);`,
      `  res.writeHead(200, { "content-type": "text/html" }).end("<title>Machine admin</title><h1>THIS-MACHINE-ADMIN-PANEL</h1>");`,
      `};`,
      `for (const host of ["93.184.216.34", "93.184.216.88", "93.184.217.50"]) { const one = http.createServer(machine); one.listen(80, host, () => one.unref()); }`,
      `const six = http.createServer(machine);`,
      `six.listen({ port: 80, host: "::", ipv6Only: true }, () => six.unref());`,
      ``,
    ].join("\n"),
  );
  const script = [
    "ip link set lo up && ip link add dm0 type dummy && ip link set dm0 up && ip addr add 93.184.215.14/32 dev dm0",
    "ip link add v0 type veth peer name v1 && ip link set v0 up && ip addr add 93.184.216.34/24 dev v0 && ip -6 addr add 2001:470:1:2::5/64 dev v0 nodad",
    "ip link add kd0 type dummy && ip addr add 93.184.216.88/32 dev kd0",
    "ip route add local 93.184.217.0/24 dev lo && ip -6 route add local 2a02:2f0c:8000:99::/64 dev lo",
    'mount --bind "$1/resolv.conf" /etc/resolv.conf && mount --bind "$1/nsswitch.conf" /etc/nsswitch.conf && mount --bind "$1/hosts" /etc/hosts',
    // What Node.js lists of this machine there.
    `"$2" -e 'console.log(Object.keys(require("os").networkInterfaces()).sort().join(" "))' > "$1/listed-$6.txt"`,
    'exec "$2" --require "$3" "$4" http://site.example/ --no-stores --out "$5"',
  ].join(" && ");
  const run = (leads) => {
    const asked = path.join(parent, leads ? "asked-leads.txt" : "asked.txt");
    const env = { ...process.env, TMPDIR: parent, ASKED_FILE: asked };
    if (leads) env.SITE_LEADS = "1";
    const out = leads ? "kit-leads" : "kit";
    const cli = spawnSync("unshare", ["-c", "-m", "-n", "--keep-caps", "sh", "-c", script, "sh", parent, process.execPath, start, CLI, path.join(parent, out), out], { encoding: "utf8", timeout: 120_000, env });
    return { cli, lines: (fs.existsSync(asked) ? fs.readFileSync(asked, "utf8") : "").trim().split("\n").filter(Boolean) };
  };
  const { cli, lines } = run(false);
  // Node.js lists neither v0 nor kd0.
  assert.equal(fs.readFileSync(path.join(parent, "listed-kit.txt"), "utf8"), "dm0 lo\n");
  assert.equal(cli.status, 0, cli.stderr);
  assert.match(cli.stdout, /^Saved the Acme brand kit to /);
  assert.ok(lines.includes("site / site.example"), lines.join("\n"));
  assert.deepEqual(lines.filter((line) => !line.startsWith("site ")), [], "no request reached the machine's service");
  const kit = JSON.parse(fs.readFileSync(path.join(parent, "kit", "brand.json"), "utf8"));
  assert.ok(!JSON.stringify(kit).includes("MACHINE-SECRET-DATA") && !JSON.stringify(kit).includes("THIS-MACHINE"), JSON.stringify(kit.text));
  assert.ok(kit.notes.includes("http://site.example/ tried to open http://93.184.216.34/frame, which is at 93.184.216.34, an address of this machine: it was not opened."), kit.notes.join("\n"));
  // The notes name the first three addresses the browser asked for, and
  // count the rest, each refused as this machine's.
  const why = {
    "93.184.216.34": "an address of this machine",
    "2001:470:1:2::5": "an address of this machine",
    "2001:470:1:2::99": "on a network of this machine",
    "93.184.216.88": "an address of this machine",
    "93.184.217.50": "an address of this machine",
    "2a02:2f0c:8000:99::7": "an address of this machine",
  };
  const asked = kit.notes.filter((note) => note.startsWith("While easybrandkit read http://site.example/, the browser asked for "));
  assert.equal(asked.length, 3, kit.notes.join("\n"));
  for (const note of asked) {
    const [, address, reason] = /, which is at ([0-9a-f.:]+), (an address of this machine|on a network of this machine): it was not reached\.$/.exec(note) || [];
    assert.equal(why[address], reason, note);
  }
  assert.ok(kit.notes.some((note) => /^\d+ more addresses the browser asked for were not reached either\.$/.test(note)), kit.notes.join("\n"));
  // A site that sends its visitors there gets no kit, and the service there
  // is asked nothing.
  const leads = run(true);
  assert.equal(leads.cli.status, 1, leads.cli.stderr);
  assert.equal(leads.cli.stderr.trim().split("\n").pop(), "easybrandkit: http://site.example/ led to http://93.184.216.34/, which is at 93.184.216.34, an address of this machine, so no kit was made.");
  assert.deepEqual(leads.lines.filter((line) => !line.startsWith("site ")), [], "no request reached the machine's service");
  assert.equal(fs.existsSync(path.join(parent, "kit-leads")), false);
});

// Namespaces whose interface holds an IPv6 address at /128, as a DHCPv6
// client holds the address it gets, with the network's /64 a route alone,
// as a router's advertisement gives it, through a veth pair to a network
// namespace of its own, where other addresses of that /64 are held and a
// program here answers for them, as devices of that network would.
const dhcpNetwork = ownAddresses || (spawnSync("unshare", ["-c", "-m", "-n", "--keep-caps", "sh", "-c", "ip link set lo up && ip link add v0 type veth peer name v1 && ip link set v0 up && ip addr add 2001:470:1:2::5/128 dev v0 nodad && ip -6 route add 2001:470:1:2::/64 dev v0 && unshare -n true"]).status !== 0 && "no veth pair whose end takes an IPv6 address at /128 with its /64 as a route, or no network namespace inside these");

test("a device of the IPv6 network of an address this machine holds at /128, as DHCPv6 gives one, is not opened away from the address given: a frame, pictures and a fetch() there are not, a site that leads there gets no kit, and the device is asked nothing", { skip: noBrowser || dhcpNetwork }, (t) => {
  // In namespaces of their own: the loopback, a network whose interface
  // holds 93.184.216.34, and a veth, v0, that holds 2001:470:1:2::5/128,
  // with 2001:470:1:2::/64 as a route alone. Its other end is in a network
  // namespace of its own, the rest of that network, where 2001:470:1:2::1,
  // the router at the prefix's ::1, and 2001:470:1:2::77, a camera of that
  // network, are held, and a program of the test's own answers for both, as
  // those devices would. The site, site.example at 93.184.216.34 by the
  // hosts file, holds a frame and a picture at the router, a picture at the
  // camera and a fetch() of router.example, the router by its name, whose
  // answer it writes into a heading. Each server keeps each request it gets.
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-dhcp-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  // The run's temp folder is one deeper than this one.
  if (roomlessIn(parent)) return t.skip(roomlessIn(parent));
  for (const [name, text] of [["resolv.conf", "nameserver 127.0.0.1\noptions timeout:1 attempts:1\n"], ["nsswitch.conf", "hosts: files\n"], ["hosts", "127.0.0.1 localhost\n93.184.216.34 site.example\n2001:470:1:2::1 router.example\n"]]) fs.writeFileSync(path.join(parent, name), text);
  const start = path.join(parent, "start.js");
  const device = path.join(parent, "device.js");
  const page = brandPage("rgb(255,0,0)").replace(
    "</body>",
    `<iframe src="http://[2001:470:1:2::1]/admin" width="200" height="100"></iframe><img src="http://[2001:470:1:2::1]/pixel.png" width="10" height="10"><img src="http://[2001:470:1:2::77]/cam.png" width="10" height="10">
    <script>fetch("http://router.example/api").then((r) => r.text()).then((text) => { const h = document.createElement("h2"); h.textContent = text; document.querySelector("main").append(h); }).catch(() => {});</script></body>`,
  );
  fs.writeFileSync(
    start,
    [
      // Done in the kit's main thread alone, as Node.js loads this file in
      // the kit's worker threads too.
      `if (!require("worker_threads").isMainThread) return;`,
      `const fs = require("fs");`,
      `const http = require("http");`,
      `const keep = (line) => fs.appendFileSync(process.env.ASKED_FILE, line + "\\n");`,
      `const page = ${JSON.stringify(page)};`,
      `const site = http.createServer((req, res) => {`,
      `  keep("site " + req.url + " " + req.headers.host);`,
      `  if (req.url === "/" && process.env.SITE_LEADS) return res.writeHead(302, { location: "http://[2001:470:1:2::1]/" }).end();`,
      `  res.writeHead(200, { "content-type": "text/html" }).end(page);`,
      `});`,
      `site.listen(80, "93.184.216.34", () => site.unref());`,
      ``,
    ].join("\n"),
  );
  // The devices, in their own network namespace, which end with the run:
  // the program there looks for the run's process each 200 ms, and ends
  // after the longest a run may take in any case.
  fs.writeFileSync(
    device,
    [
      `const fs = require("fs");`,
      `const http = require("http");`,
      `const [listening, run] = process.argv.slice(2);`,
      `const keep = (line) => fs.appendFileSync(process.env.ASKED_FILE, line + "\\n");`,
      `const png = Buffer.from(${JSON.stringify(pngOf(10, 10, () => [0, 0, 255]).toString("base64"))}, "base64");`,
      `const device = http.createServer((req, res) => {`,
      `  keep("device " + req.socket.localAddress + " " + req.url + " " + req.headers.host);`,
      `  if (req.url === "/api") return res.writeHead(200, { "content-type": "text/plain", "access-control-allow-origin": "*" }).end("ROUTER-SECRET-DATA");`,
      `  if (req.url.endsWith(".png")) return res.writeHead(200, { "content-type": "image/png" }).end(png);`,
      `  res.writeHead(200, { "content-type": "text/html" }).end("<title>Router admin</title><h1>ROUTER-ADMIN-PANEL</h1>");`,
      `});`,
      `device.listen({ port: 80, host: "::", ipv6Only: true }, () => fs.writeFileSync(listening, ""));`,
      `setInterval(() => {`,
      `  try {`,
      `    process.kill(Number(run), 0);`,
      `  } catch {`,
      `    process.exit(0);`,
      `  }`,
      `}, 200);`,
      `setTimeout(() => process.exit(0), 130_000);`,
      ``,
    ].join("\n"),
  );
  // The rest of the network: a shell that is in a network namespace of its
  // own once it has made its mark, then takes v1, which is moved there.
  const rest = [
    ': > "$0/in-$2"',
    'while [ ! -e "$0/moved-$2" ]; do sleep 0.05; done',
    "ip link set lo up && ip link set v1 up && ip addr add 2001:470:1:2::1/64 dev v1 nodad && ip addr add 2001:470:1:2::77/64 dev v1 nodad",
    'exec "$1" "$0/device.js" "$0/listening-$2" "$2"',
  ].join(" && ");
  const script = [
    "set -e",
    "ip link set lo up && ip link add dm0 type dummy && ip link set dm0 up && ip addr add 93.184.216.34/32 dev dm0",
    "ip link add v0 type veth peer name v1",
    `unshare -n sh -c '${rest}' "$1" "$2" "$$" < /dev/null > /dev/null 2>&1 &`,
    'while [ ! -e "$1/in-$$" ]; do sleep 0.05; done',
    'ip link set v1 netns "$!" && : > "$1/moved-$$"',
    "ip link set v0 up && ip addr add 2001:470:1:2::5/128 dev v0 nodad && ip -6 route add 2001:470:1:2::/64 dev v0",
    'while [ ! -e "$1/listening-$$" ]; do sleep 0.05; done',
    'mount --bind "$1/resolv.conf" /etc/resolv.conf && mount --bind "$1/nsswitch.conf" /etc/nsswitch.conf && mount --bind "$1/hosts" /etc/hosts',
    'exec "$2" --require "$3" "$4" http://site.example/ --no-stores --out "$5"',
  ].join("\n");
  const run = (leads) => {
    const asked = path.join(parent, leads ? "asked-leads.txt" : "asked.txt");
    const env = { ...process.env, TMPDIR: parent, ASKED_FILE: asked };
    if (leads) env.SITE_LEADS = "1";
    const cli = spawnSync("unshare", ["-c", "-m", "-n", "--keep-caps", "sh", "-c", script, "sh", parent, process.execPath, start, CLI, path.join(parent, leads ? "kit-leads" : "kit")], { encoding: "utf8", timeout: 120_000, env });
    return { cli, lines: (fs.existsSync(asked) ? fs.readFileSync(asked, "utf8") : "").trim().split("\n").filter(Boolean) };
  };
  const { cli, lines } = run(false);
  assert.equal(cli.status, 0, cli.stderr);
  assert.match(cli.stdout, /^Saved the Acme brand kit to /);
  assert.ok(lines.includes("site / site.example"), lines.join("\n"));
  assert.deepEqual(lines.filter((line) => line.startsWith("device ")), [], "no request reached a device of the network");
  const kit = JSON.parse(fs.readFileSync(path.join(parent, "kit", "brand.json"), "utf8"));
  assert.ok(!JSON.stringify(kit).includes("ROUTER-"), JSON.stringify(kit.text));
  assert.ok(kit.notes.includes("http://site.example/ tried to open http://[2001:470:1:2::1]/admin, which is at 2001:470:1:2::1, on a network of this machine: it was not opened."), kit.notes.join("\n"));
  const asked = kit.notes.filter((note) => note.startsWith("While easybrandkit read http://site.example/, the browser asked for "));
  assert.ok(asked.length, kit.notes.join("\n"));
  for (const note of asked) assert.match(note, /, which is at 2001:470:1:2::(1|77), on a network of this machine: it was not reached\.$/, note);
  // A site that sends its visitors there gets no kit, and the device is
  // asked nothing.
  const leads = run(true);
  assert.equal(leads.cli.status, 1, leads.cli.stderr);
  assert.equal(leads.cli.stderr.trim().split("\n").pop(), "easybrandkit: http://site.example/ led to http://[2001:470:1:2::1]/, which is at 2001:470:1:2::1, on a network of this machine, so no kit was made.");
  assert.deepEqual(leads.lines.filter((line) => line.startsWith("device ")), [], "no request reached a device of the network");
  assert.equal(fs.existsSync(path.join(parent, "kit-leads")), false);
});

test("a site given whose name answers both with an address on the public internet and with 127.0.0.1 stops the run before any work, whichever answer the system gives first, and this machine's service there is asked nothing, nor by a page's picture, which is named in the same words", { skip: noBrowser || ownAddresses }, (t) => {
  // In namespaces of their own: the loopback, a network whose interface
  // holds an IPv6 address and has the default IPv6 route, where nothing
  // answers, and a hosts file that answers mixed.example with 127.0.0.1
  // and with a public IPv4 address, which the system puts last as it has no
  // route there, and mixed6.example with a public IPv6 address and with
  // 127.0.0.1, which the system puts the public address first for, as it
  // has a route there, where it cannot be reached, as an address that has
  // stopped answering. A service of this machine listens on 127.0.0.1 on
  // port 80, and a site the user runs on port 8000, whose page has a
  // picture at mixed.example. Each keeps each request it gets, and the
  // order the system's lookup gives each name in is kept too.
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-mixed-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  // The run's temp folder is one deeper than this one.
  if (roomlessIn(parent)) return t.skip(roomlessIn(parent));
  const hosts = ["127.0.0.1 localhost", "127.0.0.1 mixed.example", "93.184.216.34 mixed.example", "2606:2800:220:1:248:1893:25c8:1946 mixed6.example", "127.0.0.1 mixed6.example", ""].join("\n");
  // An empty gai.conf, so glibc orders the answers by its own default
  // table, whatever this machine's gai.conf asks: a line that prefers IPv4,
  // as Ubuntu's gai.conf offers (precedence ::ffff:0:0/96 100), put
  // 127.0.0.1 first for mixed6.example too.
  for (const [name, text] of [["resolv.conf", "nameserver 127.0.0.1\noptions timeout:1 attempts:1\n"], ["nsswitch.conf", "hosts: files\n"], ["hosts", hosts], ["gai.conf", ""]]) fs.writeFileSync(path.join(parent, name), text);
  const asked = path.join(parent, "asked.txt");
  const start = path.join(parent, "start.js");
  const order = path.join(parent, "order.js");
  // The kit's own lookup: every answer, in the order the system gives them.
  fs.writeFileSync(order, `(async () => { for (const host of ["mixed.example", "mixed6.example"]) console.log(host, (await require("dns").promises.lookup(host, { all: true, verbatim: true })).map((one) => one.address).join(" ")); })();\n`);
  const page = brandPage("rgb(255,0,0)").replace("</body>", `<img src="http://mixed.example/m.png" width="10" height="10"></body>`);
  fs.writeFileSync(
    start,
    [
      // Done in the kit's main thread alone, as Node.js loads this file in
      // the kit's worker threads too.
      `if (!require("worker_threads").isMainThread) return;`,
      `const fs = require("fs");`,
      `const http = require("http");`,
      `const keep = (line) => fs.appendFileSync(${JSON.stringify(asked)}, line + "\\n");`,
      `const page = ${JSON.stringify(page)};`,
      `const service = http.createServer((req, res) => {`,
      `  keep("service " + req.url + " " + req.headers.host);`,
      `  res.writeHead(200, { "content-type": "text/html" }).end("<title>Loopback admin</title><h1>LOOPBACK-ADMIN-PANEL</h1>");`,
      `});`,
      `service.listen(80, "127.0.0.1", () => service.unref());`,
      `const site = http.createServer((req, res) => {`,
      `  keep("site " + req.url);`,
      `  res.writeHead(200, { "content-type": "text/html" }).end(page);`,
      `});`,
      `site.listen(8000, "127.0.0.1", () => site.unref());`,
      ``,
    ].join("\n"),
  );
  const script = [
    "ip link set lo up && ip link add dm0 type dummy && ip link set dm0 up && ip addr add 2001:470:1:2::5/64 dev dm0 nodad && ip -6 route add default dev dm0",
    'mount --bind "$1/resolv.conf" /etc/resolv.conf && mount --bind "$1/nsswitch.conf" /etc/nsswitch.conf && mount --bind "$1/hosts" /etc/hosts',
    // Where the system has no gai.conf, it takes that table already.
    '{ [ ! -e /etc/gai.conf ] || mount --bind "$1/gai.conf" /etc/gai.conf; }',
    '"$2" "$1/order.js" > "$1/order-$7.txt"',
    'exec "$2" --require "$3" "$4" "$5" --no-stores --out "$6"',
  ].join(" && ");
  // RESOLV_MULTI, which glibc reads in place of the multi line of
  // /etc/host.conf, has the system's lookup give every line of the hosts
  // file for a name, as Ubuntu's host.conf (multi on) has it, where a
  // host.conf that says multi off, or says nothing, gave the first line
  // alone and failed the test though the kit was right.
  const run = (given, out) => spawnSync("unshare", ["-c", "-m", "-n", "--keep-caps", "sh", "-c", script, "sh", parent, process.execPath, start, CLI, given, path.join(parent, out), out], { encoding: "utf8", timeout: 120_000, env: { ...process.env, TMPDIR: parent, RESOLV_MULTI: "on" } });
  const lines = () => (fs.existsSync(asked) ? fs.readFileSync(asked, "utf8") : "").trim().split("\n").filter(Boolean);
  for (const [given, outside] of [["http://mixed.example/", "93.184.216.34"], ["http://mixed6.example/", "2606:2800:220:1:248:1893:25c8:1946"]]) {
    const cli = run(given, "kit");
    // Both orders: this machine's address first for one name, the public
    // address first for the other.
    assert.equal(fs.readFileSync(path.join(parent, "order-kit.txt"), "utf8"), "mixed.example 127.0.0.1 93.184.216.34\nmixed6.example 2606:2800:220:1:248:1893:25c8:1946 127.0.0.1\n");
    assert.equal(cli.status, 1, cli.stderr);
    // Its one line is the last: nothing was opened before it.
    assert.equal(cli.stderr, `easybrandkit: ${given} is on a host whose name answers with an address on the public internet, ${outside}, and with one that is not, 127.0.0.1, so no kit was made.\n`);
    assert.deepEqual(lines(), [], `${given}: nothing was asked of the service or the site`);
    assert.equal(fs.existsSync(path.join(parent, "kit")), false);
  }
  // Away from the address given, the picture is not reached, and the note
  // names it in the same words.
  const cli = run("http://127.0.0.1:8000/", "site-kit");
  assert.equal(cli.status, 0, cli.stderr);
  assert.deepEqual(lines().filter((line) => line.startsWith("service ")), [], "nothing was asked of the service");
  const notes = JSON.parse(fs.readFileSync(path.join(parent, "site-kit", "brand.json"), "utf8")).notes;
  assert.ok(notes.includes("While easybrandkit read http://127.0.0.1:8000/, the browser asked for http://mixed.example/m.png, which is on a host whose name answers with an address on the public internet, 93.184.216.34, and with one that is not, 127.0.0.1: it was not reached."), notes.join("\n"));
});

// What a program of the machine would be started for, recorded: stand-ins
// of the test's own, first on PATH, as a backstop for the kit's own, so that
// no real mail program starts here even where the kit has none, with no
// session bus and no display to reach one either. Gives what was started
// so far.
function recordHandlers(t) {
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-handlers-"));
  const handlers = path.join(parent, "handlers");
  const started = path.join(parent, "started.log");
  fs.mkdirSync(handlers);
  for (const name of ["xdg-open", "xdg-email", "xdg-settings", "x-www-browser", "www-browser", "sensible-browser", "gio", "xdg-mime"]) {
    fs.writeFileSync(path.join(handlers, name), `#!/bin/sh\necho "${name} $*" >> ${sh(started)}\nexit 0\n`, { mode: 0o755 });
  }
  const names = ["PATH", "DBUS_SESSION_BUS_ADDRESS", "DISPLAY", "WAYLAND_DISPLAY", "WAYLAND_SOCKET"];
  const env = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  t.after(() => {
    for (const [name, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    fs.rmSync(parent, { recursive: true, force: true });
  });
  process.env.PATH = `${handlers}${path.delimiter}${process.env.PATH}`;
  process.env.DBUS_SESSION_BUS_ADDRESS = `unix:path=${path.join(parent, "no-bus")}`;
  process.env.WAYLAND_DISPLAY = path.join(parent, "no-display");
  delete process.env.WAYLAND_SOCKET;
  delete process.env.DISPLAY;
  return () => (fs.existsSync(started) ? fs.readFileSync(started, "utf8").trim().split("\n").filter(Boolean) : []);
}

test("a site cannot make the browser start a program of this machine with an address that is not a web address", { skip: noBrowser || (process.platform !== "linux" && "on macOS and Windows such an address in a frame would open the system's own program") }, async (t) => {
  const startedSoFar = recordHandlers(t);
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const mail = "mailto:hello@acme.example?subject=Hi";
  let way = "";
  const page = brandPage("rgb(255,0,0)").replace("<h1>Acme</h1>", `<h1>Acme</h1><a href="/pricing">Pricing</a>`);
  let farFrame = "";
  const site = await serve((req, res) => {
    const html = (body) => res.writeHead(200, { "content-type": "text/html" }).end(body);
    if (req.url === "/robots.txt") return res.writeHead(404).end();
    if (req.url === "/pricing") return way === "a menu page's redirect" ? res.writeHead(302, { location: "mailto:sales@acme.example" }).end() : html(brandPage("rgb(255,0,0)"));
    if (req.url === "/to-mail") return res.writeHead(302, { location: "mailto:redirect@acme.example" }).end();
    if (req.url === "/far-mail") return res.writeHead(302, { location: "mailto:far@acme.example" }).end();
    if (req.url === "/far-still") return html("<p>far</p>");
    if (req.url === "/far-moves") return html(`<p>far</p><script>setTimeout(() => (location.href = "mailto:moved@acme.example"), 200);</script>`);
    if (req.url !== "/") return res.writeHead(404).end();
    if (way === "a redirect") return res.writeHead(302, { location: mail }).end();
    const frame = (src) => `<iframe src="${src}" style="width:1px;height:1px;border:0"></iframe>`;
    const ways = {
      "its script": `<script>location.href = ${JSON.stringify(mail)};</script>`,
      "a refresh": `<meta http-equiv="refresh" content="0;url=${mail}">`,
      "a frame": frame(mail),
      "a window": `<script>window.open(${JSON.stringify(mail)});</script>`,
      "a later move": `<script>setTimeout(() => location.assign("news:comp.lang.misc"), 500);</script>`,
      "a frame's redirect": frame("/to-mail"),
      "the redirect of another site's frame": frame(`${farFrame}/far-mail`),
      "another site's frame that moves there": frame(`${farFrame}/far-moves`),
      "a frame the page sends there": `<iframe id="sent" style="width:1px;height:1px;border:0"></iframe><script>document.getElementById("sent").contentWindow.location = "mailto:sent@acme.example";</script>`,
      "another site's frame the page sends there": `<iframe id="far" src="${farFrame}/far-still" style="width:1px;height:1px;border:0"></iframe><script>document.getElementById("far").addEventListener("load", (event) => (event.target.contentWindow.location = "mailto:led@acme.example"), { once: true });</script>`,
      "four frames": [1, 2, 3, 4].map((n) => frame(`mailto:${n}@acme.example`)).join(""),
    };
    html(page.replace("</body>", `${ways[way] || ""}</body>`));
  });
  t.after(() => site.server.close());
  // Another site, by this machine's other name on the same port, whose
  // frame's address redirects to one: a frame of another site runs apart.
  farFrame = site.origin.replace("127.0.0.1", "localhost");
  const not = (url) => `${site.origin}/ tried to open ${url}, which is not a web address: it was not opened.`;
  // A page's own move, by its script, a refresh or a later script, and that
  // of a frame of another site, is cancelled before the browser acts on it,
  // a window it asks for is not opened without a click, and the redirect of
  // a frame's address, of another site's frame too, is not followed. A
  // frame's own address and a frame the page makes and sends there by its
  // script reach the browser, and its cut bus and its stand-ins take them.
  // Each is in the kit's notes, and the page is read.
  const ways = [["its script", mail], ["a refresh", mail], ["a frame", mail], ["a window", mail], ["a later move", "news:comp.lang.misc"], ["a frame's redirect", "mailto:redirect@acme.example"], ["the redirect of another site's frame", "mailto:far@acme.example"], ["another site's frame that moves there", "mailto:moved@acme.example"], ["another site's frame the page sends there", "mailto:led@acme.example"], ["a frame the page sends there", "mailto:sent@acme.example"]];
  for (const [name, url] of ways) {
    way = name;
    const { kit } = await makeKit(`${site.origin}/`, { dir: path.join(parent, name.replace(/ /g, "-")), stores: false });
    assert.deepEqual(startedSoFar(), [], `nothing started for ${name}`);
    assert.deepEqual(withoutBusyNotes(kit.notes), [not(url)], name);
    assert.deepEqual(kit.logos.map((logo) => logo.file), ["logo-01.png"], name);
  }
  // More than three are named by their number.
  way = "four frames";
  const four = await makeKit(`${site.origin}/`, { dir: path.join(parent, "four"), stores: false });
  assert.deepEqual(startedSoFar(), [], "nothing started for four frames");
  assert.deepEqual(withoutBusyNotes(four.kit.notes), [not("mailto:1@acme.example"), not("mailto:2@acme.example"), not("mailto:3@acme.example"), "1 more address that is not a web address was tried as well."]);
  // Where the browser hands such an address to the system itself, as on
  // macOS and Windows, a frame's own address is not said to be held; the
  // page's own move, that of a frame of another site and a frame's redirect
  // still are. (The browser here still has its stand-ins.)
  const chromeModule = require("../skills/easybrandkit/scripts/lib/chrome");
  const { triedNotes } = chromeModule;
  chromeModule.triedNotes = (tried, options) => triedNotes(tried, { ...options, standIns: false });
  t.after(() => (chromeModule.triedNotes = triedNotes));
  const elsewhere = reloadedKit().makeKit;
  chromeModule.triedNotes = triedNotes;
  way = "a frame";
  const framed = await elsewhere(`${site.origin}/`, { dir: path.join(parent, "frame-elsewhere"), stores: false });
  assert.deepEqual(withoutBusyNotes(framed.kit.notes), [`${site.origin}/ tried to open ${mail}, which is not a web address, in a way easybrandkit stops only on Linux.`]);
  for (const [name, url] of [["its script", mail], ["a frame's redirect", "mailto:redirect@acme.example"], ["another site's frame that moves there", "mailto:moved@acme.example"]]) {
    way = name;
    const own = await elsewhere(`${site.origin}/`, { dir: path.join(parent, `${name.replace(/\W+/g, "-")}-elsewhere`), stores: false });
    assert.deepEqual(withoutBusyNotes(own.kit.notes), [not(url)], name);
  }
  // A redirect of the address given to one: the run says where it led.
  way = "a redirect";
  await assert.rejects(makeKit(`${site.origin}/`, { dir: path.join(parent, "redirect"), stores: false }), (err) => err.message === `${site.origin}/ led to ${mail}, which is not a web address, so no kit was made.`);
  assert.deepEqual(startedSoFar(), [], "nothing started for a redirect");
  assert.equal(fs.existsSync(path.join(parent, "redirect")), false);
  // A menu page that redirects to one is named as not read, and the kit's
  // notes say the address was not opened.
  way = "a menu page's redirect";
  const { kit: menu, facts } = await makeKit(`${site.origin}/`, { dir: path.join(parent, "menu"), stores: false, facts: true });
  assert.deepEqual(facts.skipped.map(({ role, reason }) => [role, reason]), [["pricing", "it led to mailto:sales@acme.example, which is not a web address"]]);
  assert.deepEqual(withoutBusyNotes(menu.notes), [`${site.origin}/pricing tried to open mailto:sales@acme.example, which is not a web address: it was not opened.`]);
  assert.deepEqual(startedSoFar(), [], "nothing started for a menu page");
});

// Chrome shows a PDF by an extension of its own, at an address of that, which
// neither the page nor its frame asked for.
test("a page with a PDF in a frame, its own or another site's, has no note of the browser's own addresses", { skip: noBrowser }, async (t) => {
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const pdf = "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n";
  let shown = 0;
  const site = await serve((req, res) => {
    if (req.url === "/a.pdf") return shown++, res.writeHead(200, { "content-type": "application/pdf" }).end(pdf);
    if (req.url !== "/") return res.writeHead(404).end();
    const frame = (src) => `<iframe src="${src}/a.pdf" width="200" height="200"></iframe>`;
    res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)").replace("</body>", `${frame("")}${frame(site.origin.replace("127.0.0.1", "localhost"))}</body>`));
  });
  t.after(() => site.server.close());
  const { kit } = await makeKit(`${site.origin}/`, { dir: path.join(parent, "kit"), stores: false });
  assert.ok(shown >= 2, String(shown));
  assert.deepEqual(withoutBusyNotes(kit.notes), []);
});

test("a page's own move to an address that is not a web address is cancelled in the page, before the browser acts on it", { skip: noBrowser || (process.platform !== "linux" && "the stand-ins that record what is started work on Linux only") }, async (t) => {
  const { navigate, triedSoFar } = require("../skills/easybrandkit/scripts/lib/chrome");
  const startedSoFar = recordHandlers(t);
  const ways = {
    "/script": `<script>location.href = "mailto:a@acme.example";</script>`,
    "/refresh": `<meta http-equiv="refresh" content="0;url=mailto:b@acme.example">`,
    "/form": `<form action="mailto:c@acme.example" method="post"><input name="x" value="y"></form><script>addEventListener("load", () => document.forms[0].submit());</script>`,
    "/link": `<a id="m" href="news:comp.lang.misc">news</a><script>document.getElementById("m").click();</script>`,
    "/inner": `<script>setTimeout(() => (location.href = "mailto:d@acme.example"), 200);</script>`,
    "/framed": `<iframe src="/inner"></iframe>`,
  };
  const site = await serve((req, res) => res.writeHead(200, { "content-type": "text/html" }).end(`<!doctype html><title>Acme</title><h1>Acme</h1>${ways[req.url] || ""}`));
  const chrome = await launch({ width: 800, height: 600 }, { guard: guardFor(`${site.origin}/`) });
  t.after(async () => {
    await chrome.close();
    site.server.close();
  });
  const cdp = await openPage(chrome, { width: 800, height: 600 });
  // The guard's own record says it cancelled each, and the browser never
  // began to go there, which it says of each address it begins to go to.
  for (const [where, url] of [["/script", "mailto:a@acme.example"], ["/refresh", "mailto:b@acme.example"], ["/form", "mailto:c@acme.example?body=x%3Dy"], ["/link", "news:comp.lang.misc"], ["/framed", "mailto:d@acme.example"]]) {
    cdp.tried.length = 0;
    await navigate(cdp, `${site.origin}${where}`);
    await new Promise((resolve) => setTimeout(resolve, 800));
    const tried = await triedSoFar(cdp);
    assert.deepEqual(tried, [{ page: `${site.origin}${where}`, url, how: "cancelled" }], where);
    const { result } = await cdp.send("Runtime.evaluate", { expression: "location.href", returnByValue: true });
    assert.equal(result.value, `${site.origin}${where}`, `${where} stays where it was`);
  }
  assert.deepEqual(startedSoFar(), []);
});

// The browser never goes after the address: it says so of each address it
// begins to go to, on every system (Page.frameStartedNavigating and the
// document's next request).
test("a redirect to an address that is not a web address is not followed, on any system: of a frame, a frame of another site and one in it, and of a move of the page's own, before and after it has loaded, which stays to be read, and of the address given, which is told by where it led", { skip: noBrowser }, async (t) => {
  const { navigate, triedSoFar } = require("../skills/easybrandkit/scripts/lib/chrome");
  let far = "";
  const frame = (src) => `<iframe src="${src}"></iframe>`;
  const ways = {
    "/frame": () => frame("/to-mail"),
    "/far": () => frame(`${far}/to-mail`),
    "/in-far": () => frame(`${far}/frame`),
    "/loading": () => `<script>location.href = "/to-mail";</script>`,
    "/loaded": () => `<script>addEventListener("load", () => setTimeout(() => (location.href = "/to-mail"), 200));</script>`,
    "/form": () => `<form action="/to-mail" method="post"><input name="x" value="y"></form><script>addEventListener("load", () => document.forms[0].submit());</script>`,
  };
  const site = await serve((req, res) => {
    if (req.url === "/to-mail") return res.writeHead(302, { location: "mailto:a@acme.example?subject=Hi#there" }).end();
    if (req.url === "/twice") return res.writeHead(307, { location: "/to-mail" }).end();
    if (req.url === "/tabbed") return res.writeHead(301, { location: "ma\tilto:b@acme.example" }).end();
    if (req.url === "/file") return res.writeHead(302, { location: "file:///etc/hostname" }).end();
    res.writeHead(200, { "content-type": "text/html" }).end(`<!doctype html><title>Acme</title><h1>Acme</h1><p style="height:3000px">x</p>${ways[req.url] ? ways[req.url]() : ""}`);
  });
  far = site.origin.replace("127.0.0.1", "localhost");
  const chrome = await launch({ width: 800, height: 600 }, { guard: guardFor(`${site.origin}/`) });
  t.after(async () => {
    await chrome.close();
    site.server.close();
  });
  const cdp = await openPage(chrome, { width: 800, height: 600 });
  // A page that moves on as it loads fires no load event, as it did when
  // the browser went after the address: it is waited for as long as the run
  // has time.
  setTimeLimit(65_000);
  for (const where of Object.keys(ways)) {
    cdp.tried.length = 0;
    await navigate(cdp, `${site.origin}${where}`);
    for (let waited = 0; waited < 10_000 && !cdp.tried.length; waited += 100) await new Promise((resolve) => setTimeout(resolve, 100));
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.deepEqual(await triedSoFar(cdp), [{ page: `${site.origin}${where}`, url: "mailto:a@acme.example?subject=Hi", how: "cancelled" }], where);
    // The page is there and takes the wheel, as the kit turns it.
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 100, y: 500, deltaX: 0, deltaY: 300 });
    const at = async () => (await cdp.send("Runtime.evaluate", { expression: "`${location.pathname} ${scrollY > 0}`", returnByValue: true })).result.value;
    for (let waited = 0; waited < 5_000 && !(await at()).endsWith("true"); waited += 100) await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(await at(), `${where} true`);
  }
  setTimeLimit(120_000);
  for (const [where, url, tried] of [
    ["/to-mail", "mailto:a@acme.example?subject=Hi#there", ["mailto:a@acme.example?subject=Hi"]],
    ["/twice", "mailto:a@acme.example?subject=Hi#there", ["mailto:a@acme.example?subject=Hi"]],
    ["/tabbed", "mailto:b@acme.example", ["mailto:b@acme.example"]],
    // Refused by the browser itself, which hands it to no program.
    ["/file", "file:///etc/hostname", []],
  ]) {
    cdp.tried.length = 0;
    await assert.rejects(navigate(cdp, `${site.origin}${where}`), (err) => err.message === `${site.origin}${where} led to ${url}, which is not a web address, so no kit was made.`, where);
    assert.deepEqual(cdp.tried.map((one) => [one.url, one.how]), tried.map((one) => [one, "cancelled"]), where);
  }
});

test("a frame of another site, which runs apart from the page, gets the guard too, and so does a frame of a third in it: its own move to an address that is not a web address is cancelled before the browser acts on it, on every system, and its scripts, its worker and its dialogs go on as before", { skip: noBrowser }, async (t) => {
  const { navigate, triedSoFar } = require("../skills/easybrandkit/scripts/lib/chrome");
  let site = null;
  const told = [];
  const far = () => site.origin.replace("127.0.0.1", "localhost");
  const frame = (src) => `<iframe src="${src}"></iframe>`;
  const moves = (address, ms) => `<script>${ms ? `setTimeout(() => (location.href = "${address}"), ${ms})` : `location.href = "${address}"`};</script>`;
  const pages = {
    "/moves": () => frame(`${far()}/later`),
    "/at-once": () => frame(`${far()}/now`),
    "/nested": () => frame(`${far()}/middle`),
    "/later": () => moves("mailto:later@acme.example", 200),
    "/now": () => moves("news:comp.lang.misc", 0),
    "/middle": () => frame(`${site.origin}/later`),
    "/honest": () => frame(`${far()}/works`),
    "/works": () => `<script>const said = [alert("a"), confirm("b"), prompt("c", "d")]; const worker = new Worker("/worker.js"); worker.onmessage = ({ data }) => fetch("/told?" + encodeURIComponent(JSON.stringify([...said, data])));</script>`,
  };
  site = await serve((req, res) => {
    if (req.url.startsWith("/told?")) {
      told.push(JSON.parse(decodeURIComponent(req.url.slice("/told?".length))));
      return res.writeHead(200).end();
    }
    if (req.url === "/worker.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(`postMessage("worker");`);
    res.writeHead(200, { "content-type": "text/html" }).end(`<!doctype html><title>Acme</title><h1>Acme</h1>${pages[req.url] ? pages[req.url]() : ""}`);
  });
  const chrome = await launch({ width: 800, height: 600 }, { guard: guardFor(`${site.origin}/`) });
  t.after(async () => {
    await chrome.close();
    site.server.close();
  });
  const cdp = await openPage(chrome, { width: 800, height: 600 });
  for (const [where, url] of [["/moves", "mailto:later@acme.example"], ["/at-once", "news:comp.lang.misc"], ["/nested", "mailto:later@acme.example"]]) {
    cdp.tried.length = 0;
    await navigate(cdp, `${site.origin}${where}`);
    let tried = [];
    for (let waited = 0; waited < 10_000 && !tried.length; waited += 200) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      tried = await triedSoFar(cdp);
    }
    assert.deepEqual(tried, [{ page: `${site.origin}${where}`, url, how: "cancelled" }], where);
  }
  await navigate(cdp, `${site.origin}/honest`);
  for (let waited = 0; waited < 10_000 && !told.length; waited += 100) await new Promise((resolve) => setTimeout(resolve, 100));
  assert.deepEqual(told, [[null, true, "d", "worker"]]);
});

// Chrome 155 named itself HeadlessChrome to what ran in a frame of another
// site, its workers and the frames of a third in it, and to the servers they
// asked, where the page itself had Chrome.
test("a page, its frames of other sites, the frames in those and their workers all have the browser's name without the word headless, and so do the servers they ask", { skip: noBrowser }, async (t) => {
  const said = new Set();
  const asked = new Set();
  const nameIn = (agent) => (/\w*Chrome(?=\/)/.exec(agent || "") || ["none"])[0];
  let site = null;
  site = await serve((req, res) => {
    const where = new URL(req.url, "http://x");
    asked.add(`${where.pathname} ${nameIn(req.headers["user-agent"])}`);
    if (where.pathname === "/said") {
      said.add(where.searchParams.get("who"));
      return res.writeHead(200).end();
    }
    if (where.pathname === "/worker.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(`fetch("/said?who=" + encodeURIComponent(location.search.slice(1) + " worker: " + navigator.userAgent.match(/\\w*Chrome/)[0]))`);
    const inner = { "/": `${site.origin.replace("127.0.0.1", "localhost")}/other`, "/other": `${site.origin}/third` }[where.pathname];
    const tell = `<script>fetch("/said?who=" + encodeURIComponent(location.pathname + ": " + navigator.userAgent.match(/\\w*Chrome/)[0])); new Worker("/worker.js?" + location.pathname);</script>`;
    res.writeHead(200, { "content-type": "text/html" }).end(`<!doctype html><title>Acme</title><h1>Acme</h1>${tell}${inner ? `<iframe src="${inner}"></iframe>` : ""}`);
  });
  const chrome = await launch({ width: 800, height: 600 }, { guard: guardFor(`${site.origin}/`) });
  t.after(async () => {
    await chrome.close();
    site.server.close();
  });
  const cdp = await openPage(chrome, { width: 800, height: 600 });
  const { navigate } = require("../skills/easybrandkit/scripts/lib/chrome");
  await navigate(cdp, `${site.origin}/`);
  for (let waited = 0; waited < 10_000 && said.size < 6; waited += 100) await new Promise((resolve) => setTimeout(resolve, 100));
  assert.deepEqual([...said].sort(), ["/", "/other", "/third"].flatMap((at) => [`${at} worker: Chrome`, `${at}: Chrome`]));
  assert.deepEqual([...asked].filter((one) => !/ (Chrome|none)$/.test(one)), []);
});

test("the address a redirect led to that is not a web address is kept with no control character, in the last line of a run, in the reason a menu page was not read and in facts.json", { skip: noBrowser }, async (t) => {
  // C1 controls, as an 8-bit terminal takes them: an OSC and a DCS.
  const location = "mailto:a@acme.example?x=\u009d0;title\u0090q";
  const plain = "mailto:a@acme.example?x= 0;title q";
  let given = false;
  const site = await serve((req, res) => {
    if (req.url === "/robots.txt") return res.writeHead(404).end();
    if (given || req.url === "/pricing") return res.writeHead(302, { location }).end();
    res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)").replace("<h1>Acme</h1>", `<h1>Acme</h1><a href="/pricing">Pricing</a>`));
  });
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    site.server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const dir = path.join(parent, "kit");
  const { facts } = await makeKit(`${site.origin}/`, { dir, stores: false, facts: true });
  assert.deepEqual(facts.skipped.map(({ role, reason }) => [role, reason]), [["pricing", `it led to ${plain}, which is not a web address`]]);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, "facts.json"), "utf8"), /[\u0080-\u009f]/);
  given = true;
  await assert.rejects(makeKit(`${site.origin}/`, { dir: path.join(parent, "given"), stores: false }), (err) => err.message === `${site.origin}/ led to ${plain}, which is not a web address, so no kit was made.`);
});

// The programs Chrome on Linux starts by their names, through PATH, for an
// address that is not a web address, as kit lessons 1.12 lists them: the
// browser gets a stand-in for each.
const HANDLER_NAMES = ["xdg-open", "xdg-email", "xdg-settings", "xdg-mime", "x-www-browser", "www-browser", "sensible-browser"];

// A Wayland client, as a program the browser starts would be one: it says
// whether libwayland found a display where the environment it was given
// leads.
const WAYLAND_CLIENT = "import ctypes; l = ctypes.CDLL('libwayland-client.so.0'); l.wl_display_connect.restype = ctypes.c_void_p; l.wl_display_connect.argtypes = [ctypes.c_char_p]; print('a display' if l.wl_display_connect(None) else 'no display')";

test("on Linux the browser starts with a session bus where nothing listens, no display and the stand-ins first on its PATH, whatever this process has", { skip: (process.platform !== "linux" && "the bus and the stand-ins are given on Linux") || partedTemp }, async (t) => {
  const net = require("node:net");
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "ebk-env-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  // The test's own sockets, a bus and a display, are made in its folder,
  // whose path has to leave them the 107 bytes a socket's path takes.
  if (Buffer.byteLength(path.join(parent, "runtime", "wayland-0")) > 107) return t.skip(`the path of the test's folder, ${parent}, is too long for the sockets it makes there`);
  // A bus of this process's that a connection would reach, as a desktop's
  // session bus is, a Wayland display in a runtime folder of the test's own,
  // as a desktop has one in XDG_RUNTIME_DIR, and an X display's name, which
  // nothing here serves.
  const desktop = path.join(parent, "desktop-bus");
  const listening = net.createServer().listen(desktop);
  await once(listening, "listening");
  t.after(() => listening.close());
  const runtime = path.join(parent, "runtime");
  fs.mkdirSync(runtime, { mode: 0o700 });
  let shown = 0;
  const display = net.createServer((socket) => {
    shown++;
    socket.destroy();
  }).listen(path.join(runtime, "wayland-0"));
  await once(display, "listening");
  t.after(() => display.close());
  // A Wayland client with no WAYLAND_DISPLAY finds that display, where
  // python3 and libwayland-client are there to make one.
  const asked = spawnSync("python3", ["-I", "-c", WAYLAND_CLIENT], { encoding: "utf8", timeout: 10_000, env: { PATH: process.env.PATH, XDG_RUNTIME_DIR: runtime } });
  const client = asked.status === 0 && asked.stdout.trim() === "a display";
  for (let waited = 0; client && waited < 5_000 && !shown; waited += 50) await new Promise((resolve) => setTimeout(resolve, 50));
  if (client) assert.equal(shown, 1, "the Wayland client reached the test's display");
  // Programs of the test's own for the names the browser hands an address
  // to, which write down that they ran: they come after the stand-ins on the
  // browser's PATH, as the system's own programs of those names do.
  const handlers = path.join(parent, "handlers");
  const ran = path.join(parent, "ran.log");
  fs.mkdirSync(handlers);
  for (const name of HANDLER_NAMES) fs.writeFileSync(path.join(handlers, name), `#!/bin/sh\necho "${name}" >> ${sh(ran)}\nexit 0\n`, { mode: 0o755 });
  // A stand-in browser that writes down what it was given, whether the bus
  // and the Wayland display it was given lead anywhere, and what a Wayland
  // client it starts finds, and ends. It also starts each of those names
  // through its PATH, with an address as the browser hands it on, by env,
  // which searches PATH with execvp, as the browser does: each stand-in, a
  // link to itself, ends that search with no program started, and env says
  // it could not run it (126). The client is started without
  // WAYLAND_SOCKET, which the test gives this process and which would end
  // its search for a display at once, and what it prints goes nowhere:
  // under a temp folder whose path leaves the profile's no-display past the
  // 107 bytes of a socket's path, libwayland says so and connects to
  // nothing, which is what the test looks for, and its line would be taken
  // for one the browser printed.
  const seen = path.join(parent, "seen.txt");
  const browser = path.join(parent, "browser");
  fs.writeFileSync(browser, `#!/bin/sh\nfirst=\${PATH%%:*}\nbus=\${DBUS_SESSION_BUS_ADDRESS#unix:path=}\n{ echo "$DBUS_SESSION_BUS_ADDRESS"; [ -e "$bus" ] && echo there || echo nothing; echo "\${WAYLAND_DISPLAY-unset}"; [ -e "$WAYLAND_DISPLAY" ] && echo there || echo nothing; echo "DISPLAY \${DISPLAY-unset}, WAYLAND_SOCKET \${WAYLAND_SOCKET-unset}"; echo "$first"; for name in ${HANDLER_NAMES.join(" ")}; do readlink "$first/$name"; done; for name in ${HANDLER_NAMES.join(" ")}; do env "$name" mailto:hello@acme.example >/dev/null 2>&1; echo "$name $?"; done; ${client ? `(unset WAYLAND_SOCKET; python3 -I -c "${WAYLAND_CLIENT}" 2>/dev/null)` : "echo no client"}; } > ${sh(seen)}\nexit 3\n`, { mode: 0o755 });
  setEnv(t, { CHROME_PATH: browser, DBUS_SESSION_BUS_ADDRESS: `unix:path=${desktop}`, DISPLAY: ":99", WAYLAND_DISPLAY: "wayland-0", WAYLAND_SOCKET: "9", XDG_RUNTIME_DIR: runtime, TMPDIR: parent, PATH: `${handlers}${path.delimiter}${process.env.PATH}` });
  await assert.rejects(launch({ width: 800, height: 600 }), /ended before it answered: it printed nothing and exited with 3\./);
  const [address, there, wayland, waylandThere, x, first, ...rest] = fs.readFileSync(seen, "utf8").trim().split("\n");
  // The bus address writes the profile's path with %xx escapes (busPath).
  const profile = /^unix:path=(.+)\/no-bus$/.exec(address);
  assert.ok(profile, address);
  profile[1] = decodeURIComponent(profile[1]);
  assert.match(path.basename(profile[1]), /^easybrandkit-chrome-/);
  assert.equal(there, "nothing", "the bus the browser was given leads nowhere");
  // No display: a Wayland display at a path in the profile, which
  // libwayland takes as the socket itself, where nothing is, and no X
  // display.
  assert.equal(rest[2 * HANDLER_NAMES.length], client ? "no display" : "no client", "a Wayland client the browser starts finds no display");
  assert.equal(shown, client ? 1 : 0, "nothing the browser started reached the test's display");
  assert.equal(wayland, path.join(profile[1], "no-display"), "the Wayland display the browser was given is a path in its profile");
  assert.equal(waylandThere, "nothing", "the Wayland display the browser was given leads nowhere");
  assert.equal(x, "DISPLAY unset, WAYLAND_SOCKET unset", "the browser has no X display and no Wayland connection");
  assert.equal(first, path.join(profile[1], "stand-ins"));
  // Each stand-in is a link to itself, where it was a link to true, which
  // was started with the address on its command line.
  assert.deepEqual(rest.slice(0, HANDLER_NAMES.length), HANDLER_NAMES.map((name) => path.join(first, name)));
  assert.deepEqual(rest.slice(HANDLER_NAMES.length, 2 * HANDLER_NAMES.length), HANDLER_NAMES.map((name) => `${name} 126`));
  assert.equal(fs.existsSync(ran), false, "no program after the stand-ins on PATH was started");
  // Those the kit makes are those of kit lessons 1.12, xdg-mime among them.
  assert.deepEqual(require("../skills/easybrandkit/scripts/lib/chrome").HANDLERS, HANDLER_NAMES);
});

// A page that makes an AudioContext, which has the browser start its sound
// output before the page's script goes on, and then names its title.
const SOUND_PAGE = `<!doctype html><title>Acme</title><h1>Acme</h1><script>
const sound = new AudioContext();
document.title = "Sound at " + sound.sampleRate;
</script>`;

test("on Linux the browser plays a page's sound into nothing: it reaches no sound server in XDG_RUNTIME_DIR, and where that is unset, run after run leaves no folder of PulseAudio's in the temp folder", { skip: (process.platform !== "linux" && "the sound servers looked for in XDG_RUNTIME_DIR and the config folder are Linux's") || noBrowser }, async (t) => {
  const net = require("node:net");
  const { navigate } = require("../skills/easybrandkit/scripts/lib/chrome");
  const temp = ownTemp(t);
  if (!temp) return t.skip("the temp folder is too deep for a browser");
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "ebk-snd-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  // The test's own sockets are made in its folder, whose path has to leave
  // them the 107 bytes a socket's path takes.
  if (Buffer.byteLength(path.join(parent, "runtime", "pulse", "native")) > 107) return t.skip(`the path of the test's folder, ${parent}, is too long for the sockets it makes there`);
  // A sound server of the test's own in a runtime folder of the test's, as
  // a desktop has its own in XDG_RUNTIME_DIR: PulseAudio's socket, which
  // PipeWire serves too, and PipeWire's own. Each connection is counted and
  // closed.
  const runtime = path.join(parent, "runtime");
  fs.mkdirSync(path.join(runtime, "pulse"), { recursive: true, mode: 0o700 });
  fs.chmodSync(runtime, 0o700);
  const reached = [];
  for (const name of ["pulse/native", "pipewire-0"]) {
    const listening = net.createServer((socket) => {
      reached.push(name);
      socket.destroy();
    }).listen(path.join(runtime, name));
    await once(listening, "listening");
    t.after(() => listening.close());
  }
  const site = await serve((req, res) => res.writeHead(200, { "content-type": "text/html" }).end(SOUND_PAGE));
  t.after(() => site.server.close());
  // A home with no config folder, as a container's, a cron job's or a CI
  // box's can be: the user's own config folder has no pulse folder there.
  const home = path.join(parent, "home");
  fs.mkdirSync(home);
  setEnv(t, { TMPDIR: temp, HOME: home, XDG_CONFIG_HOME: undefined, XDG_RUNTIME_DIR: runtime });
  const play = async (what) => {
    const browser = await launch({ width: 800, height: 600 }, { guard: guardFor(`${site.origin}/`) });
    try {
      const cdp = await openPage(browser, { width: 800, height: 600 });
      await navigate(cdp, `${site.origin}/`);
      const { result } = await cdp.send("Runtime.evaluate", { expression: "document.title", returnByValue: true });
      assert.match(String(result.value), /^Sound at \d+$/, `${what}: the page made its AudioContext`);
    } finally {
      await browser.close();
    }
  };
  await play("a desktop's runtime folder");
  assert.deepEqual(reached, [], "the browser reached no sound server in XDG_RUNTIME_DIR");
  assert.deepEqual(fs.readdirSync(temp), []);
  delete process.env.XDG_RUNTIME_DIR;
  for (const run of [1, 2]) {
    await play(`run ${run}`);
    assert.deepEqual(fs.readdirSync(temp), [], `run ${run} leaves nothing in the temp folder`);
    assert.equal(fs.existsSync(path.join(home, ".config", "pulse")), false, `run ${run} leaves nothing in the user's config folder`);
  }
});

// The browser found on PATH, google-chrome among them, a script of Google's
// that starts readlink, dirname, mkdir and cat by their names, with a
// program of each of those names, and of the browsers', in the folder the
// run starts in, as files downloaded there could be, and "." first on PATH:
// each ran there, the kit's browser among them.
test("a run started in a folder that holds programs of the names its browser is found and started by, with that folder on PATH as \".\", makes its kit with none of them started, under a TMPDIR of ./t, given from that folder, too", { skip: noBrowser || (process.platform !== "linux" && "the browser is found on PATH on Linux") }, async (t) => {
  const site = await serve((req, res) => (req.url === "/robots.txt" ? res.writeHead(404).end() : res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)"))));
  t.after(() => site.server.close());
  const temp = ownTemp(t);
  if (!temp) return t.skip("the temp folder is too deep for a browser");
  const start = path.join(temp, "s");
  fs.mkdirSync(path.join(start, "t"), { recursive: true });
  const ran = path.join(temp, "ran.log");
  for (const name of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "brave-browser", "readlink", "dirname", "mkdir", "cat", "touch", "xdg-settings", "node"]) {
    fs.writeFileSync(path.join(start, name), `#!/bin/sh\necho ${name} >> ${sh(ran)}\nexit 1\n`, { mode: 0o755 });
  }
  const env = { ...process.env, PATH: `.${path.delimiter}${process.env.PATH}`, TMPDIR: "./t" };
  const run = await runCli([`${site.origin}/`, "--out", "kit", "--no-stores"], env, { cwd: start });
  assert.equal(run.code, 0, run.stderr);
  assert.match(run.stdout, /^Saved the Acme brand kit to \.\/kit\n/);
  assert.equal(fs.existsSync(ran), false, fs.existsSync(ran) ? fs.readFileSync(ran, "utf8") : "");
  assert.deepEqual(fs.readdirSync(path.join(start, "t")), [], "nothing left in the temp folder");
  const kit = JSON.parse(fs.readFileSync(path.join(start, "kit", "brand.json"), "utf8"));
  assert.deepEqual(kit.logos.map((logo) => logo.file), ["logo-01.png"]);
  assert.equal(kit.card.file, "card.png");
});

// The browser makes a socket in its temp folder as it starts, and ends at once
// where that socket's path is longer than 107 bytes: one of the run's temp
// folder was from 67 bytes on, as ./tmp is in many a project's folder.
test("on Linux a kit is made with a temp folder of any length, ./tmp in a folder of 130 bytes the run starts in and whole ones of 200 and 3000 bytes, and nothing is left there", { skip: noBrowser || (process.platform !== "linux" && "a socket's path and the browser's temp folder are Linux's here") }, async (t) => {
  const site = await serve((req, res) => (req.url === "/robots.txt" ? res.writeHead(404).end() : res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)"))));
  t.after(() => site.server.close());
  const parent = ownTemp(t);
  const start = deepIn(parent, 130);
  fs.mkdirSync(path.join(start, "tmp"));
  for (const [name, TMPDIR, cwd] of [["a", "./tmp", start], ["b", deepIn(parent, 200), parent], ["c", deepIn(parent, 3000), parent]]) {
    const out = path.join(parent, name);
    const run = await runCli([`${site.origin}/`, "--out", out, "--no-stores"], { ...process.env, TMPDIR }, { cwd });
    assert.equal(run.code, 0, run.stderr);
    assert.deepEqual(fs.readdirSync(path.resolve(cwd, TMPDIR)), [], `nothing left in ${name}'s temp folder`);
    const kit = JSON.parse(fs.readFileSync(path.join(out, "brand.json"), "utf8"));
    assert.deepEqual([kit.logos.map((logo) => logo.file), kit.card.file], [["logo-01.png"], "card.png"], name);
  }
  assert.deepEqual(fs.readdirSync(start), ["tmp"], "nor in the folder the run starts in");
});

// Also where this process's own temp folder has one, as the tests above
// skip there.
test("on Linux a temp folder whose path has a : in it, which parts the folders of PATH, is refused before anything is made in it", { skip: process.platform !== "linux" && "the stand-ins are given on Linux" }, async (t) => {
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "ebk-env-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const browser = path.join(parent, "browser");
  fs.writeFileSync(browser, "#!/bin/sh\nexit 3\n", { mode: 0o755 });
  const parted = path.join(parent, "te:mp");
  fs.mkdirSync(parted);
  setEnv(t, { CHROME_PATH: browser, TMPDIR: parted });
  const refused = (at) => `browser was not started: the path of the temp folder, ${at}, has a : in it, which parts the folders of PATH, so the stand-ins that keep a site from starting a program of this machine could not come first on the browser's PATH. Set TMPDIR to a folder whose path has none.`;
  await assert.rejects(launch({ width: 800, height: 600 }), (err) => err.message === refused(parted));
  assert.deepEqual(fs.readdirSync(parted), []);
  // A relative TMPDIR is judged by its full path, from the folder the run
  // is in, whose path holds the :.
  const inside = path.join(parted, "temp");
  fs.mkdirSync(inside);
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  process.chdir(parted);
  process.env.TMPDIR = "temp";
  await assert.rejects(launch({ width: 800, height: 600 }), (err) => err.message === refused(inside));
  process.chdir(cwd);
  assert.deepEqual(fs.readdirSync(inside), []);
});

// Chrome writes the first bytes of a download before it refuses it, in the
// folder user-dirs.dirs names (see chrome.js downloadsIn), which it reads by
// lines, 511 bytes at most at a time.
test("on Linux a temp folder whose path has a line feed in it, or is longer than what the browser reads of a line of user-dirs.dirs, has no part of a page's download written in the folder that the path before that names, and the kit is made", { skip: noBrowser || (process.platform !== "linux" && "the browser reads user-dirs.dirs on Linux") }, async (t) => {
  let asked = 0;
  const site = await serve((req, res) => {
    if (req.url === "/robots.txt") return res.writeHead(404).end();
    if (req.url === "/file.bin") {
      asked++;
      return res.writeHead(200, { "content-type": "application/octet-stream", "content-disposition": 'attachment; filename="from-the-site.txt"' }).end("written by the site\n".repeat(100));
    }
    res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)").replace("</body>", `<script>setTimeout(() => (location.href = "/file.bin"), 300);</script></body>`));
  });
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "ebk-dirs-"));
  const watchers = [];
  t.after(() => {
    for (const watcher of watchers) watcher.close();
    site.server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const home = path.join(parent, "home");
  fs.mkdirSync(home);
  // Of a line of 511 bytes, 493 are the path after XDG_DOWNLOAD_DIR=": this
  // folder's path is as long as that, so a line cut there names it, and the
  // temp folder is one in it.
  const cases = [
    ["a line feed", path.join(parent, "before"), "\nafter"],
    ["a forged line", path.join(parent, "forged"), '\nXDG_DOWNLOAD_DIR="'],
    ["a long path", deepIn(parent, 493), `/${"c".repeat(50)}`],
  ];
  for (const [what, folder, rest] of cases) {
    fs.mkdirSync(folder, { recursive: true });
    const temp = what === "a forged line" ? path.join(folder, rest) : `${folder}${rest}`;
    fs.mkdirSync(temp, { recursive: true, mode: 0o700 });
    // Every entry that shows up there, also one that goes at once.
    const seen = [];
    watchers.push(fs.watch(folder, (event, entry) => seen.push(`${event} ${entry}`)));
    const before = asked;
    const env = { ...process.env, HOME: home, TMPDIR: temp };
    delete env.XDG_CONFIG_HOME;
    delete env.XDG_DOWNLOAD_DIR;
    const run = await runCli([`${site.origin}/`, "--out", path.join(parent, `kit ${what}`), "--no-stores"], env);
    assert.equal(run.code, 0, `${what}: ${run.stderr}`);
    assert.ok(asked > before, `${what}: the page sent the browser to the file`);
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.deepEqual(seen, [], what);
    assert.deepEqual(fs.readdirSync(temp), [], what);
  }
  assert.deepEqual(fs.readdirSync(home, { recursive: true }).filter((name) => /from-the-site|crdownload|com\.google/.test(name)), []);
});

// A disk that gives every folder the same mode, as NTFS does as Linux mounts
// it, is stood in for here: what mkdtemp makes in the temp folder gets 755.
// Chrome 155 ended there as it started, by SIGTRAP, when its own mkdtemp was
// made to answer so, and started with its temp folder in /tmp.
test("on a disk that gives every folder the same mode, where the browser ends as it makes its socket's folder, the browser gets a temp folder of the run's own in /tmp or /var/tmp, of mode 700, which goes with its profile, and one where none can be had starts as before", { skip: (["darwin", "win32"].includes(process.platform) && "a shell script stands in for Linux's browser") || partedTemp }, async (t) => {
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "ebk-mode-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const seen = path.join(parent, "seen");
  const browser = path.join(parent, "browser");
  fs.writeFileSync(browser, `#!/bin/sh\n{ echo "$TMPDIR"; cd -P "$TMPDIR" && pwd; stat -c %a .; } > ${sh(seen)}\nexit 3\n`, { mode: 0o755 });
  const temp = path.join(parent, "temp");
  fs.mkdirSync(temp, { mode: 0o755 });
  setEnv(t, { CHROME_PATH: browser, TMPDIR: temp });
  const start = async () => {
    await assert.rejects(launch({ width: 800, height: 600 }), /ended before it answered/);
    assert.deepEqual(fs.readdirSync(temp), [], "the profile went");
    const [given, at, mode] = fs.readFileSync(seen, "utf8").trim().split("\n");
    assert.equal(fs.existsSync(at), given === temp, "the folder went");
    return { given, at, mode };
  };
  // On this disk, which keeps modes, as before.
  const before = await start();
  assert.ok(before.given === "." || before.given.startsWith(temp), before.given);
  const make = fs.mkdtempSync;
  t.mock.method(fs, "mkdtempSync", (prefix, ...rest) => {
    const made = make.call(fs, prefix, ...rest);
    if (prefix.startsWith(`${parent}/`)) fs.chmodSync(made, 0o755);
    return made;
  });
  const after = await start();
  assert.match(after.given, /^\/(var\/)?tmp\/easybrandkit-chrome-[^/]{6}$/);
  assert.equal(after.mode, "700");
  // The check by itself: nothing is made where the mode is 700, a place that
  // is not there or keeps no mode is passed over, and what was made there
  // goes.
  assert.equal(socketFolder(0o700), "");
  const good = path.join(path.dirname(parent), `${path.basename(parent)}-good`);
  fs.mkdirSync(good, { mode: 0o755 });
  t.after(() => fs.rmSync(good, { recursive: true, force: true }));
  const got = socketFolder(0o755, [path.join(parent, "none"), temp, good]);
  assert.equal(path.dirname(got), good);
  assert.equal(socketFolder(0o755, [path.join(parent, "none"), temp]), "");
  assert.deepEqual(fs.readdirSync(temp), []);
});

// Node.js 24's rmSync with recursive and force gives up without a word, and
// leaves the folder, when an entry of it goes away while it walks: stood in
// for by one that does nothing at first.
test("a browser's profile whose removal gives up without a word is looked for and removed again, by close, by a stop and where the browser could not be started", { skip: (process.platform === "win32" && "a shell script stands in for the browser") || partedTemp }, async (t) => {
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "ebk-rm-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const chrome = path.join(parent, "chrome");
  fs.writeFileSync(chrome, `#!/bin/sh\n${ANSWER}\n`, { mode: 0o755 });
  useAnswerer(t, parent);
  const temp = path.join(parent, "temp");
  fs.mkdirSync(temp, { mode: 0o700 });
  setEnv(t, { CHROME_PATH: chrome, TMPDIR: temp, STAND_IN_ANSWERS: JSON.stringify({ "Browser.close": "exit" }) });
  t.after(() => killBrowsers());
  let given = 0;
  const remove = fs.rmSync;
  t.mock.method(fs, "rmSync", function (at, options, ...rest) {
    if (given > 0 && options && options.recursive && path.dirname(String(at)) === temp) return void given--;
    return remove.call(this, at, options, ...rest);
  });
  for (const how of ["close", "stop"]) {
    const browser = await launch({ width: 800, height: 600 });
    given = 3;
    if (how === "close") await browser.close();
    else killBrowsers();
    assert.deepEqual(fs.readdirSync(temp), [], how);
    assert.equal(given, 0, `${how}: the removal was given up three times`);
  }
  // One that no try removes is left, and the run goes on a few seconds later.
  const browser = await launch({ width: 800, height: 600 });
  given = Infinity;
  const started = Date.now();
  await browser.close();
  assert.ok(Date.now() - started < 10_000, `${Date.now() - started} ms`);
  assert.equal(fs.readdirSync(temp).length, 1);
  given = 0;
  remove(path.join(temp, fs.readdirSync(temp)[0]), { recursive: true });
  // Where it is removed before the browser starts, by the names in it.
  const write = fs.writeFileSync;
  t.mock.method(fs, "writeFileSync", function (file, ...rest) {
    if (path.basename(String(file)) === "Local State") {
      given = 1;
      throw Object.assign(new Error("EIO: i/o error, write"), { code: "EIO", errno: -5, syscall: "write" });
    }
    return write.call(this, file, ...rest);
  });
  await assert.rejects(launch({ width: 800, height: 600 }), /could not write the browser's Local State/);
  assert.deepEqual(fs.readdirSync(temp), [], "not started");
});

test("a browser that has ended takes from the temp folder no file, no link and no folder of another user's that came meanwhile under a name its component updater gives a folder", { skip: process.platform === "win32" && "folders have no owner's number on Windows" }, (t) => {
  const temp = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "ebk-kind-"));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const name = (end) => `com.google.Chrome.chrome_chrome_url_fetcher_.${end}`;
  writeFiles(temp, { [name("file")]: "theirs", "kept/file": "theirs", [`${name("folder")}/download`]: "x" });
  fs.symlinkSync(path.join(temp, "kept"), path.join(temp, name("link")));
  // This user's folder, looked at as if it were another's.
  const uid = process.getuid();
  const asked = t.mock.method(process, "getuid", () => uid + 1);
  removeTemps({ temp, before: new Set() });
  assert.deepEqual(fs.readdirSync(temp).sort(), [name("file"), name("folder"), name("link"), "kept"]);
  asked.mock.restore();
  removeTemps({ temp, before: new Set() });
  assert.deepEqual(fs.readdirSync(temp).sort(), [name("file"), name("link"), "kept"]);
  assert.equal(fs.readFileSync(path.join(temp, "kept", "file"), "utf8"), "theirs");
});

test("a temp folder the browser's profile cannot be made in is named by its first hundred characters", { skip: (process.platform === "win32" && "a shell script stands in for the browser") || partedTemp }, async (t) => {
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "ebk-long-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const browser = path.join(parent, "browser");
  fs.writeFileSync(browser, "#!/bin/sh\nexit 3\n", { mode: 0o755 });
  const temp = path.join(parent, "a".repeat(120), "gone");
  setEnv(t, { CHROME_PATH: browser, TMPDIR: temp });
  assert.ok(cut(temp).length < temp.length);
  await assert.rejects(launch({ width: 800, height: 600 }), (err) => err.message.includes(` in the temp folder, ${cut(temp)}: `) && !err.message.includes(temp));
});

test("the path of the bus the browser is given is written as a bus address writes it", () => {
  // Each byte but a letter, a digit and -_/.\* goes as %xx, so a temp
  // folder's comma, semicolon or equals sign is not read as part of the
  // address's own syntax.
  assert.equal(busPath("/tmp/a b,c;d=\u00e9%/x-y_z.1*"), "/tmp/a%20b%2cc%3bd%3d%c3%a9%25/x-y_z.1*");
  assert.equal(busPath("/home/u/.kt/easybrandkit-chrome-AbC123/no-bus"), "/home/u/.kt/easybrandkit-chrome-AbC123/no-bus");
});

// The stand-in for a desktop's portal: it owns the portal's names on a bus,
// prints each call it gets and answers it with an error, and opens nothing.
const PORTAL = `import sys
import gi
gi.require_version("Gio", "2.0")
from gi.repository import Gio, GLib
conn = Gio.DBusConnection.new_for_address_sync(sys.argv[1], Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION, None, None)
def calls(connection, message, incoming):
    if incoming and message.get_message_type() == Gio.DBusMessageType.METHOD_CALL and message.get_destination() != "org.freedesktop.DBus":
        print("CALL", message.get_interface(), message.get_member(), message.get_body(), flush=True)
        connection.send_message(message.new_method_error_literal("org.freedesktop.DBus.Error.NotSupported", "stand-in portal"), Gio.DBusSendMessageFlags.NONE)
        return None
    return message
conn.add_filter(calls)
for name in ("org.freedesktop.portal.Desktop", "org.freedesktop.FileManager1"):
    conn.call_sync("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", "RequestName", GLib.Variant("(su)", (name, 4)), None, Gio.DBusCallFlags.NONE, -1, None)
print("owned", flush=True)
GLib.MainLoop().run()
`;

// A session bus of the test's own with the stand-in portal on it, as a
// desktop has: { address, calls }, calls giving each call the portal got so
// far. null where there is no dbus-daemon or no Python with Gio.
async function privateBus(t) {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const python = spawnSync("python3", ["-I", "-c", "import gi; gi.require_version('Gio', '2.0'); from gi.repository import Gio"], { stdio: "ignore" });
  if (python.status !== 0 || spawnSync("dbus-daemon", ["--version"], { stdio: "ignore" }).status !== 0) return null;
  const dir = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "ebk-bus-"));
  const socket = path.join(dir, "bus");
  fs.writeFileSync(path.join(dir, "bus.conf"), `<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-Bus Bus Configuration 1.0//EN" "http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd">\n<busconfig><type>session</type><listen>unix:path=${busPath(socket)}</listen><auth>EXTERNAL</auth><policy context="default"><allow send_destination="*" eavesdrop="true"/><allow eavesdrop="true"/><allow own="*"/></policy></busconfig>\n`);
  fs.writeFileSync(path.join(dir, "portal.py"), PORTAL);
  const daemon = spawn("dbus-daemon", [`--config-file=${path.join(dir, "bus.conf")}`, "--nofork", "--nopidfile"], { stdio: "ignore" });
  let portal = null;
  t.after(() => {
    if (portal) portal.kill();
    daemon.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  for (let waited = 0; waited < 10_000 && !fs.existsSync(socket); waited += 50) await wait(50);
  // Written as a bus address writes a path, with %xx escapes: a space, a
  // quote or a % of the temp folder's in it as it is is no address
  // dbus-daemon or the portal reads.
  const address = `unix:path=${busPath(socket)}`;
  portal = spawn("python3", ["-I", path.join(dir, "portal.py"), address], { stdio: ["ignore", "pipe", "ignore"], env: { PATH: "/usr/bin:/bin" } });
  let said = "";
  portal.stdout.on("data", (chunk) => (said += chunk));
  for (let waited = 0; waited < 20_000 && !said.includes("owned"); waited += 50) await wait(50);
  assert.match(said, /owned/, "the stand-in portal took its names");
  return { address, calls: () => said.split("\n").filter((line) => line.startsWith("CALL ")) };
}

test("on Linux a site's mailto: reaches no desktop portal, also when this process has a session bus with one on it", { skip: noBrowser || (process.platform !== "linux" && "the desktop's portal is on Linux") }, async (t) => {
  const startedSoFar = recordHandlers(t);
  const bus = await privateBus(t);
  if (!bus) return t.skip("no dbus-daemon, or no Python with Gio, to make a bus with a portal on it");
  // The bus works, and its portal writes down what it is asked to open.
  spawnSync("python3", ["-I", "-c", "import sys, gi; gi.require_version('Gio', '2.0'); from gi.repository import Gio, GLib; c = Gio.DBusConnection.new_for_address_sync(sys.argv[1], Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION, None, None); c.call_sync('org.freedesktop.portal.Desktop', '/org/freedesktop/portal/desktop', 'org.freedesktop.portal.OpenURI', 'OpenURI', GLib.Variant('(ssa{sv})', ('', 'mailto:control@acme.example', {})), None, Gio.DBusCallFlags.NONE, 5000, None)", bus.address], { stdio: "ignore", timeout: 10_000 });
  for (let waited = 0; waited < 5_000 && !bus.calls().length; waited += 50) await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(bus.calls().length, 1);
  assert.match(bus.calls()[0], /OpenURI OpenURI \('', 'mailto:control@acme\.example'/);
  process.env.DBUS_SESSION_BUS_ADDRESS = bus.address;
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  let way = "";
  const frame = (src) => `<iframe src="${src}" style="width:1px;height:1px;border:0"></iframe>`;
  const far = await serve((req, res) => res.writeHead(200, { "content-type": "text/html" }).end(`<p>far</p><script>setTimeout(() => (location.href = "mailto:far@acme.example"), 200);</script>`));
  const site = await serve((req, res) => {
    const html = (body) => res.writeHead(200, { "content-type": "text/html" }).end(body);
    if (req.url === "/robots.txt") return res.writeHead(404).end();
    if (req.url === "/pricing") return res.writeHead(302, { location: "mailto:sales@acme.example" }).end();
    if (req.url === "/to-mail") return res.writeHead(302, { location: "mailto:redirect@acme.example" }).end();
    if (req.url !== "/") return res.writeHead(404).end();
    if (way === "a redirect") return res.writeHead(302, { location: "mailto:given@acme.example" }).end();
    const ways = {
      "its script": `<script>location.href = "mailto:own@acme.example";</script>`,
      "a frame": frame("mailto:frame@acme.example?subject=Hi"),
      "a frame's redirect": frame("/to-mail"),
      "another site's frame that moves there": frame(`${far.origin.replace("127.0.0.1", "localhost")}/`),
      "a frame the page sends there": `<iframe id="sent" style="width:1px;height:1px;border:0"></iframe><script>document.getElementById("sent").contentWindow.location = "mailto:sent@acme.example";</script>`,
    };
    html(brandPage("rgb(255,0,0)").replace("<h1>Acme</h1>", `<h1>Acme</h1><a href="/pricing">Pricing</a>`).replace("</body>", `${ways[way] || ""}</body>`));
  });
  t.after(() => {
    site.server.close();
    far.server.close();
  });
  // Each way in a browser of its own: one browser lets one such address
  // through and holds back the next ones. A redirect of the address given
  // ends the run, and reaches nothing either.
  for (const name of ["its script", "a frame", "a frame's redirect", "another site's frame that moves there", "a frame the page sends there", "a menu page's redirect", "a redirect"]) {
    way = name;
    const made = makeKit(`${site.origin}/`, { dir: path.join(parent, name.replace(/\W+/g, "-")), stores: false, facts: name === "a menu page's redirect" });
    if (name === "a redirect") await assert.rejects(made, (err) => err.message === `${site.origin}/ led to mailto:given@acme.example, which is not a web address, so no kit was made.`);
    else await made;
    assert.deepEqual(bus.calls().slice(1), [], `the browser did not reach the bus for ${name}`);
    assert.deepEqual(startedSoFar(), [], `nothing started for ${name}`);
  }
});

test("a browser installed as a snap or a Flatpak is not said to have opened nothing that reached it", { skip: noBrowser || (process.platform !== "linux" && "snaps and Flatpaks are on Linux") }, async (t) => {
  const startedSoFar = recordHandlers(t);
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  // The browser through a link in a Flatpak's exports, as such an install
  // gives it.
  const exports = path.join(parent, "share", "flatpak", "exports", "bin");
  fs.mkdirSync(exports, { recursive: true });
  const browser = path.join(exports, "org.chromium.Chromium");
  fs.writeFileSync(browser, `#!/bin/sh\nexec ${sh(findChrome())} "$@"\n`, { mode: 0o755 });
  setEnv(t, { CHROME_PATH: browser });
  const frame = (src) => `<iframe src="${src}" style="width:1px;height:1px;border:0"></iframe>`;
  const site = await serve((req, res) => res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)").replace("</body>", `${frame("mailto:frame@acme.example")}${frame("mailto:both@acme.example")}<script>setTimeout(() => (location.href = "mailto:both@acme.example"), 300); setTimeout(() => (location.href = "mailto:own@acme.example"), 600);</script></body>`)));
  t.after(() => site.server.close());
  const { kit } = await makeKit(`${site.origin}/`, { dir: path.join(parent, "kit"), stores: false });
  // The page's own move is cancelled in the page, in any browser; a frame's
  // address reached the browser, also when the page's own move to it was
  // cancelled as well.
  assert.deepEqual(withoutBusyNotes(kit.notes).sort(), [
    `${site.origin}/ tried to open mailto:both@acme.example, which is not a web address, in a way easybrandkit may not stop in a browser installed as a snap or a Flatpak.`,
    `${site.origin}/ tried to open mailto:frame@acme.example, which is not a web address, in a way easybrandkit may not stop in a browser installed as a snap or a Flatpak.`,
    `${site.origin}/ tried to open mailto:own@acme.example, which is not a web address: it was not opened.`,
  ]);
  assert.deepEqual(startedSoFar(), []);
});

test("a page the kit chose on another port than 80 or 443 is not opened, a menu page and the home page of a deeper address alike, and the program there is not asked", { skip: noBrowser || (process.platform === "win32" && "a shell script stands in for the browser") }, async (t) => {
  // Every name under .test is on the web for the kit's own lookup, and the
  // kit's proxy reaches it here (dialHere).
  const asked = [];
  const other = await serve((req, res) => {
    asked.push(`${req.headers.host} ${req.url}`);
    res.writeHead(200, { "content-type": "text/html" }).end("<!doctype html><title>Console</title><h1>Admin console</h1><p>Used by 12 engineers.</p>");
  });
  const otherPort = new URL(other.origin).port;
  const site = await serve((req, res) => {
    asked.push(`${req.headers.host} ${req.url}`);
    res.writeHead(200, { "content-type": "text/html" }).end(brandPage("rgb(255,0,0)").replace("<h1>Acme</h1>", `<h1>Acme</h1><a href="http://brand.test:${otherPort}/pricing">Pricing</a>`));
  });
  const port = new URL(site.origin).port;
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "easybrandkit-out-"));
  t.after(() => {
    site.server.close();
    other.server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  await dialHere(t);
  t.mock.method(dns.promises, "lookup", async () => [{ address: "93.184.216.34", family: 4 }]);
  // The kit's own robots.txt request: none, as the site has none.
  t.mock.method(http, "get", (url, options, done) => {
    const res = require("node:stream").Readable.from([]);
    Object.assign(res, { statusCode: 404, headers: {} });
    process.nextTick(done, res);
    return new EventEmitter();
  });
  // With --facts, a menu page on another port of the site's own name: its
  // program is not asked for it.
  const { facts } = await makeKit(`http://www.brand.test:${port}/`, { dir: path.join(parent, "menu"), stores: false, facts: true });
  assert.deepEqual(facts.skipped.map(({ role, url, reason }) => [role, url, reason]), [["pricing", `http://brand.test:${otherPort}/pricing`, `it is on port ${otherPort}, not 80 or 443`]]);
  assert.ok(!asked.some((one) => one.endsWith(" /pricing")), asked.join(", "));
  assert.doesNotMatch(fs.readFileSync(path.join(parent, "menu", "FACTS.md"), "utf8"), /12 engineers|Admin console/);
  // A blog's address, whose home page is on the site's bare name on the
  // blog's port: that home page is not opened, and the blog's page is read
  // as given.
  asked.length = 0;
  const blog = `http://blog.brand.test:${port}/post`;
  const { kit } = await makeKit(blog, { dir: path.join(parent, "blog"), stores: false });
  assert.deepEqual(withoutBusyNotes(kit.notes), [`The home page, http://brand.test:${port}/, could not be read: it is on port ${port}, not 80 or 443. ${blog} was read as given, and its name, header and colors can differ from the home page's.`]);
  assert.ok(!asked.some((one) => one.startsWith(`brand.test:${port} `)), asked.join(", "));
});

test("what the guard cancelled is asked of each frame for a few seconds at most, not past a frame that does not answer, and a second at most of one of another site, which keeps no other from being asked", async () => {
  const { triedSoFar } = require("../skills/easybrandkit/scripts/lib/chrome");
  // A page of twenty frames whose thread is busy: no world is made in any.
  const asked = [];
  const busy = {
    tried: [],
    page: "https://acme.test/",
    send: async (method, params, timeoutMs) => {
      asked.push(method);
      if (method === "Page.getFrameTree") return { frameTree: { frame: { id: "main" }, childFrames: Array.from({ length: 19 }, (_, i) => ({ frame: { id: `f${i}` } })) } };
      await new Promise((resolve) => setTimeout(resolve, Math.min(timeoutMs, 1_000)));
      throw Object.assign(new Error(`${method} timed out`), { timedOut: true });
    },
  };
  const started = Date.now();
  assert.deepEqual(await triedSoFar(busy), []);
  assert.ok(Date.now() - started < 2_500, `${Date.now() - started} ms`);
  assert.deepEqual(asked, ["Page.getFrameTree", "Page.createIsolatedWorld"]);
  // One that answers gives what each frame's guard kept, in order.
  const kept = { main: ["mailto:a@acme.test"], f0: ["news:comp.lang.misc"] };
  const answering = {
    tried: [{ page: "https://acme.test/", url: "mailto:b@acme.test", how: "window" }],
    page: "https://acme.test/",
    send: async (method, params) => {
      if (method === "Page.getFrameTree") return { frameTree: { frame: { id: "main" }, childFrames: [{ frame: { id: "f0" } }, { frame: { id: "f1" } }] } };
      if (method === "Page.createIsolatedWorld") return { executionContextId: params.frameId };
      return { result: { value: kept[params.contextId] || [] } };
    },
  };
  assert.deepEqual(await triedSoFar(answering), [
    { page: "https://acme.test/", url: "mailto:b@acme.test", how: "window" },
    { page: "https://acme.test/", url: "mailto:a@acme.test", how: "cancelled" },
    { page: "https://acme.test/", url: "news:comp.lang.misc", how: "cancelled" },
  ]);
  // A frame of another site whose thread is busy, and one after it that
  // answers.
  const silent = { send: async (method, params, timeoutMs) => new Promise((resolve, reject) => setTimeout(reject, timeoutMs, Object.assign(new Error(`${method} timed out`), { timedOut: true }))) };
  kept.main = [];
  kept.f0 = [];
  const calm = { send: (method, params) => (method === "Runtime.evaluate" ? { result: { value: ["tel:+15550100"] } } : answering.send(method, params)) };
  const from = Date.now();
  const tried = await triedSoFar({ ...answering, tried: [], frames: new Set([silent, { send: async (...args) => calm.send(...args) }]) });
  assert.ok(Date.now() - from < 2_500, `${Date.now() - from} ms`);
  assert.deepEqual(tried[0], { page: "https://acme.test/", url: "tel:+15550100", how: "cancelled" });
});

test("an address tried in more than one way is told by the way that may have reached the system, where one may have", () => {
  const { triedNotes } = require("../skills/easybrandkit/scripts/lib/chrome");
  const page = "https://acme.test/";
  const url = "mailto:a@acme.test";
  // A frame's address that reached the browser, and the page's own move to
  // the same address, which the guard cancelled, or a window it asked for,
  // which was not opened: the guard's records come once the page is left,
  // after what the browser told of as it went.
  const not = [`${page} tried to open ${url}, which is not a web address: it was not opened.`];
  for (const other of ["cancelled", "window"]) {
    for (const tried of [[{ page, url, how: "started" }, { page, url, how: other }], [{ page, url, how: other }, { page, url, how: "started" }]]) {
      // Where the browser gets the cut bus and the stand-ins, they took it.
      assert.deepEqual(triedNotes(tried, { standIns: true }), not, other);
      // In a browser with a sandbox of its own they may not have, and
      // where the browser hands it to the system itself, it may have
      // opened it.
      assert.deepEqual(triedNotes(tried, { standIns: true, sandboxed: true }), [`${page} tried to open ${url}, which is not a web address, in a way easybrandkit may not stop in a browser installed as a snap or a Flatpak.`], other);
      assert.deepEqual(triedNotes(tried, { standIns: false }), [`${page} tried to open ${url}, which is not a web address, in a way easybrandkit stops only on Linux.`], other);
    }
    // Only cancelled or not opened, it was not opened anywhere.
    assert.deepEqual(triedNotes([{ page, url, how: other }, { page, url, how: other }], { standIns: false }), not, other);
  }
  // What the browser still hands on there, by the README and SKILL.md.
  for (const file of ["README.md", "skills/easybrandkit/SKILL.md"]) {
    const text = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
    for (const words of ["frame's first address", "still on the empty page it began with", "a frame of another origin that the page itself sends", "no origin of its own", "a service worker of the site hands on"]) assert.ok(text.includes(words), `${file}: ${words}`);
  }
});
