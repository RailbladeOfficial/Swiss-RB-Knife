/* =============================================================================
   QUIET TEST OUTPUT HIDES PASSES AND NOTHING ELSE
   -----------------------------------------------------------------------------
   Runs scripts/quiet-tests.mjs on small throwaway test files, the way
   `npm test` does. Hiding a failure or a skipped test would be far worse than
   the noise it removes, so each of those has its own case.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

import { ROOT, read } from "./_source.mjs";
import { isNoise, passedIn } from "../quiet-tests.mjs";

/** Runs `body` as a test file through quiet-tests, then deletes the file. */
function run(body, ...extra) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "srbk-quiet-tests-"));
  try {
    const file = path.join(dir, "sample.test.mjs");
    fs.writeFileSync(file, `import test from "node:test"; import assert from "node:assert/strict";\n${body}`);
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT; // set by the outer run; it stops an inner one from reporting
    const r = spawnSync(process.execPath, [path.join(ROOT, "scripts/quiet-tests.mjs"), "node", "--test", "--test-reporter=spec", file, ...extra], { encoding: "utf8", env });
    return { code: r.status, out: r.stdout + r.stderr };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    assert.equal(fs.existsSync(dir), false, `${dir} was left behind`);
  }
}

const PASS = `test("a good one", () => {});\n`;

test("a passing run hides the passes and keeps the totals", () => {
  const { code, out } = run(PASS);
  assert.equal(code, 0, out);
  assert.doesNotMatch(out, /a good one/);
  assert.match(out, /ℹ pass 1/);
});

test("a failing test is shown in full and fails the run", () => {
  const { code, out } = run(`${PASS}test("a bad one", () => assert.equal(1, 2, "one is not two"));`);
  assert.equal(code, 1, out);
  assert.match(out, /a bad one/);
  assert.match(out, /one is not two/);
  assert.match(out, /sample\.test\.mjs:\d+/, "the failure's location is missing");
  assert.match(out, /TESTS FAILED/);
});

test("a skipped test is named, with its reason", () => {
  const { code, out } = run(`${PASS}test("a skipped one", { skip: "needs Windows" }, () => {});`);
  assert.equal(code, 0, out);
  assert.match(out, /a skipped one.*needs Windows/);
});

test("a test file that crashes fails the run and shows why", () => {
  const { code, out } = run(`${PASS}throw new Error("fell over");`);
  assert.notEqual(code, 0, out);
  assert.match(out, /fell over/);
});

test("a run where nothing passed is a failure", () => {
  const { code, out } = run(`test("only a skip", { skip: true }, () => {});`);
  assert.equal(code, 1, out);
  assert.match(out, /nothing was checked/);
});

test("--all shows the passes too", () => {
  assert.match(run(PASS, "--all").out, /✔ a good one/);
});

test("cargo's passes are hidden, and its failures, ignores and warnings are not", () => {
  assert.equal(isNoise("test db::tests::opens ... ok"), true);
  assert.equal(isNoise("   Compiling serde v1.0.0"), true);
  for (const line of [
    "test db::tests::opens ... FAILED",
    "test db::tests::opens ... ignored, needs a real drive",
    "warning: unused variable: `x`",
    "error[E0425]: cannot find value `x` in this scope",
    "thread 'db::tests::opens' panicked at src/db.rs:10:5:",
    "test result: FAILED. 75 passed; 1 failed; 1 ignored; 0 measured",
  ]) assert.equal(isNoise(line), false, `hidden: ${line}`);
  assert.equal(passedIn("test result: ok. 76 passed; 0 failed; 1 ignored"), 76);
});

test("npm test and npm run test:rust both go through quiet-tests", () => {
  const { scripts } = JSON.parse(read("package.json"));
  assert.match(scripts.test, /quiet-tests\.mjs node --test/);
  assert.match(scripts["test:rust"], /quiet-tests\.mjs cargo test/);
});
