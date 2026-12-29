"use strict";

// The bounds of the paths a run takes: the folder it saves in, given or by
// default, the temp folder and CHROME_PATH. What their form alone tells is
// refused as the run takes its parameters, before any work and with a
// --params-once file left as it was; how long a name may be the disk says
// itself, asked before the browser is looked for, once that file is gone.
// Each in the kit's words, where the run ended in Node's own, "ENAMETOOLONG:
// name too long, lstat '...'", some of them only once the site was read.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { spawnSync } = require("node:child_process");
const { readArgv, readObject, build, USAGE, OUT_MOST } = require("../skills/easybrandkit/scripts/easybrandkit");
const { OUT_ROOM, OWN_ROOM, startRun, saveRun } = require("../skills/easybrandkit/scripts/lib/run");
const { TEMP_ROOM, TEMP_MOST, tempOf } = require("../skills/easybrandkit/scripts/lib/chrome");
const { checkDir, defaultFolder, folderRefused } = require("../skills/easybrandkit/scripts/lib/folder");
const { makeKit, normalizeUrl } = require("../skills/easybrandkit/scripts/lib/kit");
const { PATH_MOST } = require("../skills/easybrandkit/scripts/lib/paths");
const { cut } = require("../skills/easybrandkit/scripts/lib/params");

const CLI = path.resolve(__dirname, "../skills/easybrandkit/scripts/easybrandkit.js");
const NTFS = path.join(__dirname, "fixtures", "ntfs-names.js");
const MAC = path.join(__dirname, "fixtures", "mac-paths.js");
const PLATFORM = path.join(__dirname, "fixtures", "platform.js");
const posixOnly = process.platform === "win32" && "a path's bytes and its folders are Linux's and macOS's here";
const linuxOnly = process.platform !== "linux" && "folders with paths as long as Linux takes them are made here";

// By its real path, as macOS has its temp folder behind a link.
const root = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), "ebk-paths-"));
test.after(() => fs.rmSync(root, { recursive: true, force: true }));
let made = 0;
const folder = () => {
  const dir = path.join(root, String(++made));
  fs.mkdirSync(dir);
  return dir;
};

const bytes = (text) => Buffer.byteLength(text);
// `n` bytes of `fill`, a letter of one, two or four bytes, with ASCII
// letters where the bytes left take no whole one.
const word = (n, fill = "a") => fill.repeat(Math.floor(n / bytes(fill))) + "a".repeat(n % bytes(fill));
// A path of exactly n bytes from base, in names of 200 bytes at most, last
// the last of them where given.
function exact(base, n, fill = "a") {
  let at = base;
  let left = n - bytes(at);
  for (; left > 401; left -= 201) at += `/${word(200, fill)}`;
  if (left > 201) {
    const half = Math.floor(left / 2);
    at += `/${word(half - 1, fill)}`;
    left -= half;
  }
  return `${at}/${word(left - 1, fill)}`;
}
const FILLS = ["a", "\u00e9", "\u{1f642}"];

const NO_CHROME = path.join(root, "no-chrome");
const none = `No Chrome, Chromium, Edge or Brave found: CHROME_PATH is ${NO_CHROME}, and there is nothing there. Point CHROME_PATH at the program of a Chrome, Chromium, Edge or Brave that runs, or unset it.`;
const URL_GIVEN = "http://127.0.0.1:9/";

// The kit as a program, from cwd, with no browser it could start.
// from: one of the two below, which starts it from a folder of its own.
function kit(argv, { cwd = root, env = {}, preload = [], from = null } = {}) {
  const all = { ...process.env, CHROME_PATH: NO_CHROME, ...env };
  delete all.MAKERSMCP_REFUSE_ADDRESSES;
  const args = [...preload.flatMap((p) => ["--require", p]), CLI, ...argv];
  const start = (at) => spawnSync(process.execPath, args, { cwd: at, encoding: "utf8", timeout: 120_000, env: all });
  return from ? from(start) : start(cwd);
}
// From a folder that is removed first, as another shell can remove it, while
// this process stands in it.
function fromGone(start) {
  const [back, dir] = [process.cwd(), folder()];
  process.chdir(dir);
  try {
    fs.rmdirSync(dir);
    return start();
  } finally {
    process.chdir(back);
  }
}
// From one whose own path is longer than the system takes, 17 names of 250
// bytes, entered, and removed again, a name at a time, as no path names the
// last one.
function fromDeep(start) {
  const [back, name] = [process.cwd(), "d".repeat(250)];
  process.chdir(folder());
  let deep = 0;
  try {
    for (; deep < 17; deep++) {
      fs.mkdirSync(name);
      process.chdir(name);
    }
    return start();
  } finally {
    for (; deep; deep--) {
      process.chdir("..");
      fs.rmdirSync(name);
    }
    process.chdir(back);
  }
}
// The same run from the flags and from the parameters, asked for JSON and
// given by --params-once: { flags, once, file, left }, file its file and
// left whether that is as it was.
const flagsOf = (object) => Object.entries(object).flatMap(([name, value]) => (name === "url" ? [value] : [`--${name}`, value]));
function both(object, options = {}) {
  const flags = kit(flagsOf(object), options);
  const file = path.join(root, `job-${++made}.json`);
  const text = JSON.stringify({ ...object, json: true });
  fs.writeFileSync(file, text);
  const once = kit(["--params-once", file], options);
  return { flags, once, file, left: fs.existsSync(file) && fs.readFileSync(file, "utf8") === text };
}
// Refused as the run takes its parameters, by both: `said` alone, the file
// left as it was and the refusal saying so. An argument's refusal exits with
// 2, and the flags' is followed by their usage, for the person who typed
// them; any other exits with 1.
function refusedAsTaken(object, said, status, options) {
  const { flags, once, file, left } = both(object, options);
  assert.equal(flags.status, status, flags.stderr.slice(0, 500));
  if (status === 2) assert.ok(flags.stderr.startsWith(`easybrandkit: ${said}\n\nUsage: easybrandkit <url> [options]\n`), flags.stderr.slice(0, 900));
  else assert.equal(flags.stderr, `easybrandkit: ${said}\n`);
  assert.equal(once.status, status, once.stderr.slice(0, 500));
  const words = `${said.replace(/\.$/, "")}, and ${cut(file)} was left as it was${said.endsWith(".") ? "." : ""}`;
  assert.equal(once.stderr, `easybrandkit: ${words}\n`);
  assert.deepEqual(JSON.parse(once.stdout), { ok: false, error: words });
  assert.ok(left, "the file is as it was");
  fs.rmSync(file);
}
// Taken by both, and refused, or failed, by what the run finds once the
// parameters are taken: `said`, with the file gone and the line saying so.
function takenThen(object, said, options) {
  const { flags, once, file } = both(object, options);
  assert.equal(flags.status, 1, flags.stderr.slice(0, 500));
  assert.equal(flags.stderr, `easybrandkit: ${said}\n`);
  assert.equal(once.status, 1, once.stderr.slice(0, 500));
  const words = `${said.slice(0, -1)}, and ${cut(file)} was removed.`;
  assert.equal(once.stderr, `easybrandkit: ${words}\n`);
  assert.deepEqual(JSON.parse(once.stdout), { ok: false, error: words });
  assert.ok(!fs.existsSync(file), "the file is gone");
}

