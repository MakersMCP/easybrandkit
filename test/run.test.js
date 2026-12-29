"use strict";

// Where a run makes its files and how they take the place of an earlier
// kit, with no browser: the part folder, the move into place, the lock two
// runs take turns with, what a run that does not end well leaves, the part
// folders of runs killed outright, and what the CLI says.

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const { once } = require("node:events");
const test = require("node:test");
const { startRun, discardRun, discardRuns, saveRun, toldPlainly, swapping, SaveError, STALE, LOCK, LOCK_STALE } = require("../skills/easybrandkit/scripts/lib/run");
const { checkDir } = require("../skills/easybrandkit/scripts/lib/folder");
const { cut } = require("../skills/easybrandkit/scripts/lib/params");
const { partedTemp } = require("./temp-skip");

const CLI = path.resolve(__dirname, "../skills/easybrandkit/scripts/easybrandkit.js");

const hash = (body) => crypto.createHash("sha1").update(body).digest("hex").slice(0, 8);

// A long path as a refusal names a link: its end, where the link's name is.
const end = (at) => (at.length > 100 ? `...${at.slice(-100)}` : at);

// What a folder that is a link itself is refused with.
const LINKED = "it is a link, and easybrandkit writes to no folder that is one: give the folder it leads to as --out";

// A part folder's name.
const PART_NAME = /^\.easybrandkit-part-\d+-[0-9a-f]{8}$/;
// The name of the one folder in it, which holds all a run makes (run.work),
// and one such name.
const WORK_NAME = /^\.work-[0-9a-f]{16}$/;
const WORK = ".work-0123456789abcdef";

// The tokens other runs write in their locks, eight hex digits as a run
// writes its own (run.js): a first run's, and that of a run that takes the
// lock after it.
const FIRST = "0a1b2c3d";
const SECOND = "c0ffee00";

// Every file, folder and link in dir, hidden ones too, each file with a hash.
function filesOf(dir) {
  const found = [];
  const walk = (at, rel) => {
    for (const entry of fs.readdirSync(at, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const name = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) {
        found.push(`${name} -> ${fs.readlinkSync(path.join(at, entry.name))}`);
      } else if (entry.isDirectory()) {
        found.push(`${name}/`);
        walk(path.join(at, entry.name), name);
      } else {
        found.push(`${name} ${hash(fs.readFileSync(path.join(at, entry.name)))}`);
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

// An earlier kit with facts, and two files of the user's own.
const EARLIER = {
  "brand.json": JSON.stringify({ version: 1, logos: [{ file: "logo-01.png", svg: "logo-01.svg" }, { file: "logo-02.png" }], card: { file: "card.png" } }),
  "BRAND.md": "old",
  "_brand.yml": "old",
  "logo-01.png": "old",
  "logo-01.svg": "old",
  "logo-02.png": "old",
  "card.png": "old",
  "FACTS.md": "old",
  "facts.json": "old",
  "pages/home.md": "old",
  "pages/mine.txt": "mine",
  "notes.txt": "mine",
};
const FRESH = { "brand.json": JSON.stringify({ version: 1, logos: [{ file: "logo-01.png" }] }), "BRAND.md": "new", "_brand.yml": "new", "logo-01.png": "new", "card.png": "new" };

// A kit whose every file says which run made it.
const kitOf = (tag, logos) => ({
  "brand.json": JSON.stringify({ version: 1, tag, logos: logos.map((file) => ({ file })), card: { file: "card.png" } }),
  "BRAND.md": tag,
  "_brand.yml": tag,
  "card.png": tag,
  ...Object.fromEntries(logos.map((file) => [file, tag])),
});

// By its real path, as macOS has its temp folder behind a link.
const tempParent = (t) => {
  const parent = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), "easybrandkit-run-"));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  return parent;
};

const earlierOf = (dir) => () => checkDir(dir, { saving: true }) || [];

// The pid of a process that has ended, and a process that runs until the
// test ends.
const endedPid = () => Number(spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" }).stdout);
function livePid(t) {
  const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "ignore" });
  t.after(() => child.kill("SIGKILL"));
  return child.pid;
}

const posixOnly = process.platform === "win32" && "POSIX modes and signals";

// A value written into a shell script as one word, whatever it holds, as a
// temp folder's path with a space, a quote or a $ in it: in single quotes,
// each quote in it closed, escaped and opened again.
const sh = (value) => `'${String(value).replace(/'/g, "'\\''")}'`;

test("a new folder: the part folder sits next to it and becomes it when the run ends well", async (t) => {
  const parent = tempParent(t);
  const dir = path.join(parent, "new", "acme");
  const run = startRun(dir, checkDir(dir));
  const part = path.dirname(run.work);
  assert.equal(path.dirname(part), path.join(parent, "new"));
  assert.match(path.basename(part), PART_NAME);
  assert.match(path.basename(run.work), WORK_NAME);
  assert.deepEqual(fs.readdirSync(part), [path.basename(run.work)], "all it makes is in one folder there");
  assert.equal(fs.existsSync(dir), false, "nothing at the kit's folder while the run works");
  writeFiles(run.work, FRESH);
  await saveRun(run, earlierOf(dir));
  discardRun(run);
  assert.deepEqual(fs.readdirSync(path.join(parent, "new")), ["acme"]);
  assert.deepEqual(filesOf(dir).map((line) => line.split(" ")[0]), ["BRAND.md", "_brand.yml", "brand.json", "card.png", "logo-01.png"]);
});

test("a part folder is open to the user who runs the kit alone, and the kit's folder it gives, its files and its pages have the mode, the group's bit and the default ACL any folder and file made there get", { skip: posixOnly }, async (t) => {
  const parent = tempParent(t);
  const umask = process.umask(0o002);
  t.after(() => process.umask(umask));
  // As getfacl tells them where it is there, which gives the mode too.
  const facl = spawnSync("getfacl", ["--version"], { encoding: "utf8" }).status === 0;
  const access = (at) => `${(fs.statSync(at).mode & 0o7777).toString(8)} ${facl ? spawnSync("getfacl", ["-cpn", at], { encoding: "utf8" }).stdout : ""}`;
  // A folder whose group each folder made in it takes, and one with a
  // default ACL that lets another user in, which a mode given to a folder
  // made there masks.
  const places = [["plain", () => {}], ["of a group", (at) => fs.chmodSync(at, 0o2775)]];
  const acl = (at) => spawnSync("setfacl", ["-d", "-m", "u:54321:rwx,g::r-x,m::rwx,o::---", at], { encoding: "utf8" });
  if (facl && acl(parent).status === 0) {
    spawnSync("setfacl", ["-k", parent]);
    places.push(["with a default ACL", acl]);
  } else t.diagnostic("no setfacl, or a disk that keeps no ACL: a default ACL is not tried");
  for (const [name, set] of places) {
    const at = path.join(parent, name);
    fs.mkdirSync(at);
    set(at);
    // What a folder and a file made there get, and what each gets in it.
    writeFiles(at, { "like/file": "x", "like/pages/file": "x" });
    const [folder, file, pages, page] = ["like", "like/file", "like/pages", "like/pages/file"].map((one) => access(path.join(at, one)));
    for (const there of [false, true]) {
      const dir = path.join(at, there ? "there" : "fresh");
      if (there) writeFiles(dir, kitOf("earlier", ["logo-01.png"]));
      const run = startRun(dir, checkDir(dir));
      for (const one of [path.dirname(run.work), run.work]) {
        assert.equal(fs.statSync(one).mode & 0o777, 0o700, `${name}: the part folder`);
        if (facl) assert.match(access(one), /\ngroup::r[w-]x.*\nmask::---|\ngroup::---/, `${name}: no one else is let in`);
      }
      // As kit.js and facts.js write them.
      fs.mkdirSync(path.join(run.work, "pages"));
      for (const [one, body] of Object.entries({ ...FRESH, "pages/home.md": "new" })) fs.writeFileSync(path.join(run.work, one), body, { flag: "wx" });
      await saveRun(run, earlierOf(dir));
      const got = ["", "logo-01.png", "brand.json", "pages", "pages/home.md"].map((one) => access(path.join(dir, one)));
      assert.deepEqual(got, [folder, file, file, pages, page], `${name}, ${there ? "over an earlier kit" : "a new folder"}`);
      assert.deepEqual(fs.readdirSync(dir).filter((one) => one.startsWith(".")), []);
    }
    assert.deepEqual(fs.readdirSync(at).sort(), ["fresh", "like", "there"], name);
  }
});

test("a folder or a link that comes in the place of the part folder just made is not written in, and nothing in it or behind it is removed", { skip: posixOnly }, async (t) => {
  const parent = tempParent(t);
  const dir = path.join(parent, "kit");
  writeFiles(dir, EARLIER);
  const mine = path.join(parent, "mine");
  writeFiles(mine, { "logo-01.png": "mine" });
  const before = filesOf(dir);
  const refused = `No folder could be made in ${dir} (something else took the place of the folder made there). Pick a folder you can write in with --out.`;
  const mkdir = fs.mkdirSync;
  // As another user who may write in the kit's folder could, right after the
  // part folder is made: a link to a folder of this user's.
  let work = "";
  t.mock.method(fs, "mkdirSync", function (at, options) {
    const made = mkdir.call(this, at, options);
    if (path.dirname(String(at)) !== dir) return made;
    work = at;
    fs.rmdirSync(at);
    fs.symlinkSync(mine, at);
    return made;
  });
  assert.throws(() => startRun(dir, checkDir(dir)), (err) => err.message === refused);
  assert.deepEqual(filesOf(mine), [`logo-01.png ${hash("mine")}`]);
  fs.unlinkSync(work);
  assert.deepEqual(filesOf(dir), before);
  t.mock.restoreAll();
  // A folder of that user's own, whose owner is another than that of a folder
  // made in it; this user cannot make one, so the look at it is played.
  const lstat = fs.lstatSync;
  let theirs = (at) => PART_NAME.test(path.basename(at));
  t.mock.method(fs, "lstatSync", (at, ...rest) => {
    const s = lstat(at, ...rest);
    return s && theirs(String(at)) ? Object.assign(s, { uid: 54321 }) : s;
  });
  assert.throws(() => startRun(dir, checkDir(dir)), (err) => err.message === refused);
  const left = fs.readdirSync(dir).filter((name) => PART_NAME.test(name));
  assert.equal(left.length, 1, "a folder that is not this user's is left as it is");
  assert.deepEqual(fs.readdirSync(path.join(dir, left[0])), []);
  fs.rmdirSync(path.join(dir, left[0]));
  assert.deepEqual(filesOf(dir), before);
  // A disk that gives every file one owner, another than this user, as one
  // mounted for another user: the run saves its kit there as before.
  theirs = (at) => at.startsWith(dir);
  const run = startRun(dir, checkDir(dir));
  writeFiles(run.work, FRESH);
  await saveRun(run, earlierOf(dir));
  assert.equal(fs.readFileSync(path.join(dir, "BRAND.md"), "utf8"), "new");
});

test("a removal that leaves its folder, as Node 24's does when another program clears it too, is tried again", (t) => {
  const parent = tempParent(t);
  const dir = path.join(parent, "kit");
  const run = startRun(dir, checkDir(dir));
  writeFiles(run.work, FRESH);
  const rm = fs.rmSync;
  let left = 2;
  t.mock.method(fs, "rmSync", function (at, ...rest) {
    if (at === run.work && left-- > 0) return undefined;
    return rm.call(this, at, ...rest);
  });
  discardRun(run);
  assert.deepEqual(fs.readdirSync(parent), []);
  // One that never goes ends all the same.
  t.mock.restoreAll();
  const stuck = startRun(dir, checkDir(dir));
  t.mock.method(fs, "rmSync", () => {});
  discardRun(stuck);
  assert.deepEqual(fs.readdirSync(parent), [path.basename(path.dirname(stuck.work))]);
  t.mock.restoreAll();
});

// Discards a run in parent whose files cannot be removed the first times:
// rmSync ends with the code said, "" as Node 24's does for a folder in use,
// and rmdirSync with code. Gives how many times rmSync was tried.
function discardedLate(t, parent, { said, code, times }) {
  const dir = path.join(parent, "kit");
  const run = startRun(dir, checkDir(dir));
  writeFiles(run.work, FRESH);
  const { rmSync, rmdirSync } = fs;
  let tried = 0;
  t.mock.method(fs, "rmSync", function (at, ...rest) {
    if (at === run.work && ++tried <= times) throw Object.assign(new Error("not removed"), { code: said });
    return rmSync.call(this, at, ...rest);
  });
  t.mock.method(fs, "rmdirSync", function (at, ...rest) {
    if (at === run.work && tried <= times) throw Object.assign(new Error("not removed"), { code });
    return rmdirSync.call(this, at, ...rest);
  });
  discardRun(run);
  t.mock.restoreAll();
  return tried;
}

test("a part folder in use is removed once it is let go of, also where Node 24 gives an error with no code", (t) => {
  const parent = tempParent(t);
  for (const said of ["", "EBUSY"]) {
    assert.equal(discardedLate(t, parent, { said, code: "EBUSY", times: 2 }), 3, said);
    assert.deepEqual(fs.readdirSync(parent), [], said);
  }
});

test("a part folder this user may not remove is tried once, and again only on Windows, which says so of a file a virus scanner reads", (t) => {
  const on = Object.getOwnPropertyDescriptor(process, "platform");
  t.after(() => Object.defineProperty(process, "platform", on));
  for (const [platform, tries] of [["linux", 1], ["darwin", 1], ["win32", 3]]) {
    Object.defineProperty(process, "platform", { ...on, value: platform });
    for (const said of ["", "EACCES", "EPERM"]) {
      const parent = tempParent(t);
      assert.equal(discardedLate(t, parent, { said, code: said || "EACCES", times: 2 }), tries, `${platform} ${said}`);
      assert.equal(fs.readdirSync(parent).length, tries === 1 ? 1 : 0, `${platform} ${said}`);
    }
  }
});

