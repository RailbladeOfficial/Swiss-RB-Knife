/* =============================================================================
   QUICK ACTION FORMS
   -----------------------------------------------------------------------------
   The right-click quick actions (Add Task, Add Activity, Start Timer, ...) are
   all drawn by core/quick-form.ts from a list of fields.
============================================================================= */

import test from "node:test";
import assert from "node:assert/strict";
import { slice } from "./_source.mjs";

/* A select whose options change under it (Add Task's Column, redrawn when the
   Board changes) still holds the OLD value. Assigning a value no option has
   leaves nothing selected rather than falling back, so the form showed a blank
   Column and Add Task failed with "That column is no longer on <board>". */
test("a select redrawn with new options falls back to its first one", () => {
  const select = slice("src/core/quick-form.ts", 'case "select": {', "break;");
  assert.match(
    select,
    /if \(select\.selectedIndex < 0 && select\.options\.length > 0\) select\.selectedIndex = 0;/,
    "a stale value leaves the select blank instead of on its first option",
  );
  assert.ok(
    select.indexOf("selectedIndex = 0") < select.indexOf("values[field.key] = select.value"),
    "the fallback has to land before the value is read back into the form",
  );
});