const roomWords = `easybrandkit takes a folder of at most ${OUT_MOST}, as it makes paths up to ${OUT_ROOM} bytes longer in it and Linux takes none past ${PATH_MOST}. Pick a folder with a shorter path`;
const judged = (read) => {
  try {
    return { taken: build(read()) };
  } catch (err) {
    return { refused: err.message, exitCode: err.exitCode ?? 2 };
  }
};

test("the room a run keeps in the kit's folder is that of its part folder with a file of a name of 255 bytes in .replaced, and what it needs there its longest path, counted from the code, with the longest name a kit gives, and the kit's folder takes what the first leaves of Linux's longest path; the temp folder's room is the browser's profile with its longest stand-in; all of them the same on macOS and Windows; the README, SKILL.md and the help give the numbers and the refusals' words", () => {
  assert.equal(OUT_ROOM, bytes(`/.easybrandkit-part-4294967295-0123abcd/.replaced/${"n".repeat(255)}`));
  assert.equal(OWN_ROOM, bytes("/.easybrandkit-part-4294967295-0123abcd/.work-0123456789abcdef/.replaced/googleplay-shot-01.webp"));
  assert.equal(TEMP_ROOM, bytes("/easybrandkit-chrome-XXXXXX/stand-ins/sensible-browser"));
  assert.deepEqual([OUT_MOST + OUT_ROOM, TEMP_MOST + TEMP_ROOM], [PATH_MOST, PATH_MOST]);
  assert.deepEqual([PATH_MOST, OUT_MOST, TEMP_MOST], [4095, 3790, 4041]);
  const [cli, chrome] = [CLI, path.join(path.dirname(CLI), "lib", "chrome")].map((at) => JSON.stringify(at));
  for (const platform of ["darwin", "win32"]) {
    const r = spawnSync(process.execPath, ["-e", `Object.defineProperty(process, "platform", { value: "${platform}" }); console.log(require(${cli}).OUT_MOST, require(${chrome}).TEMP_MOST)`], { encoding: "utf8" });
    assert.equal(r.stdout, "3790 4041\n", `${platform}: ${r.stderr.slice(0, 500)}`);
  }
  const flat = USAGE.replace(/\s+/g, " ");
  assert.ok(flat.includes('refused too, and so is, on Windows, one with < > : " | ? * or a control character in a name.'), flat);
  assert.ok(flat.includes(`whose whole path is longer than ${OUT_MOST} bytes, as easybrandkit makes paths up to ${OUT_ROOM} bytes longer in it and Linux takes none past ${PATH_MOST}, or that holds a name of more than 255 characters.`), flat);
  const read = (name) => fs.readFileSync(path.join(__dirname, "..", name), "utf8");
  for (const words of [
    `A folder whose whole path is longer than ${OUT_MOST} bytes, given with \`--out\` or by default, is refused before any work, as easybrandkit makes paths up to ${OUT_ROOM} bytes longer in it while it puts a kit in and Linux takes none past ${PATH_MOST}.`,
    `Its full path may have up to ${TEMP_MOST} bytes, and a longer one is refused as a run takes its options; one longer than the system takes`,
    `the full path of \`TMPDIR\` may have 17 bytes less there, ${TEMP_MOST - 17}.`,
  ]) assert.ok(read("README.md").includes(words), words);
  // SKILL.md quotes the refusals, ... in it for the value each shows. The
  // disk's and the temp folder's are held to the kit's words below.
  const skill = read("skills/easybrandkit/SKILL.md");
  const long = "a".repeat(256);
  for (const [quote, said] of [
    ["--out ... is 3850 bytes as a whole path, and easybrandkit takes a folder of at most 3790", folderRefused("brand", { whole: `/${"a".repeat(3849)}` })],
    ["The folder by default, ..., would have a name of 256 characters", folderRefused(long, { byDefault: true })],
    ["The name ..., of 300 bytes, is longer than the disk that holds brand takes in one name", null],
    ["The temp folder, ..., is 4100 bytes as a whole path", null],
    ["--out holds a name with a : in it, which Windows takes in no name", null],
    ["--out holds a user name and a password", folderRefused("//ada:password@files.acme.com/kits")],
  ]) {
    assert.ok(skill.includes(`"${quote}"`), quote);
    if (said) assert.ok(said.message.replace(/\ba{100}\.\.\.|\bbrand\b/, "...").startsWith(quote), said.message);
  }
});

