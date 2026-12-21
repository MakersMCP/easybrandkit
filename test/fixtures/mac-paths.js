"use strict";

// Loaded with --require before the kit: a look at a path of 1024 bytes or
// more, or a folder made at one, fails as macOS fails it, which takes no
// longer path however short the names in it. So a test on Linux, which takes
// 4095, sees which paths the kit asks the system about.

const fs = require("node:fs");

const MOST = 1023;
const calls = { lstatSync: "lstat", statSync: "stat", mkdirSync: "mkdir" };
for (const [name, syscall] of Object.entries(calls)) {
  const original = fs[name];
  fs[name] = function (at, ...rest) {
    if (Buffer.byteLength(String(at)) > MOST) throw Object.assign(new Error(`ENAMETOOLONG: name too long, ${syscall} '${at}'`), { code: "ENAMETOOLONG", errno: -36, syscall, path: at });
    return original.call(this, at, ...rest);
  };
}
