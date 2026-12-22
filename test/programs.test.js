"use strict";

// A browser that cannot be started: told before any work by what is certain
// of its path, and, once started, by what it printed and how it ended. Each
// case runs the real CLI, which must stop before it reads anything, exit 1,
// leave no folder for the kit and nothing in the temp folder.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");
const { wrongWith, lookOnPath, noexecMount, firstLine, browserPlace, ownSandbox } = require("../skills/easybrandkit/scripts/lib/programs");
const { findProgram } = require("../skills/easybrandkit/scripts/lib/program");
const { cut } = require("../skills/easybrandkit/scripts/lib/params");
const { storeAnswers } = require("./store-answers");
const { partedTemp } = require("./temp-skip");

const CLI = path.resolve(__dirname, "../skills/easybrandkit/scripts/easybrandkit.js");
const PLAYED = path.join(__dirname, "fixtures", "platform.js");
const linux = process.platform === "linux";
const root = process.getuid && process.getuid() === 0;
const skip = (!linux && "the cases are built for Linux") || (root && "root may run and read any file") || partedTemp;

// A folder of the test's own, and a temp folder in it for the run, short
// enough for Chrome's socket.
function place(t) {
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "ebk-start-"));
  t.after(() => {
    for (const at of [parent, ...walk(parent)]) {
      try {
        if (!fs.lstatSync(at).isSymbolicLink()) fs.chmodSync(at, 0o700);
      } catch {
        // Gone, or a link.
      }
    }
    fs.rmSync(parent, { recursive: true, force: true });
  });
  fs.mkdirSync(path.join(parent, "temp"), { mode: 0o700 });
  return parent;
}

function walk(dir) {
  const found = [];
  try {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const at = path.join(dir, entry.name);
      found.push(at);
      if (entry.isDirectory()) found.push(...walk(at));
    }
  } catch {
    // Locked.
  }
  return found;
}

// The CLI run with a browser that cannot be started: what it said, and what
// it left. env adds to the test's own environment, and cwd is the folder the
// run starts in, the test's own where none is given.
function run(parent, env, { cwd, argv = null, preload = [] } = {}) {
  const out = path.join(parent, "kit");
  const cli = spawnSync(process.execPath, [...preload.flatMap((file) => ["--require", file]), CLI, ...(argv || ["http://127.0.0.1:9/", "--no-stores", "--out", out])], { cwd, encoding: "utf8", timeout: 60_000, env: { ...process.env, TMPDIR: path.join(parent, "temp"), ...env } });
  return { status: cli.status, stderr: cli.stderr, stdout: cli.stdout, out: fs.existsSync(out), temp: fs.readdirSync(path.join(parent, "temp")) };
}

// What every case has in common: the run stops at once with one line that
// starts with what makersmcp's playbooks know, having made nothing.
function stoppedBeforeAnyWork(result, line) {
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stderr, `easybrandkit: ${line}\n`);
  assert.equal(result.stdout, "");
  assert.equal(result.out, false, "no folder for the kit");
  assert.deepEqual(result.temp, [], "nothing in the temp folder");
}

// Text as a regular expression that matches it as it is.
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// A value written into a shell script as one word, whatever it holds, as a
// temp folder's path with a space, a quote or a $ in it: in single quotes,
// each quote in it closed, escaped and opened again.
const sh = (value) => `'${String(value).replace(/'/g, "'\\''")}'`;

const SET = "Point CHROME_PATH at the program of a Chrome, Chromium, Edge or Brave that runs, or unset it.";
const FOUND = "Install Chrome, Chromium, Edge or Brave, or point CHROME_PATH at one that runs.";

test("a CHROME_PATH the system cannot start is told by what is certain of its path, before any work", { skip }, (t) => {
  const parent = place(t);
  const at = (...names) => path.join(parent, ...names);
  const write = (name, body, mode = 0o755) => {
    fs.writeFileSync(at(name), body);
    fs.chmodSync(at(name), mode);
    return at(name);
  };
  // Nothing there, a folder, a link to a folder, a link to nothing, a loop
  // of links and a path through a file.
  stoppedBeforeAnyWork(run(parent, { CHROME_PATH: at("nothing") }), `No Chrome, Chromium, Edge or Brave found: CHROME_PATH is ${at("nothing")}, and there is nothing there. ${SET}`);
  fs.mkdirSync(at("Chrome.app"));
  stoppedBeforeAnyWork(run(parent, { CHROME_PATH: at("Chrome.app") }), `Chrome.app did not start: CHROME_PATH is ${at("Chrome.app")}, a folder, not a program. ${SET}`);
  fs.symlinkSync(at("Chrome.app"), at("to-folder"));
  stoppedBeforeAnyWork(run(parent, { CHROME_PATH: at("to-folder") }), `to-folder did not start: CHROME_PATH is ${at("to-folder")}, a folder, not a program. ${SET}`);
  fs.symlinkSync(at("gone", "chrome"), at("dangling"));
  stoppedBeforeAnyWork(run(parent, { CHROME_PATH: at("dangling") }), `dangling did not start: CHROME_PATH is ${at("dangling")}, a link to ${at("gone", "chrome")}, which is not there. ${SET}`);
  fs.symlinkSync(at("loop-b"), at("loop-a"));
  fs.symlinkSync(at("loop-a"), at("loop-b"));
  stoppedBeforeAnyWork(run(parent, { CHROME_PATH: at("loop-a") }), `loop-a did not start: CHROME_PATH is ${at("loop-a")}, a link that leads round in a loop. ${SET}`);
  write("afile", "x");
  stoppedBeforeAnyWork(run(parent, { CHROME_PATH: at("afile", "chrome") }), `chrome did not start: CHROME_PATH is ${at("afile", "chrome")}, a path through ${at("afile")}, which is a file, not a folder. ${SET}`);
  // A file without the execute bit, one whose execute bits are not this
  // user's, and one inside a folder this user may not enter.
  write("plain", "#!/bin/sh\nexit 0\n", 0o644);
  stoppedBeforeAnyWork(run(parent, { CHROME_PATH: at("plain") }), `plain did not start: CHROME_PATH is ${at("plain")}, a file this user may not run. ${SET}`);
  write("others", "#!/bin/sh\nexit 0\n", 0o055);
  stoppedBeforeAnyWork(run(parent, { CHROME_PATH: at("others") }), `others did not start: CHROME_PATH is ${at("others")}, a file this user may not run. ${SET}`);
  fs.mkdirSync(at("locked"));
  write(path.join("locked", "chrome"), "#!/bin/sh\nexit 0\n");
  fs.chmodSync(at("locked"), 0o000);
  stoppedBeforeAnyWork(run(parent, { CHROME_PATH: at("locked", "chrome") }), `chrome did not start: CHROME_PATH is ${at("locked", "chrome")}, inside ${at("locked")}, which this user may not enter. ${SET}`);
  fs.chmodSync(at("locked"), 0o700);
  // A name that is not on PATH, and one whose only match there is a folder.
  fs.mkdirSync(at("bin", "no-such-browser"), { recursive: true });
  stoppedBeforeAnyWork(run(parent, { CHROME_PATH: "no-such-browser-at-all" }), `No Chrome, Chromium, Edge or Brave found: CHROME_PATH is no-such-browser-at-all, which is in none of the folders your PATH gives as whole paths. ${SET}`);
  stoppedBeforeAnyWork(run(parent, { CHROME_PATH: "no-such-browser", PATH: `${at("bin")}:${process.env.PATH}` }), `no-such-browser did not start: CHROME_PATH is no-such-browser, found on your PATH at ${at("bin", "no-such-browser")}, a folder, not a program. ${SET}`);
});