test("build() takes an --out of a path of up to OUT_MOST bytes and refuses one a byte longer with exit code 2, by its text alone, from the parameters and both spellings of the flag, in letters of one byte, two and four, whole and from the folder the run starts in, before any address is read", { skip: posixOnly }, () => {
  for (const fill of FILLS) {
    for (const base of ["/srv", "brand"]) {
      const fits = exact(base, OUT_MOST, fill);
      const over = exact(base, OUT_MOST + 1, fill);
      assert.deepEqual([bytes(fits), bytes(over)], [OUT_MOST, OUT_MOST + 1]);
      const refused = { refused: `--out ${cut(over)} is ${OUT_MOST + 1} bytes, and ${roomWords}.`, exitCode: 2 };
      for (const read of [(out) => readObject({ url: "acme.com", out }), (out) => readArgv(["acme.com", "--out", out]), (out) => readArgv(["acme.com", `--out=${out}`])]) {
        assert.equal(judged(() => read(fits)).taken.out, fits);
        assert.deepEqual(judged(() => read(over)), refused);
      }
      // Before the address's form, which is refused as well.
      assert.deepEqual(judged(() => readObject({ url: "ftp://acme.com", out: over })), refused);
    }
  }
});

test("build() refuses a name of more than 255 characters of UTF-16, in --out, its last or one on the way, with exit code 2, and the folder by default a host or a listing's id would give, with exit code 1, and takes one of 255, of more bytes than ext4 takes too, as NTFS takes it", { skip: posixOnly }, () => {
  for (const [fits, over] of [["a".repeat(255), "a".repeat(256)], ["\u00e9".repeat(255), "\u00e9".repeat(256)], [`${"\u{1f642}".repeat(127)}a`, "\u{1f642}".repeat(128)], ["\u65e5".repeat(255), "\u65e5".repeat(256)]]) {
    assert.deepEqual([fits.length, over.length], [255, 256]);
    const refused = { refused: `--out holds a name of 256 characters, ${cut(over)}, longer than the 255 a disk takes in one name. Pick another folder with --out.`, exitCode: 2 };
    for (const at of [(name) => name, (name) => `brand/${name}`, (name) => `/srv/${name}/kit`, (name) => `${name}/`, (name) => `https://acme.com/${name}`]) {
      for (const read of [(out) => readObject({ url: "acme.com", out }), (out) => readArgv(["acme.com", "--out", out])]) {
        assert.equal(judged(() => read(at(fits))).taken.out, at(fits));
        assert.deepEqual(judged(() => read(at(over))), refused);
      }
    }
  }
  // By default the folder is named easybrandkit- and the host without its
  // www., a host of another script in its xn-- form, or from a store
  // listing: ASCII alone.
  for (const [url, name] of [
    ["a".repeat(242), `easybrandkit-${"a".repeat(242)}`],
    ["a".repeat(243), `easybrandkit-${"a".repeat(243)}`],
    [`https://www.${"b".repeat(242)}/pricing`, `easybrandkit-${"b".repeat(242)}`],
    [`https://www.${"b".repeat(243)}/pricing`, `easybrandkit-${"b".repeat(243)}`],
    ["\u00e9".repeat(236), `easybrandkit-xn--9ca${"a".repeat(235)}`],
    ["\u00e9".repeat(237), `easybrandkit-xn--9ca${"a".repeat(236)}`],
    [`https://play.google.com/store/apps/details?id=${"c".repeat(231)}`, `easybrandkit-googleplay-${"c".repeat(231)}`],
    [`https://play.google.com/store/apps/details?id=${"c".repeat(232)}`, `easybrandkit-googleplay-${"c".repeat(232)}`],
    [`https://apps.apple.com/us/app/acme/id${"1".repeat(233)}`, `easybrandkit-appstore-${"1".repeat(233)}`],
    [`https://apps.apple.com/us/app/acme/id${"1".repeat(234)}`, `easybrandkit-appstore-${"1".repeat(234)}`],
  ]) {
    assert.equal(defaultFolder(normalizeUrl(url)), name, url.slice(0, 60));
    const refused = { refused: `The folder by default, ${cut(name)}, would have a name of 256 characters, longer than the 255 a disk takes in one name. Pick a folder with --out.`, exitCode: 1 };
    for (const read of [() => readObject({ url }), () => readArgv([url])]) {
      if (name.length <= 255) assert.equal(judged(read).taken.url, url);
      else assert.deepEqual(judged(read), refused, url.slice(0, 60));
    }
    // Given a folder, the address is taken.
    assert.equal(judged(() => readObject({ url, out: "brand/acme" })).taken.out, "brand/acme");
  }
});

const READERS = [(out) => readObject({ url: "acme.com", out }), (out) => readArgv(["acme.com", "--out", out])];

// Windows says of such a folder that it is not there, and refuses it as it is
// made: the run read the whole site, and failed as its kit moved in.
test("a name with a character Windows takes in none is refused there, in --out, its last or one on the way, as the run takes its parameters, with exit code 2; not what a drive or a share starts with, nor a name such as CON or one that ends in a dot; Linux and macOS take each", (t) => {
  const said = (odd) => `--out holds a name with ${odd} in it, which Windows takes in no name. Pick another folder with --out.`;
  const on = Object.getOwnPropertyDescriptor(process, "platform");
  t.after(() => Object.defineProperty(process, "platform", on));
  const plain = ["brand", "C:\\Users\\me\\brand", "C:/brand", "C:brand", "\\\\?\\C:\\brand", "\\\\files\\work\\brand", "//files/work/brand", "..\\brand", "CON", "aux.txt", "brand.", "brand kit ", "br\u007fand"];
  const odd = [["<", "a <"], [">", "a >"], [":", "a :"], ['"', 'a "'], ["|", "a |"], ["?", "a ?"], ["*", "a *"], ["\u0001", "a control character"], ["\n", "a control character"], ["\u001f", "a control character"]];
  for (const platform of ["win32", "linux", "darwin"]) {
    Object.defineProperty(process, "platform", { ...on, value: platform });
    for (const read of READERS) {
      for (const out of plain) assert.equal(judged(() => read(out)).taken?.out, out, `${platform}: ${out}`);
      for (const [sign, words] of odd) {
        for (const out of [`br${sign}and`, `brand/${sign}`, `C:\\br${sign}and\\acme`, `\\\\files\\work\\br${sign}and`]) {
          if (platform === "win32") assert.deepEqual(judged(() => read(out)), { refused: said(words), exitCode: 2 }, out);
          else assert.equal(judged(() => read(out)).taken?.out, out, `${platform}: ${out}`);
        }
      }
    }
  }
  Object.defineProperty(process, "platform", on);
  refusedAsTaken({ url: URL_GIVEN, out: "kits/br?and" }, said("a ?"), 2, { preload: [PLATFORM], env: { PLAY_PLATFORM: "win32" } });
});

