/* =============================================================================
   INFO BUBBLE AND INFO WINDOW: the two shapes of an (i)
   -----------------------------------------------------------------------------
   info-tooltip.ts imports nothing and only touches the browser when it is
   installed or a bubble opens, so it is tested for real here against a small
   stand-in for the page: just the handful of DOM calls it makes. The info
   window needs the Modal, which needs the real page, so its wiring is checked
   as text.

   The bugs these guard:
   - #350: Escape closed the window an (i) bubble was opened over, and the
     bubble stayed floating over the app.
   - The copies: App Settings kept its own bubble that missed every fix, each
     tool styled its own bubble and button, and each info window was built and
     wired by hand in its tool. All of it is one component each now.
============================================================================= */

import test from "node:test";
import assert from "node:assert/strict";
import { read, filesUnder } from "./_source.mjs";

/** The listeners the module adds, by target and event, so a test can fire them. */
const listeners = { document: {}, window: {} };
const on = (target) => (type, fn, capture) => {
  (listeners[target][type] ??= []).push({ fn, capture: capture === true });
};
const fire = (target, type, event = {}) => {
  for (const { fn } of listeners[target][type] ?? []) fn({ stopPropagation() { event.stopped = true; }, ...event });
  return event;
};

function fakeElement(tag = "div") {
  const el = {
    tagName: tag.toUpperCase(),
    className: "",
    textContent: "",
    title: "",
    type: "",
    style: {},
    dataset: {},
    offsetWidth: 200,
    offsetHeight: 40,
    getBoundingClientRect: () => ({ left: 100, top: 100, bottom: 120, width: 20 }),
    classList: {
      add: (c) => {
        if (!el.className.split(" ").includes(c)) el.className = `${el.className} ${c}`.trim();
      },
      remove: (c) => {
        el.className = el.className.split(" ").filter((x) => x && x !== c).join(" ");
      },
      contains: (c) => el.className.split(" ").includes(c),
    },
    // Enough of closest() for the one selector the module asks: an (i) with
    // bubble text.
    closest: (sel) =>
      sel === ".info-trigger-btn[data-tooltip]" && el.classList.contains("info-trigger-btn") && "tooltip" in el.dataset
        ? el
        : null,
  };
  return el;
}

const body = { children: [], appendChild: (el) => body.children.push(el) };
globalThis.document = {
  body,
  createElement: (tag) => fakeElement(tag),
  addEventListener: on("document"),
};
globalThis.window = { innerWidth: 1200, innerHeight: 800, addEventListener: on("window") };

const { installInfoBubbles, infoBubbleButton, closeInfoTooltip } = await import("../../src/core/info-tooltip.ts");
installInfoBubbles();
installInfoBubbles(); // twice on purpose: it must not install twice

const bubble = () => body.children.find((el) => el.classList.contains("info-bubble"));
const showing = () => bubble()?.classList.contains("visible") === true;
const click = (target) => fire("document", "click", { target });

test("clicking an (i) opens its bubble, with its text, and the click goes no further", () => {
  const btn = infoBubbleButton("Some help");
  const event = click(btn);
  assert.ok(showing(), "the bubble never opened");
  assert.equal(bubble().textContent, "Some help");
  assert.ok(event.stopped, "the row under the (i) also got the click");
  closeInfoTooltip();
});

test("the click listener runs before the tool's own, so a row cannot swallow it", () => {
  const clicks = listeners.document.click;
  assert.equal(clicks.length, 1, "installed more than once");
  assert.ok(clicks[0].capture, "not in the capture phase");
});

test("clicking the same (i) again closes it, and a click anywhere else does too", () => {
  const btn = infoBubbleButton("Some help");
  click(btn);
  click(btn);
  assert.ok(!showing(), "the second click left it open");
  click(btn);
  click(fakeElement());
  assert.ok(!showing(), "a click elsewhere left it open");
});

test("Escape puts an open bubble away, and other keys do not", () => {
  click(infoBubbleButton("Some help"));
  fire("document", "keydown", { key: "a" });
  assert.ok(showing(), "a key other than Escape closed the bubble");
  fire("document", "keydown", { key: "Escape" });
  assert.ok(!showing(), "the bubble is still up after Escape");
});

test("the same button opens the bubble again after Escape, first click", () => {
  const btn = infoBubbleButton("Some help");
  click(btn);
  fire("document", "keydown", { key: "Escape" });
  click(btn);
  assert.ok(showing(), "the button still thought its bubble was open, so the click closed it instead");
  closeInfoTooltip();
});

