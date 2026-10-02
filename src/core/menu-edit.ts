/* =============================================================================
   EDIT GLOBAL RIGHT CLICK MENU ACTIONS  (Settings > Preferences > Right-Click Menu)
   -----------------------------------------------------------------------------
   Which app-wide rows every background right-click ends with, and in what
   order. The rows and their rules live in global-menu.ts; what each row does
   lives in shell.ts; this file is only the screen that edits the setting.

   Shaped like Edit Home/Sidebar on purpose: drag to reorder (which switches
   the sort to Custom), the eye to show or hide, a Sort select over the top.
   Two rows break the pattern, and each is shown as such rather than refused
   after the fact:

     Exit             always last, so it has no drag handle.
     a tool's row     grayed, undraggable and unswitchable while its tool is
                      turned off, with a line saying so.

   In a loop with shell.ts, like sidebar-edit.ts, and safe for the same reason:
   nothing here reads an imported value while the file loads.
============================================================================= */

import { Modal } from "../modal/modal";
import {
  GLOBAL_MENU_EXIT_ID,
  GLOBAL_MENU_SORTS,
  freshGlobalMenu,
  globalMenuDef,
  orderGlobalMenu,
  type GlobalMenuItemState,
  type GlobalMenuSort,
} from "./global-menu";
import {
  ALL_TOOLS,
  flash,
  globalMenuRowAvailable,
  openSettingsOnTab,
  saveSettings,
  settings,
  settingsModal,
} from "./shell";

const DRAG_HANDLE_SVG = `
  <svg viewBox="0 0 24 24" fill="currentColor" stroke="none">
    <circle cx="8" cy="6" r="1.6" /><circle cx="16" cy="6" r="1.6" />
    <circle cx="8" cy="12" r="1.6" /><circle cx="16" cy="12" r="1.6" />
    <circle cx="8" cy="18" r="1.6" /><circle cx="16" cy="18" r="1.6" />
  </svg>`;
const EYE_SVG_ATTRS = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
const EYE_SHOWN_SVG = `<svg ${EYE_SVG_ATTRS}><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`;
const EYE_HIDDEN_SVG = `<svg ${EYE_SVG_ATTRS}><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`;

const listEl = document.getElementById("globalMenuEditList")!;
const hiddenListEl = document.getElementById("globalMenuEditHiddenList")!;
const hiddenSectionEl = document.getElementById("globalMenuEditHiddenSection")!;
const sortSelect = document.getElementById("globalMenuSortSelect") as HTMLSelectElement;
const keepViewToggle = document.getElementById("globalMenuKeepViewToggle") as HTMLInputElement;
const keepViewLabel = document.getElementById("globalMenuKeepViewLabel")!;
const keepViewRow = keepViewToggle.closest<HTMLElement>(".settings-row")!;
const badge = document.getElementById("globalMenuBadge")!;

/** The rows in the order the menu draws them. */
function orderedRows(): GlobalMenuItemState[] {
  return orderGlobalMenu(settings.globalMenuItems, settings.globalMenuSort);
}

/** Replaces the stored list rather than editing it in place: the default list
 *  is a shared object, and a reset hands it out again. */
function commit(items: GlobalMenuItemState[], sort: GlobalMenuSort = settings.globalMenuSort): void {
  settings.globalMenuItems = items.map((it) => ({ ...it }));
  settings.globalMenuSort = sort;
  saveSettings();
  render();
}

/** "4 of 6 shown", counting only rows that can show at all. */
export function refreshGlobalMenuBadge(): void {
  const available = settings.globalMenuItems.filter((it) => globalMenuRowAvailable(it.id));
  const shown = available.filter((it) => it.shown).length;
  badge.textContent = `${shown} of ${available.length} shown`;
}

function toolLabel(key: string): string {
  return ALL_TOOLS.find((t) => t.key === key)?.label ?? key;
}

let dragId: string | null = null;