// No folder has one, and the last line of the run named it as it was typed.
test("a folder written as a share's address with a user name and a password in it is refused as the run takes its parameters, with exit code 2 and what to do, in words that hold neither; one with a user name alone or a port is a folder as any other", () => {
  const said = "--out holds a user name and a password, as a share's address can, and easybrandkit signs in to no share. Connect this computer to the share first, then give its folder with --out, without the two.";
  const share = "//ada:PLANTED@files.example";
  for (const out of [share, `${share}/x`, "\\\\ada:PLANTED@files.example\\x", "smb://ada:PLANTED@files.example/x", "//ada:PLAN/TED@files.example/x", `//ada:${"p".repeat(120)}@files.example/x`, `${share}/${"n".repeat(256)}`, exact(share, OUT_MOST + 1)]) {
    for (const read of READERS) assert.deepEqual(judged(() => read(out)), { refused: said, exitCode: 2 }, out.slice(0, 60));
  }
  for (const out of ["//files.example/x", "//ada@files.example/x", "\\\\files.example@8080\\x", "//C:/kits/@ada", "https://acme.com:8080/@ada", "/srv/ada:b@c", "kits/ada:b@c"]) {
    for (const read of READERS) assert.notEqual(judged(() => read(out)).refused, said, out);
  }
  refusedAsTaken({ url: URL_GIVEN, out: `${share}/x` }, said, 2);
});

test("a folder whose whole path is past OUT_MOST bytes is refused as the run takes its parameters, a --params-once file left as it was: one given whole, one given from the folder the run starts in and the one by default there; one at the bound goes on to the browser, and neither leaves anything", { skip: linuxOnly, timeout: 600_000 }, () => {
  for (const fill of FILLS) {
    // Given whole.
    const dir = folder();
    refusedAsTaken({ url: URL_GIVEN, out: exact(dir, OUT_MOST + 1, fill) }, `--out ${cut(exact(dir, OUT_MOST + 1, fill))} is ${OUT_MOST + 1} bytes, and ${roomWords}.`, 2);
    takenThen({ url: URL_GIVEN, out: exact(dir, OUT_MOST, fill) }, none);
    assert.deepEqual(fs.readdirSync(dir), []);
    // From the folder the run starts in, whose own path leaves it 99 bytes.
    const deep = exact(folder(), OUT_MOST - 100, fill);
    fs.mkdirSync(deep, { recursive: true });
    refusedAsTaken({ url: URL_GIVEN, out: word(100, fill) }, `--out ${cut(word(100, fill))} is ${OUT_MOST + 1} bytes as a whole path, and ${roomWords}.`, 2, { cwd: deep });
    takenThen({ url: URL_GIVEN, out: word(99, fill) }, none, { cwd: deep });
    // The folder by default there, easybrandkit-127.0.0.1.
    const name = "easybrandkit-127.0.0.1";
    const over = exact(folder(), OUT_MOST - name.length, fill);
    fs.mkdirSync(over, { recursive: true });
    refusedAsTaken({ url: URL_GIVEN }, `The folder by default, ${name}, is ${OUT_MOST + 1} bytes as a whole path, and ${roomWords} with --out.`, 1, { cwd: over });
    const fits = exact(folder(), OUT_MOST - name.length - 1, fill);
    fs.mkdirSync(fits, { recursive: true });
    takenThen({ url: URL_GIVEN }, none, { cwd: fits });
    for (const at of [deep, over, fits]) assert.deepEqual(fs.readdirSync(at), []);
  }
});

// What a disk takes in one name it says itself: 255 bytes on ext4, where a
// name of 128 e with an accent is too long, and 255 characters of UTF-16 on
// NTFS, where it is not. The tests' own disk is asked how it counts, as they
// can run on either.
const countsBytes = (() => {
  try {
    fs.lstatSync(path.join(root, "\u00e9".repeat(128)), { throwIfNoEntry: false });
    return false;
  } catch {
    return true;
  }
})();

test("a name too long for the disk it would go on is told by that disk, once the parameters are taken and before the browser is looked for, in the kit's words with what became of a --params-once file: the kit's folder's own, one on the way to it and one past a folder that is not there, with nothing made; where the disk counts as NTFS does, the run goes on; and the names of the folder the run starts in are never counted", { skip: posixOnly || (!countsBytes && "the temp folder's disk takes such names"), timeout: 600_000 }, () => {
  for (const [fits, over] of [["\u00e9".repeat(127) + "a", "\u00e9".repeat(128)], ["\u{1f642}".repeat(63) + "abc", "\u{1f642}".repeat(64)]]) {
    assert.deepEqual([bytes(fits), bytes(over)], [255, 256]);
    const dir = folder();
    const said = (where) => `The name ${cut(over)}, of 256 bytes, is longer than the disk that holds ${cut(where)} takes in one name. Pick another folder with --out.`;
    for (const out of [over, path.join(over, "kit"), path.join("new", over), path.join("new", "deeper", over, "kit")]) {
      takenThen({ url: URL_GIVEN, out: path.join(dir, out) }, said(dir));
      takenThen({ url: URL_GIVEN, out }, said("."), { cwd: dir });
    }
    // One written like a web address is a folder as any other.
    takenThen({ url: URL_GIVEN, out: `https://acme.com/${over}` }, said("."), { cwd: dir });
    takenThen({ url: URL_GIVEN, out: path.join(dir, fits) }, none);
    // As on an NTFS disk, whose look for such a name finds nothing there
    // instead: the run goes on to its browser.
    takenThen({ url: URL_GIVEN, out: path.join(dir, over) }, none, { preload: [NTFS] });
    takenThen({ url: URL_GIVEN, out: path.join(dir, "new", over) }, said(dir));
    assert.deepEqual(fs.readdirSync(dir), []);
    // makeKit() and checkDir(), for code that calls them.
    assert.throws(() => checkDir(path.join(dir, over)), (err) => err.message === said(dir));
    const start = path.join(dir, fits, fits);
    fs.mkdirSync(start, { recursive: true });
    takenThen({ url: URL_GIVEN, out: "kit" }, none, { cwd: start });
    // The folder that is there is named as the name is, cut to 100 characters:
    // an emoji is one, and more of them are left where the path to them is short.
    takenThen({ url: URL_GIVEN, out: path.join(start, over) }, said(start));
    assert.ok([...said(start)].length < 400);
  }
});

