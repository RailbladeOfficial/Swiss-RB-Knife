/* =============================================================================
   QUICK FORM: one small entry modal that any tool can fill in
   -----------------------------------------------------------------------------
   The right-click quick actions (Add Expense, Start Timer, Add Task...) each
   need a handful of fields in a modal that opens over whatever screen you are
   on. Rather than one modal per action in index.html, a tool describes its
   fields as data and this draws them in the one #quickFormBackdrop.

   The tool keeps everything that matters: what the fields mean, the check,
   and the write, through its own code path. This only draws, collects and
   closes. `submit` answers whether the modal may close, so a refusal leaves
   what was typed in place; the tool says why with its own toast.

   NEARLY A LEAF: it imports only the modal primitive and the suggestion list
   (itself a leaf), so a tool can import it
   without either of them joining shell.ts's import loop through here.
============================================================================= */

import { Modal } from "../modal/modal";
import { attachSuggest } from "./suggest";

export type QuickValues = Record<string, string | string[]>;

interface FieldBase {
  key: string;
  label: string;
}

export type QuickField =
  | (FieldBase & {
      kind: "text" | "date" | "time" | "number";
      placeholder?: string;
      value?: string;
      /** Suggestions offered as you type, the way the tools' own forms do.
       *  A function is asked again each time the list opens, with what the
       *  other fields hold, so a tool can rank by the partner field. */
      suggestions?: string[] | ((values: QuickValues) => string[]);
      step?: string;
    })
  | (FieldBase & { kind: "textarea"; placeholder?: string; value?: string })
  | (FieldBase & {
      kind: "select";
      options: { value: string; label: string }[];
      value?: string;
      /** Redraws the form when this changes, for a choice the other fields
       *  depend on (a board decides its columns and tags). */
      redraws?: boolean;
    })
  | (FieldBase & {
      kind: "chips";
      options: { value: string; label: string; color?: string | null }[];
      value?: string[];
      emptyText?: string;
    })
  /** A row of buttons that each fill in other fields, Countdown's presets. */
  | (FieldBase & { kind: "presets"; options: { label: string; set: QuickValues }[] });

export interface QuickFormSpec {
  title: string;
  submitLabel: string;
  /** The fields, from the values so far. A function so a `redraws` select can
   *  change what else is offered. */
  fields: (values: QuickValues) => QuickField[];
  /** Folded under an Advanced heading, closed unless something in it is set. */
  advanced?: (values: QuickValues) => QuickField[];
  /** True closes the modal. False keeps it open with everything as typed. */
  submit: (values: QuickValues) => boolean | Promise<boolean>;
}

const backdrop = document.getElementById("quickFormBackdrop")!;
const titleEl = document.getElementById("quickFormTitle")!;
const fieldsEl = document.getElementById("quickFormFields")!;
const submitBtn = document.getElementById("quickFormSubmit") as HTMLButtonElement;

let spec: QuickFormSpec | null = null;
let values: QuickValues = {};
let advancedOpen = false;
let busy = false;

const modal = new Modal(backdrop, {
  closeOnEsc: true,
  onOpen: () => setTimeout(() => fieldsEl.querySelector<HTMLElement>("input, textarea, select")?.focus(), 50),
  onClosed: () => {
    spec = null;
    values = {};
  },
});

document.getElementById("quickFormClose")!.addEventListener("click", () => modal.close());
document.getElementById("quickFormCancel")!.addEventListener("click", () => modal.close());
submitBtn.addEventListener("click", () => void submit());

/** Opens the form. Starting values come from each field's own `value`. */
export function openQuickForm(next: QuickFormSpec): void {
  spec = next;
  values = {};
  advancedOpen = false;
  titleEl.textContent = next.title;
  submitBtn.textContent = next.submitLabel;
  render(true);
  modal.open();
}

async function submit(): Promise<void> {
  if (!spec || busy) return;
  busy = true;
  submitBtn.disabled = true;
  try {
    if (await spec.submit({ ...values })) modal.close();
  } finally {
    busy = false;
    submitBtn.disabled = false;
  }
}

/** Draws the fields. `seed` takes each field's starting value; a redraw keeps
 *  what was typed instead. */
