/* =============================================================================
   DEPENDENCY FLOORS
   -----------------------------------------------------------------------------
   Versions of libraries underneath the app that are known to break it. Nothing
   in the app's own code can catch these, because the fault is not in it.

   THE ALT+TAB FREEZE. tao before 0.36 (the windowing layer under Tauri, used
   through Tauri 2.11) holds its keyboard-layout lock while it peeks at the
   next message. Peeking lets Windows deliver a focus-loss message right
   there, and the focus-loss handler takes the same lock, so the window thread
   waits on itself forever. Alt+Tab is the natural trigger: a key goes up while
   the window is losing focus. The window then stops answering, and because
   WebView2's windows share its input queue, Windows can no longer switch away
   from it: Alt+Tab, Win+Tab and taskbar clicks do nothing until the app is
   killed. Every hang report Windows had filed for this app, back to 0.3.3, was
   this kind of hang. Fixed in tao 0.36, which Tauri 2.12 pulls in.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";

import { read } from "./_source.mjs";

/** Every version of `name` in Cargo.lock, as [major, minor, patch]. */
function lockedVersions(name) {
  const found = [];
  for (const block of read("src-tauri/Cargo.lock").split("[[package]]")) {
    const n = block.match(/^name = "([^"]+)"$/m);
    const v = block.match(/^version = "(\d+)\.(\d+)\.(\d+)/m);
    if (n && v && n[1] === name) found.push([+v[1], +v[2], +v[3]]);
  }
  return found;
}

const atLeast = (v, floor) => {
  for (let i = 0; i < 3; i++) if (v[i] !== floor[i]) return v[i] > floor[i];
  return true;
};

test("the windowing layer is past the version that freezes Alt+Tab", () => {
  const tao = lockedVersions("tao");
  assert.ok(tao.length > 0, "tao is missing from Cargo.lock; the check is reading the wrong thing");
  for (const v of tao) {
    assert.ok(atLeast(v, [0, 36, 0]), `tao ${v.join(".")} has the focus-loss deadlock; it must be 0.36 or later`);
  }
});

test("Cargo.toml asks for a Tauri that brings the fixed windowing layer", () => {
  /* The lockfile is what builds, but Cargo.toml is what a fresh lockfile is
     resolved from. Without the floor here, regenerating the lock on a machine
     with an older registry cache could quietly land back on 2.11. */
  const toml = read("src-tauri/Cargo.toml");
  const m = toml.match(/^tauri = \{ version = "(\d+)\.(\d+)\.(\d+)"/m);
  assert.ok(m, "tauri's version in Cargo.toml should be a full x.y.z floor");
  assert.ok(atLeast([+m[1], +m[2], +m[3]], [2, 12, 1]), `tauri ${m.slice(1).join(".")} is below 2.12.1`);
});

test("the Tauri JavaScript packages match the Rust crate's minor version", () => {
  /* The Tauri CLI refuses to build when the crate and @tauri-apps/api disagree
     on major.minor, so a crate bump without these is a broken build. */
  const lock = JSON.parse(read("package-lock.json")).packages;
  for (const pkg of ["@tauri-apps/api", "@tauri-apps/cli"]) {
    const v = lock[`node_modules/${pkg}`]?.version ?? "";
    assert.match(v, /^2\.(1[2-9]|[2-9]\d)\./, `${pkg} is ${v}; it should be 2.12 or later`);
  }
});
