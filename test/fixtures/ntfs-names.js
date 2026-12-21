"use strict";

// Loaded with --require before the kit: a look at a name of more than 255
// bytes and of 255 characters of UTF-16 or fewer finds nothing there, as an
// NTFS disk answers it, on Linux too, where ext4 says that the name is too
// long. So a test sees that a kit asks the disk and does not count itself.

const fs = require("node:fs");

const fine = (at) => String(at).split("/").every((name) => name.length <= 255);
for (const name of ["lstatSync", "statSync"]) {
  const original = fs[name];
  fs[name] = function (at, options = {}) {
    try {
      return original.call(this, at, options);
    } catch (err) {
      if (err.code !== "ENAMETOOLONG" || !fine(at)) throw err;
      if (options.throwIfNoEntry === false) return undefined;
      throw Object.assign(new Error(`ENOENT: no such file or directory, ${name === "statSync" ? "stat" : "lstat"} '${at}'`), { code: "ENOENT", errno: -2, syscall: name === "statSync" ? "stat" : "lstat", path: at });
    }
  };
}
