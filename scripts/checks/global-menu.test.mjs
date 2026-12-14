/* =============================================================================
   THE APP-WIDE RIGHT-CLICK ROWS  (true unit tests, plus the wiring)
   -----------------------------------------------------------------------------
   global-menu.ts imports nothing, so Node runs it directly. What it promises:
   Exit is last whatever the sort or the stored order says, a stored list
   from an older install gains new rows where they belong without losing its
   order, and every row it names does something in shell.ts.
============================================================================= */

import test from "node:test";
import assert from "node:assert/strict";
import { read, slice, exists } from "./_source.mjs";
import {
  GLOBAL_MENU_DEFS,
  GLOBAL_MENU_EXIT_ID,
  freshGlobalMenu,
  normalizeGlobalMenu,
  orderGlobalMenu,
} from "../../src/core/global-menu.ts";

const ids = (items) => items.map((it) => it.id);

test("Exit is the last row in every sort and every stored order", () => {
  assert.equal(GLOBAL_MENU_DEFS.at(-1).id, GLOBAL_MENU_EXIT_ID, "Exit is not last in Classic order");
  const scrambled = [
    { id: GLOBAL_MENU_EXIT_ID, shown: true },
    ...freshGlobalMenu().filter((it) => it.id !== GLOBAL_MENU_EXIT_ID).reverse(),
  ];
  for (const sort of ["classic", "az", "za", "custom"]) {
    assert.equal(ids(orderGlobalMenu(scrambled, sort)).at(-1), GLOBAL_MENU_EXIT_ID, `${sort} moves Exit up`);
  }
  assert.equal(ids(normalizeGlobalMenu(scrambled)).at(-1), GLOBAL_MENU_EXIT_ID, "a stored list keeps Exit above other rows");
});

test("A-Z reads the names, not the ellipsis", () => {
  const name = (id) => GLOBAL_MENU_DEFS.find((d) => d.id === id).label.replace(/…$/, "").toLowerCase();
  const others = GLOBAL_MENU_DEFS.map((d) => d.id).filter((id) => id !== GLOBAL_MENU_EXIT_ID);
  const expected = [...others].sort((a, b) => name(a).localeCompare(name(b)));
  assert.deepEqual(ids(orderGlobalMenu(freshGlobalMenu(), "az")), [...expected, GLOBAL_MENU_EXIT_ID]);
  assert.deepEqual(ids(orderGlobalMenu(freshGlobalMenu(), "za")), [...expected.reverse(), GLOBAL_MENU_EXIT_ID]);
  // "Add Task…" before "Add Activity…" would mean the ellipsis was compared.
  assert.ok(name("tt-add") < name("kanban-add"));
});

test("every quick action belongs to a tool and starts hidden", () => {
  for (const def of GLOBAL_MENU_DEFS) {
    if (["about", "settings", "view", GLOBAL_MENU_EXIT_ID].includes(def.id)) continue;
    assert.ok(def.tool, `${def.id} names no tool, so it shows with its tool turned off`);
    assert.equal(def.defaultShown, false, `${def.id} appears on installs that never asked for it`);
  }
});

test("a stored list keeps its order and choices, and gains rows it has never seen", () => {
  const stored = [
    { id: "view", shown: false },
    { id: "about", shown: true },
    { id: "nonsense", shown: true },
    { id: "about", shown: false },
  ];
  const result = normalizeGlobalMenu(stored);
  assert.ok(!ids(result).includes("nonsense"), "an unknown row survives");
  assert.equal(ids(result).filter((id) => id === "about").length, 1, "a duplicate row survives");
  assert.equal(result.find((it) => it.id === "view").shown, false, "a hidden row comes back shown");
  assert.ok(ids(result).indexOf("view") < ids(result).indexOf("about"), "the stored order is lost");
  assert.deepEqual([...ids(result)].sort(), ids(GLOBAL_MENU_DEFS).sort(), "a row is missing after normalizing");
  assert.deepEqual(normalizeGlobalMenu("garbage"), freshGlobalMenu(), "an unreadable value is not the default");
});

test("every row does something, and a tool's row needs its tool", () => {
  const shell = read("src/core/shell.ts");
  const actions = slice("src/core/shell.ts", "const GLOBAL_MENU_ACTIONS", "\n};");
  for (const def of GLOBAL_MENU_DEFS) {
    const key = def.id === GLOBAL_MENU_EXIT_ID ? "[GLOBAL_MENU_EXIT_ID]" : def.id;
    assert.ok(actions.includes(`${key}:`) || actions.includes(`"${key}":`), `${def.id} has no action`);
  }
  assert.match(slice("src/core/shell.ts", "function appMenuItems(", "\n}"), /globalMenuRowAvailable\(it\.id\)/, "a tool's row shows while its tool is off");
  assert.match(shell, /globalMenuItems: normalizeGlobalMenu\(merged\.globalMenuItems\)/, "the stored rows are not read back on load");
});