test("a kit that goes in whole where no folder is: a run killed at any of its moves leaves no part of a kit at that name, and files that cannot come back from a failed move save nothing", async (t) => {
  const parent = tempParent(t);
  const names = Object.keys(FRESH).length;
  for (let count = 1; count <= names + 1; count++) {
    const out = path.join(parent, `killed-${count}`);
    fs.mkdirSync(out);
    const dir = path.join(out, "kit");
    killedRun(parent, dir, FRESH, { stage: "whole", count });
    if (count <= names) assert.equal(fs.existsSync(dir), false, `killed at move ${count}`);
    else assert.deepEqual(filesOf(dir).map((line) => line.split(" ")[0]), Object.keys(FRESH).sort((a, b) => (a < b ? -1 : 1)), "killed right after the last");
    // The next run is not held up by what that one left.
    assert.ok(count <= names ? checkDir(dir) === null : checkDir(dir).includes("logo-01.png"));
    const next = startRun(dir, checkDir(dir));
    writeFiles(next.work, FRESH);
    await saveRun(next, earlierOf(dir));
    assert.ok(fs.existsSync(path.join(dir, "brand.json")));
  }
  const dir = path.join(parent, "late");
  const run = startRun(dir, checkDir(dir));
  writeFiles(run.work, FRESH);
  const rename = fs.renameSync;
  const broken = (from, to) => Object.assign(new Error(`EIO: i/o error, rename '${from}' -> '${to}'`), { code: "EIO", syscall: "rename" });
  t.mock.method(fs, "renameSync", function (from, to) {
    // Another run's kit comes there as this one's goes in, and one of the
    // files cannot be moved back.
    if (to === dir) {
      writeFiles(dir, kitOf("theirs", ["logo-01.png"]));
      throw broken(from, to);
    }
    if (path.basename(path.dirname(String(from))) === ".new" && path.basename(String(from)) === "logo-01.png") throw broken(from, to);
    return rename.call(this, from, to);
  });
  await assert.rejects(saveRun(run, earlierOf(dir)), (err) => err instanceof SaveError && err.message === `The new kit could not be put in ${dir}: its folder could not be moved (EIO). Nothing there was changed.`);
  discardRun(run);
  t.mock.restoreAll();
  assert.equal(fs.readFileSync(path.join(dir, "BRAND.md"), "utf8"), "theirs");
  assert.ok(fs.existsSync(path.join(dir, "logo-01.png")));
});

// What the system says of the owner of the paths `whose` names, as of files
// another user put in a folder they may write in too, which this user cannot
// make.
const ANOTHER = 54321;
function ownedBy(t, whose) {
  for (const name of ["lstatSync", "statSync"]) {
    const real = fs[name];
    t.mock.method(fs, name, (at, ...rest) => {
      const s = real(at, ...rest);
      const uid = s && whose(path.resolve(String(at)));
      return uid === undefined || !s ? s : Object.assign(s, { uid: typeof s.uid === "bigint" ? BigInt(uid) : uid });
    });
  }
}

test("a link never leads a run's files, or its removal of the earlier kit's, elsewhere: an --out that is a link is refused before any work wherever it leads, and so is one below a link in the folder the run was started in that leads out of it; a link that stays in that folder, and one of the user's on the way to it, are gone through", { skip: posixOnly }, async (t) => {
  const parent = tempParent(t);
  const project = path.join(parent, "project");
  const elsewhere = path.join(parent, "elsewhere");
  writeFiles(path.join(elsewhere, "kit"), EARLIER);
  fs.mkdirSync(path.join(project, "real"), { recursive: true });
  const before = filesOf(elsewhere);
  fs.symlinkSync(path.join(elsewhere, "kit"), path.join(project, "kit"));
  fs.symlinkSync("../elsewhere", path.join(project, "out"));
  fs.symlinkSync("real", path.join(project, "inside"));
  fs.symlinkSync("project", path.join(parent, "alias"));
  fs.symlinkSync("project/out", path.join(parent, "users"));
  const noChrome = path.join(parent, "no-chrome");
  const from = (cwd, out) => spawnSync(process.execPath, [CLI, "http://127.0.0.1:9/", ...(out ? ["--out", out] : [])], { cwd, encoding: "utf8", env: { ...process.env, CHROME_PATH: noChrome } });
  const leads = "a link that leads out of the folder easybrandkit runs in: give the folder by its real path as --out";
  // One of the user's own that leads there through the project's.
  const users = path.join("..", "users");
  // One a long way down, of which the refusal still says which it is.
  const deep = path.join("n".repeat(60), "m".repeat(60));
  fs.mkdirSync(path.join(project, deep), { recursive: true });
  fs.symlinkSync(elsewhere, path.join(project, deep, "far"));
  for (const [cwd, out, why] of [
    [project, "kit", LINKED],
    [project, "kit/", LINKED],
    [parent, path.join(project, "kit"), LINKED],
    [project, "inside", LINKED],
    [project, "out/kit", `out, on its way, is ${leads}`],
    [project, "out/new/kit", `out, on its way, is ${leads}`],
    [project, path.join(project, "out", "kit"), `${end(path.join(project, "out"))}, on its way, is ${leads}`],
    [project, path.join(parent, "alias", "out", "kit"), `${end(path.join(parent, "alias", "out"))}, on its way, is ${leads}`],
    [project, path.join(deep, "far", "kit"), `...${"n".repeat(35)}/${"m".repeat(60)}/far, on its way, is ${leads}`],
    [project, path.join(users, "kit"), `${users}, on its way, leads through ${leads}`],
  ]) {
    const run = from(cwd, out);
    assert.equal(run.status, 1, `${out}: ${run.stderr}`);
    assert.equal(run.stderr, `easybrandkit: Cannot write to ${cut(out)}: ${why}.\n`);
    assert.deepEqual(filesOf(elsewhere), before, out);
  }
  // The folder by default is held to it too.
  fs.symlinkSync("../elsewhere/kit", path.join(project, "easybrandkit-127.0.0.1"));
  assert.equal(from(project).stderr, `easybrandkit: Cannot write to easybrandkit-127.0.0.1: ${LINKED}.\n`);
  assert.deepEqual(filesOf(elsewhere), before);
  for (const [cwd, out, made] of [
    [project, "inside/kit", path.join(project, "real", "kit")],
    [path.join(parent, "alias"), "own", path.join(project, "own")],
    [elsewhere, path.join(parent, "alias", "third"), path.join(project, "third")],
  ]) {
    assert.match(from(cwd, out).stderr, /^easybrandkit: No Chrome, /, out);
    const back = process.cwd();
    process.chdir(cwd);
    try {
      const run = startRun(out, checkDir(out));
      writeFiles(run.work, FRESH);
      await saveRun(run, earlierOf(out));
    } finally {
      process.chdir(back);
    }
    assert.ok(fs.existsSync(path.join(made, "brand.json")), out);
  }
});

test("a link another user put on the way to the kit's folder is not gone through where the folder it is in is not theirs; one of the system's, or of the user the folder belongs to, is", { skip: posixOnly }, (t) => {
  const parent = tempParent(t);
  const shared = path.join(parent, "shared");
  const link = path.join(shared, "way");
  fs.mkdirSync(shared);
  fs.mkdirSync(path.join(parent, "real"));
  fs.symlinkSync(path.join(parent, "real"), link);
  const out = path.join(link, "kit");
  let owners = [ANOTHER, undefined];
  ownedBy(t, (at) => (at === link ? owners[0] : at === shared ? owners[1] : undefined));
  assert.throws(() => checkDir(out), (err) => err.message === `Cannot write to ${cut(out)}: ${end(link)}, on its way, is a link another user made: give the folder by its real path as --out.`);
  for (owners of [[0, undefined], [ANOTHER, ANOTHER], [undefined, undefined]]) assert.equal(checkDir(out), null);
});

test("a link that comes at the kit's folder while the site is read is not gone through as the files go in, where a folder was and where none was", { skip: posixOnly }, async (t) => {
  const parent = tempParent(t);
  const elsewhere = path.join(parent, "elsewhere");
  writeFiles(elsewhere, EARLIER);
  const before = filesOf(elsewhere);
  const dir = path.join(parent, "kit");
  for (const there of [false, true]) {
    if (there) writeFiles(dir, EARLIER);
    const run = startRun(dir, checkDir(dir));
    writeFiles(run.work, FRESH);
    if (there) fs.renameSync(dir, path.join(parent, "moved"));
    fs.symlinkSync(elsewhere, dir);
    await assert.rejects(saveRun(run, earlierOf(dir)), (err) => err instanceof SaveError && err.message === `The new kit was not put in ${dir}: ${LINKED}. Nothing there was changed.`);
    discardRun(run);
    assert.deepEqual(filesOf(elsewhere), before);
    fs.unlinkSync(dir);
  }
});

// Every name a kit lists in its brand.json, as each release since 0.1.0 has
// given them: six logos at most, one first screen, the card, and of each
// source the kit reads an icon, five screenshots or a profile picture.
const SOURCES = { appstore: true, googleplay: true, x: false, youtube: false, linkedin: false, threads: false, pinterest: false };
const TWO = (n) => String(n).padStart(2, "0");
const GIVEN = [
  ...[1, 2, 3, 4, 5, 6].flatMap((n) => [`logo-${TWO(n)}.png`, `logo-${TWO(n)}.svg`]),
  "screen-01.png",
  "card.png",
  ...Object.entries(SOURCES).flatMap(([type, store]) => (store ? ["icon", ...[1, 2, 3, 4, 5].map((n) => `shot-${TWO(n)}`)] : ["profile"]).flatMap((kind) => ["png", "jpg", "webp"].map((ext) => `${type}-${kind}.${ext}`))),
];

test("a new kit takes the place of an earlier one's files of every name a release has given, and of no other its brand.json lists: that one is the user's and stays", async (t) => {
  const parent = tempParent(t);
  const dir = path.join(parent, "kit");
  // What a brand.json someone else wrote, or one edited by hand, could list.
  const theirs = ["README.md", "photo.raw", "logo.png", "logo-1.png", "logo-01.png.bak", "logo-01.jpg", "my-card.png", "screen-01.webp", "appstore-shot.png", "x-profile.gif", "n".repeat(255), "facebook-icon.png"];
  const brand = {
    version: 1,
    logos: [...GIVEN.filter((name) => name.endsWith(".png") && name.startsWith("logo-")).map((file) => ({ file, svg: file.replace(".png", ".svg") })), ...theirs.slice(0, 6).map((file) => ({ file, svg: `../${file}` }))],
    screenshots: [{ file: "screen-01.png" }, ...theirs.slice(6).map((file) => ({ file }))],
    card: { file: "card.png" },
    stores: Object.keys(SOURCES).map((type) => ({ type, assets: GIVEN.filter((name) => name.startsWith(`${type}-`)).map((file) => ({ file })) })),
  };
  const pages = ["home", "given", "pricing", "customers", "security", "integrations", "about"].map((role) => `pages/${role}.md`);
  const kit = Object.fromEntries([...GIVEN, "BRAND.md", "_brand.yml", "FACTS.md", "facts.json", ...pages].map((name) => [name, "old"]));
  writeFiles(dir, { ...kit, "brand.json": JSON.stringify(brand), ...Object.fromEntries(theirs.map((name) => [name, "mine"])) });
  const run = startRun(dir, checkDir(dir));
  writeFiles(run.work, FRESH);
  await saveRun(run, earlierOf(dir));
  assert.deepEqual(filesOf(dir), filesOf(dir).filter((line) => !line.endsWith(hash("old"))), "the earlier kit is gone whole");
  assert.deepEqual(fs.readdirSync(dir).sort(), [...Object.keys(FRESH), ...theirs].sort());
  for (const name of theirs) assert.equal(fs.readFileSync(path.join(dir, name), "utf8"), "mine", name);
});

test("a named pipe, a link or a file past 16 MiB under the name of brand.json, of the lock or of the list a killed run leaves is not read: the run is not held, and it counts as no kit and no text", { skip: posixOnly }, (t) => {
  const parent = tempParent(t);
  // In a process of its own, as a read of such a pipe holds the one that
  // reads for good.
  const look = (dir) => {
    const r = spawnSync(process.execPath, ["-e", 'const { checkDir } = require(process.argv[1]); try { console.log(JSON.stringify(checkDir(process.argv[2]))); } catch (err) { console.log(err.message); }', require.resolve("../skills/easybrandkit/scripts/lib/folder"), dir], { encoding: "utf8", timeout: 20_000, killSignal: "SIGKILL" });
    assert.equal(r.signal, null, `${dir}: held`);
    return r.stdout.trim();
  };
  const pipe = (at) => assert.equal(spawnSync("mkfifo", [at]).status, 0);
  const brand = kitOf("earlier", ["logo-01.png"])["brand.json"];
  const real = path.join(parent, "real.json");
  fs.writeFileSync(real, brand);
  for (const [name, put] of [["pipe", pipe], ["link", (at) => fs.symlinkSync(real, at)], ["large", (at) => fs.writeFileSync(at, brand + " ".repeat(16 << 20))]]) {
    const dir = path.join(parent, name);
    fs.mkdirSync(dir);
    put(path.join(dir, "brand.json"));
    assert.equal(look(dir), `${dir} is not empty and holds no earlier brand kit. Pick another folder with --out.`);
  }
  // The largest that is read.
  const most = path.join(parent, "most");
  writeFiles(most, { "brand.json": brand + " ".repeat((16 << 20) - brand.length) });
  assert.ok(look(most).includes("logo-01.png"));
  // The lock, told by its age then, and the list.
  const locked = path.join(parent, "locked");
  writeFiles(locked, { [`.easybrandkit-part-${endedPid()}-0a1b2c3d/.earlier/brand.json`]: brand });
  pipe(path.join(locked, LOCK));
  assert.ok(look(locked).startsWith("["), "made a moment ago, it counts as a run's at work");
  const old = new Date(Date.now() - 60_000);
  fs.utimesSync(path.join(locked, LOCK), old, old);
  assert.match(look(locked), /^.* holds no brand\.json: a run that did not finish/);
  const [part] = fs.readdirSync(locked).filter((name) => PART_NAME.test(name));
  pipe(path.join(locked, part, ".coming"));
  assert.match(look(locked), /^.* holds no brand\.json: a run that did not finish/);
});

test("a disk that fills up while a run makes the folders above its kit leaves none of them", (t) => {
  const parent = tempParent(t);
  const out = path.join(parent, "a", "b", "c", "kit");
  const mkdir = fs.mkdirSync;
  let theirs = false;
  const failing = t.mock.method(fs, "mkdirSync", function (at, options) {
    if (!options || !options.recursive || at !== path.dirname(out)) return mkdir.call(this, at, options);
    // Made one level at a time, the kernel refuses the last one.
    mkdir(path.join(parent, "a", "b"), { recursive: true });
    if (theirs) fs.writeFileSync(path.join(parent, "a", "b", "theirs.txt"), "theirs");
    throw Object.assign(new Error(`ENOSPC: no space left on device, mkdir '${at}'`), { code: "ENOSPC", syscall: "mkdir", path: at });
  });
  const said = `The disk that holds ${cut(parent)} is full (ENOSPC), so ${cut(out)} cannot be made there. Pick a folder you can write in with --out.`;
  assert.throws(() => startRun(out, checkDir(out)), (err) => err.message === said);
  assert.deepEqual(fs.readdirSync(parent), []);
  // A folder that something else has put a file in stays.
  theirs = true;
  assert.throws(() => startRun(out, checkDir(out)));
  failing.mock.restore();
  assert.deepEqual(filesOf(parent), ["a/", "a/b/", `a/b/theirs.txt ${hash("theirs")}`]);
});

