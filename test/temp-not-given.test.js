"use strict";

// For test/kit-pages.test.js, beside "a browser that starts as another run's
// ends keeps the folder it has just made in the temp folder"; it runs as a
// file of its own in test/ too. The temp folder is cleaned after a browser
// only where that browser was given it (chrome.js launch(), `before`): where
// it had a temp folder in its profile, what is new in the run's temp folder
// is another browser's, as in /tmp, one it is fetching an update into among
// them. Fails with `before` taken in every temp folder:
//   const before = tempNames(temp);

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { launch, killBrowsers } = require("../skills/easybrandkit/scripts/lib/chrome");
const { partedTemp } = require("./temp-skip");
const { useAnswerer, ANSWER, deepIn, writeFiles } = require("./kit-helpers");

test("a run leaves what another browser made meanwhile in a temp folder its own browser was not given, one whose path is short and one whose path is long, a folder it is fetching into and an empty one alike, by close and by a stop", { skip: (["darwin", "win32"].includes(process.platform) && "the browser's temp folder is the run's there") || partedTemp }, async (t) => {
  const parent = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "e"));
  const env = { CHROME_PATH: process.env.CHROME_PATH, TMPDIR: process.env.TMPDIR };
  t.after(() => {
    killBrowsers();
    for (const [name, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const chrome = path.join(parent, "chrome");
  fs.writeFileSync(chrome, `#!/bin/sh\n${ANSWER}\n`, { mode: 0o755 });
  useAnswerer(t, parent);
  Object.assign(process.env, { CHROME_PATH: chrome, STAND_IN_ANSWERS: JSON.stringify({ "Browser.close": "exit" }) });
  const temps = [deepIn(parent, 130)];
  // Short enough for the browser's socket in its profile there: 31 bytes.
  const short = path.join(parent, "t");
  if (Buffer.byteLength(short) <= 31) {
    fs.mkdirSync(short, { mode: 0o700 });
    temps.push(short);
  } else t.diagnostic(`${short} is longer than 31 bytes, so a short temp folder is not checked`);
  const fetching = "com.google.Chrome.chrome_chrome_url_fetcher_.theirs";
  const empty = "com.google.Chrome.empty1";
  for (const temp of temps) {
    for (const how of ["close", "stop"]) {
      process.env.TMPDIR = temp;
      const browser = await launch({ width: 800, height: 600 });
      writeFiles(temp, { [`${fetching}/download`]: "theirs" });
      fs.mkdirSync(path.join(temp, empty));
      const then = new Date(Date.now() - 5_000);
      fs.utimesSync(path.join(temp, empty), then, then);
      if (how === "close") await browser.close();
      else killBrowsers();
      assert.deepEqual(fs.readdirSync(temp).sort(), [fetching, empty], `${how}, in a temp folder of ${Buffer.byteLength(temp)} bytes`);
      assert.equal(fs.readFileSync(path.join(temp, fetching, "download"), "utf8"), "theirs");
      fs.rmSync(path.join(temp, fetching), { recursive: true });
      fs.rmdirSync(path.join(temp, empty));
    }
  }
});
