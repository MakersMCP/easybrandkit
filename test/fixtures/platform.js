"use strict";

// Loaded with --require before the kit: the kit takes the system to be the
// one PLAY_PLATFORM names, darwin or win32, so a test on Linux runs what the
// kit does there. Node.js's own modules and the disk stay Linux's.

Object.defineProperty(process, "platform", { value: process.env.PLAY_PLATFORM });