// Node.js's mkdirSync with recursive goes on without end there, which held the
// run for good, so the run is a process of its own with a time limit. The
// program CHROME_PATH names is one that can be started, as the browser is
// looked for before the folder is made, and it is never started.
test("a folder two levels or more below one that takes none, as /proc, is refused at once in the kit's words, and prepareDir ends there too", { skip: process.platform !== "linux" && "only Linux has such a /proc" }, (t) => {
  const parent = tempParent(t);
  const ended = (args) => {
    const r = spawnSync(process.execPath, args, { cwd: parent, encoding: "utf8", timeout: 20_000, killSignal: "SIGKILL", env: { ...process.env, CHROME_PATH: process.execPath } });
    assert.equal(r.signal, null, `${args.at(-1)}: held`);
    return r;
  };
  // The last one, of 1,607 bytes, is told by its first hundred characters.
  const long = `/proc/${"a".repeat(200)}${`/${"b".repeat(199)}`.repeat(7)}/c`;
  for (const out of ["/proc/kits", "/proc/kits/a", "/proc/kits/a/b/c", long]) {
    const r = ended([CLI, "http://127.0.0.1:9/", "--out", out]);
    assert.deepEqual([r.status, r.stderr], [1, `easybrandkit: No folder could be made in /proc (ENOENT), so ${cut(out)} cannot be made there. Pick a folder you can write in with --out.\n`]);
  }
  const kit = require.resolve("../skills/easybrandkit/scripts/lib/kit");
  assert.equal(ended(["-e", "try { require(process.argv[1]).prepareDir(process.argv[2]); } catch (err) { console.log(err.code); }", kit, "/proc/kits/a"]).stdout, "ENOENT\n");
});

test("a folder three levels deep in an empty one is made, the first of them by another run meanwhile or not, and what the run made is removed again when it fails, and nothing else", async (t) => {
  const parent = tempParent(t);
  const dir = path.join(parent, "a", "b", "kit");
  const run = startRun(dir, checkDir(dir));
  assert.equal(path.dirname(path.dirname(run.work)), path.join(parent, "a", "b"));
  discardRun(run);
  assert.deepEqual(fs.readdirSync(parent), []);
  const saved = startRun(dir, checkDir(dir));
  writeFiles(saved.work, FRESH);
  await saveRun(saved, earlierOf(dir));
  assert.ok(fs.existsSync(path.join(dir, "brand.json")));
  const [mkdir, lstat] = [fs.mkdirSync, fs.lstatSync];
  const other = path.join(parent, "other");
  let looks = 0;
  t.mock.method(fs, "mkdirSync", function (at, options) {
    if (at === other && !options) mkdir(at);
    // As Windows gives the first folder it made: with \\?\ in front. Up to
    // 0.6.5 the run looked for that name above the kit's folder without end.
    const made = mkdir.call(this, at, options);
    return made && `\\\\?\\${made}`;
  });
  t.mock.method(fs, "lstatSync", function (at, options) {
    assert.ok(++looks < 1_000, "the run comes to an end");
    return lstat.call(this, at, options);
  });
  const late = startRun(path.join(other, "b", "kit"), null);
  t.mock.restoreAll();
  assert.equal(path.dirname(path.dirname(late.work)), path.join(other, "b"));
  discardRun(late);
  assert.deepEqual(filesOf(other), [], "the other run's folder stays, empty");
});

test("the earlier kit goes as .replaced, so a part folder that could not be removed is no earlier kit left in pieces", async (t) => {
  const parent = tempParent(t);
  const dir = path.join(parent, "kit");
  writeFiles(dir, EARLIER);
  const run = startRun(dir, checkDir(dir));
  writeFiles(run.work, FRESH);
  // A file in it is held open, as can happen on Windows.
  const rm = fs.rmSync;
  const held = t.mock.method(fs, "rmSync", function (at, ...rest) {
    if (at === run.work) throw Object.assign(new Error("EBUSY: resource busy or locked"), { code: "EBUSY" });
    return rm.call(this, at, ...rest);
  });
  await saveRun(run, earlierOf(dir));
  held.mock.restore();
  discardRun(run);
  assert.deepEqual(fs.readdirSync(run.work).sort(), [".coming", ".new", ".replaced"]);
  // Once its process has gone and it is old, the next run removes it.
  const left = path.join(dir, `.easybrandkit-part-${endedPid()}-0a1b2c3d`);
  fs.renameSync(path.dirname(run.work), left);
  const old = new Date(Date.now() - STALE - 60_000);
  const age = (at, depth) => {
    if (depth > 0 && fs.lstatSync(at).isDirectory()) for (const name of fs.readdirSync(at)) age(path.join(at, name), depth - 1);
    fs.lutimesSync(at, old, old);
  };
  age(left, 4);
  const next = startRun(dir, checkDir(dir));
  writeFiles(next.work, FRESH);
  await saveRun(next, earlierOf(dir));
  discardRun(next);
  assert.equal(fs.existsSync(left), false);
});

test("a run that does not end well removes its part folder and the folders it made", (t) => {
  const parent = tempParent(t);
  const run = startRun(path.join(parent, "new", "brand", "acme"), null);
  writeFiles(run.work, FRESH);
  discardRun(run);
  assert.deepEqual(fs.readdirSync(parent), []);
  const dir = path.join(parent, "kit");
  writeFiles(dir, EARLIER);
  const before = filesOf(dir);
  const second = startRun(dir, checkDir(dir));
  assert.equal(path.dirname(path.dirname(second.work)), dir, "inside a folder that is there");
  writeFiles(second.work, FRESH);
  discardRun(second);
  assert.deepEqual(filesOf(dir), before);
});

test("ended well over an earlier kit: its files go, the new ones come, the user's files stay", async (t) => {
  const parent = tempParent(t);
  const dir = path.join(parent, "kit");
  // A file of the user's under a name the new kit writes is replaced.
  writeFiles(dir, { ...EARLIER, "screen-01.png": "mine" });
  const run = startRun(dir, checkDir(dir));
  writeFiles(run.work, { ...FRESH, "screen-01.png": "new", "FACTS.md": "new", "pages/pricing.md": "new" });
  await saveRun(run, earlierOf(dir));
  discardRun(run);
  assert.deepEqual(filesOf(dir), [
    `BRAND.md ${hash("new")}`, `FACTS.md ${hash("new")}`, `_brand.yml ${hash("new")}`, `brand.json ${hash(FRESH["brand.json"])}`, `card.png ${hash("new")}`,
    `logo-01.png ${hash("new")}`, `notes.txt ${hash("mine")}`, "pages/", `pages/mine.txt ${hash("mine")}`, `pages/pricing.md ${hash("new")}`, `screen-01.png ${hash("new")}`,
  ]);
  // A pages/ the earlier facts leave empty goes; one with the user's files stays.
  const again = startRun(dir, checkDir(dir));
  writeFiles(again.work, FRESH);
  fs.rmSync(path.join(dir, "pages", "mine.txt"));
  await saveRun(again, earlierOf(dir));
  discardRun(again);
  assert.deepEqual(fs.readdirSync(dir).sort(), ["BRAND.md", "_brand.yml", "brand.json", "card.png", "logo-01.png", "notes.txt", "screen-01.png"]);
});

test("a move that cannot finish puts back what it moved, and its error says why once", async (t) => {
  const parent = tempParent(t);
  const dir = path.join(parent, "kit");
  writeFiles(dir, EARLIER);
  // A folder of the user's under a name the new kit writes.
  fs.mkdirSync(path.join(dir, "screen-01.png"));
  const before = filesOf(dir);
  const run = startRun(dir, checkDir(dir));
  writeFiles(run.work, { ...FRESH, "screen-01.png": "new" });
  await assert.rejects(
    saveRun(run, earlierOf(dir)),
    (err) => err instanceof SaveError && err.message === `The new kit could not be put in ${dir}: screen-01.png is a folder there, where the new kit has a file. The kit already there is as it was.`,
  );
  discardRun(run);
  assert.deepEqual(filesOf(dir), before);

  // A file the system will not let go of. Only Windows refuses to move a file
  // that another program holds open, so only there is that the reason given.
  fs.rmdirSync(path.join(dir, "screen-01.png"));
  const kept = filesOf(dir);
  const second = startRun(dir, checkDir(dir));
  writeFiles(second.work, FRESH);
  const rename = fs.renameSync;
  t.mock.method(fs, "renameSync", function (from, to) {
    if (from === path.join(second.work, "card.png")) {
      throw Object.assign(new Error(`EPERM: operation not permitted, rename '${from}' -> '${to}'`), { code: "EPERM", syscall: "rename" });
    }
    return rename.call(this, from, to);
  });
  const reason = process.platform === "win32" ? "a file there is open in another program, or may not be moved (EPERM)" : "a file there may not be moved, or the folder may not be changed (EPERM)";
  await assert.rejects(saveRun(second, earlierOf(dir)), (err) => err.message === `The new kit could not be put in ${dir}: ${reason}. The kit already there is as it was.`);
  discardRun(second);
  assert.deepEqual(filesOf(dir), kept);
});

test("an earlier file that cannot be put back stays where the error says, and nothing is put back over a file that took its place", async (t) => {
  const parent = tempParent(t);
  const dir = path.join(parent, "kit");
  writeFiles(dir, EARLIER);
  fs.mkdirSync(path.join(dir, "screen-01.png"));
  const rename = fs.renameSync;
  // The earlier BRAND.md will not go back; the second time, the folder it
  // waits in will not move either.
  let folderMoves = true;
  const mock = t.mock.method(fs, "renameSync", function (from, to) {
    if (String(from).endsWith(`${path.sep}.earlier${path.sep}BRAND.md`) || (!folderMoves && String(from).endsWith(`${path.sep}.earlier`))) {
      throw Object.assign(new Error(`EIO: i/o error, rename '${from}' -> '${to}'`), { code: "EIO", syscall: "rename" });
    }
    return rename.call(this, from, to);
  });
  const run = startRun(dir, checkDir(dir));
  writeFiles(run.work, { ...FRESH, "screen-01.png": "new" });
  let kept = "";
  await assert.rejects(saveRun(run, earlierOf(dir)), (err) => {
    kept = (/ Some files of the earlier kit could not be put back; they are in (.+)\.$/.exec(err.message) || [])[1];
    return err instanceof SaveError && err.message.startsWith(`The new kit could not be put in ${dir}: screen-01.png is a folder there, where the new kit has a file.`) && !err.message.includes("as it was");
  });
  discardRun(run);
  assert.match(path.basename(kept), /^easybrandkit-kept-\d+-[0-9a-f]{8}$/);
  assert.equal(path.dirname(kept), dir);
  assert.equal(fs.readFileSync(path.join(kept, "BRAND.md"), "utf8"), "old");
  assert.equal(fs.existsSync(path.join(dir, "BRAND.md")), false);
  assert.deepEqual(fs.readdirSync(dir).filter((name) => name.startsWith(".")), [], "the part folder is gone");

  // When that folder will not move either, the files stay in the part
  // folder, which discardRun then leaves.
  rename(path.join(kept, "BRAND.md"), path.join(dir, "BRAND.md"));
  fs.rmSync(kept, { recursive: true });
  folderMoves = false;
  const second = startRun(dir, checkDir(dir));
  writeFiles(second.work, { ...FRESH, "screen-01.png": "new" });
  const aside = path.join(second.work, ".earlier");
  await assert.rejects(saveRun(second, earlierOf(dir)), (err) => err.message.endsWith(` Some files of the earlier kit could not be put back; they are in ${aside}.`));
  discardRun(second);
  assert.equal(fs.readFileSync(path.join(aside, "BRAND.md"), "utf8"), "old");

  // A file that came where an earlier one was, while the moves were undone,
  // is not replaced: the earlier file waits in the kept folder instead.
  mock.mock.restore();
  const other = path.join(parent, "other");
  writeFiles(other, EARLIER);
  const third = startRun(other, checkDir(other));
  writeFiles(third.work, FRESH);
  t.mock.method(fs, "renameSync", function (from, to) {
    if (from === path.join(third.work, "brand.json")) {
      fs.writeFileSync(path.join(other, "logo-02.png"), "theirs");
      throw Object.assign(new Error(`EIO: i/o error, rename '${from}' -> '${to}'`), { code: "EIO", syscall: "rename" });
    }
    return rename.call(this, from, to);
  });
  let keptThird = "";
  await assert.rejects(saveRun(third, earlierOf(other)), (err) => {
    keptThird = (/ they are in (.+)\.$/.exec(err.message) || [])[1];
    return err.message.startsWith(`The new kit could not be put in ${other}: brand.json could not be moved (EIO). Some files of the earlier kit could not be put back;`);
  });
  discardRun(third);
  assert.equal(fs.readFileSync(path.join(other, "logo-02.png"), "utf8"), "theirs");
  assert.equal(fs.readFileSync(path.join(keptThird, "logo-02.png"), "utf8"), "old");
  assert.equal(fs.readFileSync(path.join(other, "brand.json"), "utf8"), EARLIER["brand.json"], "the rest is back");

  // A file that comes where the earlier BRAND.md was, once that has gone
  // aside, is not moved over it either: the moves stop and are undone, and
  // both files stay.
  const fourthDir = path.join(parent, "fourth");
  writeFiles(fourthDir, EARLIER);
  const fourth = startRun(fourthDir, checkDir(fourthDir));
  writeFiles(fourth.work, FRESH);
  t.mock.method(fs, "renameSync", function (from, to) {
    rename.call(this, from, to);
    if (from === path.join(fourthDir, "BRAND.md")) fs.writeFileSync(path.join(fourthDir, "BRAND.md"), "theirs");
  });
  let keptFourth = "";
  await assert.rejects(saveRun(fourth, earlierOf(fourthDir)), (err) => {
    keptFourth = (/ they are in (.+)\.$/.exec(err.message) || [])[1];
    return err.message.startsWith(`The new kit could not be put in ${fourthDir}: BRAND.md came there while the new kit was put in. Some files of the earlier kit could not be put back;`);
  });
  discardRun(fourth);
  assert.equal(fs.readFileSync(path.join(fourthDir, "BRAND.md"), "utf8"), "theirs");
  assert.equal(fs.readFileSync(path.join(keptFourth, "BRAND.md"), "utf8"), "old");
  assert.equal(fs.readFileSync(path.join(fourthDir, "brand.json"), "utf8"), EARLIER["brand.json"], "the rest is back");

  // The folder is named as the user gave the kit's folder: given as "."
  // from inside it, from there.
  t.mock.restoreAll();
  t.mock.method(fs, "renameSync", function (from, to) {
    if (String(from).endsWith(`${path.sep}.earlier${path.sep}BRAND.md`)) {
      throw Object.assign(new Error(`EIO: i/o error, rename '${from}' -> '${to}'`), { code: "EIO", syscall: "rename" });
    }
    return rename.call(this, from, to);
  });
  const fifthDir = path.join(parent, "fifth");
  writeFiles(fifthDir, EARLIER);
  fs.mkdirSync(path.join(fifthDir, "screen-01.png"));
  const cwd = process.cwd();
  process.chdir(fifthDir);
  try {
    const fifth = startRun(".", checkDir("."));
    writeFiles(fifth.work, { ...FRESH, "screen-01.png": "new" });
    let keptFifth = "";
    await assert.rejects(saveRun(fifth, earlierOf(".")), (err) => {
      keptFifth = (/ they are in (.+)\.$/.exec(err.message) || [])[1];
      return err.message.startsWith("The new kit could not be put in .: screen-01.png is a folder there, where the new kit has a file. Some files of the earlier kit could not be put back;");
    });
    discardRun(fifth);
    assert.match(keptFifth, /^easybrandkit-kept-\d+-[0-9a-f]{8}$/);
    assert.equal(fs.readFileSync(path.join(keptFifth, "BRAND.md"), "utf8"), "old", "the folder the error names, from where the run was");
  } finally {
    process.chdir(cwd);
  }
});