test("a quick action's row in the editor names its tool, and the menu does not", () => {
  const row = slice("src/core/menu-edit.ts", "function buildRow(", "\n}");
  assert.match(row, /if \(def\.tool\) \{[\s\S]*?badge\.textContent = toolLabel\(def\.tool\)/, "a tool's row does not say which tool");
  assert.ok(row.indexOf("global-menu-edit-tool") < row.indexOf("const eye ="), "the tool badge is not just before the eye");
  assert.doesNotMatch(slice("src/core/shell.ts", "function appMenuItems(", "\n}"), /toolLabel|ALL_TOOLS/, "the menu itself names the tool");
});

test("Toggle View can be kept in the menu while the sidebar is hidden, as its own switch", () => {
  const shell = read("src/core/shell.ts");
  assert.match(slice("src/core/shell.ts", "function appMenuItems(", "\n}"), /it\.shown \|\| keptForImmersive\(it\.id\)/, "a hidden Toggle View is never kept");
  assert.match(slice("src/core/shell.ts", "function keptForImmersive(", "\n}"), /id === "view" && settings\.globalMenuKeepViewInImmersive && isImmersive\(\)/, "the override ignores its switch or the view mode");
  assert.match(shell, /globalMenuKeepViewInImmersive: merged\.globalMenuKeepViewInImmersive !== false/, "the switch is not read back on load, or defaults off");
  const edit = read("src/core/menu-edit.ts");
  assert.match(slice("src/core/menu-edit.ts", "function render(): void {", "\n}"), /keepViewToggle\.checked = keepOn;/, "the switch reverts when the editor reopens");
  assert.match(edit, /keepViewToggle\.addEventListener\("change"/, "the switch changes nothing");
  // Locked On while Toggle View is shown, without touching the stored choice.
  const render = slice("src/core/menu-edit.ts", "function render(): void {", "\n}");
  assert.match(render, /keepViewToggle\.disabled = viewShown;/, "the switch can be changed while Toggle View is shown");
  assert.match(render, /const keepOn = viewShown \|\| settings\.globalMenuKeepViewInImmersive;/, "the locked switch does not read On");
  assert.doesNotMatch(render, /settings\.globalMenuKeepViewInImmersive = /, "drawing the switch overwrites the stored choice");
});

test("the editor lists hidden rows in their own group, like Edit Home/Sidebar", () => {
  const render = slice("src/core/menu-edit.ts", "function render(): void {", "\n}");
  assert.match(render, /listEl\.replaceChildren\(\.\.\.shown\.map\(buildRow\)\)/, "hidden rows are mixed into the shown list");
  assert.match(render, /hiddenListEl\.replaceChildren\(\.\.\.hidden\.map\(buildRow\)\)/, "hidden rows have no group of their own");
  assert.match(slice("src/core/menu-edit.ts", "function buildRow(", "\n}"), /draggable = available && !isExit && item\.shown/, "a hidden row can be dragged");
  // A drag reorders the shown rows only, and keeps the hidden ones.
  assert.match(slice("src/core/menu-edit.ts", "function commitOrderFromDom(", "\n}"), /\[\.\.\.shown, \.\.\.hidden\]/, "a drag drops the hidden rows");
});

/* THE TITLE BAR'S RIGHT-CLICK REACHES THE PAGE. It used to be dragged by a CSS
   `-webkit-app-region: drag`, which makes it a native caption: a right-click on
   it opened Windows' Restore/Move/Size menu, and the app menu attached to
   #titleBar only ever showed over the clock and close button. Tauri's drag
   region drags from a mousedown listener instead, so every other mouse button
   is left to the page. */
test("the editor shows what changed in its list, with no toasts", () => {
  assert.doesNotMatch(read("src/core/menu-edit.ts"), /\bflash\b/, "the editor toasts about what is already on screen");
});

test("Reset App Settings asks first, comes back, and updates the row count", () => {
  const src = slice("src/core/shell.ts", 'settingsReset.addEventListener("click"', "\n});");
  const asked = src.indexOf("appConfirm(");
  assert.ok(asked >= 0 && asked < src.indexOf("setSettings("), "the reset runs without asking");
  assert.match(src, /reopen: back/, "backing out does not return to App Settings");
  assert.match(
    src,
    /applySettings\(\);[\s\S]*refreshGlobalMenuBadge\(\);/,
    'the "N of M shown" count goes stale on a reset',
  );
});

test("Reset App Settings keeps App Lock unless its switch is turned on", () => {
  const reset = slice("src/core/shell.ts", 'settingsReset.addEventListener("click"', "\n});");
  assert.match(reset, /\.\.\.\(resetLock \? \{\} : \{ appLock, lockCredentialType \}\)/, "a reset drops App Lock unasked");
  assert.match(reset, /if \(resetLock\) void invoke\("clear_lock_hash"\)/, "resetting App Lock leaves its PIN on disk");
  const confirm = slice("src/core/shell.ts", "export function appConfirm(", "\n}");
  assert.match(confirm, /"appConfirmToggle"\) as HTMLInputElement\)\.checked = false/, "the switch remembers the last answer");
  assert.match(confirm, /opts\.toggleLabel \? "" : "none"/, "other confirms show the switch");
});

test("the title bar drags without swallowing its right-click", () => {
  const html = read("index.html");
  assert.match(html, /<div id="titleBar" data-tauri-drag-region="deep">/, "the title bar is no longer a drag region");
  assert.match(html, /<div id="windowControls" data-tauri-drag-region="false">/, "the clock and close button would start a drag");
  for (const file of ["src/core/shell.css", "src/core/base.css"].filter(exists)) {
    assert.doesNotMatch(read(file), /app-region:\s*drag/, `${file} brings back a native caption, which takes the right-click`);
  }
  const caps = read("src-tauri/capabilities/default.json");
  assert.match(caps, /"core:window:allow-start-dragging"/, "dragging the window is not permitted");
  assert.match(caps, /"core:window:allow-internal-toggle-maximize"/, "double-clicking the title bar to maximize is not permitted");
});
