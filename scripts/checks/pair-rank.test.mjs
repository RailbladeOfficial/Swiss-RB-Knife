/* =============================================================================
   PAIR RANKING  (true unit tests)
   -----------------------------------------------------------------------------
   core/pair-rank.ts imports nothing, so Node runs it directly. These pin the
   promise its header makes: history is never forgotten, a recent change of
   habit wins quickly, and every choice is offered exactly once.
============================================================================= */

import test from "node:test";
import assert from "node:assert/strict";
import { rankNames, usualPartner, useWeight } from "../../src/core/pair-rank.ts";

const TODAY = "2026-10-02";
const daysAgo = (n) => new Date(Date.parse(TODAY) - n * 86_400_000).toISOString().slice(0, 10);
const uses = (name, partner, ...ages) => ages.map((a) => ({ name, partner, date: daysAgo(a) }));

test("a use counts 1 forever, and up to 5 while it is recent", () => {
  assert.equal(useWeight(TODAY, TODAY), 5);
  assert.ok(Math.abs(useWeight(daysAgo(30), TODAY) - 3) < 1e-9, "the recent extra does not halve in 30 days");
  const old = useWeight(daysAgo(3650), TODAY);
  assert.ok(old >= 1, "an old use stops counting at all");
  assert.ok(old < 1.0001, "an old use keeps its recent extra forever");
  assert.equal(useWeight("not a date", TODAY), 1, "an unreadable date is not counted exactly once");
});

test("what you file WITH the other field comes first, then overall use, then A-Z", () => {
  const history = [
    ...uses("Groceries", "Walmart", 5, 12, 40),
    ...uses("Household", "Walmart", 20),
    ...uses("Gas", "Shell", 1, 2, 3, 4, 5, 6),
  ];
  const names = ["Utilities", "Gas", "Household", "Groceries", "Eating Out"];
  assert.deepEqual(rankNames(names, history, "walmart", TODAY), ["Groceries", "Household", "Gas", "Eating Out", "Utilities"]);
  // With nothing in the other field it is plain overall use.
  assert.deepEqual(rankNames(names, history, "", TODAY), ["Gas", "Groceries", "Household", "Eating Out", "Utilities"]);
  // Every choice exactly once, whatever the history names.
  assert.deepEqual([...rankNames(names, [...history, ...uses("Retired Thing", "Walmart", 1)], "Walmart", TODAY)].sort(), [...names].sort());
});

test("long history holds, and a recent change of habit takes over", () => {
  const old = uses("Household", "Walmart", ...Array.from({ length: 20 }, (_, i) => 400 + i));
  assert.equal(usualPartner(["Household", "Groceries"], [...old, ...uses("Groceries", "Walmart", 1, 2)], "Walmart", TODAY), "Household",
    "two recent uses already outweigh twenty old ones");
  assert.equal(usualPartner(["Household", "Groceries"], [...old, ...uses("Groceries", "Walmart", 1, 3, 6, 9, 12)], "Walmart", TODAY), "Groceries",
    "a month of the new habit still loses to the old one");
});

test("no guess where there is nothing to go on", () => {
  assert.equal(usualPartner(["Gas"], uses("Gas", "Shell", 1), "", TODAY), null);
  assert.equal(usualPartner(["Gas"], uses("Gas", "Shell", 1), "Walmart", TODAY), null);
  // Only names on offer: a retired one is never filled in.
  assert.equal(usualPartner(["Gas"], uses("Old Store", "Walmart", 1), "Walmart", TODAY), null);
});