// macOS takes no path of 1024 bytes, however short the names in it, and says
// so in the word it has for a name too long. Below a folder so deep that a
// name of 250 bytes, which its disk takes, makes the path longer, that name
// was told as longer than the disk takes, and a folder that left no room for
// what a run makes in it was taken and failed once the site was read. The
// system's own bound is asked, as a link on the way can lead deeper than the
// path given says; macOS's, on Linux here, is played.
test("a folder whose whole path, with what a run makes in it, is longer than the system takes is told as that, never as a name in it, once the parameters are taken and before the browser is looked for: one still to be made, right below a folder that is there and further down, one that is there, one given from the folder the run starts in and the one by default; one with room goes on to the browser", { skip: posixOnly }, () => {
  const preload = [MAC];
  const most = 1023 - OWN_ROOM;
  const said = (out, size) => `${cut(out)} is ${size} bytes as a whole path, ${size + OWN_ROOM} with what easybrandkit makes in it, longer than the system takes. Pick a folder with a shorter path with --out.`;
  const deep = exact(folder(), 780);
  fs.mkdirSync(deep, { recursive: true });
  for (const [out, size] of [
    [path.join(deep, "n".repeat(250)), 1031],
    [path.join(deep, "n".repeat(243)), 1024],
    [path.join(deep, "n".repeat(most + 1 - 781)), most + 1],
    [path.join(deep, "new", ...Array(100).fill("n")), 984],
    [path.join(deep, "new", "n".repeat(200), "n".repeat(100)), 1086],
  ]) {
    assert.equal(bytes(out), size);
    takenThen({ url: URL_GIVEN, out }, said(out, size), { preload });
  }
  takenThen({ url: URL_GIVEN, out: path.join(deep, "n".repeat(most - 781)) }, none, { preload });
  takenThen({ url: URL_GIVEN, out: "n".repeat(250) }, said("n".repeat(250), 1031), { cwd: deep, preload });
  // A name its disk does not take is still told as one, where the path has
  // room.
  if (countsBytes) {
    const over = "\u00e9".repeat(128);
    const dir = folder();
    takenThen({ url: URL_GIVEN, out: path.join(dir, over) }, `The name ${cut(over)}, of 256 bytes, is longer than the disk that holds ${cut(dir)} takes in one name. Pick another folder with --out.`, { preload });
  }
  assert.deepEqual(fs.readdirSync(deep), []);
  // One that is there, and the one by default, from folders at the edge.
  const name = "easybrandkit-127.0.0.1";
  for (const [size, words] of [[most + 1, said], [most, () => none]]) {
    const there = exact(folder(), size);
    fs.mkdirSync(there, { recursive: true });
    takenThen({ url: URL_GIVEN, out: there }, words(there, size), { preload });
    const start = exact(folder(), size - name.length - 1);
    fs.mkdirSync(start, { recursive: true });
    takenThen({ url: URL_GIVEN }, words(name, size), { cwd: start, preload });
    for (const at of [there, start]) assert.deepEqual(fs.readdirSync(at), []);
  }
  // One that holds an earlier kit: no file of a longer name than a kit gives
  // goes aside, whatever its brand.json lists, so none takes more room.
  const held = exact(folder(), 800);
  const listed = [174, 250].map((n) => `${"l".repeat(n - 4)}.png`);
  put(held, { "brand.json": JSON.stringify({ version: 1, logos: listed.map((file) => ({ file })) }), [listed[0]]: "old", [`${"u".repeat(215)}.txt`]: "mine" });
  const goesOn = `${none} The kit already in ${held} is as it was.`;
  takenThen({ url: URL_GIVEN, out: held }, goesOn, { preload });
  assert.equal(fs.readdirSync(held).length, 3);
  // Below a link that leads nowhere, a path too long for the system is told
  // by its length, not by the link, and one that has room by the link.
  const start = folder();
  fs.symlinkSync("nowhere", path.join(start, "link"));
  const past = path.join(start, "link", ...Array(4).fill("n".repeat(250)));
  takenThen({ url: URL_GIVEN, out: past }, said(past, bytes(past)), { preload });
  takenThen({ url: URL_GIVEN, out: path.join(start, "link", "kit") }, `${path.join(start, "link")} is a link to nowhere, which is not there. Pick a folder with --out.`, { preload });
});

// A link's text is any text, so one can lead to a name its disk does not
// take. Nothing can be there, and the look along the link ended the run in
// Node's words, "ENAMETOOLONG: name too long, stat '...'".
test("a link that leads to a name its disk does not take is told as one to a folder that is not there, on the way to the folder given and through another link, and as a link where it is the folder given, and so is one in CHROME_PATH; a folder given past such a name and back is the one it leads to", { skip: posixOnly }, () => {
  const name = "\u65e5".repeat(99);
  const dir = folder();
  fs.symlinkSync(name, path.join(dir, "link"));
  fs.symlinkSync("link", path.join(dir, "further"));
  const lost = (at, to) => `${at} is a link to ${to}, which is not there. Pick a folder with --out.`;
  const linked = (out) => `Cannot write to ${cut(out)}: it is a link, and easybrandkit writes to no folder that is one: give the folder it leads to as --out.`;
  takenThen({ url: URL_GIVEN, out: "link" }, linked("link"), { cwd: dir });
  takenThen({ url: URL_GIVEN, out: path.join(dir, "link") }, linked(path.join(dir, "link")));
  for (const out of ["link/kit", "link/new/kit"]) {
    takenThen({ url: URL_GIVEN, out }, lost("link", name), { cwd: dir });
    takenThen({ url: URL_GIVEN, out: path.join(dir, out) }, lost(path.join(dir, "link"), name));
  }
  takenThen({ url: URL_GIVEN, out: "further/kit" }, lost("further", "link"), { cwd: dir });
  const chrome = path.join(dir, "link");
  takenThen({ url: URL_GIVEN, out: path.join(dir, "kit") }, `link did not start: CHROME_PATH is ${chrome}, a link to ${path.join(fs.realpathSync(dir), name)}, which is not there. Point CHROME_PATH at the program of a Chrome, Chromium, Edge or Brave that runs, or unset it.`, { env: { CHROME_PATH: chrome } });
  const past = `${"\u65e5".repeat(86)}/../kit`;
  takenThen({ url: URL_GIVEN, out: past }, none, { cwd: dir });
  put(path.join(dir, "kit"), { "notes.txt": "mine" });
  takenThen({ url: URL_GIVEN, out: past }, `${past} is not empty and holds no earlier brand kit. Pick another folder with --out.`, { cwd: dir });
  assert.deepEqual(fs.readdirSync(dir).sort(), ["further", "kit", "link"]);
});

