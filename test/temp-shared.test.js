"use strict";

// The browser's folders in a temp folder where others may change names, as a
// TMPDIR that names a team's folder is one: whoever may write there can give
// the run's folder another name at any moment, and something of the person's
// the name it had (lib/temp.js). No browser is started here: a shell script
// stands in for it, and does just that.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");
const { launch, killBrowsers } = require("../skills/easybrandkit/scripts/lib/chrome");
const { partedTemp } = require("./temp-skip");
const { useAnswerer, ANSWER, setEnv, writeFiles } = require("./kit-helpers");

const posix = { skip: (process.platform === "win32" && "a shell script stands in for the browser, and Windows names no user of a folder") || partedTemp };
const linux = { skip: (["darwin", "win32"].includes(process.platform) && "the browser on macOS and Windows is given the run's temp folder") || partedTemp };
const SIZE = { width: 800, height: 600 };

// Every name below a folder, with what is in each file and where a link leads.
const held = (dir) =>
  fs
    .readdirSync(dir, { recursive: true })
    .sort()
    .map((name) => {
      const at = path.join(dir, name);
      const s = fs.lstatSync(at);
      return s.isSymbolicLink() ? `${name} -> ${fs.readlinkSync(at)}` : s.isDirectory() ? `${name}/` : `${name}: ${fs.readFileSync(at, "utf8")}`;
    });