test("a folder made while the run worked: a kit there is read again and replaced, other files are refused", async (t) => {
  const parent = tempParent(t);
  const dir = path.join(parent, "acme");
  const run = startRun(dir, checkDir(dir));
  writeFiles(run.work, FRESH);
  // Another run saves a kit there meanwhile, with a logo this one does not have.
  const other = { version: 1, logos: [{ file: "logo-01.png" }, { file: "logo-02.png" }] };
  writeFiles(dir, { "brand.json": JSON.stringify(other), "BRAND.md": "other", "_brand.yml": "other", "logo-01.png": "other", "logo-02.png": "other", "notes.txt": "mine" });
  await saveRun(run, earlierOf(dir));
  discardRun(run);
  assert.deepEqual(filesOf(dir), [
    `BRAND.md ${hash("new")}`, `_brand.yml ${hash("new")}`, `brand.json ${hash(FRESH["brand.json"])}`, `card.png ${hash("new")}`, `logo-01.png ${hash("new")}`, `notes.txt ${hash("mine")}`,
  ]);
  const elsewhere = path.join(parent, "other");
  const second = startRun(elsewhere, checkDir(elsewhere));
  writeFiles(second.work, FRESH);
  writeFiles(elsewhere, { "notes.txt": "mine" });
  await assert.rejects(saveRun(second, earlierOf(elsewhere)), (err) => err instanceof SaveError && /other is not empty and holds no earlier brand kit/.test(err.message));
  discardRun(second);
  assert.deepEqual(filesOf(elsewhere), [`notes.txt ${hash("mine")}`]);
  // Made between the look and the move, which then finds it there (EPERM on
  // Windows, ENOTEMPTY elsewhere).
  const late = path.join(parent, "late");
  const third = startRun(late, checkDir(late));
  writeFiles(third.work, FRESH);
  const rename = fs.renameSync;
  t.mock.method(fs, "renameSync", function (from, to) {
    if (to === late && !fs.existsSync(late)) {
      writeFiles(late, { "brand.json": JSON.stringify(other), "logo-02.png": "other", "notes.txt": "mine" });
      throw Object.assign(new Error(`EPERM: operation not permitted, rename '${from}' -> '${to}'`), { code: "EPERM", syscall: "rename" });
    }
    return rename.call(this, from, to);
  });
  await saveRun(third, earlierOf(late));
  discardRun(third);
  assert.deepEqual(fs.readdirSync(late).sort(), ["BRAND.md", "_brand.yml", "brand.json", "card.png", "logo-01.png", "notes.txt"]);
  assert.deepEqual(fs.readdirSync(parent).sort(), ["acme", "late", "other"]);
  // An empty folder made there meanwhile, by hand, and a move into it that
  // fails: the run removes its part folder and the folder it made above, but
  // not the one it did not make.
  t.mock.restoreAll();
  const byHand = path.join(parent, "new", "hand");
  const fourth = startRun(byHand, checkDir(byHand));
  writeFiles(fourth.work, FRESH);
  fs.mkdirSync(byHand);
  t.mock.method(fs, "renameSync", function (from, to) {
    if (path.basename(String(from)) === "brand.json") throw Object.assign(new Error(`EIO: i/o error, rename '${from}' -> '${to}'`), { code: "EIO", syscall: "rename" });
    return rename.call(this, from, to);
  });
  await assert.rejects(saveRun(fourth, earlierOf(byHand)), (err) => err.message === `The new kit could not be put in ${byHand}: brand.json could not be moved (EIO). Nothing there was changed.`);
  discardRun(fourth);
  assert.deepEqual(filesOf(path.join(parent, "new")), ["hand/"]);
});

test("two runs that put their kits in one folder at the same moment take turns", async (t) => {
  const parent = tempParent(t);
  const dir = path.join(parent, "kit");
  writeFiles(dir, { ...kitOf("earlier", ["logo-01.png", "logo-02.png"]), "notes.txt": "mine" });
  const a = startRun(dir, checkDir(dir));
  const b = startRun(dir, checkDir(dir));
  writeFiles(a.work, kitOf("A", ["logo-01.png", "logo-02.png", "logo-03.png"]));
  writeFiles(b.work, kitOf("B", ["logo-01.png"]));
  // B starts to save in the middle of A's moves, right after A has moved
  // the earlier brand.json aside. A run starting then finds a kit there, not
  // a folder to refuse. After every move, a brand.json in the folder goes
  // with the files next to it.
  const rename = fs.renameSync;
  let second = null;
  let seen = null;
  const mixed = [];
  t.mock.method(fs, "renameSync", function (from, to) {
    rename.call(this, from, to);
    if (fs.existsSync(path.join(dir, "brand.json"))) {
      const { tag, logos } = JSON.parse(fs.readFileSync(path.join(dir, "brand.json"), "utf8"));
      const listed = ["BRAND.md", "_brand.yml", "card.png", ...logos.map((logo) => logo.file)];
      for (const name of listed) if (!fs.existsSync(path.join(dir, name))) mixed.push(`${name} missing beside the brand.json of ${tag}`);
      for (const name of fs.readdirSync(dir)) {
        if (/\.(md|yml|png)$/.test(name) && fs.readFileSync(path.join(dir, name), "utf8") !== tag) mixed.push(`${name} beside the brand.json of ${tag}`);
      }
    }
    if (!second && String(to).endsWith(`${path.sep}.earlier${path.sep}brand.json`)) {
      try {
        seen = checkDir(dir);
      } catch (err) {
        seen = err;
      }
      second = saveRun(b, earlierOf(dir));
    }
  });
  await saveRun(a, earlierOf(dir));
  await second;
  discardRun(a);
  discardRun(b);
  assert.ok(Array.isArray(seen) && seen.includes("brand.json"), String(seen));
  assert.deepEqual(mixed, []);
  // B's kit, whole, after A's: nothing of A's or of the earlier kit is left.
  assert.deepEqual(filesOf(dir), [`BRAND.md ${hash("B")}`, `_brand.yml ${hash("B")}`, `brand.json ${hash(kitOf("B", ["logo-01.png"])["brand.json"])}`, `card.png ${hash("B")}`, `logo-01.png ${hash("B")}`, `notes.txt ${hash("mine")}`]);
});

test("a lock that a run killed outright left is taken over, and a live one is waited for", async (t) => {
  const parent = tempParent(t);
  const dir = path.join(parent, "kit");
  writeFiles(dir, kitOf("earlier", ["logo-01.png"]));
  const lock = path.join(dir, LOCK);
  const lockOf = (pid, token = FIRST) => JSON.stringify({ pid, host: os.hostname(), token });
  // A run killed in the middle of its moves, with brand.json aside: the
  // folder is refused, as its earlier kit is not whole.
  fs.renameSync(path.join(dir, "brand.json"), path.join(parent, "brand.json"));
  fs.writeFileSync(lock, lockOf(endedPid()));
  assert.throws(() => checkDir(dir), /kit is not empty and holds no earlier brand kit/);
  // While a run that is alive holds the lock, the same folder is a kit
  // being put in place, and its names are read again when the run saves.
  fs.writeFileSync(lock, lockOf(livePid(t)));
  assert.ok(checkDir(dir).includes("brand.json"));
  fs.renameSync(path.join(parent, "brand.json"), path.join(dir, "brand.json"));
  // The live lock is waited for until it goes.
  const run = startRun(dir, checkDir(dir));
  writeFiles(run.work, kitOf("new", ["logo-01.png"]));
  const started = Date.now();
  setTimeout(() => fs.unlinkSync(lock), 400);
  await saveRun(run, earlierOf(dir));
  discardRun(run);
  assert.ok(Date.now() - started >= 350, `waited ${Date.now() - started} ms`);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "brand.json"), "utf8")).tag, "new");
  // A lock whose process has ended is taken over, and so is one with this
  // process's pid that no run of this process holds.
  for (const pid of [endedPid(), process.pid]) {
    fs.writeFileSync(lock, lockOf(pid));
    const next = startRun(dir, checkDir(dir));
    writeFiles(next.work, kitOf(`after ${pid}`, ["logo-01.png"]));
    await saveRun(next, earlierOf(dir));
    discardRun(next);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "brand.json"), "utf8")).tag, `after ${pid}`);
    assert.deepEqual(fs.readdirSync(dir).filter((name) => name.startsWith(".")), [], "no lock is left");
  }
});

test("a run stopped while it waits for the lock is not saved, and the wait gives the process back", async (t) => {
  const parent = tempParent(t);
  const dir = path.join(parent, "kit");
  writeFiles(dir, kitOf("earlier", ["logo-01.png"]));
  const before = filesOf(dir);
  // A lock that a run that is alive holds.
  fs.writeFileSync(path.join(dir, LOCK), JSON.stringify({ pid: livePid(t), host: os.hostname(), token: FIRST }));
  const run = startRun(dir, checkDir(dir));
  writeFiles(run.work, kitOf("new", ["logo-01.png"]));
  const started = Date.now();
  const saving = saveRun(run, earlierOf(dir));
  assert.ok(Date.now() - started < 1_000, `saveRun held the process for ${Date.now() - started} ms`);
  await new Promise((resolve) => setTimeout(resolve, 200));
  // What a stop does first, then the lock goes.
  assert.deepEqual(discardRuns(), [{ dir, earlier: true }]);
  fs.unlinkSync(path.join(dir, LOCK));
  await assert.rejects(saving, (err) => err instanceof SaveError);
  assert.deepEqual(filesOf(dir), before);
});

test("of two runs that find a lock left by a run that has ended, one removes it and the other takes its turn", async (t) => {
  const parent = tempParent(t);
  const dir = path.join(parent, "kit");
  writeFiles(dir, kitOf("earlier", ["logo-01.png"]));
  const lock = path.join(dir, LOCK);
  fs.writeFileSync(lock, JSON.stringify({ pid: endedPid(), host: os.hostname(), token: FIRST }));
  const a = startRun(dir, checkDir(dir));
  const b = startRun(dir, checkDir(dir));
  writeFiles(a.work, kitOf("A", ["logo-01.png"]));
  writeFiles(b.work, kitOf("B", ["logo-01.png"]));
  const unlink = fs.unlinkSync;
  let second = null;
  t.mock.method(fs, "unlinkSync", function (at, ...rest) {
    // A has read the lock again and is about to remove it: B looks at it now.
    if (at === lock && !second) second = saveRun(b, earlierOf(dir));
    return unlink.call(this, at, ...rest);
  });
  await saveRun(a, earlierOf(dir));
  await second;
  discardRun(a);
  discardRun(b);
  // B waited first and went first; A's kit, put in after it, is the one left, whole.
  assert.deepEqual(filesOf(dir), [`BRAND.md ${hash("A")}`, `_brand.yml ${hash("A")}`, `brand.json ${hash(kitOf("A", ["logo-01.png"])["brand.json"])}`, `card.png ${hash("A")}`, `logo-01.png ${hash("A")}`]);
});

test("a lock taken since a run found the one left by a run that has ended is not removed, and is waited for", async (t) => {
  const parent = tempParent(t);
  const dir = path.join(parent, "kit");
  writeFiles(dir, kitOf("earlier", ["logo-01.png"]));
  const lock = path.join(dir, LOCK);
  fs.writeFileSync(lock, JSON.stringify({ pid: endedPid(), host: os.hostname(), token: FIRST }));
  const run = startRun(dir, checkDir(dir));
  writeFiles(run.work, kitOf("new", ["logo-01.png"]));
  // Another run has taken the lock since this one read it, as this one makes
  // the marker it takes over with.
  const theirs = JSON.stringify({ pid: livePid(t), host: os.hostname(), token: SECOND });
  const open = fs.openSync;
  let changed = false;
  t.mock.method(fs, "openSync", function (at, ...rest) {
    const fd = open.call(this, at, ...rest);
    if (!changed && String(at).endsWith("-takeover")) {
      changed = true;
      fs.writeFileSync(lock, theirs);
    }
    return fd;
  });
  const saving = saveRun(run, earlierOf(dir));
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(changed, true, "the marker was made");
  assert.equal(fs.existsSync(lock) && fs.readFileSync(lock, "utf8"), theirs, "the other run's lock is still there");
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "brand.json"), "utf8")).tag, "earlier", "the run waits for it");
  fs.unlinkSync(lock);
  await saving;
  discardRun(run);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "brand.json"), "utf8")).tag, "new");
});

test("a folder read between two other runs' saves is not taken for one a killed run left in pieces", (t) => {
  const parent = tempParent(t);
  const dir = path.join(parent, "kit");
  writeFiles(dir, kitOf("seed", ["logo-01.png"]));
  // The part folder of a run at work, with the earlier kit's brand.json aside.
  writeFiles(path.join(dir, `.easybrandkit-part-${livePid(t)}-0a1b2c3d`), { ".earlier/brand.json": kitOf("earlier", ["logo-01.png"])["brand.json"] });
  const brand = path.join(dir, "brand.json");
  const lock = path.join(dir, LOCK);
  const live = JSON.stringify({ pid: livePid(t), host: os.hostname(), token: SECOND });
  const read = fs.openSync;
  const reading = (answer) => {
    let reads = 0;
    return t.mock.method(fs, "openSync", function (file, ...rest) {
      if (file === brand && answer(++reads)) throw Object.assign(new Error(`ENOENT: no such file or directory, open '${file}'`), { code: "ENOENT", syscall: "open", path: file });
      return read.call(this, file, ...rest);
    });
  };
  // Away on the first read, and back on the next: that run has finished.
  let mock = reading((reads) => reads === 1);
  assert.ok(checkDir(dir).includes("logo-01.png"));
  mock.mock.restore();
  // A lock comes as brand.json is found away, on any of the reads: a run is
  // at work, and this run reads the folder again when it saves.
  for (const nth of [1, 2, 3]) {
    mock = reading((reads) => {
      if (reads === nth) fs.writeFileSync(lock, live);
      return true;
    });
    const names = checkDir(dir);
    mock.mock.restore();
    fs.unlinkSync(lock);
    assert.ok(names.includes("brand.json"), `read ${nth}`);
    assert.equal(names.includes("logo-01.png"), false, `read ${nth}: told without reading a brand.json`);
  }
  // With no lock around any read, the folder is one a killed run left.
  mock = reading(() => true);
  assert.throws(() => checkDir(dir), /holds no brand\.json: a run that did not finish putting its kit in place/);
  mock.mock.restore();
});

