"use strict";

// The hidden folder a run works in, when its name comes to stand for
// something else while the run goes on, as it can where others may write in
// the folder around it. Each run here is gone through once for every call of
// node:fs it makes: right before that call the folder is given another name,
// and a folder of the user's, or a link to one, takes its place. Whichever
// call it is, the user's folder keeps every file as it was and gets none, what
// the run made is gone, and the kit's folder holds the whole new kit when the
// run ended well, and the whole earlier one when it did not. With the hidden
// folder held open, as on Linux, and by names alone, as on other systems. The
// folder a run was started in and the folders around the kit's are gone through
// in the same way.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");
const { startRun, discardRun, saveRun, wayTo, dropNew, sweep, removedFrom, toldPlainly, STALE } = require("../skills/easybrandkit/scripts/lib/run");
const { checkDir } = require("../skills/easybrandkit/scripts/lib/folder");
const { prepareDir } = require("../skills/easybrandkit/scripts/lib/kit");

const PART_NAME = /^\.easybrandkit-part-\d+-[0-9a-f]{8}$/;

// The calls of node:fs that take a path, as they are.
const real = Object.fromEntries(Object.entries(fs).filter(([name, call]) => name.endsWith("Sync") && typeof call === "function" && !/^(f(chmod|chown|datasync|stat|sync|truncate|utimes)|close|readv?|writev?)Sync$/.test(name)));

const root = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "ebk-hold-"));
test.after(() => fs.rmSync(root, { recursive: true, force: true }));
// Node.js loads what rmSync works with when it is first called, with the calls
// as they are then, which are not to be those that watched() puts there.
fs.mkdirSync(path.join(root, "first"));
fs.rmSync(path.join(root, "first"), { recursive: true });

function writeFiles(dir, files) {
  for (const [file, body] of Object.entries(files)) {
    real.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    real.writeFileSync(path.join(dir, file), body);
  }
}

// Every file, folder and link in dir, each file with its words; null when
// there is no dir.
function filesOf(dir, rel = "") {
  if (!fs.existsSync(dir)) return null;
  const found = {};
  for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const name = path.posix.join(rel, entry.name);
    if (entry.isDirectory()) Object.assign(found, { [name]: "a folder" }, filesOf(dir, name));
    else found[name] = entry.isSymbolicLink() ? "a link" : fs.readFileSync(path.join(dir, name), "utf8");
  }
  return found;
}

// A folder made as private and as old, with all in it, as one that a killed
// run left has to be before a later run removes it.
function aged(dir) {
  const old = new Date(Date.now() - STALE - 60_000);
  const age = (at) => {
    if (fs.statSync(at).isDirectory()) for (const name of fs.readdirSync(at)) age(path.join(at, name));
    fs.utimesSync(at, old, old);
  };
  fs.chmodSync(dir, 0o700);
  age(dir);
  return dir;
}

const kitOf = (words, logos) => ({
  "brand.json": JSON.stringify({ version: 1, words, logos: logos.map((file) => ({ file })) }),
  ...Object.fromEntries(logos.map((file) => [file, words])),
  "pages/home.md": words,
});
const EARLIER = { ...kitOf("old", ["logo-01.png"]), "pages/mine.txt": "mine" };
const FRESH = kitOf("new", ["logo-01.png"]);
// The user's own folder: a file under a name no run gives, and some under
// names a run gives in a folder of its own.
const MINE = Object.fromEntries(["diary.txt", "brand.json", "logo-01.png", "pages/home.md", ".earlier/brand.json", ".new/logo-01.png"].map((file) => [file, "mine"]));

// What the kit's folder holds with the earlier kit in it, and with the new
// one, alone or where the earlier one was.
const pages = { pages: "a folder" };
const KEPT = { ...pages, ...EARLIER };
const NEW = { ...pages, ...FRESH };
const REPLACED = { ...NEW, "pages/mine.txt": "mine" };