test("a browser looked up on PATH is the first one this user may run, as the system finds it, and one that cannot be is named", { skip }, (t) => {
  const parent = place(t);
  const at = (...names) => path.join(parent, ...names);
  // A folder by a browser's name first on PATH is passed over, as the
  // system passes over it, and the program after it is the one started.
  fs.mkdirSync(at("first", "google-chrome"), { recursive: true });
  fs.mkdirSync(at("second"));
  fs.writeFileSync(at("second", "google-chrome"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const { file, seen } = lookOnPath("google-chrome", { env: { PATH: `${at("first")}:${at("second")}` } });
  assert.equal(file, at("second", "google-chrome"));
  assert.deepEqual(seen, [{ file: at("first", "google-chrome"), what: "a folder, not a program" }]);
  // With no CHROME_PATH and no browser this user may run, the first match
  // that cannot be run is named; with none at all, the words of before.
  stoppedBeforeAnyWork(run(parent, { CHROME_PATH: "", PATH: at("first") }), `google-chrome did not start: the google-chrome on your PATH, ${at("first", "google-chrome")}, is a folder, not a program. ${FOUND}`);
  fs.mkdirSync(at("empty"));
  stoppedBeforeAnyWork(run(parent, { CHROME_PATH: "", PATH: at("empty") }), "No Chrome, Chromium, Edge or Brave found. Install one, or point CHROME_PATH at its binary.");
  // A folder of PATH this user may not enter is passed over, as the system
  // passes over it: it ended the run in Node's words, "EACCES: permission
  // denied, lstat ...".
  fs.mkdirSync(at("shut"), { mode: 0o000 });
  assert.equal(lookOnPath("google-chrome", { env: { PATH: `${at("shut")}:${at("second")}` } }).file, at("second", "google-chrome"));
  stoppedBeforeAnyWork(run(parent, { CHROME_PATH: "", PATH: `${at("shut")}:${at("empty")}` }), "No Chrome, Chromium, Edge or Brave found. Install one, or point CHROME_PATH at its binary.");
});

// A folder PATH names from the one a program starts in, "", "." and any
// other that is no whole path, stands for the folder the run was started in,
// which can hold files from anywhere, as a folder of downloads does.
test("a browser is looked for only in the folders PATH gives as whole paths and started by its whole path, so a program of its name put in the folder the run starts in, or in one there, never runs", { skip }, (t) => {
  const parent = place(t);
  const at = (...names) => path.join(parent, ...names);
  const log = at("ran.log");
  const put = (...folder) => {
    fs.mkdirSync(at(...folder), { recursive: true });
    const file = at(...folder, "google-chrome");
    fs.writeFileSync(file, `#!/bin/sh\necho ${sh(file)} >> ${sh(log)}\nexit 3\n`, { mode: 0o755 });
    return file;
  };
  put("start");
  put("start", "there");
  const real = put("real");
  const ran = () => {
    const lines = fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n") : [];
    fs.rmSync(log, { force: true });
    return lines;
  };
  const ended = "ended before it answered: it printed nothing and exited with 3.";
  for (const before of [".", "", "there", "./there", "../start"]) {
    for (const PATH of [`${before}:${at("real")}`, `${at("real")}:${before}`]) {
      stoppedBeforeAnyWork(run(parent, { CHROME_PATH: "", PATH }, { cwd: at("start") }), `google-chrome did not start: the google-chrome on your PATH, ${real}, ${ended} ${FOUND}`);
      assert.deepEqual(ran(), [real], PATH);
      stoppedBeforeAnyWork(run(parent, { CHROME_PATH: "google-chrome", PATH }, { cwd: at("start") }), `google-chrome did not start: CHROME_PATH is google-chrome, found on your PATH at ${real}, which ${ended} ${SET}`);
      assert.deepEqual(ran(), [real], PATH);
    }
    // Where no whole folder holds one, none is found.
    stoppedBeforeAnyWork(run(parent, { CHROME_PATH: "", PATH: before }, { cwd: at("start") }), "No Chrome, Chromium, Edge or Brave found. Install one, or point CHROME_PATH at its binary.");
    stoppedBeforeAnyWork(run(parent, { CHROME_PATH: "google-chrome", PATH: before }, { cwd: at("start") }), `No Chrome, Chromium, Edge or Brave found: CHROME_PATH is google-chrome, which is in none of the folders your PATH gives as whole paths. ${SET}`);
    assert.deepEqual(ran(), [], JSON.stringify(before));
  }
});

// A path is read as path.resolve leaves it, as up to 0.4.5: the system finds
// no file at the first four of these, and one can be what a script put
// together.
test("a CHROME_PATH with a slash or /. at its end, with two slashes in it or through a folder that is not there and back starts the browser it names, by its plain path", { skip }, (t) => {
  const parent = place(t);
  const chrome = path.join(parent, "browser");
  const log = path.join(parent, "ran.log");
  fs.writeFileSync(chrome, `#!/bin/sh\necho "$0" >> ${sh(log)}\nexit 3\n`, { mode: 0o755 });
  const given = [`${chrome}/`, `${chrome}/.`, `${chrome}//`, path.join(parent, "x").replace(/x$/, "none/../browser"), `/${chrome}`, `${parent}//browser`, `${parent}/./browser`];
  for (const value of given) stoppedBeforeAnyWork(run(parent, { CHROME_PATH: value }), `browser did not start: CHROME_PATH is ${value}, which ended before it answered: it printed nothing and exited with 3. ${SET}`);
  assert.deepEqual(fs.readFileSync(log, "utf8").trim().split("\n"), given.map(() => chrome));
});

// A browser that writes down in seen the folder it starts in, its profile,
// its temp folder and its PATH, and starts kitplanted by its name, as a shell
// looks it up and with env, which looks on PATH with execvp, as Chrome's own
// start of xdg-settings does, then ends.
const noting = (seen) => `#!/bin/sh\nfor arg; do case "$arg" in --user-data-dir=*) profile="\${arg#--user-data-dir=}";; esac; done\nprintf '%s\\n' "$(pwd -P)" "$(cd "$profile" && pwd -P)" "$TMPDIR" "$PATH" > ${sh(seen)}\nkitplanted >/dev/null 2>&1\n/usr/bin/env kitplanted >/dev/null 2>&1\nexit 3\n`;

// What the browser is handed is what it, and a script that starts it, look
// a name up by: google-chrome on Linux is a script that starts readlink,
// dirname, mkdir and cat by their names before Chrome.
test("the browser starts in its profile, never in the folder the run was started in, with only the folders PATH gives as whole paths after its stand-ins, so what it starts by its name never comes from that folder, with a TMPDIR of ./tmp too, which is read from there and not from the profile", { skip }, (t) => {
  const parent = place(t);
  const at = (...names) => path.join(parent, ...names);
  const ran = at("ran.log");
  const seen = at("seen.log");
  // A program the browser starts by its name, put in the folder the run
  // starts in and in a folder there.
  for (const folder of [at("start"), at("start", "there")]) {
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, "kitplanted"), `#!/bin/sh\necho "$0" >> ${sh(ran)}\n`, { mode: 0o755 });
  }
  fs.mkdirSync(at("start", "tmp"), { mode: 0o700 });
  const chrome = at("browser");
  fs.writeFileSync(chrome, noting(seen), { mode: 0o755 });
  const own = process.env.PATH;
  const whole = own.split(path.delimiter).filter((dir) => path.isAbsolute(dir));
  const ended = `browser did not start: CHROME_PATH is ${chrome}, which ended before it answered: it printed nothing and exited with 3. ${SET}`;
  for (const [PATH, TMPDIR] of [[own, at("temp")], [`.:${own}`, at("temp")], [`:${own}`, at("temp")], [`there:${own}`, at("temp")], [`${own}:`, at("temp")], [`${own}::there`, at("temp")], [`there:.::${own}`, "./tmp"], [own, "tmp"]]) {
    fs.rmSync(seen, { force: true });
    stoppedBeforeAnyWork(run(parent, { CHROME_PATH: chrome, PATH, TMPDIR }, { cwd: at("start") }), ended);
    const temp = path.resolve(at("start"), TMPDIR);
    assert.deepEqual(fs.readdirSync(temp), []);
    const [folder, profile, given, ...rest] = fs.readFileSync(seen, "utf8").split("\n");
    assert.equal(folder, profile, PATH);
    assert.equal(path.dirname(profile), fs.realpathSync(temp), PATH);
    assert.match(path.basename(profile), /^easybrandkit-chrome-/, PATH);
    // Its temp folder, read from the folder it starts in, is the run's or its
    // profile (lib/chrome.js tempOf()).
    const its = path.join(temp, path.basename(profile));
    assert.ok([temp, its].includes(path.resolve(its, given)), `${PATH}: ${given}`);
    const [standing, ...folders] = rest.join("\n").trim().split(path.delimiter);
    assert.equal(standing, path.join(temp, path.basename(profile), "stand-ins"), PATH);
    assert.deepEqual(folders, whole, PATH);
  }
  // With no whole folder on PATH, the system's own, as a shell with an empty
  // PATH looks in the folder it starts in.
  fs.rmSync(seen, { force: true });
  stoppedBeforeAnyWork(run(parent, { CHROME_PATH: chrome, PATH: ".:there" }, { cwd: at("start") }), ended);
  assert.deepEqual(fs.readFileSync(seen, "utf8").trim().split("\n").pop().split(path.delimiter).slice(1), ["/usr/bin", "/bin"]);
  assert.equal(fs.existsSync(ran), false, fs.existsSync(ran) ? fs.readFileSync(ran, "utf8") : "");
});