test("a run lets go of its own lock only: one that took its place stays", async (t) => {
  const parent = tempParent(t);
  const dir = path.join(parent, "kit");
  writeFiles(dir, kitOf("earlier", ["logo-01.png"]));
  const lock = path.join(dir, LOCK);
  const run = startRun(dir, checkDir(dir));
  writeFiles(run.work, kitOf("new", ["logo-01.png"]));
  // Another run's lock comes in its place as the last file moves in.
  const theirs = JSON.stringify({ pid: livePid(t), host: os.hostname(), token: SECOND });
  const rename = fs.renameSync;
  t.mock.method(fs, "renameSync", function (from, to) {
    rename.call(this, from, to);
    if (to === path.join(dir, "brand.json")) fs.writeFileSync(lock, theirs);
  });
  await saveRun(run, earlierOf(dir));
  discardRun(run);
  assert.equal(fs.readFileSync(lock, "utf8"), theirs);
});

test("a lock is live while its process runs or, from another machine, for two minutes", (t) => {
  const parent = tempParent(t);
  const dir = path.join(parent, "kit");
  writeFiles(dir, kitOf("earlier", ["logo-01.png"]));
  const lock = path.join(dir, LOCK);
  // brand.json is aside, as while a run puts its kit in: under a live lock
  // the folder is a kit, under one a run that has ended left it is refused.
  fs.renameSync(path.join(dir, "brand.json"), path.join(parent, "brand.json"));
  const aged = (ms) => {
    const at = new Date(Date.now() - ms);
    fs.utimesSync(lock, at, at);
  };
  const pid = livePid(t);
  for (const [holder, which] of [[{ pid: 4242, host: "another-machine.example" }, "another machine's"], [{ pid, host: os.hostname() }, "a running process's"]]) {
    fs.writeFileSync(lock, JSON.stringify({ ...holder, token: FIRST }));
    aged(60_000);
    assert.ok(checkDir(dir).includes("brand.json"), `${which} lock, a minute old`);
    aged(LOCK_STALE + 60_000);
    assert.throws(() => checkDir(dir), /kit is not empty and holds no earlier brand kit/, `${which} lock, older than two minutes`);
  }
});

test("a run that was killed is over where no process takes it up, though its number still answers: its lock holds nothing, and its part folder goes", { skip: process.platform !== "linux" && "reads /proc", timeout: 60_000 }, async (t) => {
  // What the shell turns into never asks for the child it started, and
  // neither does the first process of many a container. The shell itself
  // does, before its next words, so the child is ended once it has turned.
  const keeper = spawn("/bin/sh", ["-c", "sleep 60 & echo $!; exec sleep 60"], { stdio: ["ignore", "pipe", "ignore"] });
  t.after(() => keeper.kill("SIGKILL"));
  const pid = Number(await new Promise((resolve) => keeper.stdout.once("data", resolve)));
  const told = (of, file) => fs.readFileSync(`/proc/${of}/${file}`, "latin1");
  const until = async (what, holds) => {
    for (const began = Date.now(); !holds(); await new Promise((resolve) => setTimeout(resolve, 5))) assert.ok(Date.now() - began < 40_000, what);
  };
  await until("the shell turns into the other program", () => told(keeper.pid, "cmdline").startsWith("sleep"));
  process.kill(pid, "SIGKILL");
  await until("the child ends", () => /\) Z/.test(told(pid, "stat")));
  process.kill(pid, 0);
  const parent = tempParent(t);
  const dir = path.join(parent, "kit");
  writeFiles(dir, kitOf("earlier", ["logo-01.png"]));
  for (const [holder, live] of [[keeper.pid, true], [pid, false]]) {
    fs.writeFileSync(path.join(dir, LOCK), JSON.stringify({ pid: holder, host: os.hostname(), token: FIRST }));
    assert.equal(swapping(dir), live, live ? "one that runs holds it" : "one that is over does not");
  }
  const old = new Date(Date.now() - 2 * STALE);
  const parts = [pid, keeper.pid].map((of) => path.join(dir, `.easybrandkit-part-${of}-0123abcd`));
  for (const part of parts) {
    fs.mkdirSync(path.join(part, WORK), { recursive: true, mode: 0o700 });
    for (const at of [path.join(part, WORK), part]) fs.utimesSync(at, old, old);
  }
  fs.rmSync(path.join(dir, LOCK));
  const run = startRun(dir, checkDir(dir));
  writeFiles(run.work, FRESH);
  await saveRun(run, earlierOf(dir));
  discardRun(run);
  assert.deepEqual(parts.map((part) => fs.existsSync(part)), [false, true]);
});

test("a lock left by a run that has ended that cannot be removed ends the wait at once, and its error names it", { skip: posixOnly || (process.getuid && process.getuid() === 0 && "root may write anywhere") }, async (t) => {
  const parent = tempParent(t);
  const dir = path.join(parent, "kit");
  const lock = path.join(dir, LOCK);
  const old = new Date(Date.now() - 10 * 60_000);
  // A lock that is a folder, and a lock in a kit's folder that has become
  // read-only since the run started.
  for (const [how, code] of [["a folder", /EISDIR|EPERM/], ["read-only", /EACCES/]]) {
    fs.rmSync(dir, { recursive: true, force: true });
    writeFiles(dir, kitOf("earlier", ["logo-01.png"]));
    if (how === "a folder") fs.mkdirSync(lock);
    else fs.writeFileSync(lock, JSON.stringify({ pid: endedPid(), host: os.hostname(), token: FIRST }));
    fs.utimesSync(lock, old, old);
    const before = filesOf(dir);
    const run = startRun(dir, checkDir(dir));
    writeFiles(run.work, kitOf("new", ["logo-01.png"]));
    if (how === "read-only") fs.chmodSync(dir, 0o555);
    const started = Date.now();
    let timer;
    // On the code before, the wait went on for good.
    const guard = new Promise((resolve) => (timer = setTimeout(() => resolve(new Error(`still waiting after ${Date.now() - started} ms`)), 15_000)));
    let outcome;
    try {
      outcome = await Promise.race([saveRun(run, earlierOf(dir)).then(() => new Error("saved"), (err) => err), guard]);
    } finally {
      clearTimeout(timer);
      fs.chmodSync(dir, 0o755);
      discardRun(run);
    }
    assert.ok(outcome instanceof SaveError, `${how}: ${outcome.message}`);
    // The paths as they are, as a temp folder's path can hold ": " itself.
    const named = `The new kit was not put in ${dir}: ${lock} is a lock left by a run that has ended, and it could not be removed (`;
    const said = outcome.message.startsWith(named) && /^(\w+)\)\. Remove it and run again\. The kit already there is as it was\.$/.exec(outcome.message.slice(named.length));
    assert.ok(said && code.test(said[1]), `${how}: ${outcome.message}`);
    assert.ok(Date.now() - started < 2_000, `${how}: refused after ${Date.now() - started} ms`);
    assert.deepEqual(filesOf(dir), before, how);
  }
});

test("a pages that is a link is never read or written through", async (t) => {
  const parent = tempParent(t);
  const mine = path.join(parent, "site-content", "pages");
  writeFiles(mine, { "home.md": "mine", "about.md": "mine", "blog.md": "mine" });
  const dir = path.join(parent, "kit");
  writeFiles(dir, { "brand.json": JSON.stringify({ version: 1 }), "BRAND.md": "old", "FACTS.md": "old", "facts.json": "old" });
  fs.symlinkSync(mine, path.join(dir, "pages"), "junction");
  const theirs = filesOf(mine);
  // A run without --facts: the earlier kit's facts go, the files behind the
  // link stay, and so does the link.
  const run = startRun(dir, checkDir(dir));
  writeFiles(run.work, FRESH);
  await saveRun(run, earlierOf(dir));
  discardRun(run);
  assert.deepEqual(filesOf(mine), theirs);
  assert.equal(fs.lstatSync(path.join(dir, "pages")).isSymbolicLink(), true);
  assert.deepEqual(fs.readdirSync(dir).sort(), ["BRAND.md", "_brand.yml", "brand.json", "card.png", "logo-01.png", "pages"]);
  // With --facts the folder is refused before the site is read, and a kit
  // with page texts is not put in through the link.
  assert.throws(
    () => checkDir(dir, { facts: true }),
    (err) => err.message === `${path.join(dir, "pages")} is a link, and --facts saves the text of each page it reads in a folder by that name. Move it away, or pick another folder with --out.` && err.earlierKit === dir,
  );
  const before = filesOf(dir);
  const second = startRun(dir, checkDir(dir));
  writeFiles(second.work, { ...FRESH, "FACTS.md": "new", "pages/home.md": "page text" });
  await assert.rejects(saveRun(second, earlierOf(dir)), (err) => err.message === `The new kit could not be put in ${dir}: pages there is a link, where the new kit has a folder of page texts. The kit already there is as it was.`);
  discardRun(second);
  assert.deepEqual(filesOf(dir), before);
  assert.deepEqual(filesOf(mine), theirs);
});

test("a file named pages is the user's: a run without --facts keeps it, and one with --facts is refused before it reads the site", async (t) => {
  const parent = tempParent(t);
  const dir = path.join(parent, "kit");
  writeFiles(dir, { ...Object.fromEntries(Object.entries(EARLIER).filter(([name]) => !name.startsWith("pages/"))), pages: "mine" });
  // The earlier kit's names hold pages/home.md and the other page texts,
  // which are looked for below a file.
  const run = startRun(dir, checkDir(dir));
  writeFiles(run.work, FRESH);
  await saveRun(run, earlierOf(dir));
  discardRun(run);
  assert.deepEqual(filesOf(dir), [
    `BRAND.md ${hash("new")}`, `_brand.yml ${hash("new")}`, `brand.json ${hash(FRESH["brand.json"])}`, `card.png ${hash("new")}`, `logo-01.png ${hash("new")}`, `notes.txt ${hash("mine")}`, `pages ${hash("mine")}`,
  ]);
  assert.throws(
    () => checkDir(dir, { facts: true }),
    (err) => err.message === `${path.join(dir, "pages")} is a file, and --facts saves the text of each page it reads in a folder by that name. Move it away, or pick another folder with --out.` && err.earlierKit === dir,
  );
  // One that came there while the site was read stops the move, and the
  // kit there stays as it was.
  const before = filesOf(dir);
  const second = startRun(dir, checkDir(dir));
  writeFiles(second.work, { ...FRESH, "FACTS.md": "new", "pages/home.md": "page text" });
  await assert.rejects(saveRun(second, earlierOf(dir)), (err) => err.message === `The new kit could not be put in ${dir}: pages there is a file, where the new kit has a folder of page texts. The kit already there is as it was.`);
  discardRun(second);
  assert.deepEqual(filesOf(dir), before);
});

test("the part folder of a run killed outright: left alone while it may be at work, removed once stale", async (t) => {
  const parent = tempParent(t);
  const dir = path.join(parent, "kit");
  writeFiles(dir, EARLIER);
  // A process that has ended, and one that runs.
  const gone = endedPid();
  const dead = path.join(dir, `.easybrandkit-part-${gone}-0a1b2c3d`);
  const fresh = path.join(dir, `.easybrandkit-part-${gone}-0a1b2c3e`);
  const live = path.join(dir, `.easybrandkit-part-${process.pid}-0a1b2c3f`);
  // Killed as its files were being swapped: the earlier kit is in its .earlier.
  const swapping = path.join(dir, `.easybrandkit-part-${gone}-0a1b2c40`);
  const beside = path.join(parent, `.easybrandkit-part-${gone}-0a1b2c41`);
  for (const at of [dead, fresh, live, beside]) writeFiles(at, { [`${WORK}/logo-01.png`]: "half" });
  writeFiles(swapping, { [`${WORK}/logo-01.png`]: "half", [`${WORK}/.earlier/brand.json`]: "old" });
  // One a run killed at its first step left, with nothing in it yet.
  const empty = path.join(dir, `.easybrandkit-part-${gone}-0a1b2c45`);
  fs.mkdirSync(empty);
  // One with the mode any folder has, a private folder of the user's that was
  // given such a name, with a file under a kit's name in it, one with a file
  // of the user's beside the run's folder, and a link of such a name.
  const older = path.join(dir, `.easybrandkit-part-${gone}-0a1b2c43`);
  writeFiles(older, { [`${WORK}/logo-01.png`]: "mine" });
  const theirs = path.join(dir, `.easybrandkit-part-${gone}-0a1b2c46`);
  writeFiles(theirs, { "logo-01.png": "mine", "letters/one.txt": "mine" });
  const both = path.join(dir, `.easybrandkit-part-${gone}-0a1b2c47`);
  writeFiles(both, { "logo-01.png": "mine", [`${WORK}/logo-01.png`]: "half" });
  for (const at of [dead, fresh, live, swapping, beside, empty, theirs, both]) fs.chmodSync(at, 0o700);
  fs.chmodSync(older, 0o755);
  const elsewhereToo = path.join(parent, "mine");
  writeFiles(elsewhereToo, { "logo-01.png": "mine" });
  fs.chmodSync(elsewhereToo, 0o700);
  const linked = path.join(dir, `.easybrandkit-part-${gone}-0a1b2c44`);
  fs.symlinkSync(elsewhereToo, linked, "junction");
  const old = new Date(Date.now() - STALE - 60_000);
  const age = (at) => {
    if (fs.lstatSync(at).isDirectory()) for (const name of fs.readdirSync(at)) age(path.join(at, name));
    fs.utimesSync(at, old, old);
  };
  for (const at of [dead, live, swapping, beside, empty, older, theirs, both, elsewhereToo]) age(at);
  assert.ok(checkDir(dir).includes("brand.json"), "part folders do not count");
  const run = startRun(dir, checkDir(dir));
  writeFiles(run.work, FRESH);
  await saveRun(run, earlierOf(dir));
  discardRun(run);
  assert.equal(fs.existsSync(dead), false, "stale: its process is gone and nothing changed in it for long");
  assert.equal(fs.existsSync(beside), false, "stale, next to the kit's folder");
  assert.equal(fs.existsSync(empty), false, "stale, with nothing in it");
  assert.equal(fs.existsSync(fresh), true, "changed a moment ago");
  assert.equal(fs.existsSync(live), true, "its process runs");
  assert.equal(fs.existsSync(path.join(swapping, WORK, ".earlier", "brand.json")), true, "it holds an earlier kit");
  if (process.platform !== "win32") assert.equal(fs.existsSync(path.join(older, WORK, "logo-01.png")), true, "not as a run makes it");
  const kept = ["letters/", `letters/one.txt ${hash("mine")}`, `logo-01.png ${hash("mine")}`];
  assert.deepEqual(filesOf(theirs), kept, "no run made what is in it");
  assert.deepEqual(filesOf(both), kept.slice(-1), "what a run made in it goes, and nothing else");
  assert.equal(fs.lstatSync(linked).isSymbolicLink(), true, "a link");
  assert.equal(fs.existsSync(path.join(elsewhereToo, "logo-01.png")), true);

  // One of another user's stays, and on a disk that gives every folder the
  // same mode, as NTFS does, a run's own is told by its owner alone.
  if (process.platform !== "win32") {
    const lstat = fs.lstatSync;
    const parts = (at) => [PART_NAME, WORK_NAME].some((name) => name.test(path.basename(String(at))));
    for (const [play, stays] of [[(s, at) => (at === older ? { uid: ANOTHER, mode: (s.mode & ~0o777) | 0o700 } : {}), true], [(s) => ({ mode: s.mode | 0o777 }), false]]) {
      t.mock.method(fs, "lstatSync", (at, ...rest) => {
        const s = lstat(at, ...rest);
        return s && parts(at) ? Object.assign(s, play(s, at)) : s;
      });
      const run = startRun(dir, checkDir(dir));
      writeFiles(run.work, FRESH);
      await saveRun(run, earlierOf(dir));
      t.mock.restoreAll();
      assert.equal(fs.existsSync(older), stays);
      assert.deepEqual([filesOf(theirs), filesOf(both)], [kept, kept.slice(-1)]);
    }
  }

  // Next to a folder that a run makes, once its part folder has become it.
  const elsewhere = path.join(parent, "elsewhere");
  const besideNew = path.join(elsewhere, `.easybrandkit-part-${gone}-0a1b2c42`);
  writeFiles(besideNew, { [`${WORK}/logo-01.png`]: "half" });
  fs.chmodSync(besideNew, 0o700);
  age(besideNew);
  const made = startRun(path.join(elsewhere, "acme"), checkDir(path.join(elsewhere, "acme")));
  writeFiles(made.work, FRESH);
  await saveRun(made, earlierOf(path.join(elsewhere, "acme")));
  discardRun(made);
  assert.deepEqual(fs.readdirSync(elsewhere), ["acme"], "stale, next to a folder a run made");
});