function buildRow(item: GlobalMenuItemState): HTMLElement {
  const def = globalMenuDef(item.id)!;
  const available = globalMenuRowAvailable(item.id);
  const isExit = item.id === GLOBAL_MENU_EXIT_ID;
  const draggable = available && !isExit && item.shown;

  const row = document.createElement("div");
  row.className = "sidebar-edit-item";
  if (!item.shown || !available) row.classList.add("sidebar-edit-item-hidden");
  row.dataset.key = item.id;

  const handle = document.createElement("span");
  handle.className = draggable
    ? "sidebar-edit-drag-handle"
    : "sidebar-edit-drag-handle sidebar-edit-drag-handle-disabled";
  handle.innerHTML = DRAG_HANDLE_SVG;
  handle.title = isExit ? "Exit always stays last" : draggable ? "Drag to reorder" : "";
  row.appendChild(handle);

  const name = document.createElement("span");
  name.className = "sidebar-edit-name";
  name.textContent = def.label;
  row.appendChild(name);

  // Hidden, but still in the menu while the sidebar is hidden, if the
  // override is on. Said here, or the row reads as off when it is not.
  if (item.id === "view" && !item.shown && settings.globalMenuKeepViewInImmersive) {
    const note = document.createElement("span");
    note.className = "global-menu-edit-note";
    note.textContent = "Still shows while the sidebar is hidden";
    row.appendChild(note);
  }

  if (available && def.whenNote) {
    const note = document.createElement("span");
    note.className = "global-menu-edit-note";
    note.textContent = def.whenNote;
    row.appendChild(note);
  }

  if (!available && def.tool) {
    const note = document.createElement("span");
    note.className = "global-menu-edit-note";
    note.textContent = `${toolLabel(def.tool)} is turned off`;
    row.appendChild(note);
  }

  // Which tool a quick action belongs to, beside the switch for it. Here
  // only: in the menu itself the row's own words are enough.
  if (def.tool) {
    const badge = document.createElement("span");
    badge.className = "global-menu-edit-tool";
    badge.textContent = toolLabel(def.tool);
    row.appendChild(badge);
  }

  const eye = document.createElement("button");
  eye.className = item.shown ? "sidebar-edit-visibility-btn" : "sidebar-edit-visibility-btn is-hidden";
  eye.innerHTML = item.shown ? EYE_SHOWN_SVG : EYE_HIDDEN_SVG;
  eye.disabled = !available;
  eye.title = !available
    ? `Turn ${toolLabel(def.tool ?? "")} back on to use this`
    : item.shown
      ? "Hide from right-click menus"
      : "Show in right-click menus";
  eye.addEventListener("click", () => {
    commit(settings.globalMenuItems.map((it) => (it.id === item.id ? { ...it, shown: !it.shown } : it)));
    flash(item.shown ? `${def.label.replace(/…$/, "")} hidden` : `${def.label.replace(/…$/, "")} shown`, "success");
  });
  row.appendChild(eye);

  if (draggable) attachDrag(row, item.id);
  return row;
}

function attachDrag(row: HTMLElement, id: string): void {
  row.draggable = true;
  row.addEventListener("dragstart", (e) => {
    dragId = id;
    row.classList.add("dragging");
    e.dataTransfer?.setData("text/plain", id);
  });
  // The order is read back off the DOM at dragend, so a release anywhere
  // lands it, the same as every other dragged list in the app.
  row.addEventListener("dragend", () => {
    row.classList.remove("dragging");
    dragId = null;
    commitOrderFromDom();
  });
  row.addEventListener("dragover", (e) => {
    e.preventDefault();
    // Nothing goes below Exit, and nothing is dropped onto a grayed row's
    // neighborhood by way of Exit either.
    if (!dragId || dragId === id) return;
    const dragged = listEl.querySelector<HTMLElement>(`[data-key="${CSS.escape(dragId)}"]`);
    if (!dragged) return;
    const rect = row.getBoundingClientRect();
    const before = e.clientY - rect.top < rect.height / 2;
    listEl.insertBefore(dragged, before ? row : row.nextSibling);
  });
  row.addEventListener("drop", (e) => e.preventDefault());
}

/** Reads the shown list's order back after a drag. Only the shown rows move;
 *  the hidden ones keep their order and follow them. */