// The stand-ins are Linux's alone, and with them the line that puts them
// first on that PATH: the PATH before them is whole on every system.
test("on macOS and on Windows, both played here, the browser starts in its profile too, with only the folders PATH gives as whole paths on its PATH, so what it starts by its name never comes from the folder the run was started in", { skip }, (t) => {
  const parent = place(t);
  const at = (...names) => path.join(parent, ...names);
  const ran = at("ran.log");
  const seen = at("seen.log");
  for (const folder of [at("start"), at("start", "there")]) {
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, "kitplanted"), `#!/bin/sh\necho "$0" >> ${sh(ran)}\n`, { mode: 0o755 });
  }
  const chrome = at("browser");
  fs.writeFileSync(chrome, noting(seen), { mode: 0o755 });
  const ended = `browser did not start: CHROME_PATH is ${chrome}, which ended before it answered: it printed nothing and exited with 3. ${SET}`;
  // With no whole folder on PATH, macOS's shells would look in their own,
  // which can end with "."; Windows looks in none.
  for (const [platform, none] of [["darwin", "/usr/bin:/bin"], ["win32", ""]]) {
    for (const [PATH, whole] of [[".:/usr/bin:there:/bin", "/usr/bin:/bin"], [":/usr/bin", "/usr/bin"], ["/usr/bin:", "/usr/bin"], [".:there", none]]) {
      fs.rmSync(seen, { force: true });
      stoppedBeforeAnyWork(run(parent, { CHROME_PATH: chrome, PATH, TEMP: at("temp"), PLAY_PLATFORM: platform }, { cwd: at("start"), preload: [PLAYED] }), ended);
      const [folder, profile, , given] = fs.readFileSync(seen, "utf8").split("\n");
      assert.equal(folder, profile, `${platform} ${PATH}`);
      assert.match(path.basename(profile), /^easybrandkit-chrome-/, `${platform} ${PATH}`);
      assert.equal(given, whole, `${platform} ${PATH}`);
    }
  }
  assert.equal(fs.existsSync(ran), false, fs.existsSync(ran) ? fs.readFileSync(ran, "utf8") : "");
});