test("a folder that a run killed while its files moved left without brand.json is refused with where the earlier kit's brand.json is", (t) => {
  const parent = tempParent(t);
  const dir = path.join(parent, "kit");
  writeFiles(dir, EARLIER);
  // As kill -9 at the third move leaves it: the earlier brand.json,
  // _brand.yml and BRAND.md aside in the part folder's .earlier, the new
  // kit still in the part folder, and the lock.
  const gone = endedPid();
  const part = path.join(dir, `.easybrandkit-part-${gone}-0a1b2c3d`);
  const aside = path.join(part, ".earlier");
  writeFiles(part, FRESH);
  fs.mkdirSync(path.join(aside, "pages"), { recursive: true });
  for (const name of ["brand.json", "_brand.yml", "BRAND.md"]) fs.renameSync(path.join(dir, name), path.join(aside, name));
  fs.writeFileSync(path.join(dir, LOCK), JSON.stringify({ pid: gone, host: os.hostname(), token: FIRST }));
  const before = filesOf(dir);
  const said = (shown, at, pages = false) =>
    `${shown} holds no brand.json: a run that did not finish putting its kit in place left the earlier kit's brand.json in ${at}, with the files it had moved aside. ${pages ? `Move the files in ${path.join(at, "pages")} back into ${path.join(shown, "pages")}, and the other files in ${at} back into ${shown}` : `Move them back into ${shown}`}, replacing any files of the same name there, which are that run's, and run again.`;
  assert.throws(() => checkDir(dir), (err) => err.message === said(dir, aside));
  // Named from where the run is, when the folder was given so.
  const cwd = process.cwd();
  process.chdir(parent);
  try {
    assert.throws(() => checkDir("kit"), (err) => err.message === said("kit", path.join("kit", path.basename(part), ".earlier")));
  } finally {
    process.chdir(cwd);
  }
  // The CLI says so before it starts a browser, and changes nothing.
  const env = { ...process.env, CHROME_PATH: path.join(parent, "no-chrome") };
  const cli = spawnSync(process.execPath, [CLI, "acme.example", "--out", dir], { encoding: "utf8", env });
  assert.equal(cli.status, 1);
  assert.equal(cli.stderr, `easybrandkit: ${said(dir, aside)}\n`);
  assert.deepEqual(filesOf(dir), before);
  // Moved back, they make the folder a kit again.
  for (const name of ["brand.json", "_brand.yml", "BRAND.md"]) fs.renameSync(path.join(aside, name), path.join(dir, name));
  assert.ok(checkDir(dir).includes("brand.json"));

  // Killed once every file of the earlier kit had gone aside, before the
  // first of its own came in: the folder holds nothing but the part folder
  // and the lock, and is refused all the same.
  const bare = path.join(parent, "bare");
  const barePart = path.join(bare, `.easybrandkit-part-${gone}-0a1b2c3d`);
  const kitOnly = Object.fromEntries(Object.entries(EARLIER).filter(([name]) => name !== "notes.txt" && name !== "pages/mine.txt"));
  writeFiles(path.join(barePart, ".earlier"), kitOnly);
  writeFiles(barePart, FRESH);
  fs.writeFileSync(path.join(bare, LOCK), JSON.stringify({ pid: gone, host: os.hostname(), token: FIRST }));
  const bareBefore = filesOf(bare);
  // Its page text, aside in .earlier/pages, goes back into the kit's pages.
  assert.throws(() => checkDir(bare), (err) => err.message === said(bare, path.join(barePart, ".earlier"), true));
  const bareCli = spawnSync(process.execPath, [CLI, "acme.example", "--out", bare], { encoding: "utf8", env });
  assert.equal(bareCli.status, 1);
  assert.equal(bareCli.stderr, `easybrandkit: ${said(bare, path.join(barePart, ".earlier"), true)}\n`);
  assert.deepEqual(filesOf(bare), bareBefore);
  // While a run that is alive holds the lock, that is a kit being put in.
  fs.writeFileSync(path.join(bare, LOCK), JSON.stringify({ pid: livePid(t), host: os.hostname(), token: FIRST }));
  assert.ok(checkDir(bare).includes("brand.json"));
  // A folder that holds a part folder without an earlier kit is empty.
  fs.rmSync(path.join(bare, LOCK));
  fs.rmSync(path.join(barePart, ".earlier"), { recursive: true });
  assert.equal(checkDir(bare), null);

  // The folder a move that could not be undone named in its error.
  const kept = path.join(parent, "kept");
  const keptFolder = path.join(kept, `easybrandkit-kept-${gone}-0a1b2c3d`);
  writeFiles(kept, { "logo-01.png": "old", [`${path.basename(keptFolder)}/brand.json`]: EARLIER["brand.json"], [`${path.basename(keptFolder)}/BRAND.md`]: "old" });
  assert.throws(() => checkDir(kept), (err) => err.message === said(kept, keptFolder));
  // A part folder whose .earlier holds no kit, or a kit's brand.json in a
  // folder that is no run's, does not count.
  const other = path.join(parent, "other");
  writeFiles(other, { "notes.txt": "mine", [`.easybrandkit-part-${gone}-0a1b2c3d/.earlier/notes.txt`]: "half", "backup/brand.json": EARLIER["brand.json"] });
  assert.throws(() => checkDir(other), (err) => err.message === `${other} is not empty and holds no earlier brand kit. Pick another folder with --out.`);
  // Nor does one behind a link, which no run makes: a kit elsewhere is not to
  // be moved back into this folder.
  const elsewhere = path.join(parent, "elsewhere");
  writeFiles(elsewhere, { ...EARLIER, ".earlier/brand.json": EARLIER["brand.json"] });
  const ours = `.easybrandkit-part-${gone}-0a1b2c3d`;
  for (const at of [ours, path.join(ours, ".earlier"), path.basename(keptFolder)]) {
    const planted = fs.mkdtempSync(path.join(parent, "planted-"));
    writeFiles(planted, { "notes.txt": "mine" });
    fs.mkdirSync(path.dirname(path.join(planted, at)), { recursive: true });
    fs.symlinkSync(elsewhere, path.join(planted, at), "junction");
    assert.throws(() => checkDir(planted), (err) => err.message === `${planted} is not empty and holds no earlier brand kit. Pick another folder with --out.`, at);
  }
});

test("a folder that a killed run of another user left without its kit is refused with who can put it back", { skip: posixOnly || (process.getuid() === 0 && "root opens every folder") }, (t) => {
  const parent = tempParent(t);
  const dir = path.join(parent, "kit");
  const part = path.join(dir, `.easybrandkit-part-${endedPid()}-0a1b2c3d`);
  writeFiles(dir, { "notes.txt": "mine", [`${path.basename(part)}/.earlier/brand.json`]: EARLIER["brand.json"] });
  // As a part folder of another user's, which is open to that user alone.
  fs.chmodSync(part, 0);
  try {
    assert.throws(() => checkDir(dir), (err) => err.message === `${dir} is not empty and holds no brand.json, but the hidden folder ${part} is another user's and can hold the earlier kit of a run that did not finish. Have that user run easybrandkit there again, or pick another folder with --out.`);
    // While nothing of the user's is beside it, the folder counts as empty.
    fs.rmSync(path.join(dir, "notes.txt"));
    assert.equal(checkDir(dir), null);
  } finally {
    fs.chmodSync(part, 0o700);
  }
});

// A run in a process of its own that kills itself (SIGKILL) in the middle of
// its moves: right after the count-th file has gone aside into .earlier, or
// has come into the kit's folder, page texts too, or, "whole", right after
// its count-th move of any kind. With earlier, the kit's
// folder is not there as the run starts, so its part folder is made next to
// it, and that kit comes into the folder while the run works, as another
// run's would.
function killedRun(parent, dir, files, { stage, count, earlier = null }) {
  const script = path.join(parent, "killed.js");
  fs.writeFileSync(
    script,
    [
      'const fs = require("fs");',
      'const path = require("path");',
      `const { startRun, saveRun } = require(${JSON.stringify(require.resolve("../skills/easybrandkit/scripts/lib/run"))});`,
      `const { checkDir } = require(${JSON.stringify(require.resolve("../skills/easybrandkit/scripts/lib/folder"))});`,
      "const [dir, files, stage, count, earlier] = process.argv.slice(2);",
      "const run = startRun(dir, checkDir(dir));",
      "const write = (at, files) => {",
      "  for (const [name, body] of Object.entries(files)) {",
      "    fs.mkdirSync(path.dirname(path.join(at, name)), { recursive: true });",
      "    fs.writeFileSync(path.join(at, name), body);",
      "  }",
      "};",
      "write(run.work, JSON.parse(files));",
      "const theirs = JSON.parse(earlier);",
      "if (theirs) write(dir, theirs);",
      "const rename = fs.renameSync;",
      "let left = Number(count);",
      "fs.renameSync = function (from, to) {",
      "  rename.call(this, from, to);",
      '  const part = /[\\\\/]\\.easybrandkit-part-[^\\\\/]+[\\\\/]/;',
      '  const aside = /[\\\\/]\\.earlier[\\\\/]/.test(String(to));',
      '  const coming = part.test(String(from)) && !/[\\\\/]\\.earlier[\\\\/]/.test(String(from)) && !part.test(String(to));',
      '  if ((stage === "whole" || (stage === "aside" ? aside : coming)) && --left === 0) process.kill(process.pid, "SIGKILL");',
      "};",
      "saveRun(run, () => checkDir(dir, { saving: true }) || []);",
      "",
    ].join("\n"),
  );
  const killed = spawnSync(process.execPath, [script, dir, JSON.stringify(files), stage, String(count), JSON.stringify(earlier)], { encoding: "utf8" });
  // Windows ends it at once too, but as an exit with 1.
  assert.deepEqual([killed.signal || killed.status, killed.stderr], [process.platform === "win32" ? 1 : "SIGKILL", ""]);
}

// What the next run says of a folder such a run left: refused before the
// site is read, with nothing changed, the earlier kit's brand.json named
// where it waits, where its page texts go when it has some aside, and the
// files the killed run brought in that moving those back would leave.
function refusedAfterKill(dir, broughtIn = "", { pages = false } = {}) {
  const part = fs.readdirSync(dir).find((name) => name.startsWith(".easybrandkit-part-"));
  assert.ok(part, `a part folder in ${dir}: ${fs.readdirSync(dir).join(" ")}`);
  const aside = path.join(dir, part, fs.readdirSync(path.join(dir, part)).find((name) => WORK_NAME.test(name)), ".earlier");
  const remove = broughtIn ? `remove ${broughtIn}, which that run brought in too, ` : "";
  const back = pages ? `Move the files in ${path.join(aside, "pages")} back into ${path.join(dir, "pages")}, and the other files in ${aside} back into ${dir}` : `Move them back into ${dir}`;
  const said = `${dir} holds no brand.json: a run that did not finish putting its kit in place left the earlier kit's brand.json in ${aside}, with the files it had moved aside. ${back}, replacing any files of the same name there, which are that run's, ${remove}and run again.`;
  const before = filesOf(dir);
  const cli = spawnSync(process.execPath, [CLI, "acme.example", "--out", dir], { encoding: "utf8", env: { ...process.env, CHROME_PATH: path.join(path.dirname(dir), "no-chrome") } });
  assert.equal(cli.status, 1, cli.stderr);
  assert.equal(cli.stderr, `easybrandkit: ${said}\n`);
  assert.deepEqual(filesOf(dir), before);
  return aside;
}

// The earlier kit's files moved back as the refusal says, replacing those of
// the same name: its page texts into the kit's pages, then everything else
// in .earlier, as mv <.earlier>/* <kit> moves it, which works only when
// nothing else is left there but files. Then the files it names removed.
function moveBack(dir, aside, remove = []) {
  const pages = path.join(aside, "pages");
  if (fs.existsSync(pages)) {
    for (const name of fs.readdirSync(pages)) fs.renameSync(path.join(pages, name), path.join(dir, "pages", name));
    fs.rmdirSync(pages);
  }
  for (const name of fs.readdirSync(aside)) {
    assert.ok(fs.lstatSync(path.join(aside, name)).isFile(), `${name} in .earlier is a file`);
    fs.renameSync(path.join(aside, name), path.join(dir, name));
  }
  for (const name of remove) fs.rmSync(path.join(dir, name), { recursive: name.endsWith("/") });
}

const visible = (dir) => filesOf(dir).filter((line) => !line.startsWith("."));
const asFiles = (files) => Object.keys(files).sort().map((name) => `${name} ${hash(files[name])}`);

