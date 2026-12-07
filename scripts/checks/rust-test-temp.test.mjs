/* =============================================================================
   RUST TESTS LEAVE NOTHING IN TEMP
   -----------------------------------------------------------------------------
   Rust tests that need a folder on disk used to make their own under the
   system Temp folder and delete it on their last line, which never ran when an
   assertion failed, and some had no delete at all. About 340 folders had piled
   up by 2026-12-07. Now every test folder comes from ScratchDir in
   src-tauri/src/test_support.rs, which deletes itself however the test ends.

   This check keeps it that way: inside any Rust test module, a direct call to
   std::env::temp_dir() is a test making a folder ScratchDir won't delete.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { ROOT, read } from "./_source.mjs";

/** Every .rs file under src-tauri/src, as a path relative to the repo. */
function rustFiles(dir = "src-tauri/src") {
  const out = [];
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) out.push(...rustFiles(rel));
    else if (entry.name.endsWith(".rs")) out.push(rel);
  }
  return out;
}

test("rust tests make temp folders only through ScratchDir", () => {
  const offenders = [];
  for (const file of rustFiles()) {
    if (file.endsWith("/test_support.rs")) continue;
    const text = read(file);
    // Test modules sit at the end of each file, after their #[cfg(test)].
    const start = text.indexOf("#[cfg(test)]");
    if (start < 0) continue;
    const lines = text.slice(start).split("\n");
    const firstLine = text.slice(0, start).split("\n").length;
    lines.forEach((line, i) => {
      if (/env::temp_dir\(\)/.test(line)) offenders.push(`${file}:${firstLine + i}`);
    });
  }
  assert.deepEqual(offenders, [], `use crate::test_support::scratch instead of env::temp_dir() at: ${offenders.join(", ")}`);
});

test("the scratch folder helper still deletes on drop and checks that it did", () => {
  const src = read("src-tauri/src/test_support.rs");
  assert.match(src, /impl Drop for ScratchDir/, "ScratchDir no longer deletes its folder on drop");
  assert.match(src, /fn a_scratch_folder_is_gone_even_when_the_test_fails/, "the failing-test cleanup test is gone");
  assert.match(read("src-tauri/src/lib.rs"), /#\[cfg\(test\)\]\nmod test_support;/, "test_support is not compiled into the tests");
});
