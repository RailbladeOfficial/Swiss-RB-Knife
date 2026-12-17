/* =============================================================================
   INFO TOOLTIPS: the (i) bubble
   -----------------------------------------------------------------------------
   info-tooltip.ts imports nothing and only touches the browser when a bubble
   is opened, so it is tested for real here against a small stand-in for the
   page: just the handful of DOM calls it makes.

   The bug these guard (card #350): Escape closed the window an (i) bubble was
   opened over, and the bubble stayed floating over the app, because it lives
   on <body> and nothing told it the window had gone.
============================================================================= */

import test from "node:test";
import assert from "node:assert/strict";
import { read, filesUnder } from "./_source.mjs";

/** The listeners the module adds, by target and event, so a test can fire them. */
const listeners = { document: {}, window: {} };
const on = (target) => (type, fn) => {
  (listeners[target][type] ??= []).push(fn);
};
const fire = (target, type, event = {}) => {
  for (const fn of listeners[target][type] ?? []) fn(event);
};

function fakeElement() {
  const el = {
    className: "",
    textContent: "",
    style: {},
    offsetWidth: 200,
    offsetHeight: 40,
    classList: {
      add: (c) => {
        if (!el.className.split(" ").includes(c)) el.className = `${el.className} ${c}`.trim();
      },
      remove: (c) => {
        el.className = el.className.split(" ").filter((x) => x && x !== c).join(" ");
      },
      contains: (c) => el.className.split(" ").includes(c),
    },
  };
  return el;
}

const body = { children: [], appendChild: (el) => body.children.push(el) };
globalThis.document = {
  body,
  createElement: () => fakeElement(),
  addEventListener: on("document"),
};
globalThis.window = { innerWidth: 1200, innerHeight: 800, addEventListener: on("window") };

const { toggleInfoTooltip, closeInfoTooltip } = await import("../../src/core/info-tooltip.ts");

const button = () => ({
  dataset: {},
  getBoundingClientRect: () => ({ left: 100, top: 100, bottom: 120, width: 20 }),
});
const bubble = () => body.children[0];
const showing = () => bubble().classList.contains("visible");

test("Escape puts an open bubble away", () => {
  toggleInfoTooltip(button(), "Some help", "kb-info-tooltip");
  assert.ok(showing(), "the bubble never opened");
  fire("document", "keydown", { key: "Escape" });
  assert.ok(!showing(), "the bubble is still up after Escape");
});

test("other keys leave the bubble alone", () => {
  toggleInfoTooltip(button(), "Some help", "kb-info-tooltip");
  fire("document", "keydown", { key: "a" });
  assert.ok(showing(), "a key other than Escape closed the bubble");
  closeInfoTooltip();
});

test("the same button opens the bubble again after Escape, first click", () => {
  const btn = button();
  toggleInfoTooltip(btn, "Some help", "kb-info-tooltip");
  fire("document", "keydown", { key: "Escape" });
  toggleInfoTooltip(btn, "Some help", "kb-info-tooltip");
  assert.ok(showing(), "the button still thought its bubble was open, so the click closed it instead");
  closeInfoTooltip();
});

test("a bubble opened straight from code also goes away on Escape", () => {
  // The Agents tab calls toggleInfoTooltip directly and never bindInfoTooltips.
  // Only one Escape listener in all, however many bubbles have been opened.
  assert.equal((listeners.document.keydown ?? []).length, 1);
});

test("closing any window closes its bubble, whichever way it was closed", () => {
  const close = read("src/modal/modal.ts").split("  close(opts")[1];
  assert.ok(close, "Modal.close was not found");
  const body = close.slice(0, close.indexOf("\n  }\n"));
  assert.match(body, /closeInfoTooltip\(\)/, "Modal.close leaves an (i) bubble on screen");
});

test("no file keeps its own copy of the (i) bubble", () => {
  // The theme picker had one, and it missed every fix the shared one got.
  const copies = filesUnder("src", ".ts").filter(
    (file) => file !== "src/core/info-tooltip.ts" && /InfoTooltip(El|OpenBtn)\b/.test(read(file)),
  );
  assert.deepEqual(copies, [], "these draw an (i) bubble of their own instead of using core/info-tooltip.ts");
});

test("every (i) bubble button in the app is wired to the shared bubble", () => {
  // The check above catches a copy by its names. This one catches it by what
  // it serves: an (i) with bubble text whose class no shared binding claims is
  // being handled by something else.
  const html = read("index.html");
  const classes = new Set(
    [...html.matchAll(/<button[^>]*class="info-trigger-btn ([\w-]+)"[^>]*data-tooltip=/g)].map((m) => m[1]),
  );
  assert.ok(classes.size >= 4, "found too few (i) buttons, so this check is reading the page wrong");
  const bound = filesUnder("src", ".ts")
    .flatMap((file) => [...read(file).matchAll(/bindInfoTooltips\(\s*[^,]+,\s*"([^"]+)"/g)].map((m) => m[1]))
    .join(" ");
  const unbound = [...classes].filter((c) => !bound.includes(`.${c}`));
  assert.deepEqual(unbound, [], "these (i) buttons are not bound through core/info-tooltip.ts");
});

test("Add Several Cards: Add Them At says when it applies", () => {
  const html = read("index.html");
  const row = html.slice(html.indexOf("Add Them At"), html.indexOf('id="kbBulkAddPosition"'));
  assert.match(row, /class="info-trigger-btn kb-info-btn"\s+data-tooltip="[^"]*sort[^"]*"/, "no (i) explaining sorted columns");
});
