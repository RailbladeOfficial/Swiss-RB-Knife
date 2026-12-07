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
  const m = toml.match(/^tauri = \{ version = "~?(\d+)\.(\d+)\.(\d+)"/m);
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

/* THE TAURI 2.12 HOLD (SRBK card #320). The installer template in
   src-tauri/installer/ is copied from a specific Tauri CLI, and CLI 2.13
   changes the stock template (new include files), so building on 2.13 breaks
   the installer. Until the template is re-copied for a newer CLI, the whole
   Tauri family stays on 2.12: the CLI exactly, the crate and the API on 2.12.x
   patches only. A plain `npm update` or `cargo update` then cannot drift. */
test("the Tauri CLI is pinned exactly while the installer template is written for 2.12", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.devDependencies["@tauri-apps/cli"], "2.12.1", "@tauri-apps/cli must be pinned to exactly 2.12.1");
  const lock = JSON.parse(read("package-lock.json")).packages;
  assert.equal(lock["node_modules/@tauri-apps/cli"]?.version, "2.12.1", "package-lock.json has a different Tauri CLI than package.json pins");
});

test("the Tauri crate and API are held to 2.12 patches", () => {
  const toml = read("src-tauri/Cargo.toml");
  assert.match(toml, /^tauri = \{ version = "~2\.12\.\d+"/m, "tauri in Cargo.toml must be held with ~2.12.x");
  const pkg = JSON.parse(read("package.json"));
  assert.match(pkg.dependencies["@tauri-apps/api"], /^~2\.12\.\d+$/, "@tauri-apps/api must be held with ~2.12.x");
  for (const v of lockedVersions("tauri")) {
    assert.ok(v[0] === 2 && v[1] === 12, `Cargo.lock has tauri ${v.join(".")}; it must stay on 2.12`);
  }
});

test("there is only one copy of the Tauri API, so plugins talk to the same one as the app", () => {
  /* Newer plugins ask for a newer API and npm would nest a second copy under
     them. package.json's overrides make every package share the app's. */
  const lock = JSON.parse(read("package-lock.json")).packages;
  const copies = Object.keys(lock).filter((k) => k.endsWith("node_modules/@tauri-apps/api"));
  assert.deepEqual(copies, ["node_modules/@tauri-apps/api"], `more than one @tauri-apps/api: ${copies.join(", ")}`);
});

test("the dialog plugin's JavaScript and Rust halves are on the same minor version", () => {
  const lock = JSON.parse(read("package-lock.json")).packages;
  const js = (lock["node_modules/@tauri-apps/plugin-dialog"]?.version ?? "").split(".").map(Number);
  const rust = lockedVersions("tauri-plugin-dialog");
  assert.equal(rust.length, 1, "expected exactly one tauri-plugin-dialog in Cargo.lock");
  assert.deepEqual(js.slice(0, 2), rust[0].slice(0, 2), `dialog plugin is ${js.join(".")} in JS but ${rust[0].join(".")} in Rust`);
});