test("a button made in code is the same button the page uses", () => {
  const btn = infoBubbleButton("Why", { title: "Why was this refused?", className: "kb-agent-log-info" });
  assert.equal(btn.type, "button");
  assert.equal(btn.className, "info-trigger-btn kb-agent-log-info");
  assert.equal(btn.dataset.tooltip, "Why");
  assert.equal(btn.title, "Why was this refused?");
});

test("there is only ever one bubble", () => {
  click(infoBubbleButton("One"));
  click(infoBubbleButton("Two"));
  assert.equal(body.children.filter((el) => el.classList.contains("info-bubble")).length, 1);
  closeInfoTooltip();
});

/* ---------------------------------------------------------------------------
   Wiring, read as text
--------------------------------------------------------------------------- */

const html = read("index.html");
const infoButtons = [...html.matchAll(/<button\b[^>]*class="[^"]*\binfo-trigger-btn\b[^"]*"[^>]*>/g)].map((m) => m[0]);

test("closing any window closes its bubble, whichever way it was closed", () => {
  const close = read("src/modal/modal.ts").split("  close(opts")[1];
  assert.ok(close, "Modal.close was not found");
  const body = close.slice(0, close.indexOf("\n  }\n"));
  assert.match(body, /closeInfoTooltip\(\)/, "Modal.close leaves an (i) bubble on screen");
});

test("both components are installed once, by the shell", () => {
  const shell = read("src/core/shell.ts");
  assert.match(shell, /^installInfoBubbles\(\);$/m);
  assert.match(shell, /^installInfoModals\(\);$/m);
});

test("every (i) on the page is one look and opens one of the two components", () => {
  assert.ok(infoButtons.length >= 60, `found only ${infoButtons.length} (i) buttons, so this check is reading the page wrong`);
  const wrong = infoButtons.filter((tag) => {
    const classes = tag.match(/class="([^"]*)"/)[1].trim();
    const opens = /\sdata-tooltip="[^"]+"/.test(tag) !== /\sdata-info-modal="[^"]+"/.test(tag);
    return classes !== "info-trigger-btn" || !opens;
  });
  assert.deepEqual(wrong, [], "these carry a tool's own class, or open neither a bubble nor a window (or both)");
});

test("every window (i) points at content that exists, with a title", () => {
  const ids = infoButtons.map((tag) => tag.match(/data-info-modal="([^"]+)"/)?.[1]).filter(Boolean);
  assert.ok(ids.length >= 3, "the window (i) buttons were not found");
  for (const id of ids) {
    assert.match(html, new RegExp(`<template id="${id}" data-title="[^"]+">`), `${id} has no <template> with a title`);
  }
});

test("there is one info window, the shared one", () => {
  const frames = [...html.matchAll(/class="modal info-modal"/g)].length;
  assert.equal(frames, 1, "a tool has its own info window again instead of a <template> for the shared one");
  assert.match(html, /<div id="infoModalBackdrop"[\s\S]*?id="infoModalTitle"[\s\S]*?id="infoModalBody"/);
});

test("no tool styles, builds or wires an (i) of its own", () => {
  const strays = [];
  for (const file of filesUnder("src", ".ts")) {
    if (file.startsWith("src/core/info-")) continue;
    const text = read(file);
    if (/toggleInfoTooltip|openInfoModal|InfoTooltip(El|OpenBtn)\b/.test(text)) strays.push(`${file}: opens a bubble or window itself`);
    if (/className\s*=\s*["'`][^"'`]*info-trigger-btn/.test(text)) strays.push(`${file}: builds its own (i) instead of infoBubbleButton`);
  }
  for (const file of filesUnder("src", ".css")) {
    if (file === "src/core/shell.css") continue;
    if (/info-trigger-btn|info-bubble|-info-tooltip\b|-info-btn\b/.test(read(file))) strays.push(`${file}: styles an (i) or its bubble`);
  }
  assert.deepEqual(strays, []);
});

test("Add Several Cards: Add Them At says when it applies", () => {
  const row = html.slice(html.indexOf("Add Them At"), html.indexOf('id="kbBulkAddPosition"'));
  assert.match(row, /class="info-trigger-btn"\s+data-tooltip="[^"]*sort[^"]*"/, "no (i) explaining sorted columns");
});