// Windows answers a look at anything on a share it does not reach with an error
// that has no name, where it says of a drive it has not that nothing is there.
test("a folder on a share or a drive the system does not reach is told as that, before the browser is looked for, where the run ended in Node's own words, UNKNOWN: unknown error, lstat '...'", async (t) => {
  const share = `${path.sep}${path.sep}no-such-host${path.sep}work${path.sep}acme`;
  for (const [holder, look] of [[fs, "lstatSync"], [fs, "statSync"], [fs.realpathSync, "native"]]) {
    const real = holder[look];
    t.mock.method(holder, look, (at, ...rest) => {
      if (!/^[/\\]+no-such-host/.test(at)) return real.call(holder, at, ...rest);
      throw Object.assign(new Error(`UNKNOWN: unknown error, ${look.replace("Sync", "")} '${at}'`), { errno: -4094, code: "UNKNOWN", syscall: look.replace("Sync", ""), path: at });
    });
  }
  const told = { message: `Cannot write to ${share}: the drive or share is not there. Pick another folder with --out.` };
  assert.throws(() => checkDir(share), told);
  await assert.rejects(makeKit(URL_GIVEN, { dir: share }), told);
});

test("makeKit() refuses a folder by its path's form in the same words, for code that calls it, before it opens anything", { skip: posixOnly }, async () => {
  const dir = folder();
  const over = exact(dir, OUT_MOST + 1);
  await assert.rejects(makeKit(URL_GIVEN, { dir: over }), (err) => err.message === `--out ${cut(over)} is ${OUT_MOST + 1} bytes as a whole path, and ${roomWords}.`);
  await assert.rejects(makeKit(`http://${"h".repeat(243)}.localhost:9/`), (err) => /^The folder by default, easybrandkit-h+\.\.\., would have a name of 266 characters, /.test(err.message));
  assert.deepEqual(fs.readdirSync(dir), []);
});

// The files of a kit, those of an earlier one among them, and one of the
// user's own whose name of 255 bytes its brand.json lists as a logo.
const LONG = `${"n".repeat(251)}.png`;
const EARLIER = { "brand.json": JSON.stringify({ version: 1, logos: [{ file: LONG }], card: { file: "card.png" }, stores: [{ assets: [{ file: "googleplay-shot-01.webp" }] }] }), "BRAND.md": "old", "card.png": "old", "googleplay-shot-01.webp": "old", [LONG]: "mine", "pages/integrations.md": "old", "notes.txt": "mine" };
const FRESH = { "brand.json": JSON.stringify({ version: 1, logos: [{ file: "logo-01.png" }] }), "BRAND.md": "new", "logo-01.png": "new", "googleplay-shot-01.webp": "new", "pages/integrations.md": "new" };
const put = (dir, files) => {
  for (const [name, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), body);
  }
};

test("a kit goes whole into a folder of OUT_MOST bytes over an earlier kit, nothing left beside it and the user's files as they were, one of a name of 255 bytes that its brand.json lists among them, and the longest path the run makes there is within the room it needs", { skip: linuxOnly }, async (t) => {
  const above = folder();
  const at = exact(above, OUT_MOST);
  // The part folder's name with a process's id of the most digits, as one
  // of fewer leaves room to spare.
  const pid = process.pid;
  put(at, EARLIER);
  // Its longest path as the run removes it, once the files of the earlier kit
  // are in .replaced. By the path and not by what a longer one would leave
  // behind: Node 22 cannot remove a file whose path is longer than the
  // system takes, and Node 24 can.
  let longest = 0;
  const { rmSync } = fs;
  t.mock.method(fs, "rmSync", (gone, options) => {
    if (path.basename(gone).startsWith(".work-")) for (const name of fs.readdirSync(gone, { recursive: true })) longest = Math.max(longest, bytes(path.join(gone, name)));
    return rmSync(gone, options);
  });
  Object.defineProperty(process, "pid", { value: 4294967295, configurable: true });
  try {
    const run = startRun(at, checkDir(at));
    put(run.work, FRESH);
    await saveRun(run, () => checkDir(at, { saving: true }) || []);
  } finally {
    Object.defineProperty(process, "pid", { value: pid, configurable: true });
  }
  assert.equal(longest, OUT_MOST + OWN_ROOM);
  assert.ok(longest <= PATH_MOST);
  assert.deepEqual(fs.readdirSync(at).sort(), [...Object.keys(FRESH).filter((name) => !name.includes("/")), LONG, "notes.txt", "pages"].sort());
  assert.equal(fs.readFileSync(path.join(at, LONG), "utf8"), "mine");
  assert.equal(fs.readFileSync(path.join(at, "notes.txt"), "utf8"), "mine");
  assert.equal(fs.readFileSync(path.join(at, "pages", "integrations.md"), "utf8"), "new");
});