test("a CHROME_PATH that is a path but not a whole one is refused as the run takes its parameters, before any work and with nothing started, in the kit's words and with exit code 1, from flags and from the parameters, and a --params-once file is left as it was; --help and --version are given whatever it is", { skip }, (t) => {
  const parent = place(t);
  const at = (...names) => path.join(parent, ...names);
  const log = at("ran.log");
  fs.mkdirSync(at("start", "bin"), { recursive: true });
  for (const file of [at("start", "chrome"), at("start", "bin", "chrome")]) fs.writeFileSync(file, `#!/bin/sh\necho ran >> ${sh(log)}\nexit 3\n`, { mode: 0o755 });
  const out = at("kit");
  // In the parameters' folder a file no run may touch but to remove it.
  const file = at("job.json");
  for (const value of ["./chrome", "bin/chrome", "../start/chrome", "nothing/there", "chrome/"]) {
    const said = `No Chrome, Chromium, Edge or Brave found: CHROME_PATH is ${value}, a path that is not whole, which would be read from whatever folder the browser starts in: give its whole path, or a name on your PATH. ${SET}`;
    // A setting of MAKERSMCP_REFUSE_ADDRESSES that does not parse, a check
    // of the world, is not reached.
    const env = { CHROME_PATH: value, MAKERSMCP_REFUSE_ADDRESSES: "nope" };
    stoppedBeforeAnyWork(run(parent, env, { cwd: at("start") }), said);
    const json = run(parent, env, { cwd: at("start"), argv: ["http://127.0.0.1:9/", "--out", out, "--json"] });
    assert.deepEqual([json.status, json.stderr, json.out, json.temp], [1, `easybrandkit: ${said}\n`, false, []]);
    assert.deepEqual(JSON.parse(json.stdout), { ok: false, error: said });
    const text = JSON.stringify({ url: "http://127.0.0.1:9/", out, json: true });
    fs.writeFileSync(file, text);
    const once = run(parent, env, { cwd: at("start"), argv: ["--params-once", file] });
    const left = `${said.slice(0, -1)}, and ${cut(file)} was left as it was.`;
    assert.deepEqual([once.status, once.stderr, once.out, once.temp], [1, `easybrandkit: ${left}\n`, false, []]);
    assert.deepEqual(JSON.parse(once.stdout), { ok: false, error: left });
    assert.equal(fs.readFileSync(file, "utf8"), text);
    for (const argv of [["--help"], ["--version"], ["ftp://acme.com", "--help"]]) assert.equal(run(parent, env, { cwd: at("start"), argv }).status, 0, argv.join(" "));
  }
  assert.equal(fs.existsSync(log), false, "nothing was started");
  // Code that calls the kit's module is refused in the same words.
  const saved = process.env.CHROME_PATH;
  try {
    process.env.CHROME_PATH = "bin/chrome";
    assert.throws(() => browserPlace(), (err) => /^No Chrome, Chromium, Edge or Brave found: CHROME_PATH is bin\/chrome, a path that is not whole, /.test(err.message) && err.exitCode === 1);
  } finally {
    if (saved === undefined) delete process.env.CHROME_PATH;
    else process.env.CHROME_PATH = saved;
  }
});

test("a CHROME_PATH that the system starts and that ends before it answers is told by its first line and how it ended", { skip }, (t) => {
  const parent = place(t);
  const at = (...names) => path.join(parent, ...names);
  const write = (name, body, mode = 0o755) => {
    fs.writeFileSync(at(name), body);
    fs.chmodSync(at(name), mode);
    return at(name);
  };
  const said = (file, what) => `${path.basename(file)} did not start: CHROME_PATH is ${file}, which ended before it answered: ${what}. ${SET}`;
  // A script that says why it stops, its first line quoted as it printed it,
  // a blank line before it skipped, and its control characters written out.
  const script = write("wrapper", `#!/bin/sh\necho\necho "  the wrapper could not find \\033[1mchrome\\033[0m  " >&2\necho "second line"\nexit 3\n`);
  stoppedBeforeAnyWork(run(parent, { CHROME_PATH: script }), said(script, `it printed "the wrapper could not find \\x1b[1mchrome\\x1b[0m" and exited with 3`));
  // An empty file, which the system runs with /bin/sh, does nothing and
  // exits 0, and a text file with no #! line, which the shell reads.
  const empty = write("empty", "");
  stoppedBeforeAnyWork(run(parent, { CHROME_PATH: empty }), said(empty, "it printed nothing and exited with 0"));
  // The shell's own words for it, dash's or bash's.
  const text = write("text", "not a program\n");
  const read = run(parent, { CHROME_PATH: text });
  const [before, after] = said(text, "WORDS").split("WORDS");
  assert.match(read.stderr, new RegExp(`^easybrandkit: ${escape(before)}it printed "${escape(text)}: (line )?1: not: (command )?not found" and exited with 127${escape(after)}\n$`));
  stoppedBeforeAnyWork(read, read.stderr.slice("easybrandkit: ".length, -1));
  // One stopped by a signal, with nothing printed.
  const killed = write("killed", "#!/bin/sh\nkill -SEGV $$\n");
  stoppedBeforeAnyWork(run(parent, { CHROME_PATH: killed }), said(killed, "it was stopped by SIGSEGV"));
  // A script whose #! line names a program that is not there: the system
  // cannot start it at all, and says so in its own words.
  const missing = write("missing-interpreter", "#!/no/such/shell\nexit 0\n");
  stoppedBeforeAnyWork(run(parent, { CHROME_PATH: missing }), `missing-interpreter did not start: CHROME_PATH is ${missing}, which could not be started: no such file or directory (ENOENT). ${SET}`);
  // A long first line is cut.
  const long = write("long", `#!/bin/sh\necho ${"x".repeat(300)}\nexit 1\n`);
  stoppedBeforeAnyWork(run(parent, { CHROME_PATH: long }), said(long, `it printed "${"x".repeat(200)}..." and exited with 1`));
});

