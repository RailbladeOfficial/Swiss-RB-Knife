/* =============================================================================
   THE CLOSE CONFIRMATION (card #310)
   -----------------------------------------------------------------------------
   Alt+F4 opens "Put your Swiss RB Knife back in the drawer?". It is answered
   from the keyboard: focus lands on the quit button so Enter or Space quits,
   Tab moves between the two buttons and stays there, and backing out returns
   focus to wherever it was. These read shell.ts as text (it cannot be imported
   without a browser), so they check the wiring, not a real key press.
   ========================================================================== */

import test from "node:test";
import assert from "node:assert/strict";

import { read } from "./_source.mjs";

const shell = () => read("src/core/shell.ts");

/** The body of `function name(...)`, up to the next top-level closing brace. */
function fnBody(src, name) {
  const start = src.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} is missing from shell.ts`);
  const end = src.indexOf("\n}\n", start);
  return src.slice(start, end);
}

test("Alt+F4 and the title bar's X both open the close confirmation", () => {
  const src = shell();
  assert.match(src, /closeBtn\.addEventListener\("click", openExitModal\)/, "the X no longer opens the confirmation");
  assert.match(src, /onCloseRequested\([\s\S]{0,400}openExitModal\(\)/, "Alt+F4 no longer opens the confirmation");
});

test("the confirmation puts focus on the quit button, so Enter or Space quits", () => {
  const body = fnBody(shell(), "openExitModal");
  const open = body.indexOf("exitModal.open()");
  const focus = body.indexOf("exitConfirmBtn.focus()", open);
  assert.ok(open >= 0, "openExitModal no longer opens the modal");
  assert.ok(focus > open, "focus is not moved to the quit button after the modal opens");
  // A second Alt+F4 while it is already open still lands on the quit button.
  assert.match(body, /if \(exitModal\.isOpen\) \{\s*exitConfirmBtn\.focus\(\);\s*return;/);
  // Both are real buttons, which is what makes Enter and Space press them.
  const html = read("index.html");
  assert.match(html, /<button id="exitConfirmBtn">/);
  assert.match(html, /<button id="exitCancelBtn"/);
});

test("Tab stays between the two buttons while the confirmation is open", () => {
  const src = shell();
  const at = src.indexOf('exitBackdrop.addEventListener("keydown"');
  assert.ok(at >= 0, "the confirmation has no Tab handling, so Tab walks into the page behind it");
  const handler = src.slice(at, src.indexOf("});", at));
  assert.match(handler, /e\.key !== "Tab"/);
  assert.match(handler, /e\.preventDefault\(\)/, "Tab is not held inside the confirmation");
  assert.match(handler, /exitCancelBtn : exitConfirmBtn/, "Tab does not alternate between the two buttons");
});

test("the focused button in a confirmation is visible from the keyboard", () => {
  /* Found testing #310: focus moved between the buttons correctly, but nothing
     on screen showed it, so Enter pressed a button you could not see. The ring
     has to sit inside the button, because the modal body clips anything drawn
     outside its edge (a box-shadow ring came out cut off on two sides). */
  const css = read("src/modal/modal.css");
  const at = css.indexOf(".exit-modal-actions button:focus-visible {");
  assert.ok(at >= 0, "confirmation buttons have no keyboard focus style");
  const rule = css.slice(at, css.indexOf("}", at));
  assert.match(rule, /outline:\s*2px solid var\(--color-text\)/, "the focus ring is not drawn in the theme's text color");
  assert.match(rule, /outline-offset:\s*-\d+px/, "the focus ring is drawn outside the button, where the modal clips it");
  assert.match(css, /\.exit-modal-actions \.modal-cancel-btn:focus-visible \{/, "the cancel button gives no sign of focus beyond the ring");
});

test("backing out of the confirmation gives focus back to where it was", () => {
  const src = shell();
  const open = fnBody(src, "openExitModal");
  assert.match(open, /exitReturnFocus = /, "where focus was is not remembered when the confirmation opens");
  assert.ok(
    open.indexOf("exitReturnFocus = ") < open.indexOf("exitModal.open()"),
    "focus is remembered after the modal opens, so it remembers the modal",
  );
  assert.match(
    src,
    /new Modal\(exitBackdrop, \{\s*onClosed: \(\) => \{[\s\S]{0,200}back\.focus\(\)/,
    "closing the confirmation does not return focus",
  );
});
