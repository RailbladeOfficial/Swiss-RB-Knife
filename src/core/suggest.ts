/* =============================================================================
   SUGGEST: the app's own list of suggestions under a text field
   -----------------------------------------------------------------------------
   Replaces the browser's <datalist> everywhere the app offers names to pick
   from (Budget's sources and categories, Time Tracker's activities and
   projects, Game Stats' players, the quick action forms).

   WHY NOT THE DATALIST. It is drawn by the OS, so it ignores the theme, and
   it decides its own order. The point of the pairing suggestions (see
   pair-rank.ts) is the order, and a list that may re-sort what it is given
   cannot be trusted with it.

   WHEN IT OPENS. Not on focus: a list springing open every time you tab
   through a form is noise over the fields you are trying to read. It opens
   when you start typing, when you press Down, or when you click the arrow at
   the right of the field, and the arrow closes it again.

   WHAT DOWN SHOWS turns on who wrote the text, not on whether it happens to
   be a whole name. Text you typed is a search, so Down shows what matches
   it: "Claude" typed shows "Claude" and "Claude (Work)". Text the app put
   there (a pick, a fill-in, a saved entry) is a value, so Down shows
   everything, to switch it. An empty field shows everything. The arrow
   always shows everything: it is for browsing. This is the rule MUI's
   Autocomplete follows (filter only once the input has been edited), and it
   keeps the WAI-ARIA list-autocomplete promise that the list reflects what
   was typed. It closes when you
   pick, press Escape, Tab away, or click anywhere else.

   SIZED LIKE A MENU. At most eight and a half rows, the half row being the
   sign there is more, the same cap the right-click menus use. It goes below
   the field when that fits, above it when that has more room, and is never
   taller than the room on the side it is on, so nothing is cut off by the
   window's edge.

   KEYS: Down/Up move through it, Enter takes the highlighted row, Tab takes
   it too and then moves on as usual, Escape closes it. Enter and Tab with
   nothing highlighted are left alone, so a form that adds on Enter still
   does and Tab still moves on.

   A pick sets the field and sends it the same "input" and "change" events
   typing would, so a tool's drafts, previews and fill-ins run as normal.

   A LEAF: imports nothing.
============================================================================= */

/** The choices, in the order to show them. Called with the typed text each
 *  time the list is drawn; filtering by that text happens here. */
export type SuggestSource = (typed: string) => string[];

const MAX_ROWS = 8.5;
const EDGE_GAP = 6;
const ANCHOR_GAP = 3;
const MAX_MATCHES = 60;

/** How the list was asked for: by typing, by Down, or by the arrow. */
export type SuggestAsk = "typing" | "down" | "arrow";

/**
 * What the list shows, from every choice in order and the text in the field.
 * Empty means the list stays shut.
 *
 * `typedByUser` says the text in the field is what the user typed, rather
 * than what a pick, a fill-in or saved data put there. Typed text narrows the
 * list, for typing and Down alike, whole name or not. Text the app put there,
 * an empty field, and the arrow show everything.
 */
export function suggestionsFor(all: string[], text: string, ask: SuggestAsk, typedByUser: boolean): string[] {
  const typed = text.trim().toLowerCase();
  const everything = ask === "arrow" || !typed || (ask === "down" && !typedByUser);
  const matches = (everything ? all : all.filter((v) => v.toLowerCase().includes(typed))).slice(0, MAX_MATCHES);
  // Typed text that already is the one match leaves nothing to choose.
  if (ask === "typing" && matches.length === 1 && matches[0].toLowerCase() === typed) return [];
  return matches;
}

let panel: HTMLElement | null = null;
let panelFor: HTMLInputElement | null = null;
let teardown: (() => void) | null = null;

/** What the user last typed in each field. The field's text counts as typed
 *  only while it still equals this, so anything the app writes there since,
 *  a pick, a fill-in, a reset or a saved entry loaded, makes it a value. */
const typedText = new WeakMap<HTMLInputElement, string>();

/** Takes the list down. Safe to call when nothing is open. */
export function closeSuggest(): void {
  teardown?.();
  teardown = null;
  panel?.remove();
  panel = null;
  if (panelFor) panelFor.parentElement?.classList.remove("is-open");
  panelFor = null;
}

/**
 * Gives `input` an app-drawn suggestion list and the arrow that opens it.
 *
 * The field is wrapped so the arrow can sit inside its right edge. The
 * wrapper takes over the field's own place in its row (its flex sizing is
 * copied across), so a form laid out around the field lays out the same.
 */
