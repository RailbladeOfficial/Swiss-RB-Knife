/* =============================================================================
   THE APP-WIDE RIGHT-CLICK ROWS: which ones, in what order
   -----------------------------------------------------------------------------
   Every right-click on a background ends with the same rows (About, App
   Settings, Toggle View, Exit), and tools' quick actions can join them. Which
   rows show and in what order is a setting, edited in Settings > Preferences >
   Right-Click Menu > Customize, on the Edit Global Right Click Menu Actions
   screen.

   A LEAF: imports nothing. The list, its defaults and its ordering rules are
   plain data, so settings-store.ts can build its defaults from here without
   joining shell.ts's import loop. What a row DOES lives in shell.ts, which
   owns the actions; this file only names them.

   EXIT IS ALWAYS LAST when it shows. It can be hidden, but no sort and no drag
   moves it, because the one row that ends the app belongs where a hand
   reaching for it expects it, under everything else.
============================================================================= */

export type GlobalMenuSort = "classic" | "az" | "za" | "custom";

export const GLOBAL_MENU_SORTS: GlobalMenuSort[] = ["classic", "az", "za", "custom"];

/** One row as stored: which, and whether it shows. Array order is the order
 *  under the Custom sort. */
export interface GlobalMenuItemState {
  id: string;
  shown: boolean;
}

export interface GlobalMenuDef {
  id: string;
  label: string;
  /** The tool this row belongs to, as an ALL_TOOLS key. A row whose tool is
   *  turned off never shows, whatever its own switch says. */
  tool?: string;
  /** Whether a fresh install, or one that has never seen this row, shows it. */
  defaultShown: boolean;
  /** For a row that only shows some of the time, what the editor says about
   *  when. The condition itself is shell.ts's GLOBAL_MENU_WHEN. */
  whenNote?: string;
}

export const GLOBAL_MENU_EXIT_ID = "exit";

/** Every row there is, in Classic order. A row added here reaches existing
 *  installs through normalizeGlobalMenu, hidden or shown per defaultShown. */
export const GLOBAL_MENU_DEFS: GlobalMenuDef[] = [
  { id: "about", label: "About…", defaultShown: true },
  { id: "settings", label: "App Settings…", defaultShown: true },
  { id: "view", label: "Toggle View (F11)", defaultShown: true },
  // Quick actions: a tool's most common entry, from any screen. Hidden until
  // switched on, so an install that never asks for them sees no change.
  { id: "budget-income", label: "Add Income…", tool: "tracking/budget", defaultShown: false },
  { id: "budget-expense", label: "Add Expense…", tool: "tracking/budget", defaultShown: false },
  { id: "tt-add", label: "Add Activity…", tool: "tracking/time-tracker", defaultShown: false },
  { id: "tt-start", label: "Start Activity…", tool: "tracking/time-tracker", defaultShown: false },
  { id: "tt-end", label: "End Activity", tool: "tracking/time-tracker", defaultShown: false, whenNote: "Shows while an activity is running" },
  { id: "kanban-add", label: "Add Task…", tool: "productivity/kanban", defaultShown: false },
  { id: "countdown-start", label: "Start Timer…", tool: "productivity/countdown", defaultShown: false },
  { id: "tts-set", label: "Set TTS Message…", tool: "productivity/tts-repeater", defaultShown: false },
  { id: GLOBAL_MENU_EXIT_ID, label: "Exit Swiss RB Knife…", defaultShown: true },
];

export function globalMenuDef(id: string): GlobalMenuDef | undefined {
  return GLOBAL_MENU_DEFS.find((d) => d.id === id);
}

export function freshGlobalMenu(): GlobalMenuItemState[] {
  return GLOBAL_MENU_DEFS.map((d) => ({ id: d.id, shown: d.defaultShown }));
}

/** A stored list made whole: unknown ids dropped, duplicates dropped, a row
 *  this install has never seen slotted in after its Classic-order neighbor
 *  (not appended, the same rule the sidebar follows), and Exit moved last. */
export function normalizeGlobalMenu(raw: unknown): GlobalMenuItemState[] {
  if (!Array.isArray(raw)) return freshGlobalMenu();
  const seen = new Set<string>();
  const items: GlobalMenuItemState[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const { id, shown } = entry as Partial<GlobalMenuItemState>;
    if (typeof id !== "string" || !globalMenuDef(id) || seen.has(id)) continue;
    seen.add(id);
    items.push({ id, shown: shown !== false });
  }
  GLOBAL_MENU_DEFS.forEach((def, i) => {
    if (seen.has(def.id)) return;
    const before = GLOBAL_MENU_DEFS.slice(0, i).reverse().find((d) => seen.has(d.id));
    const at = before ? items.findIndex((it) => it.id === before.id) + 1 : 0;
    items.splice(at, 0, { id: def.id, shown: def.defaultShown });
    seen.add(def.id);
  });
  return exitLast(items);
}

function exitLast(items: GlobalMenuItemState[]): GlobalMenuItemState[] {
  return [
    ...items.filter((it) => it.id !== GLOBAL_MENU_EXIT_ID),
    ...items.filter((it) => it.id === GLOBAL_MENU_EXIT_ID),
  ];
}

/** What A-Z reads: the label without the trailing ellipsis a row that opens
 *  something carries, so "About…" sorts as "About". */
function sortKey(id: string): string {
  return (globalMenuDef(id)?.label ?? id).replace(/…$/, "").toLowerCase();
}

/** The rows in the order the sort asks for, Exit last whatever it is. */
export function orderGlobalMenu(
  items: GlobalMenuItemState[],
  sort: GlobalMenuSort,
): GlobalMenuItemState[] {
  let ordered = [...items];
  if (sort === "classic") {
    const rank = (id: string): number => GLOBAL_MENU_DEFS.findIndex((d) => d.id === id);
    ordered.sort((a, b) => rank(a.id) - rank(b.id));
  } else if (sort === "az" || sort === "za") {
    ordered.sort((a, b) => sortKey(a.id).localeCompare(sortKey(b.id)));
    if (sort === "za") ordered.reverse();
  }
  ordered = exitLast(ordered);
  return ordered;
}