test("a run killed outright once the earlier kit is aside leaves a folder the next run refuses, and the files moved back make it that kit again", async (t) => {
  const parent = tempParent(t);
  const dir = path.join(parent, "kit");
  const earlier = kitOf("earlier", ["logo-01.png"]);
  writeFiles(dir, earlier);
  // Killed right after the last of the earlier kit's files has gone aside.
  killedRun(parent, dir, kitOf("new", ["logo-01.png"]), { stage: "aside", count: Object.keys(earlier).length });
  assert.deepEqual(fs.readdirSync(dir).filter((name) => !name.startsWith(".")), [], "nothing of a kit in sight");
  // A run that went on would have left that kit hidden for good.
  const aside = refusedAfterKill(dir);
  // Moved back as the error says, they are the earlier kit, which the next
  // run replaces.
  moveBack(dir, aside);
  assert.deepEqual(visible(dir), asFiles(earlier));
  const next = startRun(dir, checkDir(dir));
  writeFiles(next.work, kitOf("next", ["logo-01.png"]));
  await saveRun(next, earlierOf(dir));
  discardRun(next);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "brand.json"), "utf8")).tag, "next");

  // Killed once every file of its own but brand.json has come in: the
  // refusal also names the pictures it brought in under names the earlier
  // kit has not, which moving the earlier files back would leave, and with
  // those removed the folder is the earlier kit again.
  const more = path.join(parent, "more");
  writeFiles(more, { ...earlier, "notes.txt": "mine" });
  const coming = kitOf("killed", ["logo-01.png", "logo-02.png", "logo-03.png"]);
  killedRun(parent, more, coming, { stage: "in", count: Object.keys(coming).length - 1 });
  const moreAside = refusedAfterKill(more, "logo-02.png and logo-03.png");
  // Moved back in two goes, the pictures first: the earlier kit's own
  // logo-01.png and card.png, back in the folder, are not that run's.
  for (const name of ["logo-01.png", "card.png"]) fs.renameSync(path.join(moreAside, name), path.join(more, name));
  refusedAfterKill(more, "logo-02.png and logo-03.png");
  moveBack(more, moreAside, ["logo-02.png", "logo-03.png"]);
  assert.deepEqual(visible(more), asFiles({ ...earlier, "notes.txt": "mine" }));
});

test("a run with --facts killed outright as its files move in: the refusal says where the earlier page texts go, and names the page texts and facts it brought in", (t) => {
  const parent = tempParent(t);
  const facts = (tag, pages) => ({ "FACTS.md": tag, "facts.json": JSON.stringify({ tag }), ...Object.fromEntries(pages.map((page) => [`pages/${page}.md`, `${tag} ${page}`])) });
  const coming = { ...kitOf("killed", ["logo-01.png", "logo-03.png"]), ...facts("killed", ["home", "about"]) };
  // Killed once every file of its own but brand.json has come in: its page
  // texts one by one into a pages folder that is there, or in one move.
  const count = Object.keys(coming).length - 1;
  // Over an earlier kit with facts, whose pages folder holds a file of the
  // user's: the earlier page texts wait in .earlier/pages, and go back into
  // the kit's pages, which holds that run's page texts by then.
  const withFacts = path.join(parent, "with-facts");
  const earlier = { ...kitOf("earlier", ["logo-01.png", "logo-02.png"]), ...facts("earlier", ["home", "pricing"]), "pages/mine.txt": "mine", "notes.txt": "mine" };
  writeFiles(withFacts, earlier);
  killedRun(parent, withFacts, coming, { stage: "in", count });
  const aside = refusedAfterKill(withFacts, "logo-03.png and pages/about.md", { pages: true });
  moveBack(withFacts, aside, ["logo-03.png", "pages/about.md"]);
  assert.deepEqual(visible(withFacts), [...asFiles(earlier), "pages/"].sort());

  // Over a kit without facts: that run's FACTS.md, facts.json and whole
  // pages folder are named, and .earlier holds files only, so they all go
  // back in one move.
  const without = path.join(parent, "without");
  const plain = { ...kitOf("earlier", ["logo-01.png", "logo-02.png"]), "notes.txt": "mine" };
  writeFiles(without, plain);
  killedRun(parent, without, coming, { stage: "in", count: count - 1 });
  const plainAside = refusedAfterKill(without, "FACTS.md, facts.json, logo-03.png and pages/");
  assert.equal(fs.existsSync(path.join(plainAside, "pages")), false, "no pages folder in .earlier");
  moveBack(without, plainAside, ["FACTS.md", "facts.json", "logo-03.png", "pages/"]);
  assert.deepEqual(visible(without), asFiles(plain));
});

test("a run killed as its files move into a folder that held no kit is refused by the files it left, and with those removed the folder is free", (t) => {
  const parent = tempParent(t);
  const dir = path.join(parent, "kit");
  fs.mkdirSync(dir);
  const coming = kitOf("killed", ["logo-01.png", "logo-02.png"]);
  // Killed after its first two moves: no earlier kit waits anywhere, so
  // there is none to name.
  killedRun(parent, dir, coming, { stage: "in", count: 2 });
  const left = fs.readdirSync(dir).filter((name) => !name.startsWith(".")).sort();
  assert.equal(left.length, 2, left.join(" "));
  assert.ok(!left.includes("brand.json"), "brand.json comes in last");
  const said = `${dir} holds no earlier brand kit, only what a run that did not finish putting its kit in place left there: ${left.join(" and ")}. Remove them and run again, or pick another folder with --out.`;
  const before = filesOf(dir);
  const cli = spawnSync(process.execPath, [CLI, "acme.example", "--out", dir], { encoding: "utf8", env: { ...process.env, CHROME_PATH: path.join(parent, "no-chrome") } });
  assert.equal(cli.status, 1, cli.stderr);
  assert.equal(cli.stderr, `easybrandkit: ${said}\n`);
  assert.deepEqual(filesOf(dir), before);
  // One file left to name.
  fs.rmSync(path.join(dir, left[1]));
  assert.throws(() => checkDir(dir), (err) => err.message.endsWith(`left there: ${left[0]}. Remove it and run again, or pick another folder with --out.`));
  fs.rmSync(path.join(dir, left[0]));
  assert.equal(checkDir(dir), null, "only the killed run's part folder and lock are left");
  // A file of someone else's is told as before, also next to a part folder.
  writeFiles(dir, { "notes.txt": "mine" });
  assert.throws(() => checkDir(dir), (err) => err.message === `${dir} is not empty and holds no earlier brand kit. Pick another folder with --out.`);
});

test("a run that started before its kit's folder was there and is killed as its files move in leaves the earlier kit in that folder, where the next run finds it", (t) => {
  const parent = tempParent(t);
  // Its part folder is made next to the kit's folder, and another run's kit
  // comes into that folder while the site is read.
  const earlier = kitOf("earlier", ["logo-01.png"]);
  const coming = kitOf("killed", ["logo-01.png", "logo-02.png"]);
  const out = path.join(parent, "out");
  fs.mkdirSync(out);
  const dir = path.join(out, "kit");
  for (const [stage, count, broughtIn] of [["aside", Object.keys(earlier).length, ""], ["in", Object.keys(coming).length - 1, "logo-02.png"]]) {
    fs.rmSync(dir, { recursive: true, force: true });
    killedRun(parent, dir, coming, { stage, count, earlier });
    assert.deepEqual(fs.readdirSync(out), ["kit"], `${stage}: nothing of the run's next to the kit's folder`);
    const aside = refusedAfterKill(dir, broughtIn);
    moveBack(dir, aside, broughtIn ? [broughtIn] : []);
    assert.deepEqual(visible(dir), asFiles(earlier), stage);
  }
});

test("the list of files a killed run brought in names nothing outside the kit's folder, and no file a kit does not write", (t) => {
  const parent = tempParent(t);
  const dir = path.join(parent, "kit");
  const part = path.join(dir, `.easybrandkit-part-${endedPid()}-0a1b2c3d`);
  writeFiles(part, { ".earlier/brand.json": kitOf("earlier", ["logo-01.png"])["brand.json"], ".coming": JSON.stringify(["../outside.txt", "pages/../../outside.txt", ".hidden", 7, "thesis.docx", "pages/draft.md", "logo-02.png", "pages/home.md"]) });
  writeFiles(dir, { "logo-02.png": "theirs", ".hidden": "x", "thesis.docx": "mine", "pages/draft.md": "mine", "pages/home.md": "theirs" });
  writeFiles(parent, { "outside.txt": "mine" });
  assert.throws(() => checkDir(dir), (err) => {
    assert.match(err.message, /, remove logo-02\.png and pages\/home\.md, which that run brought in too, and run again\.$/);
    return true;
  });
});

test("a part folder this user may list but not look into stays, and does not fail a run whose kit is in place", { skip: posixOnly || (process.getuid && process.getuid() === 0 && "root may look anywhere") }, async (t) => {
  const parent = tempParent(t);
  const gone = endedPid();
  const old = new Date(Date.now() - STALE - 60_000);
  // Left by a run killed outright, by another user whose umask lets this one
  // list it but not open it, or made so since.
  const shut = [];
  const leave = (folder) => {
    const at = path.join(folder, `.easybrandkit-part-${gone}-0a1b2c3d`);
    writeFiles(at, { "logo-01.png": "half" });
    for (const file of [path.join(at, "logo-01.png"), at]) fs.utimesSync(file, old, old);
    fs.chmodSync(at, 0o644);
    shut.push(at);
    return at;
  };
  // Inside a kit's folder, and next to a folder a run makes.
  const dir = path.join(parent, "kit");
  writeFiles(dir, kitOf("earlier", ["logo-01.png"]));
  const fresh = path.join(parent, "fresh", "acme");
  const cases = [[dir, leave(dir)], [fresh, leave(path.dirname(fresh))]];
  try {
    for (const [at, kept] of cases) {
      const run = startRun(at, checkDir(at));
      writeFiles(run.work, kitOf("new", ["logo-01.png"]));
      await saveRun(run, earlierOf(at));
      discardRun(run);
      assert.equal(JSON.parse(fs.readFileSync(path.join(at, "brand.json"), "utf8")).tag, "new", at);
      assert.ok(fs.existsSync(kept), `${kept} stays`);
    }
  } finally {
    for (const at of shut) fs.chmodSync(at, 0o755);
  }
});

test("an error never names the part folder, and a full disk is told as the kit's or as the temp folder's", (t) => {
  const parent = tempParent(t);
  const dir = path.join(parent, "kit");
  writeFiles(dir, EARLIER);
  const run = startRun(dir, checkDir(dir));
  t.after(() => discardRun(run));
  const failed = (code, at) => Object.assign(new Error(`${code}: it failed, open '${at}'`), { code, syscall: "open", path: at });
  // A file the run could not write in its part folder is named in the kit's.
  assert.equal(toldPlainly(failed("EIO", path.join(run.work, "BRAND.md")), run).message, `EIO: it failed, open '${path.join(dir, "BRAND.md")}'`);
  const temp = path.resolve(os.tmpdir());
  const variable = process.platform === "win32" ? "TEMP" : "TMPDIR";
  for (const code of ["ENOSPC", "EDQUOT"]) {
    // A write, which names no path, and a file in the part folder: the kit's disk.
    const kitDisk = `The disk has no room left for the new kit (${code}).`;
    assert.equal(toldPlainly(Object.assign(new Error(`${code}: no space left on device, write`), { code, syscall: "write" }), run).message, kitDisk);
    assert.equal(toldPlainly(failed(code, path.join(run.work, "logo-01.png")), run).message, kitDisk);
    // The browser's profile in the temp folder, which here holds the kit's
    // folder too.
    const full = code === "ENOSPC" ? `The disk that holds the temp folder, ${temp}, is full (ENOSPC).` : `This user has no room left on the disk that holds the temp folder, ${temp} (EDQUOT).`;
    assert.equal(toldPlainly(failed(code, path.join(path.resolve(os.tmpdir()), "easybrandkit-chrome-XXXXXX")), run).message, `${full} Free some space on it, or set ${variable} to a folder on another disk.`);
  }
  // Anywhere else, the error is told as it is.
  const other = failed("ENOSPC", path.join(path.parse(temp).root, "easybrandkit-elsewhere", "file"));
  assert.equal(toldPlainly(other, run), other);
});

test("a disk that fills up as the new kit goes in is told as full, not as a file that could not be moved", async (t) => {
  const parent = tempParent(t);
  const dir = path.join(parent, "kit");
  writeFiles(dir, EARLIER);
  const before = filesOf(dir);
  const full = (code, syscall, at) => Object.assign(new Error(`${code}: no space left on device, ${syscall} '${at}'`), { code, syscall, path: at });
  const said = { ENOSPC: "the disk is full (ENOSPC)", EDQUOT: "this user has no room left on the disk (EDQUOT)" };
  for (const code of ["ENOSPC", "EDQUOT"]) {
    // No room for the lock, or for the folder the earlier kit's files go
    // aside into: nothing has moved yet.
    for (const [method, syscall, name] of [["openSync", "open", LOCK], ["mkdirSync", "mkdir", ".earlier"]]) {
      const real = fs[method];
      const mock = t.mock.method(fs, method, function (at, ...rest) {
        if (path.basename(String(at)) === name) throw full(code, syscall, at);
        return real.call(this, at, ...rest);
      });
      const run = startRun(dir, checkDir(dir));
      writeFiles(run.work, FRESH);
      await assert.rejects(saveRun(run, earlierOf(dir)), (err) => err instanceof SaveError && err.message === `The new kit could not be put in ${dir}: ${said[code]}. The kit already there is as it was.`);
      mock.mock.restore();
      discardRun(run);
      assert.deepEqual(filesOf(dir), before, `${code}: ${name}`);
    }
    // No room for a new folder's name in the folder above it.
    const fresh = path.join(parent, `new-${code}`);
    const run = startRun(fresh, checkDir(fresh));
    writeFiles(run.work, FRESH);
    const rename = fs.renameSync;
    const mock = t.mock.method(fs, "renameSync", function (from, to) {
      if (to === fresh) throw full(code, "rename", from);
      return rename.call(this, from, to);
    });
    await assert.rejects(saveRun(run, earlierOf(fresh)), (err) => err instanceof SaveError && err.message === `The new kit could not be put in ${fresh}: ${said[code]}. Nothing there was changed.`);
    mock.mock.restore();
    discardRun(run);
  }
  assert.deepEqual(fs.readdirSync(parent), ["kit"]);
});