// A temp folder of the test's own with a mode, of 40 bytes, so that on Linux
// the browser is given its profile there as ".", the folder it starts in
// (chrome.js tempOf()), and beside it a folder of the person's: in it every
// name a run makes, reads or removes in its browser's profile, two of them
// links into the socket's folder of another browser.
function place(t, script) {
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "e"));
  const chrome = path.join(parent, "chrome");
  const [temp, theirs, away, seen] = ["s".repeat(Math.max(1, 40 - Buffer.byteLength(parent) - 1)), "theirs", "away", "seen"].map((name) => path.join(parent, name));
  t.after(() => {
    killBrowsers();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  useAnswerer(t, parent);
  setEnv(t, { CHROME_PATH: chrome, TMPDIR: temp, STAND_IN_AWAY: away, STAND_IN_THEIRS: theirs, STAND_IN_SEEN: seen, STAND_IN_TEMP: temp, STAND_IN_ANSWERS: JSON.stringify({ "Browser.close": "exit" }) });
  const browser = (lines) => fs.writeFileSync(chrome, `#!/bin/sh\nfor arg in "$@"; do\n  case "$arg" in --user-data-dir=*) profile="\${arg#--user-data-dir=}" ;; esac\ndone\nprintf '%s\\n' "$profile" "$TMPDIR" > "$STAND_IN_SEEN"\n${lines}\n`, { mode: 0o755 });
  browser(script);
  const other = path.join(temp, "com.google.Chrome.theirs");
  return {
    temp,
    away,
    theirs,
    browser,
    seen: () => fs.readFileSync(seen, "utf8").trim().split("\n"),
    // All of it new, in a temp folder of this mode: what the person has.
    fresh(mode) {
      for (const at of [temp, theirs, away]) fs.rmSync(at, { recursive: true, force: true });
      fs.mkdirSync(temp);
      fs.chmodSync(temp, mode);
      writeFiles(other, { SingletonSocket: "theirs", SingletonCookie: "theirs" });
      writeFiles(theirs, { "thesis.txt": "mine", "easybrandkit-output": "a line of the person's\n", "easybrandkit-room": "mine", "Local State": "mine", "Default/Preferences": "mine", "config/user-dirs.dirs": "mine", "stand-ins/xdg-open": "mine" });
      fs.mkdirSync(path.join(theirs, "Downloads"));
      for (const name of ["SingletonSocket", "SingletonCookie"]) fs.symlinkSync(path.join(other, name), path.join(theirs, name));
      return held(theirs);
    },
    // What is there of it under the name the run's profile had.
    whole(profile, had, what) {
      assert.deepEqual(held(profile), had, what);
      assert.deepEqual(held(other), ["SingletonCookie: theirs", "SingletonSocket: theirs"], what);
      assert.ok(fs.existsSync(away), `${what}: the run's own folder, under the name it was given`);
    },
  };
}

// The change of names, by the browser before it answers and by this process.
const SWAP = `outer=$(dirname "$profile")
[ "$outer" = "$STAND_IN_TEMP" ] && outer=$profile
mv "$outer" "$STAND_IN_AWAY"
[ "$outer" = "$profile" ] || mkdir "$outer"
mv "$STAND_IN_THEIRS" "$profile"`;
function swap(profile, { temp, away, theirs }) {
  const outer = path.dirname(profile) === temp ? profile : path.dirname(profile);
  fs.renameSync(outer, away);
  if (outer !== profile) fs.mkdirSync(outer);
  fs.renameSync(theirs, profile);
}

const KINDS = [
  [0o777, "one where others may change names"],
  [0o700, "one of this user's alone"],
];

test("where others may change names in the temp folder, the browser's profile is a folder in the run's own there, with a name of 16 letters, the browser makes nothing in the temp folder itself, and both folders go, by close, by a stop, where the browser ends at once and where it could not be started", posix, async (t) => {
  const at = place(t, `ls -ld "$profile" | cut -c1-10 >> "$STAND_IN_SEEN"\n[ -n "$STAND_IN_ENDS" ] && exit 3\nexec ${ANSWER}`);
  for (const [mode, what] of KINDS) {
    const shared = mode === 0o777;
    for (const how of ["close", "stop", "ends", "not started"]) {
      at.fresh(mode);
      fs.rmSync(path.join(at.temp, "com.google.Chrome.theirs"), { recursive: true });
      setEnv(t, { STAND_IN_ENDS: how === "ends" ? "1" : undefined });
      if (how === "not started") {
        const write = fs.writeFileSync;
        const mock = t.mock.method(fs, "writeFileSync", function (file, ...rest) {
          if (path.basename(String(file)) === "Local State") throw Object.assign(new Error("EIO: i/o error, write"), { code: "EIO", errno: -5, syscall: "write" });
          return write.call(this, file, ...rest);
        });
        await assert.rejects(launch(SIZE), /could not write the browser's Local State/);
        mock.mock.restore();
      } else if (how === "ends") {
        await assert.rejects(launch(SIZE), /ended before it answered/);
      } else {
        const browser = await launch(SIZE);
        if (how === "close") await browser.close();
        else killBrowsers();
      }
      assert.deepEqual(fs.readdirSync(at.temp), [], `${what}, ${how}`);
      if (how === "not started") continue;
      const [profile, given, rights] = at.seen();
      const own = shared ? path.dirname(profile) : profile;
      assert.equal(path.dirname(own), at.temp, what);
      assert.match(path.basename(own), /^easybrandkit-chrome-[A-Za-z0-9]{6}$/, what);
      if (shared) assert.match(path.basename(profile), /^[0-9a-f]{16}$/);
      assert.equal(rights, "drwx------", what);
      if (!["darwin", "win32"].includes(process.platform)) assert.equal(given, ".", what);
      else if (shared) assert.notEqual(given, at.temp, what);
    }
  }
});

test("something of the person's that has the name of the run's browser folder by the time the browser answers, ends or is to be ended stays whole, and so does what its links lead to: nothing there is read, written or removed", posix, async (t) => {
  const at = place(t, `${SWAP}\n[ -n "$STAND_IN_ENDS" ] && exit 3\nexec ${ANSWER}`);
  for (const [mode, what] of KINDS) {
    for (const how of ["close", "stop", "ends"]) {
      const had = at.fresh(mode);
      setEnv(t, { STAND_IN_ENDS: how === "ends" ? "1" : undefined });
      if (how === "ends") {
        await assert.rejects(launch(SIZE), (err) => /ended before it answered/.test(err.message) && !err.message.includes("a line of the person's"));
      } else {
        const browser = await launch(SIZE);
        if (how === "close") await browser.close();
        else killBrowsers();
      }
      at.whole(at.seen()[0], had, `${what}, ${how}`);
    }
  }
});

test("where the browser could not be started, something of the person's that came to the name of its folder stays whole, also where the folder cannot be listed and what was made in it is removed by name", posix, async (t) => {
  const at = place(t, "exit 3");
  const [write, remove, unlink] = [fs.writeFileSync, fs.rmSync, fs.unlinkSync];
  for (const [mode, what] of KINDS) {
    // As it is told, as the folder cannot be removed whole, and once the
    // first of its files is gone.
    for (const when of ["at once", "no list", "midway"]) {
      const had = at.fresh(mode);
      let profile = "";
      let came = false;
      const come = () => {
        if (!came) swap(profile, at);
        came = true;
      };
      const mocks = [
        t.mock.method(fs, "writeFileSync", function (file, ...rest) {
          if (path.basename(String(file)) !== "Local State") return write.call(this, file, ...rest);
          profile = path.dirname(String(file));
          if (when === "at once") come();
          throw Object.assign(new Error("EIO: i/o error, write"), { code: "EIO", errno: -5, syscall: "write" });
        }),
        t.mock.method(fs, "rmSync", function (file, ...rest) {
          if (when === "at once" || String(file) !== profile) return remove.call(this, file, ...rest);
          if (when === "no list") come();
          throw Object.assign(new Error("EMFILE: too many open files, scandir"), { code: "EMFILE", errno: -24, syscall: "scandir" });
        }),
        t.mock.method(fs, "unlinkSync", function (file, ...rest) {
          const gone = unlink.call(this, file, ...rest);
          if (when === "midway") come();
          return gone;
        }),
      ];
      await assert.rejects(launch(SIZE), /could not write the browser's Local State/);
      for (const mock of mocks) mock.mock.restore();
      assert.ok(came, `${what}, ${when}: it came`);
      at.whole(profile, had, `${what}, ${when}`);
    }
  }
});

test("a named pipe at the name of the file the browser prints into holds the run up for nothing", posix, (t) => {
  const at = place(t, `rm "$profile/easybrandkit-output"\nmkfifo "$profile/easybrandkit-output"\nexit 3`);
  at.fresh(0o700);
  // In a process of its own, as a read of the pipe holds the one that reads.
  const run = 'require(process.argv[1]).launch({ width: 800, height: 600 }).catch((err) => console.log(err.message));';
  const r = spawnSync(process.execPath, ["-e", run, require.resolve("../skills/easybrandkit/scripts/lib/chrome")], { encoding: "utf8", timeout: 60_000, killSignal: "SIGKILL" });
  assert.equal(r.signal, null, "held");
  assert.match(r.stdout, /ended before it answered/);
});

// An NTFS or exFAT disk, as Linux mounts one with no mask, gives each folder
// the mode 777 and one user, the one who mounted it or root: stood in for by
// that mode on each folder made there and by what a look at one says of its
// user.
test("where the temp folder's disk gives every folder one mode and one user, the browser starts as on any other, its profile in the temp folder and its socket in a folder of the run's own in /tmp or /var/tmp, and both go; where another folder came in the profile's place, the refusal says so", linux, async (t) => {
  const at = place(t, `ls -ld "$TMPDIR" | cut -c1-10 >> "$STAND_IN_SEEN"\nexec ${ANSWER}`);
  const [makeTemp, makeDir, look] = [fs.mkdtempSync, fs.mkdirSync, fs.lstatSync];
  const there = (dir) => String(dir).startsWith(`${at.temp}/`);
  let keepsNone = true;
  let uid = process.getuid();
  t.mock.method(fs, "mkdtempSync", (prefix, ...rest) => {
    const dir = makeTemp.call(fs, prefix, ...rest);
    if (there(dir)) fs.chmodSync(dir, 0o777);
    return dir;
  });
  t.mock.method(fs, "mkdirSync", (dir, ...rest) => {
    const made = makeDir.call(fs, dir, ...rest);
    if (keepsNone && there(dir)) fs.chmodSync(dir, 0o777);
    return made;
  });
  t.mock.method(fs, "lstatSync", (file, ...rest) => {
    const stat = look.call(fs, file, ...rest);
    if (stat && there(file)) stat.uid = typeof stat.uid === "bigint" ? BigInt(uid) : uid;
    return stat;
  });
  for (uid of [process.getuid(), 0]) {
    for (const how of ["close", "stop"]) {
      at.fresh(0o777);
      const browser = await launch(SIZE);
      if (how === "close") await browser.close();
      else killBrowsers();
      const [profile, given, rights] = at.seen();
      assert.match(path.relative(at.temp, profile), /^easybrandkit-chrome-[A-Za-z0-9]{6}\/[0-9a-f]{16}$/);
      assert.match(given, /^\/(var\/)?tmp\/easybrandkit-chrome-/);
      assert.equal(rights, "drwx------");
      assert.deepEqual([fs.readdirSync(at.temp), fs.existsSync(given)], [["com.google.Chrome.theirs"], false], `user ${uid}, ${how}`);
    }
  }
  // One that is open to all, with a folder in it that is not, is no such disk's.
  keepsNone = false;
  at.fresh(0o777);
  await assert.rejects(launch(SIZE), (err) => {
    assert.ok(err.message.startsWith(`chrome was not started: easybrandkit could not make the browser's profile in the temp folder, ${at.temp}: another folder came in the place of ${at.temp}/easybrandkit-chrome-`), err.message);
    assert.ok(err.message.endsWith(" as it was made, in a temp folder where others may do that. Set TMPDIR to a folder this user alone may write in."), err.message);
    return true;
  });
});

// The folder of the browser's socket in /tmp, where the temp folder's disk
// keeps no modes (chrome.js socketFolder()).
test("something of the person's that has the name of the browser's own temp folder in /tmp stays whole, by close, by a stop and where the browser could not be started", linux, async (t) => {
  const at = place(t, `mv "$TMPDIR" "$STAND_IN_AWAY"\nmkdir "$TMPDIR"\necho mine > "$TMPDIR/thesis.txt"\nexec ${ANSWER}`);
  const make = fs.mkdtempSync;
  const made = [];
  t.after(() => made.forEach((dir) => [dir, `${dir}-away`].forEach((left) => fs.rmSync(left, { recursive: true, force: true }))));
  t.mock.method(fs, "mkdtempSync", (prefix, ...rest) => {
    const dir = make.call(fs, prefix, ...rest);
    if (prefix.startsWith(`${at.temp}/`)) fs.chmodSync(dir, 0o755);
    else made.push(dir);
    return dir;
  });
  const write = fs.writeFileSync;
  for (const how of ["close", "stop", "not started"]) {
    at.fresh(0o700);
    let mock = null;
    if (how === "not started") {
      mock = t.mock.method(fs, "writeFileSync", function (file, ...rest) {
        if (path.basename(String(file)) !== "Local State") return write.call(this, file, ...rest);
        fs.renameSync(made.at(-1), `${made.at(-1)}-away`);
        writeFiles(made.at(-1), { "thesis.txt": "mine\n" });
        throw Object.assign(new Error("EIO: i/o error, write"), { code: "EIO", errno: -5, syscall: "write" });
      });
      await assert.rejects(launch(SIZE), /could not write the browser's Local State/);
      mock.mock.restore();
    } else {
      const browser = await launch(SIZE);
      assert.equal(at.seen()[1], made.at(-1));
      if (how === "close") await browser.close();
      else killBrowsers();
    }
    assert.deepEqual(held(made.at(-1)), ["thesis.txt: mine\n"], how);
  }
});

// A browser's helper that ends late can make the profile anew once it was
// removed, where its processes cannot be told, as on a system that lists none.
test("a stop removes what a helper that ends late makes anew under the profile's name, but not what others put there", linux, async (t) => {
  const at = place(t, `exec ${ANSWER}`);
  const [remove, list] = [fs.rmSync, fs.readdirSync];
  for (const [mode, what] of KINDS) {
    for (const theirs of mode === 0o777 ? [false, true] : [false]) {
      const had = at.fresh(mode);
      await launch(SIZE);
      const [profile] = at.seen();
      let again = 0;
      const mocks = [
        t.mock.method(fs, "readdirSync", function (dir, ...rest) {
          return String(dir) === "/proc" ? [] : list.call(this, dir, ...rest);
        }),
        t.mock.method(fs, "rmSync", function (file, ...rest) {
          remove.call(this, file, ...rest);
          if (String(file) !== profile || again++) return;
          if (!theirs) return fs.mkdirSync(profile);
          fs.renameSync(path.dirname(profile), at.away);
          fs.mkdirSync(path.dirname(profile));
          fs.chmodSync(path.dirname(profile), 0o777);
          fs.renameSync(at.theirs, profile);
        }),
      ];
      killBrowsers();
      for (const mock of mocks) mock.mock.restore();
      if (theirs) at.whole(profile, had, what);
      else assert.deepEqual([again > 1, fs.existsSync(profile)], [true, false], what);
    }
  }
});

// The same on macOS and Windows, where the kit lists no processes. There the
// profile came back 0.2 s after it was removed, with Crash Reports in it, and
// up to 0.6.5 it stayed, after a run that ended well too.
test("off Linux a close and a stop go on for half a second removing what a helper that ends late makes anew under the profile's name, but not what others put there; on Linux a close removes the profile once", posix, async (t) => {
  const at = place(t, `exec ${ANSWER}`);
  const remove = fs.rmSync;
  const on = Object.getOwnPropertyDescriptor(process, "platform");
  t.after(() => Object.defineProperty(process, "platform", on));
  for (const [mode, what] of KINDS) {
    for (const theirs of mode === 0o777 ? [false, true] : [false]) {
      for (const how of ["close", "stop"]) {
        const had = at.fresh(mode);
        const browser = await launch(SIZE);
        const [profile] = at.seen();
        let first = 0;
        let came = false;
        const come = () => {
          if (came) return;
          came = true;
          if (theirs) swap(profile, at);
          else fs.mkdirSync(path.join(profile, "Crash Reports"), { recursive: true });
        };
        const mock = t.mock.method(fs, "rmSync", function (file, ...rest) {
          remove.call(this, file, ...rest);
          if (String(file) !== profile) return;
          first ||= Date.now();
          if (Date.now() - first >= 150) come();
        });
        Object.defineProperty(process, "platform", { ...on, value: "darwin" });
        if (how === "close") await browser.close();
        else killBrowsers();
        Object.defineProperty(process, "platform", on);
        mock.mock.restore();
        // Later than the run has looked.
        come();
        if (theirs) at.whole(profile, had, `${what}, ${how}`);
        else assert.equal(fs.existsSync(profile), false, `${what}, ${how}`);
      }
    }
  }
  if (process.platform !== "linux") return;
  at.fresh(0o700);
  const browser = await launch(SIZE);
  const [profile] = at.seen();
  const { mock } = t.mock.method(fs, "rmSync");
  await browser.close();
  assert.equal(mock.calls.filter((call) => call.arguments[0] === profile).length, 1);
});
