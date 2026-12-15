"use strict";

// Loaded with --require before the kit: makeKit, the run's work, is not
// run. What the command line would have run it with, its address and its
// options, is written as JSON to the file MADE_LOG names, and the run ends
// there, as a run that failed, with exit code 1. So a test sees what the
// flags and the parameters each give a run, with no browser and no network.

const fs = require("node:fs");
const kit = require("../../skills/easybrandkit/scripts/lib/kit");

kit.makeKit = async (url, options = {}) => {
  const made = { url };
  for (const [name, value] of Object.entries(options)) if (typeof value !== "function") made[name] = value;
  fs.writeFileSync(process.env.MADE_LOG, JSON.stringify(made));
  throw new Error("made: the test stops the run before any work");
};
