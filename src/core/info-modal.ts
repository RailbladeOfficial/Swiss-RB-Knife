/* =============================================================================
   INFO WINDOW: the longer explanation behind an (i) button
   -----------------------------------------------------------------------------
   The other shape an (i) can take, for an explanation with headings and more
   than a sentence or two. The short one is the bubble in core/info-tooltip.ts.

   ONE WINDOW for the whole app, refilled per button, so every info window has
   the same frame, header and close button. A tool writes only the content:

     <button type="button" class="info-trigger-btn" data-info-modal="info-copy-speed">&#8505;</button>
     <template id="info-copy-speed" data-title="Copy Speed">
       <div class="info-section">...</div>
     </template>

   Nothing else is needed: the button is handled by the one listener installed
   below. These used to be three hand-built windows, each with its own copy of
   the frame and its own open and close wiring in its tool.
============================================================================= */

import { Modal } from "../modal/modal";
import { INFO_BUTTON_CLASS } from "./info-tooltip";
import { devWarn } from "./dev-log";

let modal: Modal | null = null;

function getModal(): Modal {
  if (!modal) modal = new Modal(document.getElementById("infoModalBackdrop")!);
  return modal;
}

/** Opens the info window with the content of `<template id={templateId}>`.
 *  Returns false, and opens nothing, when there is no such template. */
export function openInfoModal(templateId: string): boolean {
  const template = document.getElementById(templateId);
  if (!(template instanceof HTMLTemplateElement)) {
    devWarn(`[info-modal] no <template id="${templateId}">`);
    return false;
  }
  document.getElementById("infoModalTitle")!.textContent = template.dataset.title ?? "";
  document.getElementById("infoModalBody")!.replaceChildren(template.content.cloneNode(true));
  getModal().open();
  return true;
}

let installed = false;

/** Makes every window (i) in the app work. Called once at startup by the
 *  shell. Safe to call again. */
export function installInfoModals(): void {
  if (installed) return;
  installed = true;
  document.addEventListener("click", (e) => {
    const el = e.target as Element | null;
    if (!el || typeof el.closest !== "function") return;
    const btn = el.closest<HTMLElement>(`.${INFO_BUTTON_CLASS}[data-info-modal]`);
    if (btn) openInfoModal(btn.dataset.infoModal!);
  });
}