// Does work with node:fs watched. From when the hidden folder has been made,
// the second one where which is 2, or from the start for the one given, each
// call that names a path in home, or a folder held open, counts, and right
// before the one with the number change that folder gets another name, away or
// moved beside it, and mine, or a link to it, takes its place. Without open, no
// folder can be held open. The calls from the change on are kept in after. A
// run can make a call less than one like it before, as links.js keepOpen() opens
// no folder whose number it has open already: where the change so never came,
// away is empty.
async function watched({ home, hidden, which, change, mine, link, open, away }, work) {
  const seen = { calls: 0, hidden, away: "", after: [] };
  let made = 0;
  const counts = (at) => typeof at === "string" && (at.startsWith("/proc/self/fd/") || at === home || at.startsWith(home + path.sep));
  for (const name of Object.keys(real)) {
    const call = (...args) => {
      if (name === "openSync" && !open && args[1] & fs.constants.O_DIRECTORY) throw Object.assign(new Error("EMFILE: too many open files, open"), { code: "EMFILE", syscall: "open" });
      if (seen.hidden && args.slice(0, 2).some(counts) && ++seen.calls === change) {
        seen.away = away || path.join(path.dirname(seen.hidden), "moved");
        // Not there any more once the run has removed it.
        if (real.existsSync(seen.hidden)) real.renameSync(seen.hidden, seen.away);
        if (link) real.symlinkSync(mine, seen.hidden, "junction");
        else real.renameSync(mine, seen.hidden);
      }
      if (seen.away) seen.after.push([name, ...args.filter((arg) => typeof arg === "string")]);
      const given = real[name](...args);
      if (name === "mkdirSync" && !seen.hidden && PART_NAME.test(path.basename(args[0])) && ++made === which) seen.hidden = args[0];
      return given;
    };
    fs[name] = Object.assign(call, real[name]);
  }
  try {
    seen.said = (await work(seen)) || "";
  } finally {
    Object.assign(fs, real);
  }
  return seen;
}

// The user's folder or a link to it, with the hidden folder held open or by
// names alone: all four, or two that have each once.
const WAYS = [[false, true], [true, true], [false, false], [true, false]].map(([link, open]) => ({ link, open: open && process.platform === "linux" }));
const TWO = WAYS.slice(1, 3);

