/* =============================================================================
   ONE COPY OF THE APP AT A TIME (card #309)
   -----------------------------------------------------------------------------
   The claim itself is unit tested in single_instance.rs. These check the two
   places it is wired in, which a Rust unit test cannot see: that run() takes
   the claim before anything else starts, and that the import restart tells the
   relaunched process to wait for it instead of quitting.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";

import { read } from "./_source.mjs";

test("run() takes the single-instance claim before it starts anything", () => {
  const lib = read("src-tauri/src/lib.rs");
  const body = lib.slice(lib.indexOf("pub fn run() {"));
  const claim = body.indexOf("single_instance::claim()");
  assert.ok(claim > 0, "run() never takes the claim, so a second copy of the app can open");
  assert.ok(claim < body.indexOf("use_dev_webview_data_folder();"), "the claim comes after startup work");
  assert.ok(claim < body.indexOf("tauri::Builder::default()"), "the claim comes after the app is built");
});

test("the import restart lets the relaunched copy wait for the claim", () => {
  const archive = read("src-tauri/src/data_archive.rs");
  const fn = archive.slice(archive.indexOf("pub fn restart_for_import"));
  const flag = fn.indexOf("single_instance::RESTART_ENV");
  assert.ok(flag > 0, "restart_for_import does not mark the relaunch, so the new copy would quit");
  assert.ok(flag < fn.indexOf("app.restart();"), "the relaunch is marked only after it has started");
});
