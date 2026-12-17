/* =============================================================================
   HOLIDAY WINDOWS
   -----------------------------------------------------------------------------
   Which Holiday theme a given day shows, with Full Holiday Season on and off.
   #291 moved Valentine to Feb 12 to 15 and Patriot to Jul 1 to 7, and the
   Railblade website copies these dates, so a change here that nobody meant
   would show the wrong theme in the app and leave the website disagreeing.

   cycle-theme.ts imports the shell, so it can't be loaded whole. The date math
   (from the HolidayWindow type through getActiveHolidayThemeId) only reads
   `settings` and THEME_GROUPS, so that section is run on its own, with
   theme-ids.ts (which imports nothing) for the real holiday order.
============================================================================= */

import test from "node:test";
import assert from "node:assert/strict";
import { stripTypeScriptTypes } from "node:module";
import { slice } from "./_source.mjs";
import { THEME_GROUPS } from "../../src/theme/theme-ids.ts";

const section = slice(
  "src/theme/cycle-theme.ts",
  "type HolidayWindow",
  "/** Same \"is a Holiday Override live right now\"",
);
const activeHoliday = new Function(
  "settings",
  "THEME_GROUPS",
  `${stripTypeScriptTypes(section)}\nreturn getActiveHolidayThemeId;`,
);

/** The Holiday theme shown on that day, or null. Months count from 1. */
function on(fullSeason, year, month, day) {
  const pick = activeHoliday({ cycleHolidayFullSeason: fullSeason }, THEME_GROUPS);
  return pick(new Date(year, month - 1, day, 12));
}

test("Full Holiday Season: Valentine runs Feb 12 to 15", () => {
  // 2027: Fat Tuesday is Feb 9, so Mardi Gras is over before Valentine starts.
  assert.notEqual(on(true, 2027, 2, 11), "valentine");
  assert.equal(on(true, 2027, 2, 12), "valentine");
  assert.equal(on(true, 2027, 2, 15), "valentine");
  assert.notEqual(on(true, 2027, 2, 16), "valentine");
});

test("Full Holiday Season: Jun 30 is Rainbow, and Patriot runs Jul 1 to 7", () => {
  assert.equal(on(true, 2027, 6, 30), "rainbow");
  assert.equal(on(true, 2027, 7, 1), "patriot");
  assert.equal(on(true, 2027, 7, 7), "patriot");
  assert.equal(on(true, 2027, 7, 8), null);
});

test("one day only: Valentine is Feb 14 and Patriot is Jul 4", () => {
  assert.equal(on(false, 2027, 2, 13), null);
  assert.equal(on(false, 2027, 2, 14), "valentine");
  assert.equal(on(false, 2027, 2, 15), null);
  assert.equal(on(false, 2027, 7, 3), null);
  assert.equal(on(false, 2027, 7, 4), "patriot");
  assert.equal(on(false, 2027, 7, 5), null);
});

test("Valentine wins its days over a late Mardi Gras season", () => {
  // 2029: Fat Tuesday is Feb 13, so the Carnival season covers Feb 12 and 13.
  assert.equal(on(true, 2029, 2, 11), "mardi-gras");
  assert.equal(on(true, 2029, 2, 12), "valentine");
  assert.equal(on(true, 2029, 2, 13), "valentine");
});