// Goes through every call that work makes for a kit in dir, in each way, and
// gives what it said, each once, with HOME for the folder dir is in. ready
// makes what is there before it, and gives the hidden folder when that is
// there already. holds gives what dir is to hold after it, null for no folder.
// work may call what it is given where it goes on in another way than a run
// gone through before it, and the calls up to there are not gone through again.
async function throughCalls({ ways = WAYS, ready, work, holds, which = 1 }) {
  const told = new Set();
  for (const { link, open } of ways) {
    const home = fs.mkdtempSync(path.join(root, "home-"));
    const [dir, mine] = [path.join(home, "kit"), path.join(home, "mine")];
    writeFiles(mine, MINE);
    aged(mine);
    const before = filesOf(mine);
    for (let change = 0, calls = 0, from = 1; change <= calls; change = Math.max(change + 1, from)) {
      const hidden = (ready && ready(dir)) || "";
      const seen = await watched({ home, hidden, which, change, mine, link, open }, (now) => work(dir, () => (now.from = now.calls + 1)));
      if (!change) ({ calls, from = 1 } = seen);
      const here = `${open ? "held open" : "by names"}, ${link ? "a link" : "a folder"} at call ${change} of ${calls}, ${seen.said || "ended well"}`;
      assert.deepEqual(filesOf(change && !link ? seen.hidden : mine), before, `the user's folder, ${here}`);
      if (!change) assert.equal(fs.existsSync(seen.hidden), false, `the hidden folder, ${here}`);
      else if (link) assert.equal(fs.lstatSync(seen.hidden).isSymbolicLink(), true, `the link, ${here}`);
      // An empty folder may stay under the other name, and what is in one that
      // this run did not make.
      if (!hidden && fs.existsSync(seen.away)) assert.deepEqual(filesOf(seen.away), {}, `the hidden folder, ${here}`);
      // Out of the way, before what is left is looked at.
      if (change && !link) fs.renameSync(seen.hidden, mine);
      else fs.rmSync(seen.hidden, { force: true });
      fs.rmSync(path.join(path.dirname(seen.hidden), "moved"), { recursive: true, force: true });
      assert.deepEqual(filesOf(dir), holds(seen.said), `the kit's folder, ${here}`);
      assert.deepEqual(fs.readdirSync(home).filter((name) => name !== "kit"), ["mine"], `beside the kit's folder, ${here}`);
      if (seen.said) told.add(seen.said.replaceAll(dir, "DIR").replaceAll(home, "HOME"));
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  return [...told].sort();
}

const notMoved = () => Object.assign(new Error("EIO: i/o error, rename"), { code: "EIO", syscall: "rename" });

// A run that puts a kit in dir as the kit goes through one, with words in
// place of pictures. It fails once its files are made (fails), or the earlier
// kit comes to dir only then (comes), or the last of its files does not go in
// (back), for which reached is called. moving is asked before each other move
// of a file. With its files made, drops takes them out again, and linked puts
// a link to that folder in the place of the run's own. Gives what it says when
// it does not end well.
async function make(dir, { fails, comes, back, reached = () => {}, moving = () => {}, drops, linked } = {}) {
  const rename = fs.renameSync;
  const way = wayTo(dir);
  let run = null;
  try {
    run = startRun(dir, checkDir(dir, { way }), way);
    fs.mkdirSync(path.join(run.work, "pages"));
    for (const [file, body] of Object.entries(FRESH)) fs.writeFileSync(path.join(run.work, file), body, { flag: "wx" });
    if (fails) throw new Error("the site sent nothing");
    if (comes) writeFiles(dir, EARLIER);
    if (linked) {
      real.renameSync(run.work, `${run.work}-was`);
      real.symlinkSync(linked, run.work, "junction");
    }
    if (drops) dropNew(run, []);
    fs.renameSync = (from, to) => {
      if (back && to === path.join(dir, "brand.json") && path.dirname(from) === run.work) {
        reached();
        throw notMoved();
      }
      moving(from, to);
      return rename(from, to);
    };
    await saveRun(run, () => checkDir(dir, { saving: true, way }) || []);
    return "";
  } catch (err) {
    const removed = run && removedFrom(run);
    if (removed && err.syscall) return removed.said;
    return run ? toldPlainly(err, run).message : err.message;
  } finally {
    Object.assign(fs, { renameSync: rename });
    if (run) discardRun(run);
  }
}

const earlier = (dir) => writeFiles(dir, EARLIER);
const NOT_MADE = "No folder could be made in DIR (something else took the place of the folder made there). Pick a folder you can write in with --out.";
const NOT_MADE_HOME = "No folder could be made in HOME (something else took the place of the folder made there), so DIR cannot be made there. Pick a folder you can write in with --out.";
const NOT_SAVED = "Something else took the place of the hidden folder the new kit was made in, so no kit was saved.";
const NOT_PUT = "The new kit could not be put in DIR: something else took the place of the hidden folder it was made in.";
const AS_IT_WAS = "The kit already there is as it was.";

test("a run over an earlier kit, with something else in the place of its hidden folder from any of its calls on, touches nothing there and leaves one whole kit", async () => {
  const told = await throughCalls({ ready: earlier, work: (dir) => make(dir), holds: (said) => (said ? KEPT : REPLACED) });
  assert.deepEqual(told, [NOT_MADE, NOT_SAVED, `${NOT_PUT} ${AS_IT_WAS}`]);
});

test("so does one that fails, and one whose files go back", async () => {
  const failed = await throughCalls({ ready: earlier, work: (dir) => make(dir, { fails: true }), holds: () => KEPT });
  assert.deepEqual(failed, [NOT_MADE, NOT_SAVED, "the site sent nothing"]);
  const back = await throughCalls({ ready: earlier, work: (dir, reached) => make(dir, { back: true, reached }), holds: () => KEPT });
  assert.deepEqual(back, [`The new kit could not be put in DIR: brand.json could not be moved (EIO). ${AS_IT_WAS}`, `${NOT_PUT} ${AS_IT_WAS}`]);
});

test("so does one that makes its kit's folder, and one whose kit's folder comes there while it works, with either of its hidden folders", async () => {
  const made = await throughCalls({ ways: TWO, work: (dir) => make(dir), holds: (said) => (said ? null : NEW) });
  assert.deepEqual(made, [NOT_MADE_HOME, NOT_SAVED, `${NOT_PUT} Nothing there was changed.`]);
  const first = await throughCalls({ ways: TWO, work: (dir) => make(dir, { comes: true }), holds: (said) => (!said ? REPLACED : said.includes("could not be put") ? KEPT : null) });
  assert.deepEqual(first, [NOT_MADE_HOME, NOT_SAVED, `${NOT_PUT} Nothing there was changed.`]);
  const second = await throughCalls({ ways: TWO, work: (dir) => make(dir, { comes: true }), holds: (said) => (said ? KEPT : REPLACED), which: 2 });
  assert.deepEqual(second, [NOT_SAVED, "The new kit could not be put in DIR: something else took the place of the folder made there. Nothing there was changed.", `${NOT_PUT} ${AS_IT_WAS}`]);
});

test("the hidden folder of a killed run, with something else in its place from any call of its removal on: nothing there is touched", async () => {
  const pid = spawnSync(process.execPath, ["-p", "process.pid"], { encoding: "utf8" }).stdout.trim();
  const ready = (dir) => {
    writeFiles(dir, EARLIER);
    const hidden = path.join(dir, `.easybrandkit-part-${pid}-0a1b2c3d`);
    writeFiles(hidden, { ".work-0123456789abcdef/logo-01.png": "half" });
    return aged(hidden);
  };
  const s = fs.statSync(root);
  assert.deepEqual(await throughCalls({ ready, work: (dir) => sweep(dir, { dev: s.dev, uid: s.uid, mode: 0o700 }), holds: () => KEPT }), []);
});

// What SKILL.md quotes to the assistant that reads such a line.
const SKILL = fs.readFileSync(path.join(__dirname, "..", "skills", "easybrandkit", "SKILL.md"), "utf8");
const ANOTHER = "another folder came in its place while the run worked";

test("the kit's own folder, with something else in its place from any call of a run on: nothing there is touched, and each file of the earlier kit is in its folder or in the hidden one there", async () => {
  const told = new Set();
  for (const { link, open } of TWO) {
    const home = fs.mkdtempSync(path.join(root, "home-"));
    const [dir, mine] = [path.join(home, "kit"), path.join(home, "mine")];
    writeFiles(mine, MINE);
    const before = filesOf(mine);
    for (let change = 0, calls = 0; change <= calls; change += 1) {
      writeFiles(dir, EARLIER);
      const seen = await watched({ home, hidden: dir, change, mine, link, open }, () => make(dir, { back: true }));
      if (!change) calls = seen.calls;
      const here = `${link ? "a link" : "a folder"} at call ${change} of ${calls}, ${seen.said}`;
      assert.deepEqual(filesOf(seen.away && !link ? dir : mine), before, `the user's folder, ${here}`);
      const there = Object.entries(filesOf(seen.away || dir));
      for (const [file, words] of Object.entries(EARLIER)) assert.ok(there.some(([name, body]) => body === words && (name === file || name.endsWith(`/.earlier/${file}`))), `${file}, ${here}`);
      told.add(String(seen.said));
      if (seen.away && !link) fs.renameSync(dir, mine);
      for (const at of [dir, seen.away || dir]) fs.rmSync(at, { recursive: true, force: true });
    }
  }
  assert.ok([...told].some((words) => words.includes(ANOTHER)), [...told].join("\n"));
  assert.ok(SKILL.includes(`\`${ANOTHER}\``), ANOTHER);
});

test("a folder on the way that is moved, or another in its place, while the site is read is what the run tells of, not the hidden folder that went with it, and no kit is said to be there as it was", async () => {
  const said = async (change) => {
    const home = fs.mkdtempSync(path.join(root, "home-"));
    const [project, away] = ["project", "away"].map((name) => path.join(home, name));
    writeFiles(path.join(project, KIT_AT), EARLIER);
    return inProject(project, async () => {
      const way = wayTo(KIT_AT);
      const run = startRun(KIT_AT, checkDir(KIT_AT, { way }), way);
      fs.renameSync(...change(project, away));
      if (!fs.existsSync(path.join(project, KIT_AT))) writeFiles(path.join(project, KIT_AT), EARLIER);
      const told = removedFrom(run);
      discardRun(run);
      return told;
    });
  };
  // The kit's own folder, and the one the run was started in.
  for (const [change, words] of [[(project, away) => [path.join(project, KIT_AT), away], ANOTHER], [(project, away) => [project, away], MOVED]]) {
    assert.deepEqual(await said(change), { said: `The new kit was not put in ${KIT_AT}: ${words}. Nothing there was changed.`, earlier: false });
  }
  // And the folders the run made on that way are left where they are by then.
  const home = fs.mkdtempSync(path.join(root, "home-"));
  const [project, away] = ["project", "away"].map((name) => path.join(home, name));
  fs.mkdirSync(project);
  await inProject(project, async () => {
    const run = startRun(path.join(KIT_AT, "deeper"), null);
    fs.renameSync("brand", away);
    fs.symlinkSync(away, "brand", "junction");
    discardRun(run);
  });
  assert.deepEqual(filesOf(away), { acme: "a folder" });
});

test("a folder above the kit's that another run made and took away again before this one made anything there is made anew, and one that goes once the run has made its hidden folder in it stops the run", async (t) => {
  t.after(() => Object.assign(fs, real));
  const at = path.join("new", "acme");
  const project = fs.mkdtempSync(path.join(root, "home-"));
  await inProject(project, async () => {
    fs.mkdirSync("new");
    const way = wayTo(at);
    // Before the first look of the run's own, and before its first step.
    fs.rmdirSync("new");
    assert.equal(checkDir(at, { way }), null);
    fs.mkdirSync("new");
    const again = wayTo(at);
    assert.equal(checkDir(at, { way: again }), null);
    fs.rmdirSync("new");
    const run = startRun(at, null, again);
    writeFiles(run.work, FRESH);
    await saveRun(run, () => checkDir(at, { saving: true, way: again }) || []);
    assert.deepEqual(filesOf(at), NEW);
    // A folder made ready for a kit written straight into it, as checkDir()
    // itself has looked at it.
    fs.rmSync("new", { recursive: true });
    fs.mkdirSync("new");
    fs.lstatSync = (one, options) => {
      if (one === path.resolve(at) && !(options && options.bigint) && real.existsSync("new")) real.rmdirSync("new");
      return real.lstatSync(one, options);
    };
    prepareDir(at);
    Object.assign(fs, real);
    assert.deepEqual(filesOf(at), {});
    // The run's hidden folder is gone with it.
    fs.rmSync(at, { recursive: true });
    const held = wayTo(at);
    const last = startRun(at, checkDir(at, { way: held }), held);
    fs.rmSync("new", { recursive: true });
    const gone = `The new kit was not put in ${at}: new was moved or removed while the run worked. Nothing there was changed.`;
    assert.deepEqual(removedFrom(last), { said: gone, earlier: false });
    await assert.rejects(saveRun(last, () => []), { message: gone });
    discardRun(last);
    assert.deepEqual(filesOf(project), {});
  });
});

// The folders of a run started in a project, with the kit in brand/acme there,
// and what is told of the change of one of them.
const KIT_AT = path.join("brand", "acme");
const MOVED = "the folder easybrandkit runs in was moved or removed, or another came in its place, while the run worked";
const LED = "brand, on its way, is a link that leads out of the folder easybrandkit runs in: give the folder by its real path as --out";
async function inProject(project, work) {
  const from = process.cwd();
  process.chdir(project);
  try {
    return await work();
  } finally {
    process.chdir(from);
  }
}

// node:fs with the times of what it looks at in whole two seconds, as FAT keeps
// them: two folders made within them have one size and one time, as two made
// within a tick of the system's clock have on any disk. Gives what undoes it.
function coarseTimes() {
  const { fstatSync } = fs;
  const { lstatSync } = real;
  const coarse = (look) => (...args) => {
    const s = look(...args);
    for (const name of ["mtimeNs", "ctimeNs"]) if (s && typeof s[name] === "bigint") s[name] -= s[name] % 2_000_000_000n;
    return s;
  };
  real.lstatSync = coarse(lstatSync);
  Object.assign(fs, { fstatSync: coarse(fstatSync), lstatSync: real.lstatSync });
  return () => {
    real.lstatSync = lstatSync;
    Object.assign(fs, { fstatSync, lstatSync });
  };
}

test("the folder a run was started in, with another one laid out the same in its place from any call of the run on: nothing there is touched, also where it is as old as the run's, and the run ends well only where its kit is in the folder it was started in", async (t) => {
  t.after(coarseTimes());
  // Over an earlier kit, and with no folder there, where the other one has an
  // empty folder under a name the run makes.
  for (const [there, theirs] of [[EARLIER, kitOf("mine", ["logo-01.png", "logo-02.png"])], [null, null]]) {
    const told = new Set();
    for (const { link, open } of TWO) {
      const home = fs.mkdtempSync(path.join(root, "home-"));
      const [project, mine] = [path.join(home, "project"), path.join(home, "mine")];
      fs.mkdirSync(path.join(mine, "brand"), { recursive: true });
      if (theirs) writeFiles(path.join(mine, KIT_AT), theirs);
      const before = filesOf(mine);
      for (let change = 0, calls = 0; change <= calls; change += 1) {
        fs.mkdirSync(project);
        if (there) writeFiles(path.join(project, KIT_AT), there);
        const seen = await inProject(project, () => watched({ home, hidden: project, change, mine, link, open }, () => make(KIT_AT)));
        if (!change) calls = seen.calls;
        const here = `${there ? "over an earlier kit" : "a new one"}, ${link ? "a link" : "a folder"} at call ${change} of ${calls}, ${seen.said || "ended well"}`;
        assert.deepEqual(filesOf(seen.away && !link ? project : mine), before, `the user's folder, ${here}`);
        const kit = filesOf(path.join(seen.away || project, KIT_AT)) || {};
        if (!seen.said) assert.equal(kit["brand.json"], FRESH["brand.json"], here);
        else if (there) for (const [file, words] of Object.entries(there)) assert.ok(Object.entries(kit).some(([name, body]) => body === words && (name === file || name.endsWith(`/.earlier/${file}`))), `${file}, ${here}`);
        if (seen.said) told.add(seen.said);
        if (seen.away && !link) fs.renameSync(project, mine);
        for (const at of [project, seen.away || project]) fs.rmSync(at, { recursive: true, force: true });
      }
    }
    for (const words of [`Cannot write to ${KIT_AT}: ${MOVED}.`, `The new kit was not put in ${KIT_AT}: ${MOVED}. Nothing there was changed.`]) assert.ok(told.has(words), `${words}\n${[...told].join("\n")}`);
  }
  assert.ok(SKILL.includes(`\`${MOVED}\``), MOVED);
});

// Of the calls of node:fs in after, those that make, move or remove something in
// the kit's folder or around it: none in the run's own hidden folder, none that
// puts something back, and not the removal of what the run made for itself.
// Each once: a folder is asked of the system twice as it is made.
function stepsOf(after) {
  const own = (at) => /[\\/]\.work-[0-9a-f]{16}([\\/]|$)/.test(at);
  const aside = (at) => /[\\/]\.earlier([\\/]|$)/.test(at);
  const steps = {
    mkdirSync: (at) => !own(at),
    openSync: (at, flag) => flag === "wx" && !own(at),
    rmSync: (at) => !own(at) || /-0a1b2c3d$/.test(path.dirname(at)),
    rmdirSync: (at) => path.basename(at) === "pages",
    renameSync: (from, to) => (own(from) ? !own(to) && !aside(from) : aside(to)),
  };
  return [...new Set(after.filter(([name, at = "", to = ""]) => steps[name] && steps[name](at, to)).map((call) => call.join(" ")))];
}

test("the folder around the kit's, taken out of the project from any call of a run on with a link to it left at its name: the run takes no more than the step it was at, and says where the link leads", async () => {
  const pid = spawnSync(process.execPath, ["-p", "process.pid"], { encoding: "utf8" }).stdout.trim();
  const killed = (dir) => {
    const hidden = path.join(dir, `.easybrandkit-part-${pid}-0a1b2c3d`);
    writeFiles(hidden, { ".work-0123456789abcdef/logo-01.png": "half" });
    aged(hidden);
  };
  const whole = { ...EARLIER };
  delete whole["pages/mine.txt"];
  // A kit that comes over an earlier one, one that makes its folder, one whose
  // folder comes there while it works, and prepareDir().
  const cases = [
    { ready: (dir) => (writeFiles(dir, whole), killed(dir), killed(path.dirname(dir))), work: (at) => make(at) },
    { ready: (dir) => (fs.mkdirSync(path.dirname(dir)), killed(path.dirname(dir))), work: (at) => make(at) },
    { ready: (dir) => fs.mkdirSync(path.dirname(dir)), work: (at) => make(at, { comes: true }) },
    { ready: (dir) => fs.mkdirSync(path.dirname(dir)), work: (at) => make(path.join(at, "deeper")), at: "deeper" },
    { ready: (dir) => writeFiles(dir, whole), work: (at) => { try { prepareDir(at); return ""; } catch (err) { return err.message; } } },
  ];
  for (const [n, { ready, work, at = "" }] of cases.entries()) {
    const home = fs.mkdtempSync(path.join(root, "home-"));
    const [project, away] = [path.join(home, "project"), path.join(home, "away")];
    const [around, dir] = [path.join(project, "brand"), path.join(project, KIT_AT)];
    let [refused, most] = [0, 0];
    for (let change = 0, calls = 0; change <= calls; change += 1) {
      fs.mkdirSync(project);
      ready(dir);
      const seen = await inProject(project, () => watched({ home, hidden: around, change, mine: away, link: true, open: true, away }, () => work(KIT_AT)));
      if (!change) calls = seen.calls;
      const here = `case ${n}, call ${change} of ${calls}, ${seen.said || "ended well"}`;
      const steps = stepsOf(seen.after);
      most = Math.max(most, steps.length);
      assert.ok(steps.length <= 1, `${here}\n${steps.join("\n")}`);
      if (seen.said) {
        refused += 1;
        assert.ok(seen.said.includes(LED), here);
      }
      for (const one of [project, away]) fs.rmSync(one, { recursive: true, force: true });
    }
    // The run was at a step, and each was one the look before the next caught.
    assert.deepEqual([refused > 20, most], [true, 1], `case ${n}`);
  }
});

test("the look comes right before the first folder a run makes, and right before a whole kit moves in: a folder led out of the project between the claim and that step gets nothing", async (t) => {
  t.after(() => Object.assign(fs, real));
  const deeper = path.join(KIT_AT, "deeper");
  const led = async (work) => {
    const home = fs.mkdtempSync(path.join(root, "home-"));
    const [around, away] = [path.join(home, "project", "brand"), path.join(home, "away")];
    fs.mkdirSync(around, { recursive: true });
    let out = () => {
      out = () => {};
      real.renameSync(around, away);
      real.symlinkSync(away, around, "junction");
    };
    const said = await inProject(path.dirname(around), () => work(() => out()));
    assert.deepEqual(filesOf(away), {}, said);
    return said;
  };
  const refusal = (work) => {
    try {
      work();
      return "";
    } catch (err) {
      return err.message;
    }
  };
  assert.equal(await led((out) => {
    const way = wayTo(deeper);
    const earlier = checkDir(deeper, { way });
    out();
    return refusal(() => startRun(deeper, earlier, way));
  }), `Cannot write to ${deeper}: ${LED}.`);
  // As checkDir() itself looks at the folder, which the claim before it did
  // with the numbers of the disk whole.
  assert.equal(await led((out) => {
    fs.lstatSync = (at, options) => {
      if (at === path.resolve(deeper) && !(options && options.bigint)) out();
      return real.lstatSync(at, options);
    };
    const said = refusal(() => prepareDir(deeper));
    Object.assign(fs, real);
    return said;
  }), `Cannot write to ${deeper}: ${LED}.`);
  assert.equal(await led((out) => make(KIT_AT, { moving: out })), `The new kit could not be put in ${KIT_AT}: ${LED}. Nothing there was changed.`);
});

test("a link in the place of the run's own folder, whose name others may read where the disk keeps no modes: nothing is moved or removed through it, and the kit's folder stays as it was", async () => {
  const wayIn = "The new kit could not be put in DIR: something else took the place of the folder made there. Nothing there was changed.";
  for (const [there, how, words] of [[true, {}, NOT_SAVED], [true, { drops: true }, NOT_SAVED], [false, {}, `${NOT_PUT} Nothing there was changed.`], [false, { drops: true }, NOT_SAVED], [false, { comes: true }, wayIn]]) {
    const home = fs.mkdtempSync(path.join(root, "home-"));
    const [dir, mine] = [path.join(home, "kit"), path.join(home, "mine")];
    if (there) writeFiles(dir, EARLIER);
    writeFiles(mine, MINE);
    const before = filesOf(mine);
    const said = await make(dir, { ...how, linked: mine });
    const here = `${there ? "over an earlier kit" : "a new one"}, ${Object.keys(how)}`;
    assert.equal(said.replaceAll(dir, "DIR"), words, here);
    assert.deepEqual(filesOf(mine), before, here);
    const kit = Object.entries(filesOf(dir) || {}).filter(([name]) => !name.startsWith(".easybrandkit-part-"));
    assert.deepEqual(Object.fromEntries(kit), there || how.comes ? KEPT : {}, here);
  }
});

test("pages/ in the kit's folder that becomes a link right before any of the moves: nothing behind it is taken, and each file of the earlier kit is in the kit's folder, in the folder kept for it or in the pages/ that was there", async () => {
  // Without a home.md where one goes in, which a move would replace.
  for (const back of [false, true]) {
    for (let change = 1, moves = change; change <= moves; change += 1) {
      const home = fs.mkdtempSync(path.join(root, "home-"));
      const [dir, mine, was] = ["kit", "mine", "pages"].map((name) => path.join(home, name));
      const theirs = path.join(dir, "pages");
      writeFiles(dir, EARLIER);
      moves = 0;
      let before = null;
      const said = await make(dir, {
        back,
        moving: (from, to) => {
          if (++moves !== change) return;
          writeFiles(mine, { "notes.txt": "mine", ...(path.dirname(to) === theirs ? {} : { "home.md": "mine" }) });
          before = filesOf(mine);
          real.renameSync(theirs, was);
          real.symlinkSync(mine, theirs, "junction");
        },
      });
      const here = `${back ? "back" : "in"}, move ${change} of ${moves}, ${said}`;
      assert.deepEqual(filesOf(mine), before, here);
      const left = [...Object.entries(filesOf(dir)), ...Object.entries(filesOf(was)).map(([name, body]) => [`pages/${name}`, body])];
      if (said) for (const [file, words] of Object.entries(EARLIER)) assert.ok(left.some(([name, body]) => body === words && (name === file || /^easybrandkit-kept-/.test(name) && name.endsWith(`/${file}`))), `${file}, ${here}`);
    }
  }
});

test("a pages/ of the user's that comes in the place of the new kit's stays theirs as the new kit is taken out again, also one as old", async (t) => {
  t.after(coarseTimes());
  const home = fs.mkdtempSync(path.join(root, "home-"));
  const dir = path.join(home, "kit");
  const { "brand.json": old } = EARLIER;
  writeFiles(dir, { "brand.json": old, "logo-01.png": "old" });
  const said = await make(dir, {
    back: true,
    reached: () => {
      const theirs = path.join(dir, "pages");
      const { mtime } = real.statSync(theirs);
      real.renameSync(theirs, path.join(home, "away"));
      writeFiles(theirs, { "diary.txt": "mine" });
      real.utimesSync(theirs, mtime, mtime);
    },
  });
  assert.match(said, /^The new kit could not be put in .*: brand\.json could not be moved \(EIO\)\./);
  assert.deepEqual(filesOf(dir), { "brand.json": old, "logo-01.png": "old", pages: "a folder", "pages/diary.txt": "mine" }, said);
});

test("a new file that does not go back is removed where it is, also on a disk that gives a file another number as it moves, and what has come in its place by then stays", async (t) => {
  t.after(() => Object.assign(fs, real));
  for (const [other, numbered] of [[false, false], [false, true], [true, false]]) {
    const home = fs.mkdtempSync(path.join(root, "home-"));
    const dir = path.join(home, "kit");
    writeFiles(dir, EARLIER);
    const file = path.join(dir, "logo-01.png");
    let number = 0n;
    fs.lstatSync = (at, options) => {
      const s = real.lstatSync(at, options);
      return s && numbered && options && options.bigint ? Object.assign(s, { ino: ++number }) : s;
    };
    const said = await make(dir, {
      back: true,
      moving: (from, to) => {
        if (from !== file || path.basename(path.dirname(to)) === ".earlier") return;
        if (!other) throw notMoved();
        if (fs.readFileSync(file, "utf8") !== "new") return;
        // Another file, not the new one written over.
        fs.writeFileSync(`${file}.mine`, "mine");
        real.renameSync(`${file}.mine`, file);
      },
    });
    const kept = String(fs.readdirSync(dir).find((name) => name.startsWith("easybrandkit-kept-")));
    assert.equal(said, `The new kit could not be put in ${dir}: brand.json could not be moved (EIO). ${other ? `Some files of the earlier kit could not be put back; they are in ${path.join(dir, kept)}.` : AS_IT_WAS}`);
    assert.deepEqual(filesOf(dir), other ? { ...KEPT, "logo-01.png": "mine", [kept]: "a folder", [`${kept}/logo-01.png`]: "old", [`${kept}/pages`]: "a folder" } : KEPT);
  }
});
