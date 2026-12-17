/* =============================================================================
   STYLING HOOKS
   -----------------------------------------------------------------------------
   CSS fails silently. A rule whose selector matches nothing, or whose value
   names a variable nothing defines, produces no error anywhere: the element
   just renders with whatever it had before. That is exactly how the Game Stats
   panel stripes stayed gray through several releases while the correct color
   sat in the file.

   These check that the hooks styling reaches for actually exist.
============================================================================= */

import test from "node:test";
import assert from "node:assert/strict";
import { read, htmlIds, themeFiles, filesUnder } from "./_source.mjs";

const PANEL_ACCENTS = [
  "--color-accent-input",
  "--color-accent-view",
  "--color-accent-totals",
  "--color-accent-entries",
];

test("every theme supplies all four panel-accent colors", () => {
  // Anything reading one of these gets nothing at all if a theme omits it,
  // which shows up as an uncolored border rather than as an error.
  const problems = [];
  for (const id of themeFiles()) {
    const css = read(`public/themes/${id}.css`);
    for (const v of PANEL_ACCENTS) {
      if (!css.includes(`${v}:`)) problems.push(`${id}.css is missing ${v}`);
    }
  }
  assert.deepEqual(problems, []);
});

test("the Game Stats home tiles are styled against elements that exist", () => {
  // The tiles are colored by id. Rename a tile in index.html and the rule
  // stops matching, silently reverting that tile to the default accent.
  const css = read("src/tool/game-stats.css");
  const ids = htmlIds();

  const mapped = [...css.matchAll(/^#(gsNav[A-Za-z]+)\s*\{[^}]*--gs-card-accent/gm)].map(
    (m) => m[1],
  );
  assert.ok(mapped.length >= 3, `expected the tile mapping, found ${mapped.length} entries`);

  const missing = mapped.filter((id) => !ids.has(id));
  assert.deepEqual(missing, [], "these tiles are colored by id but no longer exist in the page");
});

test("every Game Stats tile color points at a real palette variable", () => {
  const css = read("src/tool/game-stats.css");
  const used = [...css.matchAll(/--gs-card-accent:\s*var\((--[a-z-]+)\)/g)].map((m) => m[1]);
  assert.ok(used.length >= 4, `expected four tile colors, found ${used.length}`);

  const known = new Set([...PANEL_ACCENTS, "--gs-accent"]);
  const unknown = used.filter((v) => !known.has(v));
  assert.deepEqual(unknown, [], "these tile colors name a variable that is not a panel accent");

  // All four accents should be in play; two tiles sharing one is a copy-paste slip.
  const accents = used.filter((v) => v !== "--gs-accent");
  assert.equal(
    new Set(accents).size,
    accents.length,
    "two Game Stats tiles are using the same color",
  );
});

test("the per-tile color is confined to the border", () => {
  // Scope matters as much as presence here. The tile titles and descriptions
  // are NOT per-tile, so tinting the hover wash or the icon per-tile leaves the
  // text looking like it belongs to a different card. Border only, idle and
  // hover; everything else stays on the tool accent.
  const css = read("src/tool/game-stats.css");

  const cardStart = css.indexOf(".gs-action-card {");
  const card = css.slice(cardStart, css.indexOf("}", cardStart));
  assert.match(card, /border-left:[^;]*--gs-card-accent/, "the idle rail is not per-tile");

  const hoverStart = css.indexOf(".gs-action-card:hover {");
  const hover = css.slice(hoverStart, css.indexOf("}", hoverStart));
  assert.match(hover, /border-color:\s*var\(--gs-card-accent\)/, "hover border is not per-tile");
  for (const prop of ["background", "box-shadow"]) {
    const decl = new RegExp(`${prop}:[^;]*`).exec(hover);
    assert.ok(decl, `hover has no ${prop}`);
    assert.ok(
      !decl[0].includes("--gs-card-accent"),
      `hover ${prop} is per-tile; it should stay on the tool accent so it matches the label color`,
    );
  }

  const iconStart = css.indexOf(".gs-action-icon {");
  const icon = css.slice(iconStart, css.indexOf("}", iconStart));
  assert.ok(
    !icon.includes("--gs-card-accent"),
    "the tile icon is per-tile; it should match its label, which is not",
  );
});

test("no source file carries an invisible control character", () => {
  // A regex written as \b in a heredoc, or pasted through the wrong tool, can
  // arrive as a literal backspace (0x08). Nothing renders it, the file looks
  // right, and the pattern quietly stops matching what it was written to match.
  // That happened to module-init.test.mjs's own function-body stripper, where
  // the two boundaries around "function" were backspaces for long enough that
  // the check was only ever half doing its job.
  //
  // Tab, newline and carriage return are the only control characters a source
  // file has any business containing.
  const offenders = [];
  for (const dir of ["src", "scripts", "src-tauri/src"]) {
    for (const ext of [".ts", ".mjs", ".rs", ".css"]) {
    for (const file of filesUnder(dir, ext)) {
      const text = read(file);
      // eslint-disable-next-line no-control-regex
      const hit = /[\x00-\x08\x0b\x0c\x0e-\x1f]/.exec(text);
      if (!hit) continue;
      const line = text.slice(0, hit.index).split("\n").length;
      offenders.push(`${file}:${line} (0x${hit[0].charCodeAt(0).toString(16).padStart(2, "0")})`);
    }
    }
  }
  assert.deepEqual(offenders, [], "these files contain an invisible control character");
});

test("every button class either styles something or selects something", () => {
  /* Four back buttons carried class="modal-back-btn", and no stylesheet has
     ever had a rule for it. They rendered as unstyled blocks with the chevron
     invisible: Card Layout, the priority/effort scale editor, agent permissions
     and (briefly) the column sort editor. The class LOOKS right, which is
     exactly why nothing caught it.

     Checked for the button classes this app defines rather than every class in
     the file: a typo in one of these is invisible until someone opens that
     screen and looks carefully. */
  const html = read("index.html");
  const css = filesUnder("src", ".css").map(read).join("\n");

  const used = new Set();
  for (const m of html.matchAll(/class="([^"]*btn[^"]*)"/g)) {
    for (const cls of m[1].split(/\s+/)) if (cls.endsWith("-btn")) used.add(cls);
  }

  /* A class earns its place by being STYLED or by being SELECTED. Some are
     purely behavioral hooks (pay-period-preset-btn is only ever a
     querySelectorAll target), and those are fine; a class that does neither is
     a typo, because it is doing nothing at all. */
  const ts = filesUnder("src", ".ts").map(read).join(" ");
  const orphans = [...used]
    .filter((cls) => !css.includes(`.${cls}`) && !ts.includes(cls))
    .sort();
  assert.deepEqual(orphans, [], "these button classes neither style anything nor select anything");
});

test("suggestion rows keep their height when a long list is capped", () => {
  /* .app-suggest is a flex column with a max-height. Flex items shrink by
     default, so without flex-shrink: 0 a list longer than the cap (Time
     Tracker's Activity list, in practice) squeezed every row into the cap and
     clipped the names, instead of scrolling. */
  const css = read("src/core/shell.css");
  const panel = css.match(/\n\.app-suggest \{([^}]*)\}/);
  const row = css.match(/\n\.app-suggest-row \{([^}]*)\}/);
  assert.ok(panel && row, "the suggestion list rules have moved; update this check");
  if (/display:\s*flex/.test(panel[1])) {
    assert.match(row[1], /flex-shrink:\s*0|flex:\s*none/, "suggestion rows must not shrink inside the flex panel");
  }
});