test("a temp folder past TEMP_MOST bytes, or with a name of more than 255 characters, is refused as the run takes its parameters, one given from the folder the run starts in by its whole path, and one at the bound goes on; --help is given whatever it is", { skip: linuxOnly, timeout: 600_000 }, () => {
  const tempWords = (temp, n) => `The temp folder, ${cut(temp)}, is ${n} bytes as a whole path, and easybrandkit takes one of at most ${TEMP_MOST}, as the browser's profile it makes there takes paths up to ${TEMP_ROOM} bytes longer and Linux takes none past ${PATH_MOST}. Set TMPDIR to a folder with a shorter path.`;
  for (const fill of FILLS) {
    const dir = folder();
    const object = { url: URL_GIVEN, out: path.join(dir, "kit") };
    const over = exact(dir, TEMP_MOST + 1, fill);
    refusedAsTaken(object, tempWords(over, TEMP_MOST + 1), 1, { env: { TMPDIR: over } });
    takenThen(object, none, { env: { TMPDIR: exact(dir, TEMP_MOST, fill) } });
    const start = exact(dir, TEMP_MOST - 50, fill);
    fs.mkdirSync(start, { recursive: true });
    refusedAsTaken(object, tempWords(`./${word(50, fill)}`, TEMP_MOST + 1), 1, { cwd: start, env: { TMPDIR: `./${word(50, fill)}` } });
    takenThen(object, none, { cwd: start, env: { TMPDIR: `./${word(49, fill)}` } });
  }
  // One where others may change names: the browser's profile is a folder in
  // the run's own there, 17 bytes further down.
  const [over, at] = [TEMP_MOST - 16, TEMP_MOST - 17].map((n) => {
    const temp = exact(folder(), n);
    fs.mkdirSync(temp, { recursive: true });
    fs.chmodSync(temp, 0o777);
    return temp;
  });
  const object = { url: URL_GIVEN, out: path.join(root, "kit") };
  refusedAsTaken(object, `The temp folder, ${cut(over)}, is ${TEMP_MOST - 16} bytes as a whole path, and easybrandkit takes one of at most ${TEMP_MOST - 17}, as the browser's profile it makes there takes paths up to ${TEMP_ROOM + 17} bytes longer and Linux takes none past ${PATH_MOST}. Set TMPDIR to a folder with a shorter path.`, 1, { env: { TMPDIR: over } });
  takenThen(object, none, { env: { TMPDIR: at } });
  const long = path.join(root, "a".repeat(256));
  refusedAsTaken({ url: URL_GIVEN, out: path.join(root, "kit") }, `The temp folder's path holds a name of 256 characters, ${"a".repeat(100)}..., longer than the 255 a disk takes in one name. Set TMPDIR to another folder.`, 1, { env: { TMPDIR: long } });
  assert.equal(kit(["--help"], { env: { TMPDIR: long } }).status, 0);
  assert.ok(!fs.existsSync(path.join(root, "kit")));
});

// The browser starts in its profile, so what it reads its temp folder as
// there is what counts, not the folder the run was started in.
test("the browser is given its profile as its temp folder on Linux, never the run's, by its whole path where that leaves its socket the 107 bytes a socket's path has there and else as the folder it starts in, however long the run's is, as the README says, and each setting that names one from the folder the run starts in as a whole path", { skip: process.platform !== "linux" && "a socket's path and the browser's TMPDIR are Linux's here" }, (t) => {
  const saved = ["TMPDIR", "TMP", "TEMP"].map((name) => [name, process.env[name]]);
  t.after(() => saved.forEach(([name, value]) => (value === undefined ? delete process.env[name] : (process.env[name] = value))));
  for (const [name] of saved) delete process.env[name];
  // The longest names a browser of the four, and an older one, gives the
  // folder its socket is in.
  const socket = (folder) => bytes(`${folder}/.org.chromium.Chromium.XXXXXX/SingletonSocket`);
  for (const [n, gives] of [[4, "profile"], [31, "profile"], [32, "."], [58, "."], [59, "."], [200, "."], [3000, "."], [TEMP_MOST, "."]]) {
    const temp = n < 10 ? "/tmp" : exact("/a", n);
    const profile = `${temp}/easybrandkit-chrome-XXXXXX`;
    const given = tempOf(profile, temp);
    assert.deepEqual(given, { TMPDIR: gives === "profile" ? profile : "." }, `${n} bytes`);
    assert.ok(socket(given.TMPDIR) <= 107, `${n} bytes`);
  }
  assert.match(fs.readFileSync(path.join(__dirname, "..", "README.md"), "utf8"), /whose path may have 107 bytes at most, is made in that profile, by its whole path or, where that is too long, by a path from the profile the browser starts in,/);
  Object.assign(process.env, { TMPDIR: "./t", TMP: "../tmp", TEMP: "/tmp" });
  assert.deepEqual(tempOf("/tmp/easybrandkit-chrome-XXXXXX", "/tmp"), { TMPDIR: "/tmp/easybrandkit-chrome-XXXXXX", TMP: path.resolve("../tmp") });
});

// Whatever its paths: a thread, which the kit reads a site's logos on, does
// not start there, so the site was opened for nothing.
test("a run started in a folder the system does not name says why as it takes its parameters, whole paths or not, and leaves a --params-once file as it was: one that is not there any more, as another shell removed it, one whose path is longer than the system takes and one the system does not give; --help is given there", { skip: posixOnly }, () => {
  const dir = folder();
  const out = path.join(dir, "kit");
  // As macOS answers in a folder the terminal has no permission for.
  const kept = path.join(root, "kept.js");
  fs.writeFileSync(kept, 'process.cwd = () => { throw Object.assign(new Error("EPERM: operation not permitted, uv_cwd"), { code: "EPERM" }); };\n');
  const starts = [
    [{ from: fromGone }, "The folder easybrandkit was started in is not there any more: run it from one that is there"],
    [{ preload: [kept] }, "The system does not give the path of the folder easybrandkit was started in (EPERM): run it from another folder"],
  ];
  if (process.platform === "linux") starts.push([{ from: fromDeep }, "The folder easybrandkit was started in has a path longer than the system takes: run it from a folder nearer the root"]);
  for (const [start, said] of starts) {
    for (const [object, env] of [[{ url: URL_GIVEN, out }, {}], [{ url: URL_GIVEN, out: "kit" }, {}], [{ url: URL_GIVEN, out: "../kit" }, {}], [{ url: URL_GIVEN }, {}], [{ url: URL_GIVEN, out }, { TMPDIR: "tmp" }]]) {
      refusedAsTaken(object, said, 1, { ...start, env });
    }
    assert.equal(kit(["--help"], start).status, 0);
  }
  assert.deepEqual(fs.readdirSync(dir), []);
});

