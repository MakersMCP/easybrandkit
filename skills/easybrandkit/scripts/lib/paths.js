"use strict";

// What the paths a run takes may be by their form alone, the folder it
// saves in, the temp folder and CHROME_PATH, judged before any work and with
// no look at the disk. Each is held so that the longest path the kit then
// makes inside it stays within what the system takes: the room for that is
// counted where those paths are named (run.js OUT_ROOM, chrome.js
// TEMP_ROOM). A path past its bound had failed once the work was under way,
// in Node's own words, or had made files no program could open.

const path = require("path");

// The longest path the system takes, in bytes: 4095 on Linux, whose
// PATH_MAX, 4096, counts the NUL that ends a path, and 1023 on macOS, whose
// is 1024. Windows takes longer ones.
const PATH_MOST = process.platform === "darwin" ? 1023 : 4095;
// The longest name in a path that any disk takes, in letters of UTF-16, as
// NTFS counts them, on Linux too. ext4 takes 255 bytes, so a name within this
// can still be too long for the disk it would go on: that disk is asked, once
// the parameters are taken (folder.js checkDir()).
const NAME_MOST = 255;
// The most digits a process's id has on any system.
const PID_MOST = 10;

const bytes = (text) => Buffer.byteLength(String(text));

// The first name in a path, as it is given, longer than any disk takes, or
// undefined. The folder the run was started in, whose names a disk took, is
// not looked at.
const longName = (given) => String(given).split(process.platform === "win32" ? /[\\/]/ : "/").find((name) => name.length > NAME_MOST);

// A path made whole from the folder the run was started in, or null where
// the system cannot say which that is, as once it was removed: the run then
// says what it finds.
function wholeOf(given) {
  try {
    return path.resolve(given);
  } catch {
    return null;
  }
}

module.exports = { PATH_MOST, NAME_MOST, PID_MOST, bytes, longName, wholeOf };
