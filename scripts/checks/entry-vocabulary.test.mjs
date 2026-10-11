/* =============================================================================
   IF IT IS ON AN ENTRY, SETUP TRACKS IT
   -----------------------------------------------------------------------------
   Time Tracker, Budget and Game Stats each keep a Setup list of the things
   their entries name: activities and projects; income sources, categories and
   expense descriptions; player profiles and tables. An entry naming something
   Setup does not list is a value nobody can rename, retire or filter by.

   The rule is held at two choke points per tool, not at each of the many
   ways an entry is made: the one function that writes the tool's entries, and
   the load. So these checks prove three things:

     1. the tracking function actually tracks, by running it on a sample;
     2. the writer calls it before writing, and the load calls it;
     3. nothing else writes the entries, which is what makes (2) a guarantee
        rather than a habit. A new write path that skips the writer fails here.
============================================================================= */

import test from "node:test";
import assert from "node:assert/strict";
import { stripTypeScriptTypes } from "node:module";
import { read, slice } from "./_source.mjs";

/** A function's body, from its declaration to its first top-level close, with
 *  its type annotations stripped so it can be run. Node strips rather than
 *  compiles, so what runs is the code as written, line for line. */
function body(file, marker) {
  // Stripped whole: a bare body with a return in it is not a program. The
  // signature's types become blanks, so the first brace left is the body's.
  const fn = stripTypeScriptTypes(`${slice(file, marker, "\n}")}\n}`);
  return fn.slice(fn.indexOf("{") + 1, fn.lastIndexOf("}"));
}

/** Every line in `file` matching `re`, with the function it sits in. */
function callSites(file, re) {
  const text = read(file);
  const sites = [];
  for (const m of text.matchAll(re)) {
    const before = text.slice(0, m.index);
    const decl = [...before.matchAll(/^(?:export\s+)?(?:async\s+)?function\s+(\w+)/gm)].at(-1);
    sites.push(decl ? decl[1] : "(top level)");
  }
  return sites;
}