function render(seed: boolean): void {
  if (!spec) return;
  const current = spec;
  const build = (fields: QuickField[]): HTMLElement[] => {
    if (seed) {
      for (const f of fields) {
        if (f.kind === "presets" || f.key in values) continue;
        if (f.kind === "chips") values[f.key] = [...(f.value ?? [])];
        else if (f.kind === "select") values[f.key] = f.value ?? f.options[0]?.value ?? "";
        else values[f.key] = f.value ?? "";
      }
    }
    return fields.map(buildField);
  };

  const nodes = build(current.fields(values));
  const advanced = current.advanced?.(values) ?? [];
  if (advanced.length > 0) {
    const details = document.createElement("details");
    details.className = "quick-form-advanced";
    const summary = document.createElement("summary");
    summary.textContent = "Advanced";
    details.appendChild(summary);
    details.append(...build(advanced));
    details.open = advancedOpen;
    details.addEventListener("toggle", () => {
      advancedOpen = details.open;
    });
    nodes.push(details);
  }
  fieldsEl.replaceChildren(...nodes);
}

function buildField(field: QuickField): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "setup-field";
  const label = document.createElement("label");
  label.textContent = field.label;
  wrap.appendChild(label);
  const id = `qf-${field.key}`;
  label.htmlFor = id;

  switch (field.kind) {
    case "text":
    case "date":
    case "time":
    case "number": {
      const input = document.createElement("input");
      input.id = id;
      input.type = field.kind;
      input.autocomplete = "off";
      if (field.kind === "time") input.step = field.step ?? "1";
      else if (field.step) input.step = field.step;
      if (field.placeholder) input.placeholder = field.placeholder;
      input.value = String(values[field.key] ?? "");
      input.addEventListener("input", () => {
        values[field.key] = input.value;
      });
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          void submit();
        }
      });
      wrap.appendChild(input);
      if (field.kind === "text" && field.suggestions) {
        const suggestions = field.suggestions;
        attachSuggest(input, () => (typeof suggestions === "function" ? suggestions(values) : suggestions));
      }
      break;
    }
    case "textarea": {
      const area = document.createElement("textarea");
      area.id = id;
      area.rows = 3;
      area.className = "quick-form-textarea";
      if (field.placeholder) area.placeholder = field.placeholder;
      area.value = String(values[field.key] ?? "");
      area.addEventListener("input", () => {
        values[field.key] = area.value;
      });
      wrap.appendChild(area);
      break;
    }
    case "select": {
      const select = document.createElement("select");
      select.id = id;
      select.className = "settings-select";
      for (const o of field.options) {
        const option = document.createElement("option");
        option.value = o.value;
        option.textContent = o.label;
        select.appendChild(option);
      }
      select.value = String(values[field.key] ?? "");
      // A stored value that is no longer an option reads as the first one.
      // Setting a value no option has leaves NOTHING selected (index -1, value
      // ""), so the first option has to be picked by hand: changing Add Task's
      // board kept the old board's column and showed a blank Column.
      if (select.selectedIndex < 0 && select.options.length > 0) select.selectedIndex = 0;
      if (select.value !== values[field.key]) values[field.key] = select.value;
      select.addEventListener("change", () => {
        values[field.key] = select.value;
        if (field.redraws) render(true);
      });
      wrap.appendChild(select);
      break;
    }
    case "chips": {
      const row = document.createElement("div");
      row.className = "quick-form-chips";
      const chosen = new Set(values[field.key] as string[]);
      if (field.options.length === 0) {
        const none = document.createElement("span");
        none.className = "subhint";
        none.textContent = field.emptyText ?? "Nothing to choose from.";
        row.appendChild(none);
      }
      for (const o of field.options) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "quick-form-chip";
        chip.textContent = o.label;
        if (o.color) chip.style.borderColor = o.color;
        chip.classList.toggle("active", chosen.has(o.value));
        chip.addEventListener("click", () => {
          if (chosen.has(o.value)) chosen.delete(o.value);
          else chosen.add(o.value);
          values[field.key] = [...chosen];
          chip.classList.toggle("active", chosen.has(o.value));
        });
        row.appendChild(chip);
      }
      wrap.appendChild(row);
      break;
    }
    case "presets": {
      const row = document.createElement("div");
      row.className = "quick-form-chips";
      for (const o of field.options) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "quick-form-chip";
        btn.textContent = o.label;
        btn.addEventListener("click", () => {
          Object.assign(values, o.set);
          render(false);
        });
        row.appendChild(btn);
      }
      wrap.appendChild(row);
      break;
    }
  }
  return wrap;
}
