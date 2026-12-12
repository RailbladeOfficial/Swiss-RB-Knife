/* =============================================================================
   QUIET TEST OUTPUT
   -----------------------------------------------------------------------------
   Runs a test command and hides only the lines saying one test passed. All of
   the tests still run, and everything else is printed as it arrives: failures,
   skipped and ignored tests, warnings, crashes and the totals. An unknown line
   is always shown, so a format change makes this noisy, never misleading.

     node scripts/quiet-tests.mjs node --test "scripts/checks/*.test.mjs"
     npm test -- --all        shows every line

   The exit code is the test command's own. A run that "succeeds" without
   passing a single test fails here, because nothing was checked.
   ========================================================================== */

import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const PASSED = [
  /^\s*✔ .* \([\d.]+ms\)$/, // node --test
  /^test .* \.\.\. ok$/, // cargo test
  /^\s+(Compiling|Downloading|Downloaded) \S+/, // cargo build progress
];

/** True for a line that only says a test passed or a crate is building. */
export const isNoise = (line) => PASSED.some((re) => re.test(line));

/** Tests passed according to a totals line, or 0 for any other line. */
export function passedIn(line) {
  const m = line.match(/^ℹ pass (\d+)$/) ?? line.match(/^test result: .*?(\d+) passed;/);
  return m ? Number(m[1]) : 0;
}

function main(argv) {
  const all = argv.includes("--all");
  const [command, ...args] = argv.filter((a) => a !== "--all");
  if (!command) {
    console.error("quiet-tests: no test command given");
    process.exitCode = 1;
    return;
  }
  let passed = 0;
  const child = spawn(command === "node" ? process.execPath : command, args, {
    stdio: ["ignore", "pipe", "pipe"],
  });
  const show = (stream, out) =>
    createInterface({ input: stream, crlfDelay: Infinity }).on("line", (line) => {
      passed += passedIn(line);
      if (all || !isNoise(line)) out.write(`${line}\n`);
    });
  show(child.stdout, process.stdout);
  show(child.stderr, process.stderr);
  child.on("error", (e) => {
    console.error(`quiet-tests: could not run ${command}: ${e.message}`);
    process.exitCode = 1;
  });
  child.on("close", (code, signal) => {
    if (code !== 0) {
      console.error(`\nTESTS FAILED (${signal ? `stopped by ${signal}` : `exit code ${code}`})`);
      process.exitCode = code || 1;
    } else if (passed === 0) {
      console.error("\nTESTS FAILED: no test passed, so nothing was checked");
      process.exitCode = 1;
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
