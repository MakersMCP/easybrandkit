"use strict";

// The workflows that test the kit on every push and before every release:
// the runners and the Node.js versions they test on, the step that lets
// Chrome's sandbox start placed before the tests, a job on a machine with no
// browser, a time limit on every job, and a publish that waits for every test
// job. Read as text: Node comes with no YAML parser. And what the tests need
// where CI runs them: a browser they can start, but for that one job.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");
const { partedTemp, roomlessTemp, noBrowserHere } = require("./temp-skip");

const read = (name) => fs.readFileSync(path.join(__dirname, "..", ".github", "workflows", name), "utf8");

// The jobs of a workflow, each with its lines, comments left out.
function jobsOf(name) {
  const text = read(name);
  const jobs = {};
  let job = null;
  for (const line of text.slice(text.indexOf("\njobs:\n") + 1).split("\n").slice(1)) {
    if (/^\s*#/.test(line)) continue;
    const head = /^ {2}([\w-]+):$/.exec(line);
    if (head) jobs[(job = head[1])] = "";
    else if (job) jobs[job] += `${line}\n`;
  }
  return jobs;
}

for (const name of ["test.yml", "publish.yml"]) {
  test(`${name} tests on Ubuntu 22.04, Ubuntu 24.04 and ubuntu-latest, each with Node.js 22 and 24, and lets Chrome's sandbox start before the tests`, () => {
    const text = read(name);
    assert.match(text, /\n {6}fail-fast: false\n/);
    assert.match(text, /\n {8}os: \[ubuntu-22\.04, ubuntu-24\.04, ubuntu-latest\]\n {8}node: \[22, 24\]\n {4}runs-on: \$\{\{ matrix\.os \}\}\n/);
    assert.match(text, /\n {10}node-version: \$\{\{ matrix\.node \}\}\n/);
    const sandbox = text.indexOf("sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0");
    const tests = text.indexOf("run: npm test");
    assert.ok(sandbox !== -1 && tests !== -1 && sandbox < tests, "the step that lets Chrome's sandbox start comes before npm test");
  });
}

test("publish.yml publishes only once every test job has passed, and only a tag that is the package's version", () => {
  const text = read("publish.yml");
  assert.match(text, /\n {2}publish:\n {4}needs: test\n/);
  assert.match(text, /test "\$\{GITHUB_REF_NAME#v\}" = "\$version"/);
  // Every manifest that carries the version, Claude Code's own and the
  // Gemini CLI's extension among them.
  assert.ok(text.includes("for file in .claude-plugin/marketplace.json .claude-plugin/plugin.json .codex-plugin/plugin.json plugin.json gemini-extension.json; do"), "the plugin manifests are checked against the tag");
  assert.ok(text.indexOf("Check the tag matches the version") < text.indexOf("npm publish --provenance"), "the tag is checked before the publish");
});

// A tag's push ran the tests a second time beside the release's own, and a
// job that hangs goes on for six hours where it has no limit of its own.
test("the tests run on a push to any branch and on no tag, and every job of both workflows ends by itself: at twice the longest run of the tests, or sooner", () => {
  assert.match(read("test.yml"), /\non:\n {2}push:\n {4}branches: \["\*\*"\]\n {2}pull_request:\n/);
  const limits = Object.fromEntries(["test.yml", "publish.yml"].map((name) => [name, Object.fromEntries(Object.entries(jobsOf(name)).map(([job, lines]) => [job, (/^ {4}timeout-minutes: (\d+)$/m.exec(lines) || [])[1]]))]));
  assert.deepEqual(limits, { "test.yml": { test: "100", "no-chrome": "20" }, "publish.yml": { test: "100", publish: "15" } });
});

// GitHub's runners set CI and come with Google Chrome (see test.yml). The
// tests that start a browser are skipped where none is found or none can be
// started from the temp folder (temp-skip.js noBrowserHere), so a runner
// without one would pass with every one of them skipped. On CI that fails
// here, unless the job runs without a browser on purpose and says why in
// EASYBRANDKIT_TESTS_WITHOUT_CHROME, as test.yml's no-chrome does; elsewhere
// they are skipped, and so is this test. CI is taken as set when it holds
// anything but "", "0" or "false".
const onCi = (env) => !["", "0", "false"].includes(String(env.CI || "").trim().toLowerCase());
const without = String(process.env.EASYBRANDKIT_TESTS_WITHOUT_CHROME || "").trim();
const elsewhere = !onCi(process.env) ? "not on CI" : without ? `the job runs without a browser: ${without}` : false;

test("on CI a browser is found and can be started from the temp folder, so no test that starts one is skipped there, unless the job says it runs without one", { skip: elsewhere }, (t) => {
  const why = noBrowserHere();
  assert.equal(why, false, `${why}, so every test that starts a browser would be skipped and the run would pass: give the job Google Chrome, as GitHub's runners come with, and a temp folder the browser is started from, or say why it runs without one in EASYBRANDKIT_TESTS_WITHOUT_CHROME`);
  // Which browser the tests ran with, as a test that fails on what Chrome
  // does is read against its version.
  const { findChrome } = require("../skills/easybrandkit/scripts/lib/chrome");
  const browser = findChrome();
  const version = spawnSync(browser, ["--version"], { encoding: "utf8", timeout: 30_000 });
  t.diagnostic(`the tests' browser is ${browser}, ${String(version.stdout || "").trim() || "which did not say its version"}`);
});

// The test above in a test runner of its own, with the environment of a
// runner of CI or of a machine elsewhere: CHROME_PATH names Node itself,
// which findChrome takes for a browser found, or a file that is not there,
// and TMPDIR is this process's temp folder or a folder in it whose path
// holds a ":", from which the kit starts no browser on Linux.
test("a run on CI that finds no browser, or none it can start from its temp folder, fails and says why, and one that finds one passes, as one elsewhere and one whose job says it runs without a browser do", { skip: partedTemp || roomlessTemp, timeout: 120_000 }, (t) => {
  const temp = path.resolve(os.tmpdir());
  const own = fs.mkdtempSync(path.join(temp, "ebk-ci-"));
  t.after(() => fs.rmSync(own, { recursive: true, force: true }));
  const missing = path.join(own, "no-browser");
  const run = (env, tmp = temp) => {
    const all = { ...process.env, TMPDIR: tmp };
    // Node runs no test file from inside another one while this is set.
    delete all.NODE_TEST_CONTEXT;
    for (const name of ["CI", "CHROME_PATH", "EASYBRANDKIT_TESTS_WITHOUT_CHROME"]) delete all[name];
    Object.assign(all, env);
    const ran = spawnSync(process.execPath, ["--test", "--test-reporter=tap", "--test-name-pattern=^on CI ", __filename], { env: all, encoding: "utf8", timeout: 60_000 });
    const said = `${ran.stdout}${ran.stderr}`;
    const line = String(ran.stdout).split("\n").find((one) => /^(not )?ok \d+ - on CI /.test(one));
    assert.ok(line, `the test of CI did not run (${JSON.stringify(env)}):\n${said}`);
    return { status: ran.status, failed: line.startsWith("not ok"), skip: (line.match(/ # SKIP (.*)$/) || [])[1] || "", said };
  };
  const none = run({ CI: "true", CHROME_PATH: missing });
  assert.deepEqual([none.status, none.failed], [1, true], none.said);
  assert.ok(none.said.includes("no Chrome, Chromium, Edge or Brave installed, so every test that starts a browser would be skipped and the run would pass"), none.said);
  const found = run({ CI: "true", CHROME_PATH: process.execPath });
  assert.deepEqual([found.status, found.failed, found.skip], [0, false, ""], found.said);
  assert.ok(found.said.includes(`the tests' browser is ${process.execPath}, ${process.version}`), found.said);
  if (process.platform === "linux") {
    const colon = path.join(own, "a:b");
    fs.mkdirSync(colon);
    const parted = run({ CI: "1", CHROME_PATH: process.execPath }, colon);
    assert.deepEqual([parted.status, parted.failed], [1, true], parted.said);
    assert.ok(parted.said.includes("has a : in it, which parts the folders of PATH, so the browser is not started from it, so every test that starts a browser would be skipped and the run would pass"), parted.said);
  }
  const told = run({ CI: "true", CHROME_PATH: missing, EASYBRANDKIT_TESTS_WITHOUT_CHROME: "a container with no browser" });
  assert.deepEqual([told.status, told.failed, told.skip], [0, false, "the job runs without a browser: a container with no browser"], told.said);
  for (const env of [{}, { CI: "" }, { CI: "0" }, { CI: "false" }, { CI: " False " }]) {
    const elsewhere = run({ ...env, CHROME_PATH: missing });
    assert.deepEqual([elsewhere.status, elsewhere.failed, elsewhere.skip], [0, false, "not on CI"], `${JSON.stringify(env)}\n${elsewhere.said}`);
  }
});

// A job that said it runs without a browser where one is there would skip
// the tests that start it, and pass.
test("of the workflows' jobs only test.yml's no-chrome, a container with no browser, says it runs without one", () => {
  const saying = ["test.yml", "publish.yml"].flatMap((name) => Object.entries(jobsOf(name)).filter(([, lines]) => lines.includes("EASYBRANDKIT_TESTS_WITHOUT_CHROME")).map(([job]) => `${name} ${job}`));
  assert.deepEqual(saying, ["test.yml no-chrome"]);
  const jobs = jobsOf("test.yml");
  assert.match(jobs["no-chrome"], /^ {4}container: ubuntu:22\.04$/m);
  assert.match(jobs["no-chrome"], /^ {6}- run: npm test$/m);
  assert.doesNotMatch(jobs.test, /container:/);
});
