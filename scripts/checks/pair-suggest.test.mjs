/* =============================================================================
   PAIRING SUGGESTIONS: wiring
   -----------------------------------------------------------------------------
   The ranking itself is unit-tested in pair-rank.test.mjs. These hold the
   parts that fail quietly: a native datalist creeping back in (it reorders
   what it is given, which is the one thing this feature is), and a Setup
   switch that saves but is not restored, or is restored but never acted on.
============================================================================= */

import test from "node:test";
import assert from "node:assert/strict";
import { read, slice, filesUnder } from "./_source.mjs";
import { suggestionsFor } from "../../src/core/suggest.ts";

test("every suggestion list in the app is drawn by the app, not the OS", () => {
  assert.doesNotMatch(read("index.html"), /<input[^>]*\slist="/, "a field in index.html uses a native datalist");
  const strays = [];
  for (const file of filesUnder("src", ".ts")) {
    const text = read(file);
    if (/setAttribute\(\s*"list"/.test(text)) strays.push(file);
  }
  assert.deepEqual(strays, [], "these give a field a native datalist instead of attachSuggest");
});

const TOOLS = [
  {
    name: "Budget",
    file: "src/tool/budget.ts",
    keys: ["autoFillPair", "sourceFirst"],
    restore: "function applyBudgetSettings(",
    toggles: ["budgetAutoFillToggle", "budgetSourceFirstToggle"],
    order: "applyExpenseFieldOrder()",
    ranked: [/attachSuggest\(expenseCategoryInput, \(\) => rankedCategories\(expenseSourceInput\.value\)\)/, /attachSuggest\(expenseSourceInput, \(\) => rankedExpenseSources\(expenseCategoryInput\.value\)\)/],
  },
  {
    name: "Time Tracker",
    file: "src/tool/time-tracker.ts",
    keys: ["autoFillPair", "activityFirst"],
    restore: "function applyTTSettings(",
    toggles: ["ttAutoFillToggle", "ttActivityFirstToggle"],
    order: "applyTTFieldOrder()",
    ranked: [/attachSuggest\(activityInput, \(\) => rankedActivities\(projectInput\.value\)\)/, /attachSuggest\(projectInput, \(\) => rankedProjects\(activityInput\.value\)\)/],
  },
];

for (const tool of TOOLS) {
  test(`${tool.name}: both pairing switches are saved, restored and acted on`, () => {
    const src = read(tool.file);
    for (const key of tool.keys) {
      assert.match(src, new RegExp(String.raw`${key}: (appSettings|settings)\.${key}`), `${key} is never saved`);
      assert.match(src, new RegExp(String.raw`own\.${key}`), `${key} is never read back`);
    }
    const restore = slice(tool.file, tool.restore, "\n}");
    for (const id of tool.toggles) {
      assert.match(restore, new RegExp(`"${id}"`), `${id} reverts when Setup reopens`);
      assert.match(src, new RegExp(String.raw`getElementById\("${id}"\)!\.addEventListener\("change"`), `${id} changes nothing`);
    }
    // The order switch moves the fields as it changes, not only next launch.
    const orderUses = src.split(tool.order).length - 1;
    assert.ok(orderUses >= 2, "the field order is applied only once, or never");
    for (const re of tool.ranked) assert.match(src, re, "a pair field is not ranked by its partner");
    assert.match(src, /usualPartner\(/, "an empty partner field is never filled in");
    assert.match(src, /if \(!(appSettings|settings)\.autoFillPair \|\| target\.value\.trim\(\)\) return;/, "the fill-in ignores its switch, or overwrites a filled field");
  });
}

test("a suggestion list opens on typing, Down or its arrow, never on focus, and is sized like a menu", () => {
  const src = read("src/core/suggest.ts");
  const attach = slice("src/core/suggest.ts", "export function attachSuggest(", "\n}");
  assert.doesNotMatch(attach, /addEventListener\("(focus|click)", open/, "the list springs open when the field is focused or clicked");
  assert.match(attach, /arrow\.className = "app-suggest-arrow"/, "the field has no arrow to open the list");
  assert.match(attach, /inputType !== undefined\) \{[^}]*openSuggest\(input, source, "typing"\)/, "typing does not open the list");
  // The same eight and a half rows the right-click menus stop at, and kept
  // inside the window on whichever side it opens.
  assert.match(src, /const MAX_ROWS = 8\.5;/, "the list's row cap is not the menus' 8.5");
  assert.match(read("src/menu/menu.ts"), /const MAX_ROWS = 8\.5;/, "the menus' cap moved; keep the suggestion list in step");
  assert.match(slice("src/core/suggest.ts", "function place(", "\n}"), /Math\.min\(natural, room\)/, "the list can run off the window");
});

/* In a modal, Escape with the list open closes the list AND leaves the field,
   so the next press closes the modal. It used to keep focus in the field,
   which the modal's own Escape then spent leaving it: three presses to close a
   modal from an open list instead of two. */
test("in a modal, Escape closes the list and leaves the field, so the next one closes the modal", () => {
  const esc = slice("src/core/suggest.ts", '} else if (e.key === "Escape") {', "} else if");
  assert.match(esc, /closeSuggest\(\);/);
  assert.match(esc, /if \(input\.closest\("\.modal"\)\) input\.blur\(\);/, "the field keeps focus, so closing the modal takes a third press");
  assert.match(esc, /stopImmediatePropagation\(\)/, "the press that closes the list also reaches the modal and closes it");
});

/* Found in testing, 2026-12-15: a half-typed name, Tab away, Shift+Tab back
   and Down showed every choice instead of the ones matching the text. The
   rule is who wrote the text, not whether it is a whole name: "Claude" is
   both a whole name and the start of "Claude (Work)". */
test("Down filters text the user typed, and shows everything for text the app put there", () => {
  const all = ["Claude (Work)", "Groceries", "Claude", "Rent"];
  assert.deepEqual(suggestionsFor(all, "gr", "down", true), ["Groceries"], "Down ignores the half-typed text");
  assert.deepEqual(suggestionsFor(all, "Claude", "down", true), ["Claude (Work)", "Claude"], "a typed whole name that starts another should show both, in ranked order");
  assert.deepEqual(suggestionsFor(all, "Claude", "down", false), all, "a picked or filled-in name gives nothing to switch to");
  assert.deepEqual(suggestionsFor(all, "  ", "down", true), all, "Down on an empty field hides choices");
  assert.deepEqual(suggestionsFor(all, "gr", "arrow", true), all, "the arrow stopped showing everything");
  assert.deepEqual(suggestionsFor(all, "cl", "typing", true), ["Claude (Work)", "Claude"], "typing does not narrow, or loses the order");
  assert.deepEqual(suggestionsFor(all, "rent", "typing", true), [], "typing a whole name with no longer match still opens a one-row list");
  assert.deepEqual(suggestionsFor(all, "zzz", "down", true), [], "a list opens with nothing in it");
});

test("only the user's own typing marks a field's text as typed", () => {
  const attach = slice("src/core/suggest.ts", "export function attachSuggest(", "\n}");
  assert.match(attach, /inputType !== undefined\) \{\s*typedText\.set\(input, input\.value\);/, "typing is not remembered, or a pick counts as typing");
  assert.match(read("src/core/suggest.ts"), /typedText\.get\(input\) === input\.value/, "a value the app wrote since the typing still counts as typed");
});

/* Found in testing, 2026-12-15: arrowing to a name and pressing Tab moved on
   but left the field as typed. */
test("Tab with a row highlighted takes that row, then still moves on", () => {
  const tab = slice("src/core/suggest.ts", '} else if (e.key === "Tab") {', "}, { capture: true });");
  assert.match(tab, /if \(at !== -1\) pick\(input, rows\[at\]\.dataset\.value/, "Tab drops the highlighted row");
  assert.doesNotMatch(tab, /preventDefault/, "Tab no longer moves to the next field");
});

test("closing any window closes a suggestion list opened in it", () => {
  // Enter in a quick form's text field submits and closes the form. The list
  // lives on <body>, so without this it stayed on screen over the next view.
  const close = read("src/modal/modal.ts").split("  close(opts")[1];
  assert.ok(close, "Modal.close was not found");
  const body = close.slice(0, close.indexOf("\n  }\n"));
  assert.match(body, /closeSuggest\(\)/, "Modal.close leaves a suggestion list on screen");
});
