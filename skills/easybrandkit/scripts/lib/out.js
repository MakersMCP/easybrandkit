"use strict";

// What a run reads in the folder it saves in without having made it: the
// small files an earlier run left. A project or an archive can bring them, so
// a run reads nothing there but a plain file of a bounded size.

const fs = require("fs");

// Whether what `s`, an lstat, tells of is this user's own. Windows names no
// user of a file.
const mine = (s) => typeof process.getuid !== "function" || s.uid === process.getuid();

// The text of a small file of its own, or null for anything else: a link
// is not followed out of its folder, and a pipe or a device is never opened
// to wait on, which would hold the run where no stop is heard. 16 MiB at
// most, as launch-film reads of a brand.json: a kit's own is far smaller.
function readSmall(at, most = 16 << 20) {
  const { O_RDONLY, O_NOFOLLOW = 0, O_NONBLOCK = 0 } = fs.constants;
  let fd;
  try {
    const s = fs.lstatSync(at);
    if (!s.isFile() || s.size > most) return null;
    fd = fs.openSync(at, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
    const t = fs.fstatSync(fd);
    if (!t.isFile() || t.size > most) return null;
    const bytes = Buffer.alloc(t.size);
    let got = 0;
    for (let n; got < bytes.length && (n = fs.readSync(fd, bytes, got, bytes.length - got, got)); ) got += n;
    return bytes.toString("utf8", 0, got);
  } catch {
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

module.exports = { mine, readSmall };
