"use strict";

// How long a run holds its main thread, the one that answers Ctrl-C and ends
// the run on time: the longest that thread goes without a turn of its event
// loop, watched by a beat every 20 ms. The clock alone would tell a loaded
// machine's waits for a processor as the run's (kit lessons 8.17), and the
// thread's own time none of its waits inside a turn, as Atomics.wait() or a
// program started with spawnSync() makes, which hold the thread all the
// same. So on Linux it is the clock's time less two others: the time the
// loop was idle, when it waits for something to do and hears a signal, and
// the time the thread could have run and waited for a processor, which the
// kernel counts for it (/proc/self/schedstat). A wait for a disk busy with
// other work is one inside a turn too, so a bound leaves room for it.
// Another system does not say how long a thread waited for a processor, so
// there it is the thread's own time, waits left out.

const fs = require("node:fs");
const { performance } = require("node:perf_hooks");
const { ownMs } = require("./plain-pass");

// The time the main thread has waited for a processor, in milliseconds, or
// null where the system does not say.
function queuedMs() {
  try {
    return Number(fs.readFileSync("/proc/self/schedstat", "utf8").split(" ")[1]) / 1e6;
  } catch {
    return null;
  }
}

// What has held the main thread since the process started, in milliseconds.
// It is looked at again where the thread waited for a processor while it
// was, a wait that would be in the clock's time and not yet in the kernel's.
function heldMs() {
  for (;;) {
    const queued = queuedMs();
    if (queued === null) return ownMs();
    const held = performance.now() - performance.eventLoopUtilization().idle - queued;
    if (queuedMs() - queued < 1) return held;
  }
}

// Watches the main thread until stop(), which gives the longest it was held,
// in milliseconds.
function watchHeld() {
  let last = heldMs();
  let longest = 0;
  const note = () => {
    const now = heldMs();
    longest = Math.max(longest, now - last);
    last = now;
  };
  const beat = setInterval(note, 20);
  return {
    stop() {
      clearInterval(beat);
      note();
      return longest;
    },
  };
}

module.exports = { watchHeld };
