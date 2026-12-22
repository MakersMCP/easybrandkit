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

// The refusal of a run whose own start folder the system does not name, or
// null: it was removed since, as by another shell, its path is longer than
// the system takes, or the system does not give it, as macOS where the
// terminal has no permission for the folder. No run makes a kit from there,
// one whose paths are all whole neither, as the thread that reads a site's
// logos (logos.js findLogos()) does not start: it is refused as the run takes
// its parameters. Until 0.5.0 a run ended in Node's words for it, "ENOENT: no
// such file or directory, uv_cwd", or, its paths whole, once the site was
// opened, in words that said the site could not be read.
function startRefused() {
  let said;
  try {
    process.cwd();
    return null;
  } catch (err) {
    if (err.code === "ENOENT") said = "The folder easybrandkit was started in is not there any more: run it from one that is there";
    else if (["ENOBUFS", "ERANGE", "ENAMETOOLONG"].includes(err.code)) said = "The folder easybrandkit was started in has a path longer than the system takes: run it from a folder nearer the root";
    else said = `The system does not give the path of the folder easybrandkit was started in (${err.code || err.message}): run it from another folder`;
  }
  return Object.assign(new Error(said), { exitCode: 1 });
}

// A path made whole from the folder the run was started in, where the system
// names that one.
function wholeOf(given) {
  const refused = startRefused();
  if (refused) throw refused;
  return path.resolve(given);
}

module.exports = { PATH_MOST, NAME_MOST, PID_MOST, bytes, longName, wholeOf };
