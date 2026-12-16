"use strict";

// Why the kit starts no browser from this process's temp folder, in its own
// words, or false, as a test's skip takes them. partedTemp: on Linux, and on
// the other systems whose browser gets stand-ins, one whose path holds
// PATH's delimiter, where the browser's stand-ins could not come first on
// its PATH (see chrome.js launch). roomlessTemp: on Linux and macOS one
// whose path leaves the browser no room for the socket it makes there, as
// org.chromium.Chromium.XXXXXX/SingletonSocket for Chromium, whose name is
// the longest of the four browsers' (see chrome.js socketTooLong): 107
// bytes at most on Linux and 103 on macOS. A test that starts a browser, or
// a program in its place that needs what the browser needs, skips with
// those; the tests of these refusals themselves run there too.

const os = require("node:os");
const path = require("node:path");

const temp = path.resolve(os.tmpdir());
const partedTemp = process.platform !== "win32" && process.platform !== "darwin" && temp.includes(path.delimiter) && `the path of the temp folder, ${temp}, has a ${path.delimiter} in it, which parts the folders of PATH, so the browser is not started from it`;
// The same for a temp folder of a test's own that a run is given, as one
// made inside this one, which leaves the browser less room.
function roomlessIn(dir) {
  const socket = Buffer.byteLength(path.join(dir, "org.chromium.Chromium.XXXXXX", "SingletonSocket"));
  return process.platform !== "win32" && socket > (process.platform === "linux" ? 107 : 103) && `the path of the temp folder, ${dir}, is too long for the socket the browser makes in it, whose path would be ${socket} bytes`;
}
const roomlessTemp = roomlessIn(temp);

// Why the tests that start the browser are skipped here, or false: no
// browser found (see chrome.js findChrome), or a temp folder it is not
// started from (above). The kit-*.test.js files, facts.test.js,
// escape.test.js and params.test.js skip by it; on CI the test of it in
// workflows.test.js fails where it is not false.
function noBrowserHere() {
  const { findChrome } = require("../skills/easybrandkit/scripts/lib/chrome");
  return (!findChrome() && "no Chrome, Chromium, Edge or Brave installed") || partedTemp || roomlessTemp;
}

module.exports = { partedTemp, roomlessTemp, roomlessIn, noBrowserHere };