function commitOrderFromDom(): void {
  const ids = Array.from(listEl.querySelectorAll<HTMLElement>("[data-key]")).map((el) => el.dataset.key!);
  const current = orderedRows().filter((it) => it.shown).map((it) => it.id);
  // A drag that moved nothing must not switch the sort to Custom.
  if (ids.length !== current.length || ids.every((id, i) => id === current[i])) {
    render();
    return;
  }
  const byId = new Map(settings.globalMenuItems.map((it) => [it.id, it]));
  const shown = ids.map((id) => byId.get(id)).filter((it): it is GlobalMenuItemState => it !== undefined);
  const hidden = orderedRows().filter((it) => !it.shown);
  // Dropped whole if the list and the setting disagree about how many there
  // are, the house rule for every dragged list.
  if (shown.length + hidden.length !== settings.globalMenuItems.length) {
    render();
    return;
  }
  // orderGlobalMenu puts Exit back last if the drag left something under it.
  commit(orderGlobalMenu([...shown, ...hidden], "custom"), "custom");
}

/* Shown rows on top, in menu order and draggable; hidden ones in a group of
   their own underneath, the way Edit Home/Sidebar splits them. A hidden row
   has no place in the menu, so it has no order to drag. */
function render(): void {
  /* The switch only has something to decide while Toggle View is hidden. While
     it is shown, it is in the menu in every view anyway, so the row reads On
     and is locked. The stored choice is left as it is, and comes back the
     moment Toggle View is hidden. */
  const viewShown = settings.globalMenuItems.find((it) => it.id === "view")?.shown ?? true;
  const keepOn = viewShown || settings.globalMenuKeepViewInImmersive;
  keepViewToggle.checked = keepOn;
  keepViewToggle.disabled = viewShown;
  keepViewLabel.textContent = keepOn ? "On" : "Off";
  keepViewRow.classList.toggle("global-menu-edit-locked", viewShown);
  keepViewRow.title = viewShown ? "Toggle View is shown, so it is in the menu in every view already." : "";
  const rows = orderedRows();
  const shown = rows.filter((it) => it.shown);
  const hidden = rows.filter((it) => !it.shown);
  listEl.replaceChildren(...shown.map(buildRow));
  hiddenListEl.replaceChildren(...hidden.map(buildRow));
  hiddenSectionEl.style.display = hidden.length > 0 ? "" : "none";
  sortSelect.value = settings.globalMenuSort;
  refreshGlobalMenuBadge();
}

const modal = new Modal(document.getElementById("globalMenuEditBackdrop")!, {
  closeOnEsc: true,
  onOpen: render,
});

document.getElementById("globalMenuEditBtn")!.addEventListener("click", () => {
  settingsModal.close({ handoff: true });
  modal.open();
});
// Reached only from Settings > Preferences, so that is where Back goes.
document.getElementById("globalMenuEditBack")!.addEventListener("click", () => {
  modal.close();
  openSettingsOnTab("preferences");
});
document.getElementById("globalMenuEditClose")!.addEventListener("click", () => modal.close());

sortSelect.addEventListener("change", () => {
  const sort = sortSelect.value as GlobalMenuSort;
  // Custom is reached by dragging, never picked; the option is disabled.
  if (sort === "custom" || !GLOBAL_MENU_SORTS.includes(sort)) {
    render();
    return;
  }
  // The sorted order becomes the stored order, so a later drag starts from
  // what is on screen rather than from an order nobody can see.
  commit(orderGlobalMenu(settings.globalMenuItems, sort), sort);
  flash(sort === "classic" ? "Classic order" : sort === "az" ? "Sorted A-Z" : "Sorted Z-A", "success");
});

/** Shows every hidden row whose tool is on. A row whose tool is off stays
 *  hidden: switching it on would change nothing in the menu. */
document.getElementById("globalMenuUnhideAllBtn")!.addEventListener("click", () => {
  const unhide = settings.globalMenuItems.filter((it) => !it.shown && globalMenuRowAvailable(it.id));
  if (unhide.length === 0) return;
  const ids = new Set(unhide.map((it) => it.id));
  commit(settings.globalMenuItems.map((it) => (ids.has(it.id) ? { ...it, shown: true } : it)));
  flash(unhide.length === 1 ? "1 row unhidden" : `${unhide.length} rows unhidden`, "success");
});

keepViewToggle.addEventListener("change", () => {
  // Locked while Toggle View is shown, so this is only ever a real choice.
  if (keepViewToggle.disabled) return;
  settings.globalMenuKeepViewInImmersive = keepViewToggle.checked;
  saveSettings();
  render();
});

document.getElementById("globalMenuResetBtn")!.addEventListener("click", () => {
  settings.globalMenuKeepViewInImmersive = true;
  commit(freshGlobalMenu(), "classic");
  flash("Right-click menu reset to default", "success");
});
