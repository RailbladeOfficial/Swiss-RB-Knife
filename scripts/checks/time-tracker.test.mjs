/* =============================================================================
   TIME TRACKER
============================================================================= */

import test from "node:test";
import assert from "node:assert/strict";
import { slice } from "./_source.mjs";

const FILE = "src/tool/time-tracker.ts";

/* End Activity, Break In and Resume each file the running session through
   addEntry and then say what they did. addEntry's own "Entry added" fired as
   well, so one action showed two toasts. */
test("filing a running session shows one toast, not two", () => {
  const commit = slice(FILE, "async function commitRunningSession(", "\n  }\n");
  assert.match(commit, /durationPreview, true,\s*\);/, "filing a session lets addEntry toast as well");
  assert.match(slice(FILE, "async function addEntry(", "\n}"), /if \(!quiet\) flash\("Entry added", "success"\);/);
  // Resume used to rely on that second toast to say the running entry was
  // logged, so it says so itself now.
  assert.match(slice(FILE, "BREAK IN / RESUME", "SUMMARY PANEL TABS"), /logged, back on/,
    "Resume no longer says it logged the entry it filed");
});
