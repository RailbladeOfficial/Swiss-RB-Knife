/* =============================================================================
   SUGGEST: the app's own list of suggestions under a text field
   -----------------------------------------------------------------------------
   Replaces the browser's <datalist> everywhere the app offers names to pick
   from (Budget's sources and categories, Time Tracker's activities and
   projects, Game Stats' players, the quick action forms).

   WHY NOT THE DATALIST. It is drawn by the OS, so it ignores the theme, and
   it decides its own order. The point of the pairing suggestions (see
   pair-rank.ts) is the order, and a list that may re-sort what it is given
   cannot be trusted with it. This one shows exactly what the caller ranks,
   filtered by what has been typed, in the same panel style as the rest of the
   app's pickers.

   KEYS: Down/Up move through it, Enter takes the highlighted row, Escape
   closes it. Enter with nothing highlighted, and Tab, are left alone, so a
   form that adds on Enter still does and Tab still moves on.

   A pick sets the field and sends it the same "input" and "change" events
   typing would, so a tool's drafts, previews and fill-ins run as normal.

   A LEAF: imports nothing.
============================================================================= */

/** The choices, in the order to show them. Called with the typed text each
 *  time the list is drawn; filtering by that text happens here. */
export type SuggestSource = (typed: string) => string[];

const MAX_ROWS = 40;

let panel: HTMLElement | null = null;
let panelFor: HTMLInputElement | null = null;
let teardown: (() => void) | null = null;

/** Takes the list down. Safe to call when nothing is open. */
export function closeSuggest(): void {
  teardown?.();
  teardown = null;
  panel?.remove();
  panel = null;
  panelFor = null;
}

/** Gives `input` an app-drawn suggestion list. Any datalist it pointed at is
 *  let go of, so the OS list never shows on top of this one. */
export function attachSuggest(input: HTMLInputElement, source: SuggestSource): void {
  input.removeAttribute("list");
  input.autocomplete = "off";
  const open = (): void => openSuggest(input, source);
  input.addEventListener("focus", open);
  input.addEventListener("click", open);
  input.addEventListener("input", (e) => {
    // A pick sends "input" too; that one must not reopen the list it closed.
    if ((e as InputEvent).inputType !== undefined) open();
  });
  input.addEventListener("blur", () => {
    if (panelFor === input) closeSuggest();
  });
  // Capture, so this runs before a tool's own Enter-to-add on the same field
  // (a capture listener on the target fires ahead of its plain ones), and a
  // highlighted pick can stop that Enter from also adding the entry.
  input.addEventListener("keydown", (e) => {
    if (panelFor !== input || !panel) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        open();
      }
      return;
    }
    const rows = Array.from(panel.querySelectorAll<HTMLElement>(".app-suggest-row"));
    const at = rows.findIndex((r) => r.classList.contains("is-active"));
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (rows.length === 0) return;
      const next = at === -1
        ? (e.key === "ArrowDown" ? 0 : rows.length - 1)
        : (at + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
      rows.forEach((r, i) => r.classList.toggle("is-active", i === next));
      rows[next].scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter" && at !== -1) {
      // Taken, not passed on: Enter here picks, it does not also submit.
      e.preventDefault();
      e.stopImmediatePropagation();
      pick(input, rows[at].dataset.value ?? "");
    } else if (e.key === "Escape") {
      // One press, one thing: this closes the list and the modal stays.
      e.preventDefault();
      e.stopImmediatePropagation();
      closeSuggest();
    } else if (e.key === "Tab") {
      closeSuggest();
    }
  }, { capture: true });
}

function pick(input: HTMLInputElement, value: string): void {
  closeSuggest();
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function openSuggest(input: HTMLInputElement, source: SuggestSource): void {
  if (input.disabled || input.readOnly) return;
  const typed = input.value.trim().toLowerCase();
  const all = source(input.value.trim());
  // Hidden when the field already holds exactly the one match: there is
  // nothing left to choose.
  const matches = all.filter((v) => !typed || v.toLowerCase().includes(typed)).slice(0, MAX_ROWS);
  if (matches.length === 0 || (matches.length === 1 && matches[0].toLowerCase() === typed)) {
    if (panelFor === input) closeSuggest();
    return;
  }

  closeSuggest();
  const el = document.createElement("div");
  el.className = "app-suggest";
  for (const value of matches) {
    const row = document.createElement("button");
    row.type = "button";
    row.tabIndex = -1;
    row.className = "app-suggest-row";
    row.dataset.value = value;
    row.textContent = value;
    // Mousedown moves focus, which would blur the field and close this first.
    row.addEventListener("mousedown", (e) => e.preventDefault());
    row.addEventListener("click", () => pick(input, value));
    el.appendChild(row);
  }
  document.body.appendChild(el);
  panel = el;
  panelFor = input;
  position(el, input);

  // Positioned in window coordinates against a layout that may move, so it
  // is closed rather than chased, the same rule the menus follow.
  const controller = new AbortController();
  const { signal } = controller;
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (!el.contains(e.target as Node) && e.target !== input) closeSuggest();
    },
    { signal },
  );
  window.addEventListener("resize", closeSuggest, { signal });
  document.addEventListener(
    "scroll",
    (e) => {
      if (!el.contains(e.target as Node)) closeSuggest();
    },
    { signal, capture: true },
  );
  teardown = () => controller.abort();
}

/** Under the field and at least as wide, flipped above when there is no room
 *  below, and never off the side of the window. */
function position(el: HTMLElement, input: HTMLElement): void {
  const rect = input.getBoundingClientRect();
  const gap = 3;
  el.style.minWidth = `${Math.max(rect.width, 160)}px`;
  const height = el.offsetHeight;
  const below = window.innerHeight - rect.bottom - gap;
  const flip = height > below && rect.top - gap > below;
  el.style.top = flip ? `${Math.max(gap, rect.top - gap - height)}px` : `${rect.bottom + gap}px`;
  el.style.left = `${Math.max(gap, Math.min(rect.left, window.innerWidth - el.offsetWidth - gap))}px`;
}

/** For a field fed from a <datalist> the app keeps filled: the same choices,
 *  in the datalist's own order, drawn by the app. */
export function suggestFromDatalist(input: HTMLInputElement, datalistId: string): void {
  attachSuggest(input, () => {
    const list = document.getElementById(datalistId);
    return list ? Array.from(list.querySelectorAll("option")).map((o) => o.value) : [];
  });
}