test("Time Tracker: every activity and project on an entry is in Setup", () => {
  const file = "src/tool/time-tracker.ts";
  const run = new Function(
    "entries", "activities", "projects", "newId", "nextProjectNumber", "saveSettings",
    "refreshActivityDatalist", "refreshProjectDatalist", "renderActivitiesList", "renderProjectsList",
    body(file, "function trackEntryVocabulary("),
  );
  const activities = [{ id: "a1", name: "Coding", status: "active" }, { id: "a2", name: "Old", status: "retired" }];
  const projects = [];
  let saved = 0;
  const noop = () => {};
  const added = run(
    [
      { activity: "coding", project: "" }, // a case variant of one Setup has
      { activity: "Old", project: "" }, // retired still counts as tracked
      { activity: "Meetings", project: "Swiss RB Knife" },
    ],
    activities, projects, () => "new", () => 1, () => saved++, noop, noop, noop, noop,
  );
  assert.equal(added, true);
  assert.deepEqual(activities.map((a) => a.name), ["Coding", "Old", "Meetings"], "a name was missed or doubled");
  assert.deepEqual(projects.map((p) => p.name), ["Swiss RB Knife"]);
  assert.equal(saved, 1, "what was added to Setup is never saved");

  assert.match(body(file, "async function saveToDisk("), /^\s*trackEntryVocabulary\(\);/, "entries are written before Setup is brought into line");
  assert.match(slice(file, "Promise.all([", "const draftHasData"), /trackEntryVocabulary\(\)/, "a loaded file is drawn before Setup is brought into line");
  assert.deepEqual(callSites(file, /saveToolJson\("time-tracker", "data"/g), ["saveToDisk"], "entries are written somewhere other than saveToDisk");
});

test("Budget: every source, category and description on an entry is in Setup", () => {
  const file = "src/tool/budget.ts";
  const run = new Function("data", "newId", body(file, "function trackEntryReferences("));
  const data = {
    incomeSources: [{ id: "s1", name: "Job", status: "active" }],
    categories: [{ id: "c1", name: "Unknown Category", status: "active" }],
    expenseSources: [{ id: "e1", name: "Groceries", status: "retired" }],
    incomeEntries: [{ sourceId: "s1" }, { sourceId: "gone" }],
    fluctuatingExpenses: [
      { categoryId: "lost", description: "groceries" },
      { categoryId: "c1", description: "Gas" },
    ],
  };
  run(data, () => "new");
  assert.deepEqual(data.incomeSources.map((s) => [s.id, s.name]), [["s1", "Job"], ["gone", "Unknown Source"]]);
  // Kept under its own id, and never given a name Setup already uses.
  assert.deepEqual(data.categories.map((c) => [c.id, c.name]), [["c1", "Unknown Category"], ["lost", "Unknown Category 2"]]);
  assert.deepEqual(data.expenseSources.map((s) => s.name), ["Groceries", "Gas"], "a retired description was doubled, or a new one missed");

  assert.match(body(file, "async function saveToDisk("), /^\s*trackEntryReferences\(\);/, "entries are written before Setup is brought into line");
  assert.match(body(file, "async function loadFromDisk("), /trackEntryReferences\(\);/, "a loaded file is drawn before Setup is brought into line");
  for (const cmd of ["save_budget_data", "budget_save_encrypted"]) {
    assert.deepEqual(
      callSites(file, new RegExp(String.raw`invoke\("${cmd}"`, "g")),
      ["saveToDisk"],
      `${cmd} is called somewhere other than saveToDisk`,
    );
  }
});

test("Setup's Delete is offered only for a retired item nothing is recorded against", () => {
  /* History is never deleted, or rewritten, to tidy a list. Each tool's
     Delete button is gated on retired AND unused, and each tool's confirm
     checks again at the moment it runs. Before this, Budget took a retired
     bill's whole payment history with it, and Time Tracker renamed every
     entry under a deleted activity to "Unknown". */
  const budget = body("src/tool/budget.ts", "function canDeleteSetupItem(");
  assert.match(budget, /item\.status === "retired" && setupItemUseCount\(/, "Budget offers Delete for an item with history");
  assert.match(body("src/tool/budget.ts", "function setupItemUseCount("), /billInstances\.filter\(\(i\) => i\.billId === id\)/, "a bill's payments do not count as its history");
  const budgetSrc = read("src/tool/budget.ts");
  assert.doesNotMatch(budgetSrc, /deleteBtn\.style\.display = item\.status === "retired"/, "a Budget Delete button is gated on retired alone");
  assert.doesNotMatch(budgetSrc, /billDeleteBtn\.style\.display = bill\.status === "retired"/, "the bill Delete button is gated on retired alone");
  assert.doesNotMatch(budgetSrc, /billInstances\.filter\(\s*\(inst\) => inst\.billId !== id/, "deleting a bill removes its payment history");
  assert.match(slice("src/tool/budget.ts", "function confirmSetupDelete(", "switch (kind)"), /if \(uses > 0\)/, "Budget's delete does not check again when it runs");

  const tt = read("src/tool/time-tracker.ts");
  assert.equal((tt.match(/item\.status === "retired" && entryCountFor\(/g) ?? []).length, 2, "Time Tracker offers Delete for an activity or project with history");
  assert.doesNotMatch(tt, /e\.(activity|project) = "Unknown"/, "deleting renames entries to Unknown");
  assert.match(slice("src/tool/time-tracker.ts", "function getTTSetupDeleteModal(", "\n}"), /if \(uses > 0\)/, "Time Tracker's delete does not check again when it runs");

  assert.match(body("src/tool/game-stats.ts", "function canDeleteProfile("), /status === "retired" && gameCountFor\(/, "Game Stats offers Delete for a player with games");
});

test("Game Stats: every player in a game is a profile, and every roster a table", () => {
  const file = "src/tool/game-stats.ts";
  const profiles = [{ id: "p1", name: "Sam", status: "retired" }];
  let backfilled = 0;
  const run = new Function("games", "profiles", "backfillTables", body(file, "function trackGameReferences("));
  run(
    [{
      playerIds: ["p1", "p2"],
      rounds: [{ participantIds: ["p1", "p2"], scores: { p1: 5, p2: 3, p3: null } }],
    }],
    profiles,
    () => backfilled++,
  );
  assert.deepEqual(profiles.map((p) => [p.id, p.name]), [["p1", "Sam"], ["p2", "Unknown Player"], ["p3", "Unknown Player 2"]]);
  assert.equal(backfilled, 1, "rosters are not given their tables");

  assert.match(body(file, "async function saveToDisk("), /^\s*trackGameReferences\(\);/, "games are written before Setup is brought into line");
  assert.match(body(file, "async function loadFromDisk("), /trackGameReferences\(\);/, "loaded games are drawn before Setup is brought into line");
  assert.deepEqual(callSites(file, /invoke\("gs_save"/g), ["saveToDisk"], "games are written somewhere other than saveToDisk");
});

/* A RETIRED NAME IS NOT GIVEN AN ACTIVE TWIN. Typing a retired name into a
   form goes through each tool's find-or-create before it ever reaches the
   tracking above. Matching only ACTIVE names there made a second, active copy
   of a retired activity, project, source or category: two of one thing in
   Setup, with the history split between them. */
test("Time Tracker: typing a retired activity or project reuses it", () => {
  const file = "src/tool/time-tracker.ts";
  const noop = () => {};
  const activities = [{ id: "a1", name: "Interviewing", status: "retired" }];
  new Function("name", "activities", "newId", "saveSettings", "refreshActivityDatalist", "renderActivitiesList",
    body(file, "function findOrCreateActivity("))("interviewing", activities, () => "new", noop, noop, noop);
  assert.deepEqual(activities.map((a) => `${a.name}/${a.status}`), ["Interviewing/retired"], "a retired activity got an active twin");

  const projects = [{ id: "p1", projectNumber: 1, name: "Old Client", status: "retired" }];
  new Function("name", "projects", "newId", "nextProjectNumber", "saveSettings", "refreshProjectDatalist", "renderProjectsList",
    body(file, "function findOrCreateProject("))("Old Client", projects, () => "new", () => 2, noop, noop, noop);
  assert.deepEqual(projects.map((p) => `${p.name}/${p.status}`), ["Old Client/retired"], "a retired project got an active twin");
});

test("Budget: typing a retired source or category reuses it, and an active one still wins", () => {
  const run = new Function("list", "name", "newId", body("src/tool/budget.ts", "function findOrCreate("));
  const list = [{ id: "old", name: "Cinema 8", status: "retired" }];
  assert.equal(run(list, "cinema 8", () => "new"), "old", "a retired source got an active twin");
  assert.equal(list.length, 1);
  list.push({ id: "live", name: "Cinema 8", status: "active" });
  assert.equal(run(list, "Cinema 8", () => "new"), "live", "a retired copy was picked over the active one");
  assert.equal(run(list, "New Shop", () => "made"), "made");
});