test("the CLI says what a failed run leaves, on the error's own line, and --help says it too", (t) => {
  const parent = tempParent(t);
  const dir = path.join(parent, "kit");
  writeFiles(dir, EARLIER);
  const before = filesOf(dir);
  const env = { ...process.env, CHROME_PATH: path.join(parent, "no-chrome") };
  const cli = (...args) => spawnSync(process.execPath, [CLI, "acme.example", ...args], { encoding: "utf8", env });
  const failed = cli("--out", dir);
  assert.equal(failed.status, 1);
  const none = `No Chrome, Chromium, Edge or Brave found: CHROME_PATH is ${path.join(parent, "no-chrome")}, and there is nothing there. Point CHROME_PATH at the program of a Chrome, Chromium, Edge or Brave that runs, or unset it.`;
  const said = `${none} The kit already in ${dir} is as it was.`;
  assert.equal(failed.stderr, `easybrandkit: ${said}\n`);
  assert.deepEqual(filesOf(dir), before);
  const json = cli("--out", dir, "--json");
  assert.equal(json.status, 1);
  assert.deepEqual(JSON.parse(json.stdout), { ok: false, error: said });
  const fresh = cli("--out", path.join(parent, "new", "acme"));
  assert.equal(fresh.status, 1);
  assert.equal(fresh.stderr, `easybrandkit: ${none}\n`);
  assert.deepEqual(fs.readdirSync(parent), ["kit"]);
  // A file, a folder below a file, and one below a link to nothing are no
  // folders, and a link itself, also written with a slash at its end, is
  // written to by no run, wherever it leads.
  const notes = path.join(dir, "notes.txt");
  for (const out of [notes, path.join(notes, "kit"), path.join(notes, "kit", "deeper")]) {
    const file = cli("--out", out);
    assert.equal(file.status, 1);
    assert.equal(file.stderr, `easybrandkit: ${notes} is a file, not a folder. Pick a folder with --out.\n`);
  }
  fs.symlinkSync(path.join(parent, "nowhere", "real"), path.join(parent, "dangling"), "junction");
  for (const out of [path.join(parent, "dangling"), `${path.join(parent, "dangling")}${path.sep}`]) {
    const link = cli("--out", out);
    assert.equal(link.status, 1);
    assert.equal(link.stderr, `easybrandkit: Cannot write to ${cut(out)}: ${LINKED}.\n`);
  }
  const below = cli("--out", path.join(parent, "dangling", "kit"));
  assert.equal(below.status, 1);
  assert.equal(below.stderr, `easybrandkit: ${path.join(parent, "dangling")} is a link to ${path.join(parent, "nowhere", "real")}, which is not there. Pick a folder with --out.\n`);
  // Two links that lead to each other.
  if (process.platform !== "win32") {
    fs.symlinkSync("loop-b", path.join(parent, "loop-a"));
    fs.symlinkSync("loop-a", path.join(parent, "loop-b"));
    // On the way to the folder.
    for (const out of [path.join(parent, "loop-a", "x"), path.join(parent, "loop-a", "x", "y")]) {
      const loop = cli("--out", out);
      assert.equal(loop.status, 1);
      assert.equal(loop.stderr, `easybrandkit: ${path.join(parent, "loop-a")} is a link that does not lead to a folder. Pick a folder with --out.\n`);
    }
  }
  assert.deepEqual(filesOf(dir), before);
  const help = spawnSync(process.execPath, [CLI, "--help"], { encoding: "utf8" });
  assert.match(help.stdout, /\nAn address that answers with an HTTP error \(400 or above\), also after a\nredirect, or that moves on to a page that cannot be opened or to a blank\npage, gets no kit: the run fails and says which address answered what\. When\nthe page that fails is one the kit chose to read, the home page of a deeper\naddress or the website a store listing names, the run goes on with what it\nhas and says so in the kit's notes\. It fails instead when it has used up its\n--timeout on that page, or when none of a listing's pictures could be\ndownloaded either\.\n/);
  assert.match(help.stdout, /\nThe new kit takes the place of an earlier one in the folder only once the\nrun has ended well\. A run that fails, is refused, or is stopped with Ctrl-C\nor a kill leaves the folder as it was, and a folder it would have made is\nnot made\. A run killed outright, as kill -9, taskkill \/F or a power cut do,\ncan leave a hidden \.easybrandkit-part- folder in the folder or next to it,\nand the browser's profile and its own folders in the temp folder; the\nREADME says what is left and what removes it\.\n/);
  // The browser ends once the kit's process is gone, as its pipe closes.
  assert.doesNotMatch(help.stdout, /browser running/);
  // Which addresses the kit opens, and a site's mailto: held where it can be.
  assert.match(help.stdout, /\nThe address given is opened whatever its host and port, and so are the pages\non its scheme, host and port, and https on the host and port of an http\naddress given\. The host given is its own name: on its port, localhost,\n127\.0\.0\.1 and \[::1\] are the host given where it is one of them and they\nreach an address of it, and no other name is, though it lead to the same\naddress, a name under localhost included\. A site that moves on to another of\nits names that the kit does not open, as below, stops the run there, and is\nread when given that name\. An http address is asked for over http, unless\nthe browser takes its name only over https, as every \.dev and \.app name,\nand the page read for the brand, when it is one on port 80 that gives no\nanswer, is read over https on port 443 in its place, as an address the kit\nwas not given\. Any other address the kit opens, as a page it chose, each hop\nof a redirect, a page's own move, a frame or a window it opens and\nrobots\.txt with --facts, is opened only on port 80 or 443, and only when\nevery address the kit's own lookup finds for its name is on the public\ninternet and none is this machine's own, as its system lists them, or on\nthe IPv6 network of one: a name it cannot look up is not opened, nor a name\nunder \.local or of one label, which it does not look up, nor an address it\ncannot read itself, as one whose host has a label of broken punycode\n\(xn--a\), which the browser reads\.\nWith --named-by, the site given is such an address too\./);
  assert.match(help.stdout, /\nWith --named-by, the site given is such an address too\. Every request the\nbrowser sends as the kit starts it, a page's pictures, scripts and data and\nthe browser's own among them, goes through a proxy of the kit's own on\n127\.0\.0\.1, which holds it to the same rule, so the browser needs to connect\nto 127\.0\.0\.1\. What it asks of update\.googleapis\.com, where Chrome's own\nreports go, ends inside it, and no address on that host is opened, the\naddress given included\. Before any page is opened, a browser that sends the\nkit's test requests past that proxy, or whose WebRTC sends UDP, is not\nused\. The README names what that check does not tell: a Chrome policy for a\nDNS over HTTPS server at 127\.0\.0\.1, a managed one for WebRTC on some sites\nalone, and a program that starts the browser with switches that send some\nhosts past the proxy or with a --host-resolver-rules of its own\. A proxy\nthe system or a setting such as HTTPS_PROXY names is not used\.\n/);
  assert.match(help.stdout, /MAKERSMCP_REFUSE_ADDRESSES,\s+a\s+comma\s+list\s+of\s+IP\s+addresses\s+and\s+ranges\s+such\s+as\s+10\.0\.0\.0\/8,\s+refuses\s+those\s+for\s+every\s+address\s+opened\s+and\s+every\s+request\s+the\s+kit\s+or\s+its\s+proxy\s+makes,\s+the\s+one\s+given\s+included\.\n/);
  assert.doesNotMatch(help.stdout, /says it got from elsewhere/);
  // A site another source named is not the address given.
  assert.match(help.stdout, /\n  --named-by <url> the site was named by the page at this address, as a\n/);
  assert.match(help.stdout, /\nWith --named-by, the site given is such an address too\./);
  assert.match(help.stdout, /\nA page's own move to an address that is not a web address, such as mailto:,\nis cancelled before the browser hands it to a program of this machine\. On\nLinux the browser also starts with no display and a session bus where\nnothing listens: DISPLAY is unset, and WAYLAND_DISPLAY and the bus's address\nname sockets in its throwaway profile that are never made\. Stand-ins come\nfirst on its PATH for the programs it hands such an address to\. The README\nsays what holds on macOS and Windows\.\n/);
  assert.match(help.stdout, /\nto pick the browser, by its whole path or a name on PATH; a path that is not\nwhole, as \.\/chrome, is refused\. On PATH, only the folders it gives as whole\npaths are looked in\. A program CHROME_PATH names that starts the browser has\nto hand it file descriptors 3 and 4, its pipe to easybrandkit\. One that\ncannot be started stops the run before any work and says why\.\n/);
});

test("output that cannot be written makes the CLI exit 1 and say so, while a reader that has gone does not", { skip: !fs.existsSync("/dev/full") && "no /dev/full" }, async (t) => {
  const full = fs.openSync("/dev/full", "w");
  t.after(() => fs.closeSync(full));
  for (const [arg, what] of [["--version", "The version"], ["--help", "The help"]]) {
    const run = spawnSync(process.execPath, [CLI, arg], { encoding: "utf8", stdio: ["ignore", full, "pipe"] });
    assert.equal(run.status, 1, arg);
    assert.equal(run.stderr, `easybrandkit: ${what} could not be printed (ENOSPC).\n`);
  }
  const child = spawn(process.execPath, [CLI, "--help"], { stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.destroy();
  let said = "";
  child.stderr.on("data", (chunk) => (said += chunk));
  const [code] = await once(child, "close");
  assert.equal(code, 0, said);
  assert.equal(said, "");
});

test("a folder this user may not write in is told plainly, without the part folder's name", { skip: posixOnly || (process.getuid && process.getuid() === 0 && "root may write anywhere") }, (t) => {
  const parent = tempParent(t);
  const dir = path.join(parent, "kit");
  const shut = path.join(parent, "shut");
  writeFiles(dir, EARLIER);
  fs.mkdirSync(shut);
  const before = filesOf(dir);
  fs.chmodSync(dir, 0o555);
  fs.chmodSync(shut, 0o555);
  try {
    const env = { ...process.env, CHROME_PATH: path.join(parent, "no-chrome") };
    const cli = (out) => spawnSync(process.execPath, [CLI, "acme.example", "--out", out], { encoding: "utf8", env });
    const kit = cli(dir);
    assert.equal(kit.status, 1);
    assert.equal(kit.stderr, `easybrandkit: This user may not write in ${cut(dir)} (EACCES). Pick a folder you can write in with --out. The kit already in ${dir} is as it was.\n`);
    // A folder that is not to be written in has a long path itself, too, but
    // not one of the 1024 bytes macOS does not take.
    const deep = path.join(shut, ...Array(3).fill("d".repeat(199)));
    fs.chmodSync(shut, 0o755);
    fs.mkdirSync(deep, { recursive: true });
    for (const at of [deep, shut]) {
      fs.chmodSync(at, 0o555);
      const made = cli(path.join(at, "a", "kit"));
      assert.equal(made.status, 1);
      assert.equal(made.stderr, `easybrandkit: This user may not write in ${cut(at)} (EACCES), so ${cut(path.join(at, "a", "kit"))} cannot be made there. Pick a folder you can write in with --out.\n`);
      fs.chmodSync(at, 0o755);
    }
    fs.rmSync(path.join(shut, "d".repeat(199)), { recursive: true });
    assert.deepEqual(filesOf(dir), before);
    assert.deepEqual(fs.readdirSync(shut), []);
  } finally {
    fs.chmodSync(dir, 0o755);
    fs.chmodSync(shut, 0o755);
  }
});

test("a folder this user may not open or read is told plainly, and so is one below it", { skip: posixOnly || (process.getuid && process.getuid() === 0 && "root may read anywhere") }, (t) => {
  const parent = tempParent(t);
  // A kit's folder this user may list but not open, one it may open but not
  // list, and one with a folder below it.
  const kit = path.join(parent, "kit");
  const unread = path.join(parent, "unread");
  const shut = path.join(parent, "shut");
  writeFiles(kit, EARLIER);
  writeFiles(unread, EARLIER);
  writeFiles(shut, { "inner/notes.txt": "mine" });
  const before = [kit, unread, shut].map((dir) => filesOf(dir));
  const modes = [[kit, 0o600], [unread, 0o300], [shut, 0o600]];
  for (const [dir, mode] of modes) fs.chmodSync(dir, mode);
  try {
    const env = { ...process.env, CHROME_PATH: path.join(parent, "no-chrome") };
    const cli = (out) => spawnSync(process.execPath, [CLI, "acme.example", "--out", out], { encoding: "utf8", env });
    const pick = "Pick a folder you can write in with --out.";
    for (const [out, said] of [
      [kit, `This user may not open ${kit} (EACCES). ${pick}`],
      [unread, `This user may not read ${unread} (EACCES). ${pick}`],
      [path.join(shut, "inner", "kit"), `This user may not open ${shut} (EACCES). ${pick}`],
    ]) {
      const run = cli(out);
      assert.equal(run.status, 1, out);
      assert.equal(run.stderr, `easybrandkit: ${said}\n`);
    }
  } finally {
    for (const [dir] of modes) fs.chmodSync(dir, 0o755);
  }
  assert.deepEqual([kit, unread, shut].map((dir) => filesOf(dir)), before);
});

// Whether a process has ended, a zombie too.
function ended(pid) {
  if (process.platform === "linux") {
    try {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8");
      return /^[ZX]/.test(stat.slice(stat.lastIndexOf(")") + 2));
    } catch {
      return true;
    }
  }
  try {
    process.kill(pid, 0);
    return false;
  } catch {
    return true;
  }
}

test("an error that nothing catches still leaves the folder as it was and ends the browser", { skip: posixOnly || partedTemp }, async (t) => {
  const parent = tempParent(t);
  const dir = path.join(parent, "kit");
  writeFiles(dir, EARLIER);
  const before = filesOf(dir);
  // A browser that never answers, and an error thrown from a timer once the
  // run's part folder is there.
  const chrome = path.join(parent, "chrome");
  const pidFile = path.join(parent, "chrome.pid");
  fs.writeFileSync(chrome, `#!/bin/sh\necho $$ > ${sh(pidFile)}\nexec sleep 30\n`, { mode: 0o755 });
  const boom = path.join(parent, "boom.js");
  fs.writeFileSync(
    boom,
    [
      'const fs = require("fs");',
      "const mkdir = fs.mkdirSync;",
      "fs.mkdirSync = function (at, ...rest) {",
      "  const made = mkdir.call(this, at, ...rest);",
      '  if (/\\.easybrandkit-part-/.test(String(at))) setTimeout(() => { throw new Error("thrown from a timer"); }, 500);',
      "  return made;",
      "};",
      "",
    ].join("\n"),
  );
  const child = spawn(process.execPath, ["--require", boom, CLI, "acme.example", "--out", dir], { env: { ...process.env, CHROME_PATH: chrome }, stdio: ["ignore", "ignore", "pipe"] });
  let said = "";
  child.stderr.on("data", (chunk) => (said += chunk));
  const [code] = await once(child, "close");
  assert.equal(code, 1, said);
  assert.match(said, /Error: thrown from a timer/);
  assert.deepEqual(filesOf(dir), before);
  const pid = Number(fs.readFileSync(pidFile, "utf8"));
  for (let waited = 0; waited < 2_000 && !ended(pid); waited += 50) await new Promise((resolve) => setTimeout(resolve, 50));
  assert.ok(ended(pid), "the browser was ended");
});