export function attachSuggest(input: HTMLInputElement, source: SuggestSource): void {
  input.removeAttribute("list");
  input.autocomplete = "off";
  if (input.parentElement?.classList.contains("app-suggest-wrap")) return; // attached already

  const wrap = document.createElement("span");
  wrap.className = "app-suggest-wrap";
  /* A field built in code is often given its list before it is put on the
     page. Wrapping it then would leave the wrapper behind when the caller
     appends the field, so it waits until the code that built it has finished
     placing it. Every such caller places the field in the same pass. */
  const wrapInPlace = (): void => {
    const parent = input.parentElement;
    if (!parent || parent === wrap) return;
    // Where the field sat in a flex row, the wrapper sits instead. Read from
    // the stylesheet, so a field that grows still grows.
    wrap.style.flex = input.style.flex || getComputedStyle(input).flex;
    // Room for the arrow, so text never runs under it. Inline, so no tool's
    // own field padding can outrank it.
    input.style.paddingRight = "22px";
    parent.insertBefore(wrap, input);
    wrap.appendChild(input);
  };
  if (input.parentElement) wrapInPlace();
  else queueMicrotask(wrapInPlace);

  const arrow = document.createElement("button");
  arrow.type = "button";
  arrow.className = "app-suggest-arrow";
  arrow.tabIndex = -1; // Down does this from the keyboard
  arrow.title = "Show suggestions";
  arrow.textContent = "▾";
  // Keeps focus in the field: mousedown is what would move it.
  arrow.addEventListener("mousedown", (e) => e.preventDefault());
  arrow.addEventListener("click", () => {
    if (panelFor === input) {
      closeSuggest();
      return;
    }
    input.focus();
    // The arrow shows everything, not only what matches the text already in
    // the field: it is the way to see the choices, not to search them.
    openSuggest(input, source, "arrow");
  });
  wrap.appendChild(arrow);

  input.addEventListener("input", (e) => {
    // Typing opens it. A pick sends "input" too, which must not reopen the
    // list it just closed, and a pick has no inputType.
    if ((e as InputEvent).inputType !== undefined) {
      typedText.set(input, input.value);
      openSuggest(input, source, "typing");
    }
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
        openSuggest(input, source, "down");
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
      // Closes the list, and the modal stays. In a modal it also leaves the
      // field, so the NEXT press closes the modal: list, then modal, two
      // presses, rather than a third spent leaving a field you had already
      // finished with (modal.ts, ESCAPE). Outside a modal the field keeps
      // focus, since there is nothing to close next and you may type on.
      e.preventDefault();
      e.stopImmediatePropagation();
      closeSuggest();
      if (input.closest(".modal")) input.blur();
    } else if (e.key === "Tab") {
      // A highlighted row is taken, the same as Enter, before focus moves on:
      // arrowing to a name and tabbing away means that name. Not prevented,
      // so Tab still moves to the next field, and the pick lands first, so a
      // fill-in keyed off this field sees the picked name.
      if (at !== -1) pick(input, rows[at].dataset.value ?? "");
      else closeSuggest();
    }
  }, { capture: true });
}

function pick(input: HTMLInputElement, value: string): void {
  closeSuggest();
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function openSuggest(input: HTMLInputElement, source: SuggestSource, ask: SuggestAsk): void {
  if (input.disabled || input.readOnly) return;
  const typed = input.value.trim().toLowerCase();
  const matches = suggestionsFor(source(input.value.trim()), input.value, ask, typedText.get(input) === input.value);
  if (matches.length === 0) {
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
    if (value.toLowerCase() === typed) row.classList.add("is-current");
    // Mousedown moves focus, which would blur the field and close this first.
    row.addEventListener("mousedown", (e) => e.preventDefault());
    row.addEventListener("click", () => pick(input, value));
    el.appendChild(row);
  }
  document.body.appendChild(el);
  panel = el;
  panelFor = input;
  input.parentElement?.classList.add("is-open");
  place(el, input.parentElement ?? input);

  // Positioned in window coordinates against a layout that may move, so it
  // is closed rather than chased, the same rule the menus follow.
  const controller = new AbortController();
  const { signal } = controller;
  document.addEventListener(
    "pointerdown",
    (e) => {
      const target = e.target as Node;
      if (!el.contains(target) && !(input.parentElement?.contains(target) ?? false)) closeSuggest();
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

/**
 * Caps the list at MAX_ROWS, then puts it on whichever side of the field has
 * room: below if it fits there, otherwise the side with more space, and no
 * taller than that space. Measured from the rows themselves, the way
 * menu.ts's capHeight is, so a theme's padding or font size cannot make the
 * half row stop being a half row.
 */
function place(el: HTMLElement, anchor: HTMLElement): void {
  const rows = el.querySelectorAll<HTMLElement>(".app-suggest-row");
  el.style.maxHeight = "";
  const anchorRect = anchor.getBoundingClientRect();
  el.style.minWidth = `${Math.max(anchorRect.width, 160)}px`;

  let capped = Infinity;
  const whole = Math.floor(MAX_ROWS);
  const cutRow = rows[whole];
  if (cutRow) {
    const box = el.getBoundingClientRect();
    const at = cutRow.getBoundingClientRect();
    capped = at.top - box.top + at.height * (MAX_ROWS - whole);
  }
  const natural = Math.min(el.getBoundingClientRect().height, capped);
  const below = window.innerHeight - anchorRect.bottom - ANCHOR_GAP - EDGE_GAP;
  const above = anchorRect.top - ANCHOR_GAP - EDGE_GAP;
  const goBelow = natural <= below || below >= above;
  const room = Math.max(rows[0]?.getBoundingClientRect().height ?? 24, goBelow ? below : above);
  const height = Math.min(natural, room);
  el.style.maxHeight = `${height}px`;

  el.style.top = goBelow
    ? `${anchorRect.bottom + ANCHOR_GAP}px`
    : `${Math.max(EDGE_GAP, anchorRect.top - ANCHOR_GAP - height)}px`;
  el.style.left = `${Math.max(EDGE_GAP, Math.min(anchorRect.left, window.innerWidth - el.offsetWidth - EDGE_GAP))}px`;
}

/** For a field fed from a <datalist> the app keeps filled: the same choices,
 *  in the datalist's own order, drawn by the app. */
export function suggestFromDatalist(input: HTMLInputElement, datalistId: string): void {
  attachSuggest(input, () => {
    const list = document.getElementById(datalistId);
    return list ? Array.from(list.querySelectorAll("option")).map((o) => o.value) : [];
  });
}