test("a program for another machine, or one whose loader or library is missing, is told by what the system and the program said", { skip }, (t) => {
  const parent = place(t);
  const at = (...names) => path.join(parent, ...names);
  const real = fs.readFileSync(fs.realpathSync("/bin/true"));
  const swap = (from, to) => {
    const i = real.indexOf(from);
    if (i < 0 || from.length !== to.length) return null;
    const out = Buffer.from(real);
    out.write(to, i, "latin1");
    return out;
  };
  const put = (name, bytes) => {
    fs.writeFileSync(at(name), bytes, { mode: 0o755 });
    return at(name);
  };
  const said = (file, what) => `${path.basename(file)} did not start: CHROME_PATH is ${file}, which ended before it answered: ${what}. ${SET}`;
  // A printed line is quoted cut to 200 characters, as the kit cuts it,
  // which a long temp folder's path in it can pass.
  const quoted = (line) => (line.length > 200 ? `${line.slice(0, 200)}...` : line);
  // An ARM program on this machine, which the system hands to /bin/sh.
  const arm = Buffer.from(real);
  arm.writeUInt16LE(arm.readUInt16LE(0x12) === 0xb7 ? 0x3e : 0xb7, 0x12);
  const foreign = run(parent, { CHROME_PATH: put("arm", arm) });
  assert.match(foreign.stderr, new RegExp(`^easybrandkit: arm did not start: CHROME_PATH is ${escape(at("arm"))}, which ended before it answered: it printed "${escape(at("arm"))}: (line )?\\d+: .+" and exited with \\d+\\. `));
  stoppedBeforeAnyWork(foreign, foreign.stderr.slice("easybrandkit: ".length, -1));
  // A program whose loader is not there: the system cannot start it.
  const loader = swap("/lib64/ld-linux-x86-64.so.2", "/lib64/ld-linux-x86-64.so.9") || swap("/lib/ld-linux-aarch64.so.1", "/lib/ld-linux-aarch64.so.9");
  if (loader) stoppedBeforeAnyWork(run(parent, { CHROME_PATH: put("noloader", loader) }), `noloader did not start: CHROME_PATH is ${at("noloader")}, which could not be started: no such file or directory (ENOENT). ${SET}`);
  // One that needs a library that is not there: the loader says which.
  const library = swap("libc.so.6", "libq.so.6");
  if (library) {
    const file = put("nolibrary", library);
    stoppedBeforeAnyWork(run(parent, { CHROME_PATH: file }), said(file, `it printed "${quoted(`${file}: error while loading shared libraries: libq.so.6: cannot open shared object file: No such file or directory`)}" and exited with 127`));
  }
});

