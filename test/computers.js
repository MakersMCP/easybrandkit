"use strict";

// Computers with a few fonts, made for a test of the kit's pictures: a fontconfig file that knows
// a folder with links to the fonts of some families alone, which FONTCONFIG_FILE gives the
// browser. Only Linux chooses its fonts so. The file is the same in every kit that has it.

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const JAPANESE = "Noto Sans CJK JP";

// The regular and the bold file of a family, or null where one is not on this computer.
function filesOf(family) {
  const files = ["regular", "bold"].map((weight) => {
    const { stdout } = spawnSync("fc-list", [`${family}:${weight}:slant=0`, "file", "family"], { encoding: "utf8" });
    // A collection has several names, and a family like "Noto Sans" is asked for by its whole one.
    const found = String(stdout || "").split("\n").map((line) => line.split(": "));
    return (found.find(([, names]) => names && names.split(",").includes(family)) || [])[0];
  });
  return files.every(Boolean) ? files : null;
}

// Whether the families are all here, as the `skip` of a test: false, or why it is left out.
function lacking(...families) {
  if (process.platform !== "linux") return "only Linux gives a program its fonts by a file";
  const missing = families.filter((family) => !filesOf(family));
  return missing.length ? `not among the fonts of this computer: ${missing.join(", ")}` : false;
}

// The fontconfig file of a computer in `dir` that has these families alone. The first one stands
// in for every name that is not there.
function computerWith(dir, ...families) {
  const at = fs.mkdtempSync(path.join(dir, "computer-"));
  fs.mkdirSync(path.join(at, "fonts"));
  for (const file of new Set(families.flatMap(filesOf))) fs.symlinkSync(file, path.join(at, "fonts", path.basename(file)));
  const conf = path.join(at, "fonts.conf");
  fs.writeFileSync(conf, `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig><dir>${at}/fonts</dir><cachedir>${at}/cache</cachedir>
<match target="pattern"><edit name="family" mode="append_last" binding="strong"><string>${families[0]}</string></edit></match>
</fontconfig>
`);
  return conf;
}

// What work() gives with the fonts of that computer alone.
async function onComputer(conf, work) {
  const before = process.env.FONTCONFIG_FILE;
  process.env.FONTCONFIG_FILE = conf;
  try {
    return await work();
  } finally {
    if (before === undefined) delete process.env.FONTCONFIG_FILE;
    else process.env.FONTCONFIG_FILE = before;
  }
}

// A folder of its own for a test's computers and pictures, gone with the test.
function roomFor(t) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "computers-")));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

module.exports = { JAPANESE, lacking, computerWith, onComputer, roomFor };