test("a temp folder the browser's profile cannot be made in stops the run before the browser starts, in the kit's words with what the system said and what to set, where it ended in Node's own", { skip: posixOnly || (process.getuid && process.getuid() === 0 && "root may write anywhere") }, () => {
  const dir = folder();
  const chrome = path.join(dir, "chrome");
  const ran = path.join(dir, "ran");
  fs.writeFileSync(chrome, `#!/bin/sh\ntouch '${ran}'\nexit 3\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(dir, "afile"), "mine");
  fs.mkdirSync(path.join(dir, "shut"), { mode: 0o555 });
  // A link that leads to a name its disk does not take, where nothing can be.
  fs.symlinkSync("\u65e5".repeat(99), path.join(dir, "link"));
  const cases = [["nothing", "no such file or directory (ENOENT)"], ["afile", "not a directory (ENOTDIR)"], ["shut", "permission denied (EACCES)"]];
  if (countsBytes) cases.push(["link", "name too long (ENAMETOOLONG)"]);
  const words = (temp, said) => `chrome was not started: easybrandkit could not make the browser's profile in the temp folder, ${cut(temp)}: ${said}. Set TMPDIR to a folder this user may write in.`;
  const run = (name, said, options = {}) => {
    for (const [TMPDIR, cwd] of [[path.join(dir, name), root], [`./${name}`, dir]]) takenThen({ url: URL_GIVEN, out: path.join(dir, "kit") }, said, { ...options, cwd, env: { CHROME_PATH: chrome, TMPDIR } });
  };
  for (const [name, said] of cases) run(name, words(path.join(dir, name), said));
  // One with a name longer than its disk takes, its last or one on the way,
  // and one longer than the system takes with the profile in it, as on
  // macOS: told as what it is.
  const over = "\u00e9".repeat(128);
  if (countsBytes) for (const name of [over, `${over}/tmp`, `new/${over}`]) run(name, `chrome was not started: the temp folder, ${cut(path.join(dir, name))}, holds a name of 256 bytes, ${cut(over)}, longer than its disk takes. Set TMPDIR to another folder.`);
  const most = 1023 - TEMP_ROOM;
  for (const size of [most + 1, 1023, 1024, 1500]) {
    const temp = exact(dir, size);
    if (size <= 1023) fs.mkdirSync(temp, { recursive: true, mode: 0o700 });
    run(path.relative(dir, temp), `chrome was not started: the temp folder, ${cut(temp)}, is ${size} bytes as a whole path, ${size + TEMP_ROOM} with the browser's profile in it, longer than the system takes. Set TMPDIR to a folder with a shorter path.`, { preload: [MAC] });
  }
  // Where others may change names there, with the 17 bytes more of the
  // folder in the run's own.
  const open = exact(dir, most - 16, "o");
  fs.mkdirSync(open, { recursive: true });
  fs.chmodSync(open, 0o777);
  run(path.relative(dir, open), `chrome was not started: the temp folder, ${cut(open)}, is ${most - 16} bytes as a whole path, 1024 with the browser's profile in it, longer than the system takes. Set TMPDIR to a folder with a shorter path.`, { preload: [MAC] });
  // At the bound it goes on, here to be told that it is not there.
  run(path.relative(dir, exact(dir, most, "b")), words(exact(dir, most, "b"), "no such file or directory (ENOENT)"), { preload: [MAC] });
  assert.ok(!fs.existsSync(ran) && !fs.existsSync(path.join(dir, "kit")));
});

test("a CHROME_PATH longer than Linux takes, or with a name in it of more than 255 characters, is refused as the run takes its parameters; one within them goes on to be looked at, and one whose name its disk does not take is told as that, as is one longer than the system takes, as on macOS", { skip: posixOnly, timeout: 600_000 }, () => {
  const dir = folder();
  const object = { url: URL_GIVEN, out: path.join(dir, "kit") };
  const set = "Point CHROME_PATH at the program of a Chrome, Chromium, Edge or Brave that runs, or unset it.";
  const lead = "No Chrome, Chromium, Edge or Brave found: CHROME_PATH is";
  for (const fill of FILLS) {
    const over = exact(dir, PATH_MOST + 1, fill);
    refusedAsTaken(object, `${lead} ${cut(over)}, a path of ${PATH_MOST + 1} bytes, longer than the ${PATH_MOST} Linux takes. ${set}`, 1, { env: { CHROME_PATH: over } });
    const fits = exact(dir, PATH_MOST, fill);
    if (!linuxOnly) takenThen(object, `${lead} ${fits}, and there is nothing there. ${set}`, { env: { CHROME_PATH: fits } });
  }
  const name = path.join(dir, "c".repeat(256));
  refusedAsTaken(object, `${lead} ${cut(name)}, a path that holds a name of 256 characters, longer than the 255 a disk takes in one name. ${set}`, 1, { env: { CHROME_PATH: name } });
  if (countsBytes) {
    const accented = path.join(dir, "\u00e9".repeat(128));
    takenThen(object, `${path.basename(accented)} did not start: CHROME_PATH is ${accented}, a path that holds a name longer than its disk takes. ${set}`, { env: { CHROME_PATH: accented } });
  }
  for (const [size, what] of [[1024, "a path of 1024 bytes, longer than the system takes"], [1023, "and there is nothing there"]]) {
    const chrome = exact(dir, size);
    const start = size === 1023 ? lead : `${path.basename(chrome)} did not start: CHROME_PATH is`;
    takenThen(object, `${start} ${chrome}, ${what}. ${set}`, { env: { CHROME_PATH: chrome }, preload: [MAC] });
  }
  assert.deepEqual(fs.readdirSync(dir), []);
});