test("a run with no file left to open to start the browser says so, and to raise the limit", { skip }, (t) => {
  const parent = place(t);
  const env = { ...process.env, TMPDIR: path.join(parent, "temp"), CHROME_PATH: "/bin/true" };
  const limited = (limit, ...args) => spawnSync("sh", ["-c", `ulimit -n ${limit} && exec "$0" "$@"`, process.execPath, CLI, ...args], { encoding: "utf8", timeout: 60_000, env });
  // Below some limit Node.js itself runs out of files before the kit runs,
  // as it reads its own files and the kit's: 20 for Node.js 22 here and 22
  // for Node.js 24, and more on a busy machine. Such a run ends in Node's
  // own words, from its loader, or by a signal with no word of the kit's,
  // and is no run of the kit's.
  const nodeOwn = (cli) => !cli.stderr.includes("easybrandkit:") && (Boolean(cli.signal) || /\(node:internal\/modules\/|Cannot load externalized builtin/.test(cli.stderr));
  // Each limit that is low enough for the browser's start, and not for
  // Node's own: one of them leaves the kit's start short of files, and none
  // ends in a crash or leaves anything, in the temp folder or as a part
  // folder beside the kit's folder.
  const said = "true did not start: easybrandkit could not start /bin/true, as this process has as many files open as it may (too many open files). Raise that limit, as ulimit -n does, and run it again.";
  let told = 0;
  let ran = 0;
  for (let limit = 16; limit <= 40; limit++) {
    for (let run = 1; run <= 3; run++) {
      const cli = limited(limit, "http://127.0.0.1:9/", "--no-stores", "--out", path.join(parent, "kit"));
      assert.deepEqual(fs.readdirSync(path.join(parent, "temp")), [], `limit ${limit}`);
      assert.deepEqual(fs.readdirSync(parent).filter((name) => name !== "temp"), [], `limit ${limit}, run ${run}`);
      if (nodeOwn(cli)) continue;
      ran++;
      assert.doesNotMatch(cli.stderr, /Unhandled|TypeError|at .*\.js:\d+/, `limit ${limit}`);
      if (cli.stderr === `easybrandkit: ${said}\n`) told++;
    }
  }
  assert.ok(ran > 0, "Node.js ran the kit at no limit");
  assert.ok(told > 0, "no limit left the browser's start short of files");
});

test("a file on a disk mounted noexec is told as that", { skip: skip || (spawnSync("unshare", ["-rm", "true"]).status !== 0 && "no user and mount namespace here") }, (t) => {
  const parent = place(t);
  const disk = path.join(parent, "disk");
  fs.mkdirSync(disk);
  // In a mount namespace of its own, a tmpfs mounted noexec, with a program
  // on it that would run anywhere else.
  const script = `mount -t tmpfs -o noexec tmpfs "$1" && printf '#!/bin/sh\\nexit 0\\n' > "$1/chrome" && chmod 755 "$1/chrome" && CHROME_PATH="$1/chrome" exec "$2" "$3" http://127.0.0.1:9/ --no-stores --out "$4"`;
  const cli = spawnSync("unshare", ["-rm", "sh", "-c", script, "sh", disk, process.execPath, CLI, path.join(parent, "kit")], { encoding: "utf8", timeout: 60_000, env: { ...process.env, TMPDIR: path.join(parent, "temp") } });
  stoppedBeforeAnyWork({ status: cli.status, stderr: cli.stderr, stdout: cli.stdout, out: fs.existsSync(path.join(parent, "kit")), temp: fs.readdirSync(path.join(parent, "temp")) }, `chrome did not start: CHROME_PATH is ${path.join(disk, "chrome")}, a file on ${disk}, a disk mounted noexec, from which no program may be run. ${SET}`);
});

test("a browser that cannot be started stops a run before anything is fetched, a store listing too", async (t) => {
  const { makeKit } = require("../skills/easybrandkit/scripts/lib/kit");
  const parent = place(t);
  const saved = process.env.CHROME_PATH;
  process.env.CHROME_PATH = path.join(parent, "nothing");
  t.after(() => {
    if (saved === undefined) delete process.env.CHROME_PATH;
    else process.env.CHROME_PATH = saved;
  });
  // The listing would be read first if the browser were started only once a
  // page needs it: nothing at all is asked of the network.
  const fetched = storeAnswers(t, () => {
    throw new Error("no network in this test");
  });
  const kit = path.join(parent, "kit");
  await assert.rejects(makeKit("https://apps.apple.com/us/app/acme/id1234567890", { dir: kit }), (err) => err.message === `No Chrome, Chromium, Edge or Brave found: CHROME_PATH is ${path.join(parent, "nothing")}, and there is nothing there. ${SET}`);
  assert.deepEqual(fetched, []);
  assert.equal(fs.existsSync(kit), false);
  assert.deepEqual(fs.readdirSync(parent).sort(), ["temp"]);
});

test("the certain checks, and the first line, by themselves", { skip: !linux && "Linux paths" }, () => {
  assert.equal(wrongWith(process.execPath), "");
  assert.equal(wrongWith("/"), "a folder, not a program");
  assert.equal(wrongWith("/dev/null"), "not a file, so not a program");
  assert.equal(noexecMount("/proc/self/status"), "/proc");
  assert.equal(noexecMount(fs.realpathSync(process.execPath)), "");
  assert.equal(firstLine("\n\n  \t first  \n second"), "first");
  assert.equal(firstLine(""), "");
  assert.equal(firstLine("a\x00b\x7fc\x9b"), "a\\x00b\\x7fc\\x9b");
  const saved = process.env.CHROME_PATH;
  try {
    process.env.CHROME_PATH = process.execPath;
    assert.deepEqual(browserPlace(), { file: process.execPath, name: path.basename(process.execPath), value: process.execPath, subject: `CHROME_PATH is ${process.execPath}, which` });
  } finally {
    if (saved === undefined) delete process.env.CHROME_PATH;
    else process.env.CHROME_PATH = saved;
  }
});

test("a browser installed as a snap or a Flatpak is told from its path", (t) => {
  assert.equal(ownSandbox("/snap/bin/chromium"), true);
  assert.equal(ownSandbox("/snap/chromium/3235/usr/lib/chromium-browser/chrome"), true);
  assert.equal(ownSandbox("/usr/bin/snap"), true);
  assert.equal(ownSandbox("/var/lib/flatpak/exports/bin/org.chromium.Chromium"), true);
  assert.equal(ownSandbox("/home/someone/.local/share/flatpak/exports/bin/com.google.Chrome"), true);
  assert.equal(ownSandbox("/usr/bin/google-chrome-stable-not-there"), false);
  assert.equal(ownSandbox(process.execPath), false);
  if (process.platform === "win32") return;
  // Through links outside /snap, as one in ~/.local/bin or /usr/local/bin
  // to /snap/bin/chromium is: each link on the way counts, read from the
  // real folder of the one before it, as the system reads it, whether or not
  // a snap is installed here.
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "ebk-snap-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const link = (name, to) => {
    const at = path.join(parent, name);
    fs.mkdirSync(path.dirname(at), { recursive: true });
    fs.symlinkSync(to, at);
    return at;
  };
  assert.equal(ownSandbox(link("chromium", link("bin/chromium", "/snap/bin/chromium"))), true, "a link to a link into /snap/bin");
  assert.equal(ownSandbox(link("snap-run", "/usr/bin/snap")), true, "a link to snap's own program");
  const real = path.join(parent, "real");
  fs.mkdirSync(real);
  fs.symlinkSync(path.relative(fs.realpathSync(real), "/snap/bin/chromium"), path.join(real, "chromium"));
  assert.equal(ownSandbox(path.join(link("deeper/still/apps", real), "chromium")), true, "a link that climbs from the real folder it is in");
  assert.equal(ownSandbox(link("node", link("bin/node", process.execPath))), false);
  // Where snap's own program is a link too, as on Ubuntu 26.04, a link to
  // where it leads.
  if (fs.existsSync("/usr/bin/snap")) assert.equal(ownSandbox(link("snapd", fs.realpathSync("/usr/bin/snap"))), true, "a link to where /usr/bin/snap leads");
});

