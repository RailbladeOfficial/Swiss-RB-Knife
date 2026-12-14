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
test("Add Task and Send to Kanban pick tags with the card's own tag search, limits included", () => {
  const screens = {
    "Add Task": slice("src/tool/kanban.ts", "function quickAddTaskAdvanced(", "\n}"),
    "Send to Kanban": slice("src/tool/whiteboard.ts", "function renderSendTags(", "\n}"),
  };
  for (const [name, src] of Object.entries(screens)) {
    assert.match(src, /drawNewCardTags\(/, `${name} draws its own tag list`);
  }
  const shared = slice("src/tool/kanban.ts", "export function drawNewCardTags(", "\n}");
  assert.match(shared, /board\.tags\.some\(/, "changing Board keeps the old board's tags");
  assert.match(shared, /renderTagPick\(host, board, get, set, true\)/, "the chosen tags are not under the finder");
  const pick = slice("src/tool/kanban.ts", "function renderTagPick(", "\n}");
  assert.match(pick, /if \(searchFirst\) host\.prepend\(search\);/, "the finder is not put first");
  assert.match(pick, /wireTagSearch\(search,/, "the picker is not the card's tag search");
  assert.match(pick, /addTagWithinLimit\(/, "a category's limit is ignored until the card is made");
  // Closing either form takes the open list down with it.
  assert.match(slice("src/tool/kanban.ts", "export function quickAddTask(", "\n}"), /closed: closeTagSearch/);
  assert.match(slice("src/tool/whiteboard.ts", "sendModal = new Modal(", "});"), /onClosed: closeTagSearch/);
});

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