/* "3 categor(ies) and 10 tag(s)" read as a form letter. Every count shown to
   the user agrees with its noun through core/format.ts's plural(). */
test("no message counts things as 'thing(s)'", () => {
  const offenders = [];
  for (const file of filesUnder("src", ".ts")) {
    read(file).split("\n").forEach((line, i) => {
      if (/^\s*(\/\/|\*)/.test(line)) return;
      // The words of each string on the line, without its ${...} code, so
      // pad(s) inside a template is not mistaken for "file(s)".
      const words = (line.match(/`[^`]*`|"[^"]*"|'[^']*'/g) ?? []).map((str) => str.replace(/\$\{[^}]*\}/g, ""));
      if (words.some((str) => /[a-z]\((s|es|ies)\)/.test(str))) offenders.push(`${file}:${i + 1}`);
    });
  }
  assert.deepEqual(offenders, [], "a count is written as 'thing(s)'; use plural() from core/format.ts");
});

/* Every Setup editor's permanent delete reads the same. The recurring bill's
   said "🗑️ Delete" in its own style while sources, categories, activities,
   projects and players all said "Delete Permanently". */
test("every Setup delete button is labeled Delete Permanently", () => {
  const html = read("index.html");
  const buttons = [...html.matchAll(/<button id="(\w+(?:EditDelete|DeleteBtn))"[^>]*>([^<]*)<\/button>/g)]
    .filter(([, id]) => /^(budget|tt|gs)/.test(id) && !/Bulk/.test(id));
  assert.ok(buttons.length >= 7, "the Setup delete buttons were not found");
  for (const [, id, label] of buttons) assert.equal(label, "Delete Permanently", `${id} is labeled "${label}"`);
});

/* Asked for at between 2/3 and 1/2 of the first rate (one flash per 0.5s), so
   one flash lasts 0.75s to 1s. */
test("the Countdown Home card flashes three times at the slower rate", () => {
  const rule = /\.tool-card\.cd-card-done \{\s*animation: cd-card-flash ([\d.]+)s ease-in-out 3;/.exec(read("src/tool/countdown.css"));
  assert.ok(rule, "the three-flash rule is gone");
  const secs = Number(rule[1]);
  assert.ok(secs >= 0.75 && secs <= 1, `one flash takes ${secs}s`);
});

test("a button that shows it is working uses the one shared spinner", () => {
  /* Export and Import got their own copy of the ring Auto-Backup already drew,
     same size, same border, same speed, under another name (0.9.0 review).
     Two copies drift: one gets a fix and the other doesn't. A spinner inside
     a button is .btn-spinner from shell.css, and no other file defines one. */
  const html = read("index.html");
  const inButtons = [...html.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)]
    .flatMap((m) => [...m[1].matchAll(/class="([^"]*spinner[^"]*)"/g)].map((c) => c[1]));
  assert.ok(inButtons.length >= 2, "Auto-Backup's buttons no longer show a spinner, so this check sees nothing");
  for (const cls of inButtons) assert.equal(cls, "btn-spinner", `a button draws its own spinner: ${cls}`);
  for (const file of filesUnder("src", ".css")) {
    if (file === "src/core/shell.css") continue;
    assert.doesNotMatch(read(file), /\.[\w-]*btn-spinner\b/, `${file} defines its own button spinner`);
  }
  for (const file of filesUnder("src", ".ts")) {
    const named = [...read(file).matchAll(/className = "([^"]*spinner[^"]*)"/g)].map((m) => m[1]);
    for (const cls of named) assert.equal(cls, "btn-spinner", `${file} builds a spinner of its own: ${cls}`);
  }
});