// Node.js's own realpath, in JavaScript, takes back a ".." in a link's text by
// the text, where the system goes up from where the name before it leads: a
// link to L/../chrome with a chrome beside the folder L leads to led to itself
// for it, and it went on without end. In a process of its own, as that held
// the run for good.
test("a link in CHROME_PATH whose text goes up from another link is followed as the system follows it", { skip: process.platform === "win32" && "Windows lets few users make a link" }, (t) => {
  const parent = place(t);
  const at = (...names) => path.join(parent, ...names);
  fs.mkdirSync(at("app", "bin"), { recursive: true });
  fs.symlinkSync(path.join("app", "bin"), at("L"));
  fs.symlinkSync("L/../chrome", at("chrome"));
  fs.writeFileSync(at("app", "chrome"), "x", { mode: 0o600 });
  const asked = (call) => {
    const r = spawnSync(process.execPath, ["-e", "const { wrongWith, ownSandbox } = require(process.argv[1]); console.log(JSON.stringify([wrongWith(process.argv[2]), ownSandbox(process.argv[2])]));", require.resolve("../skills/easybrandkit/scripts/lib/programs"), call], { encoding: "utf8", timeout: 20_000, killSignal: "SIGKILL" });
    assert.equal(r.signal, null, "held");
    return JSON.parse(r.stdout);
  };
  assert.deepEqual(asked(at("chrome")), ["a file this user may not run", false]);
  fs.chmodSync(at("app", "chrome"), 0o700);
  assert.deepEqual(asked(at("chrome")), ["", false]);
});

test("a browser that ends before it answers is told by the line that says why, past the lines Chrome prints on every start", { skip }, (t) => {
  const parent = place(t);
  const at = (...names) => path.join(parent, ...names);
  const write = (name, body) => {
    fs.writeFileSync(at(name), body, { mode: 0o755 });
    return at(name);
  };
  const said = (file, what, fix = SET) => `${path.basename(file)} did not start: CHROME_PATH is ${file}, which ended before it answered: ${what}. ${fix}`;
  // Where it finds no session bus, as the kit starts it on Linux, Chrome
  // prints its D-Bus lines first, its crash handler and its version their
  // own: none of them says why it ended.
  const bus = `[1:2:1111/071329.445107:ERROR:dbus/bus.cc:405] Failed to connect to the bus: Could not parse server address: Unknown address type (examples of valid types are "tcp" and on UNIX "unix")`;
  // Older versions name the file a line comes from by its name alone.
  const noise = [
    bus,
    "[1:1:1111/071329.445200:ERROR:dbus/object_proxy.cc:572] Failed to call method: org.freedesktop.DBus.NameHasOwner: object_path= /org/freedesktop/DBus: unknown error type: ",
    "[1111/071329.411681:ERROR:third_party/crashpad/crashpad/util/file/file_io_posix.cc:145] open /sys/devices/system/cpu/cpu0/cpufreq/scaling_cur_freq: No such file or directory (2)",
    "[1:1:1111/071329.400000:WARNING:chrome/app/chrome_main_linux.cc:84] Read channel stable from /opt/google/chrome/CHROME_VERSION_EXTRA",
    "[1:2:0101/000000.000000:ERROR:bus.cc(407)] Failed to connect to the bus: Failed to connect to socket /run/dbus/system_bus_socket: No such file or directory",
    "[0101/000000.000000:ERROR:file_io_posix.cc(144)] open /sys/devices/system/cpu/cpu0/cpufreq/scaling_cur_freq: No such file or directory (2)",
  ];
  const printing = (lines, end) => `#!/bin/sh\ncat >&2 <<'LINES'\n${lines.join("\n")}\nLINES\n${end}\n`;
  const cause = "[1:3:1111/071329.445300:ERROR:components/viz/service/main/viz_main_impl.cc:189] Exiting GPU process due to errors during initialization";
  const plain = write("plain-cause", printing([...noise, cause], "exit 4"));
  stoppedBeforeAnyWork(run(parent, { CHROME_PATH: plain }), said(plain, `it printed "${cause}" and exited with 4`));
  // A browser with as many files open as it may says so, and so does the
  // run, with what to do instead of another browser.
  const files = "[1:4:1111/071357.377137:ERROR:base/memory/platform_shared_memory_region_posix.cc:335] Creating shared memory in /dev/shm/.com.google.Chrome.gBBtMi failed: Too many open files (24)";
  const short = write("short-of-files", printing([...noise, "[1:5:1111/071357.377777:ERROR:device/udev_linux/udev_watcher.cc:51] Failed to initialize a udev monitor.", files], "kill -ABRT $$"));
  stoppedBeforeAnyWork(run(parent, { CHROME_PATH: short }), said(short, `it printed "${files}" and was stopped by SIGABRT`, "The browser had as many files open as it may: raise that limit, as ulimit -n does, and run it again."));
  const table = "[1:4:1111/071357.377137:ERROR:base/files/file_util_posix.cc:12] open /proc/self/status: Too many open files in system (23)";
  const full = write("system-full", printing([bus, table], "exit 1"));
  stoppedBeforeAnyWork(run(parent, { CHROME_PATH: full }), said(full, `it printed "${table}" and exited with 1`, "The system had as many files open as it may: close some programs and run it again."));
  // One whose sandbox could not start, as in a container that does not let
  // it: another browser would not start either.
  const sandbox = "Failed to move to new namespace: PID namespaces supported, Network namespace supported, but failed: errno = Operation not permitted";
  const boxed = write("no-sandbox", printing([bus, sandbox, "[1:1:1111/044331.800000:FATAL:content/browser/zygote_host/zygote_host_impl_linux.cc:202] Check failed: . : Invalid argument (22)"], "kill -TRAP $$"));
  stoppedBeforeAnyWork(run(parent, { CHROME_PATH: boxed }), said(boxed, `it printed "${sandbox}" and was stopped by SIGTRAP`, "Its sandbox could not start: on Linux a browser's own package sets the sandbox up, and a container has to let it start, as Docker does with --security-opt seccomp=unconfined."));
  // Nothing but those lines, as a browser that crashes or is killed as it
  // starts prints: none of them is quoted, as none says why it ended.
  const only = write("only-noise", printing([bus], "exit 5"));
  stoppedBeforeAnyWork(run(parent, { CHROME_PATH: only }), said(only, "it printed only the lines Chrome prints on every start and exited with 5"));
  const crashed = write("crashed", printing(noise.slice(0, 3), "kill -SEGV $$"));
  stoppedBeforeAnyWork(run(parent, { CHROME_PATH: crashed }), said(crashed, "it was stopped by SIGSEGV"));
  // Unless one of them says that there were too many files open, as the
  // D-Bus line of a browser that had no file left to open for its socket
  // does.
  const busFiles = "[1:2:1111/071329.445107:ERROR:dbus/bus.cc:405] Failed to connect to the bus: Failed to open socket: Too many open files";
  const noFiles = write("bus-short-of-files", printing([noise[2], busFiles], "exit 6"));
  stoppedBeforeAnyWork(run(parent, { CHROME_PATH: noFiles }), said(noFiles, `it printed "${busFiles}" and exited with 6`, "The browser had as many files open as it may: raise that limit, as ulimit -n does, and run it again."));
  // As the lines come by themselves.
  assert.equal(firstLine(`${noise.join("\n")}\n  the cause  \nlater`), "the cause");
  assert.equal(firstLine(noise.slice(2).join("\n")), "");
});

