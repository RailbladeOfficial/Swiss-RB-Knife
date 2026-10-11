/* =============================================================================
   AUTO-BACKUP
   -----------------------------------------------------------------------------
   The robocopy side (what /XD is given) is tested in Rust, in auto_backup.rs.
   These cover the screen.
============================================================================= */

import test from "node:test";
import assert from "node:assert/strict";
import { read, slice } from "./_source.mjs";

const FILE = "src/tool/auto-backup.ts";

/* Sizes, and with them the "Folder not found" badge, were measured only when a
   path was added and at app start. A folder renamed outside the app kept its
   old size and no badge however often the tool was reopened, until a restart. */
test("opening the tool measures every source and exclusion again", () => {
  assert.match(slice(FILE, "export function onAutoBackupToolEntry(", "\n}"), /remeasureFolders\(\);/,
    "entering the tool no longer rechecks its folders");
  const remeasure = slice(FILE, "function remeasureFolders(", "\n}");
  assert.match(remeasure, /if \(backupRunning\) return;/, "folders are re-read while a backup is reading them");
  assert.match(remeasure, /\[\.\.\.config\.sources, \.\.\.config\.exclusions\]/, "sources or exclusions are left out of the recheck");
  assert.match(remeasure, /fetchAndCacheSize\(path\)/);
});

test("a missing exclusion adds nothing to the Excluded totals", () => {
  assert.match(slice(FILE, "function refreshExcludedSummary(", "\n}"), /stats\.dirs \+ \(missingFolders\.has\(ex\) \? 0 : 1\)/,
    "a folder that is not there is still counted as one excluded dir");
});

test("new presets are named in words", () => {
  const text = read(FILE);
  assert.match(text, /generateUniquePresetName\("Blank Preset"\)/);
  assert.match(text, /generateUniquePresetName\("From Current"\)/);
  assert.doesNotMatch(text, /"BlankPreset"|"FromCurrent"/, "a preset is named in code style");
});
