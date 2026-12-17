/* =============================================================================
   INFO BUBBLE: the short explanation behind an (i) button
   -----------------------------------------------------------------------------
   One of the two shapes an (i) can take, and the one for a sentence or two. The
   other, for an explanation with headings, is the info window in
   core/info-modal.ts.

   ONE COMPONENT, OWNED HERE, used the same way everywhere:
   - In markup: `<button type="button" class="info-trigger-btn" data-tooltip="...">&#8505;</button>`
   - In code: `infoBubbleButton("...")`, which makes that same button.
   Nothing else is needed. Every such button in the app, whenever it was made,
   is handled by the one listener installed below, and every bubble has the one
   look in shell.css (`.info-bubble`).

   Why it is owned so tightly: it used to be wired per tool, and the copies
   drifted. Kanban's flipped above its button near the bottom of the window and
   Auto-Backup's did not; App Settings kept a whole copy of its own that nothing
   closed with its window; each tool styled its own bubble, at two different
   widths. A tool now cannot do any of that, because a tool does nothing here.

   Imports nothing, so the Modal (which closes the bubble with its window) and
   any tool can pull it in without load-order worries.
============================================================================= */

/** The class every (i) button wears, bubble or window. */
export const INFO_BUTTON_CLASS = "info-trigger-btn";

/** The single bubble, made on first use and reused forever after. */
let bubble: HTMLDivElement | null = null;
/** Which button opened it, so clicking that same button closes it again. */
let openedBy: HTMLElement | null = null;

/** How far the bubble stays from the window's edges, and from its button. */
const EDGE_GAP = 8;
const BUTTON_GAP = 6;

/** Hides the bubble, if one is showing. Safe to call when none is. */
export function closeInfoTooltip(): void {
  bubble?.classList.remove("visible");
  openedBy = null;
}

/** Shows `text` under `btn`, or hides it if that button's bubble is already up. */
export function toggleInfoTooltip(btn: HTMLElement, text: string): void {
  if (openedBy === btn) {
    closeInfoTooltip();
    return;
  }
  if (!bubble) {
    bubble = document.createElement("div");
    bubble.className = "info-bubble";
    document.body.appendChild(bubble);
  }
  bubble.textContent = text;
  bubble.classList.add("visible");

  /* Measured AFTER the text is set and the bubble is visible, so the clamping
     below works off the real rendered size rather than off zero. */
  const rect = btn.getBoundingClientRect();
  const width = bubble.offsetWidth;
  const height = bubble.offsetHeight;

  const left = Math.min(
    Math.max(EDGE_GAP, rect.left + rect.width / 2 - width / 2),
    window.innerWidth - width - EDGE_GAP,
  );
  // Flipped above the button when there is no room below, which there often is
  // not: these live in modals that can reach the bottom of the window.
  const top =
    rect.bottom + height + BUTTON_GAP + EDGE_GAP > window.innerHeight
      ? Math.max(EDGE_GAP, rect.top - height - BUTTON_GAP)
      : rect.bottom + BUTTON_GAP;

  bubble.style.left = `${left}px`;
  bubble.style.top = `${top}px`;
  openedBy = btn;
}

/** An (i) button that opens `text` in the bubble, for rows built in code. The
 *  same button the markup uses, so it is handled by the same listener. */
export function infoBubbleButton(text: string, opts: { title?: string; className?: string } = {}): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = opts.className ? `${INFO_BUTTON_CLASS} ${opts.className}` : INFO_BUTTON_CLASS;
  btn.textContent = "ℹ";
  btn.dataset.tooltip = text;
  if (opts.title) btn.title = opts.title;
  return btn;
}

/** The (i) a click landed on, if it was a bubble one. */
function bubbleButtonOf(target: EventTarget | null): HTMLElement | null {
  const el = target as Element | null;
  if (!el || typeof el.closest !== "function") return null;
  return el.closest<HTMLElement>(`.${INFO_BUTTON_CLASS}[data-tooltip]`);
}

let installed = false;

/**
 * Makes every bubble (i) in the app work. Called once at startup by the shell.
 * Safe to call again.
 *
 * One click listener, in the CAPTURE phase so it runs before anything a tool
 * has on the row the button sits in: a click on an (i) opens or closes its
 * bubble and goes no further (a settings row or a card under it never sees
 * it), and a click anywhere else closes the bubble, which is how a popover is
 * expected to behave.
 */
export function installInfoBubbles(): void {
  if (installed) return;
  installed = true;
  document.addEventListener(
    "click",
    (e) => {
      const btn = bubbleButtonOf(e.target);
      if (!btn) {
        closeInfoTooltip();
        return;
      }
      e.stopPropagation();
      toggleInfoTooltip(btn, btn.dataset.tooltip ?? "");
    },
    true,
  );
  // A resize moves the button the bubble was measured against, so it would be
  // left pointing at nothing.
  window.addEventListener("resize", () => closeInfoTooltip());
  // Escape, which is how every popover is expected to be put away. Not
  // stopped: a window under the bubble still gets the same press and closes.
  // Closing a window by any other way closes its bubble too; the Modal does
  // that, since only it knows every way a window closes.
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeInfoTooltip();
  });
}
