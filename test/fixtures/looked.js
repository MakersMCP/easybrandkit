"use strict";

// Loaded with --require before the kit: notes, in the file LOOKED_LOG
// names, whether the file LOOKED_WATCH names, a --params-once file, is still
// there each time the run looks at the folder LOOKED_OUT names or a folder
// above it, and each time it starts a program, through any of
// child_process's ways. A --params-once file has to be gone before either.

const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");

const watch = process.env.LOOKED_WATCH;
const out = path.resolve(process.env.LOOKED_OUT);
const log = process.env.LOOKED_LOG;
const note = (what) => fs.appendFileSync(log, `${fs.existsSync(watch) ? "there" : "gone"} ${what}\n`);
for (const name of ["lstatSync", "statSync"]) {
  const original = fs[name];
  fs[name] = function (at, ...rest) {
    const resolved = typeof at === "string" ? path.resolve(at) : "";
    if (resolved && (resolved === out || out.startsWith(`${resolved}${path.sep}`))) note(`${name} ${JSON.stringify(resolved)}`);
    return original.call(this, at, ...rest);
  };
}
for (const name of ["spawn", "spawnSync", "execFile", "execFileSync", "exec", "execSync", "fork"]) {
  const original = cp[name];
  cp[name] = function (...args) {
    note(`${name} ${JSON.stringify(String(args[0]))}`);
    return original.apply(this, args);
  };
}