test("a browser whose pipe closes a moment before it ends is told by how it ended, and one that closes the pipe and keeps running is told as that", { skip }, (t) => {
  const parent = place(t);
  const at = (...names) => path.join(parent, ...names);
  const write = (name, body) => {
    fs.writeFileSync(at(name), body, { mode: 0o755 });
    return at(name);
  };
  // A browser closes its pipe as it ends, and its end can be told a moment
  // later: one that closes the pipe first, as a stand-in can, says why it
  // ends and ends.
  const sandbox = "[1:1:1111/044331.800000:FATAL:content/browser/zygote_host/zygote_host_impl_linux.cc:127] No usable sandbox! Update your kernel or see https://chromium.googlesource.com/chromium/src/+/main/docs/linux/suid_sandbox_development.md";
  const late = write("late", `#!/bin/sh\nexec 3>&- 4>&-\necho "${sandbox}" >&2\nsleep 0.2\nexit 3\n`);
  stoppedBeforeAnyWork(run(parent, { CHROME_PATH: late }), `late did not start: CHROME_PATH is ${late}, which ended before it answered: it printed "${sandbox.slice(0, 200)}..." and exited with 3. Its sandbox could not start: on Linux a browser's own package sets the sandbox up, and a container has to let it start, as Docker does with --security-opt seccomp=unconfined.`);
  // A program that starts the browser without handing it the pipe, as one
  // that closes its file descriptors first does: the run says so, and
  // stops it.
  const pid = at("pid");
  const keeps = write("keeps", `#!/bin/sh\nexec 3>&- 4>&-\necho $$ > ${sh(pid)}\necho "starting the browser" >&2\nexec sleep 60\n`);
  const handOn = "A program that starts the browser has to hand it the kit's pipe, its file descriptors 3 and 4: point CHROME_PATH at the browser's own program.";
  stoppedBeforeAnyWork(run(parent, { CHROME_PATH: keeps }), `keeps did not start: CHROME_PATH is ${keeps}, which closed the kit's pipe before it answered and kept running, having printed "starting the browser". ${handOn}`);
  let state = "";
  try {
    const stat = fs.readFileSync(`/proc/${fs.readFileSync(pid, "utf8").trim()}/stat`, "utf8");
    state = stat.slice(stat.lastIndexOf(")") + 2, stat.lastIndexOf(")") + 3);
  } catch {
    // Gone.
  }
  assert.ok(!state || state === "Z" || state === "X", "the program that kept running was stopped");
  // Chrome started that way says that it was not handed the pipe, and ends.
  const notOpen = "[1111/200056.474282:ERROR:chrome/app/chrome_main_delegate.cc:1171] Remote debugging pipe file descriptors are not open.";
  const handed = write("not-handed", `#!/bin/sh\nexec 3>&- 4>&-\necho "${notOpen}" >&2\nexit 13\n`);
  stoppedBeforeAnyWork(run(parent, { CHROME_PATH: handed }), `not-handed did not start: CHROME_PATH is ${handed}, which ended before it answered: it printed "${notOpen}" and exited with 13. ${handOn}`);
});

test("a name in CHROME_PATH is looked for on Windows with .com and .exe after it, in folders written in quotes too, as Windows looks for a program Node.js starts", (t) => {
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "ebk-names-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const bin = path.join(parent, "bin");
  fs.mkdirSync(bin);
  for (const name of ["chrome.cmd", "chrome.exe", "msedge.com", "msedge.exe", "brave", "opera.bat"]) fs.writeFileSync(path.join(bin, name), "", { mode: 0o755 });
  // As the kit looks for one there, with the platform stubbed as Windows.
  const found = (name, Path) => findProgram(name, { env: { Path }, platform: "win32" });
  const folders = `${path.join(parent, "none")};${bin}`;
  assert.equal(found("chrome", folders), path.join(bin, "chrome.exe"));
  assert.equal(found("chrome.exe", folders), path.join(bin, "chrome.exe"));
  assert.equal(found("msedge", folders), path.join(bin, "msedge.com"));
  // A name with no extension is not taken as it is there, as Windows does
  // not start such a file by that name, and nor is a .bat or a .cmd, which
  // it starts only through a shell.
  assert.equal(found("brave", folders), null);
  assert.equal(found("opera", folders), null);
  // A folder in quotes, as one with a space or a ; in its name can be
  // written in PATH, is taken without them, as libuv takes it for Node's
  // spawn there: a ; inside the quotes is part of the folder's name, and a
  // quote that is not closed runs to the end.
  const spaced = path.join(parent, "Program Files", "Chrome");
  const parted = path.join(parent, "a;b");
  for (const dir of [spaced, parted]) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "chrome.exe"), "", { mode: 0o755 });
  }
  const none = path.join(parent, "none");
  assert.equal(found("chrome", `${none};"${spaced}"`), path.join(spaced, "chrome.exe"));
  assert.equal(found("chrome", `"${none}";'${spaced}';${bin}`), path.join(spaced, "chrome.exe"));
  assert.equal(found("chrome", `"${parted}";${bin}`), path.join(parted, "chrome.exe"));
  assert.equal(found("chrome", `${none};"${spaced}`), path.join(spaced, "chrome.exe"));
  // Elsewhere a name is looked for as it is, in a folder PATH can hold,
  // which one whose path has a : in it is not there.
  if (linux && !bin.includes(path.delimiter)) {
    assert.equal(lookOnPath("chrome", { env: { PATH: bin } }).file, "");
    assert.equal(lookOnPath("brave", { env: { PATH: bin } }).file, path.join(bin, "brave"));
  }
});
