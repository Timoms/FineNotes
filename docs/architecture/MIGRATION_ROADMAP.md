# Incremental migration roadmap and quality gates

## Scope

The initial architecture pass was documentation-only. M0–M6 were subsequently
approved and implemented; M4.5a/b/c are implemented and automatically verified.
The M7 document/event/edit API foundation and feature workflows are implemented.
The M7 software parity and desktop gates are complete; physical-device checks
remain manual acceptance items. M8–M10 and the non-distributive M11
foundation are approved for implementation. A remote-code loader, installation,
marketplace and public distribution remain out of scope.

M4.5a narrows the experimental runtime work to anchoring: nested overflow,
custom and page-thumbnail actions use their invoking control. The thumbnail
action menu now uses the shared host expansion instead of the native menu.
Legacy strip code and the wider M4.5 parity gates remain in place.

M4.5b consumer implementation is complete; its final quality gates and consumer
audit are recorded below, followed by the M4.5c removal.
The current-page bookmark action in More and the sidebar bookmark entry and
ribbon are SDK-backed and use an undoable document operation. Current-page
and sidebar copy-link actions also use the SDK and work in protected notebooks.
The sidebar tab, clear-strokes, move, duplicate and delete actions are SDK-backed
and undoable. Clearing now targets
page identity even when stored IDs repeat. Page contents add, rename and remove
actions, including heading actions, use the SDK and the view-bound host title
dialog. More, custom submenus and page-action menus compose SDK contributions
on the shared expansion surface. The ruler menu is supplied by a bundled plugin through a host-owned
instrument service. SDK menus use their own expansion surface but still share
legacy detail markup and styling. The selection plugin provides the existing
lasso mode cards and the laser plugin supplies its informational note;
selection operations and the laser trail remain host-owned. The eraser plugin
owns its three toolbar entries and size/filter menu definitions; the host
continues to perform erasing and persist its existing settings. Automated
checks cover these controls; physical touch and stylus behavior is unverified.
The pen plugin now owns the production pen/highlighter menu through a
view-scoped SDK service. Existing pen types, colour pins, per-type preferences,
widths, auto-shape, gestures, stabilization and saved pens remain host-backed;
notebook codecs and the handwriting pipeline are unchanged.
The shape plugin now owns shape and table menus. Shape presets, color and the
page eyedropper, fill/line/corner/arrowhead settings, and the table grid and
header retain their host-backed state; geometry and notebook edits stay in core.
The text plugin owns presets, colour, logarithmic size preview, fonts, all
formatting flags, alignment, spacing, lists, fill, border/corners/padding, pin
and delete. Its public `text` service delegates edits and history to the existing
surface. Preview resources roll back on dismissal, document changes and plugin
shutdown. Formatting stays open for repeated changes and refreshes the same
invoking control. Text-box target updates refresh SDK menus without rebuilding
or blurring the editor. Options now expand from their owning item rather than
the old detached text pill; no notebook codec or stored content changes.
The assistance, insertion and page-template plugins now own the remaining
external menu definitions: AI sections and switches, image/PDF sources,
stickers/favourites, sticky-note type/colour/opacity, symbols and practice,
page insertion positions/current/recent templates, and cover designs/colours.
The full template dialog, attachment pipeline and undoable page/cover commands
remain host-controlled. Sidebar menus resolve their actual invoking action,
including the last-page tile. Symbol content is integrated; an explicit pop-out
retains the movable/minimisable symbol window and its saved placement.
No production caller uses the legacy strip's external-content entry points.
M4.5c removed the dormant popup classes, strip shell and strip-only CSS.

### M4.5b final audit and verification

Local migration groups: `1eecd35` (page/sidebar, More/custom and page actions),
`da1ff7b` (pen/highlighter), `9c1f615` (shape/table), `34cafcc` (text),
`57bac2a` (external pickers). The final audit also fixes inline colour anchoring,
adds visible-menu keyboard navigation and prevents automatic tool returns or
practice coercion from reactivating a disabled drawing plugin.

The source audit finds only the definitions of `openIntelligentTool` and
`closeIntelligentTool`, not production callers. `AiMenuPopover`, `AddPagePopover`,
`CoverPopover` and `ImageMenuPopover` are no longer instantiated in production.
The shared toolbar `openPopover` primitive still hosts SDK, page-action and
custom layout expansions; it uses the integrated anchor architecture, not a
second popup system. Shared strip-named CSS, retained shell/build helpers and
dormant popup classes are cleanup work for M4.5c. Content-only sticker/sticky
pickers, full dialogs, calculator windows, symbol pop-outs and spelling
correction are intentionally retained features, not legacy submenu consumers.

Final automated evidence:

- `npm test`: 348 files passed, 1 skipped; 5,872 tests passed, 9 skipped.
- `npm run typecheck`, `npm run lint`, `npm run lint:review`,
  `npm run format:check` and `git diff --check`: passed.
- `npx vitest run tests/model/goldens.test.ts tests/model/serialize-fixtures.test.ts tests/canvas/renderer-golden.test.ts tests/ink/freehand-golden.test.ts tests/ink/stroke-builder-golden.test.ts tests/view/plugin-pickers.test.ts tests/view/plugin-text.test.ts tests/sdk/import-boundary.test.ts`:
  8 files / 87 tests passed. This includes notebook encode/decode goldens,
  fixture round trips, rendering, actual undo/JSON restoration and SDK boundaries.
- `env -u OBSIDIAN_PLUGIN_DIR -u FINENOTES_BUNDLE_GRAPE npm run build` in
  session-local staging with copied build inputs, no `.deploy-target` and
  shared read-only dependency use: passed. No vault deployment or real notebook
  access was performed.

Open manual gates: actual Obsidian desktop/mobile visual layout and focus,
touch/stylus tap/drag/hold and dismissal, pressure/tilt/hover/barrel input,
mobile keyboards and physical constrained-screen layouts. Headless regression
tests do not certify these interactions or hardware performance. Earlier
welcome-sticker fixture warnings were reproduced on clean HEAD before the
anchor changes and were not caused by this migration.

### M4.5c legacy removal

Toolbar expansion is now the only menu presentation. Removed:

- `Toolbar.openIntelligentTool`/`closeIntelligentTool` and their dispose state;
  the host-appended floating popover path, popover grow/shrink/fit observers,
  leaving-popover animation and the text-pill placement/morph code
  (`anchoredPlace`, `pillBox`, `morphPill`, `fitTextPill`, `pillDecision`).
- `src/view/ai-menu.ts` (`AiMenuPopover`), `ImageMenuPopover`, `CoverPopover`,
  `AddPagePopover` and the helpers only they used (`placePopover`,
  `installPopoverDismiss`), plus the unused `POPOVER_IN`/`POPOVER_OUT` springs.
- The strip's root "… tools" heading, the floating window's docked-in-strip
  branch, and CSS used only by the deleted code (`finenotes-x-intelligent-*`,
  `is-side-options`, `is-side-popover`, `is-anchored`, `is-compact`,
  popover `is-moving`/`is-leaving`, `finenotes-x-imagemenu`,
  `finenotes-x-coverpopover`, unused `finenotes-x-addpage-*` text styles).
- Tests that only exercised deleted code (`text-pill-anchor.test.ts`, the
  `openIntelligentTool` cases); anchoring, replacement and hide-on-close cases
  were rewritten against `openPluginPopover`.

Intentional internal breaks: the retained expansion root is renamed
`is-intelligent-strip` → `is-tool-expansion`, `is-intelligent-hidden` →
`is-expansion-hidden`, its aria-label is "Tool options", and the
`intelligentCollapsed`/`setIntelligentVisible`/`refreshIntelligentTheme`
members are now `expansionCollapsed`/`setExpansionVisible`/`refreshExpansionTheme`.
The debug HUD no longer prints `pill=`. The redundant `intelligent-strip` id
filter in toolbar-item loading is gone; unknown saved ids are still dropped.
The Radial menu button now opens the pen plugin's own options under the tapped
button (it previously revealed the empty root strip). No notebook format,
codec or settings data changed.

M4.5c evidence: `npm test` 347 files passed, 1 skipped; 5,858 tests passed,
9 skipped. Typecheck, lint, lint:review, format:check and `git diff --check`
passed; the 8-file / 87-test notebook compatibility set passed; the isolated
non-deploy production build passed with no vault access.

"Strip" in remaining names (`stripMore`, `is-strip-detail`,
`finenotes-x-strip-back`, `finenotes-x-strip-menu-*`) refers to the main
toolbar row and its detail panels, not the Intelligent Strip. Historical
mentions of the Intelligent Strip remain only in documentation and in the
settings-migration test for stale saved toolbar ids.

### M5 Group 1 — Palette and Stickers

"Palette" means the sticker and sticky-note palettes (toolbar menus and the
radial pen menu's quick palettes). Notebook palette recolouring
(`src/model/palette.ts`) is out of scope (M6). The feature now lives in the
built-in plugin `src/plugins/stickers/` (id `stickers`, capabilities `ui`,
`content`, `preferences`), registered after `insertion` in
`src/plugins/index.ts`.

**Inventory.**

- Sticker menu (toolbar item, legacy id `stickers`): colour row from `PALETTE`
  without white, session-remembered colour (default `PALETTE[3]`); sections
  Favourites, the built-in categories, then vault collections (sub-folders of
  the sticker folder, loose files as "My stickers"), sorted; scroll position
  kept on re-render; folder hint text for "has collections" and "empty";
  `is-previewing` on pen/mouse hover; 550 ms hold toggles a favourite (moving
  more than 8 px cancels), re-render after the hold, context menu suppressed;
  click closes the menu and inserts; favourites persist to `stickerFavorites`;
  hold/refresh timers are cleared when the menu closes.
- Sticky-note menu (legacy id `sticky-notes`): Note / Index tab tabs, colour
  swatches, opacity slider 10–100 % step 5 (default 90 %), preview tap
  inserts; notes keep the `image.sticky = {color, type?, strokes}` format.
- Radial pen menu: sticker quick palette (first 24 built-ins in the current
  ink colour) and sticky-note peel/drag palette (one paper per colour, placed
  where it is dropped).
- Inserting a vault sticker: path must be inside the sticker folder and an
  image; the read is refused if the view, notebook or plugin moved on;
  "Couldn't insert that sticker." on failure.
- Selection action "Save as sticker" into `<sticker folder>/My stickers`.
- Settings `stickerFolder` and `stickerFavorites`, edited in the unchanged
  settings tab.
- No commands or shortcuts belong to the group.

**Public API used.** `ui.toolbar` with `mount` controls, `ui.companionPalette`,
`ui.notice`; `content.library`, `content.insertImage`,
`content.offerSelectionSave`; `preferences.get/set`; the public SDK sticker catalogue and ink palette. The
plugin imports nothing else.

**Parity mapping.**

| Old                                                                                 | New                                                                                                       |
| ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `src/view/sticker-modal.ts` `StickerPicker` (`StickerModal` was unused, deleted)    | `src/plugins/stickers/sticker-picker.ts` `StickerPicker`, same classes and behaviour                      |
| `src/view/sticky-note-picker.ts`                                                    | `src/plugins/stickers/sticky-note-picker.ts` (moved)                                                      |
| `stickyNoteSvg`, `stickyNoteFileName`, `STICKY_NOTE_COLORS` in `model/sticky-notes` | `src/plugins/stickers/sticky-note-paper.ts`; editing helpers stay in `model/sticky-notes.ts`              |
| `sticker-picker` / `sticky-note-picker` control kinds                               | `mount` control + `HostMount`                                                                             |
| `pickers.stickers` / `saveStickerFavorites`                                         | `content.library("stickers")`, `preferences.get/set("stickerFavorites")`                                  |
| `pickers.insertSticker` / `insertStickyNote`                                        | `content.insertImage(view, {kind: "svg" \| "library"}, {at, sticky})`                                     |
| `InkView.insertQuickSticker` / `insertQuickSticky` and `FloatingPenMenu` callbacks  | `ui.companionPalette` slots `stickers`/`sticky`; `FloatingPenMenu` `palette(slot)`                        |
| `insertion/stickers`, `insertion/sticky-notes` items                                | `stickers/stickers`, `stickers/sticky-notes` (legacy aliases unchanged, saved layouts keep working)       |
| `InkView.saveSticker` hard-coded `My stickers`                                      | Same host save, offered by `content.offerSelectionSave({library: "stickers", collection: "My stickers"})` |

Deliberate differences: "Save as sticker" is offered only while the stickers
plugin runs (the saved library is the plugin's; Core still renders the PNG). A
failed sticky-note insert now shows "Couldn't insert that sticky note."
instead of failing silently. Inserting before the plugin host is ready reports
the insert failure instead of returning silently. The radial stickers/sticky
buttons are hidden while the plugin is disabled.

**Tests.** `tests/sdk/stickers.test.ts` (new) ports the picker parity tests
(groups and hints, 550 ms hold favourite persisted to `stickerFavorites`, 8 px
cancel, context menu, timers cleared on close, close-on-pick, colour memory,
file insert, failure notice, sticky opacity/type) and covers the companion
palettes, disable/enable removing every contribution, the SVG safety check on
every built-in sticker, library/path/collection validation, preference
reservations, read-only and stale writes, invalid mounts and invalid palette
items. `tests/view/plugin-pickers.test.ts` keeps the stale asynchronous read
refusal and adds plugin-generation staleness and sticky placement/format.
`tests/view/floating-pen-menu.test.ts` covers hiding the palette buttons;
`tests/sdk/import-boundary.test.ts` checks the plugin and SDK import boundaries.

**Remaining Core dependencies (host-controlled backends).**

- Vault listing and preview URLs (`src/ui/content-library.ts`): Obsidian vault
  access stays out of plugins.
- Attachment save, placement, undo, protection and stale checks
  (`InkView.insertPluginSvg`, `insertPluginLibraryImage`, `insertImageBytes`).
- Selection PNG rendering (`ink-surface` `saveSelectionAsSticker`) and the save
  into the vault (`InkView.saveSticker`).
- Sticky-note editing, rotation and nested ink (`model/sticky-notes.ts`,
  renderer, codec): notebook content must render with the plugin disabled.
- Settings storage and the settings tab rows for `stickerFolder` and
  `stickerFavorites`; built-in sticker art (`sdk/stickers.ts`) shared with
  the welcome notebook and settings.

**Rollback.** No stored data changed: settings keys and shapes, toolbar
legacy ids and the notebook format are identical, so reverting this group's
change restores the old Core pickers without migration. Disabling the plugin
removes the menus and quick palettes; existing stickers and sticky notes still
render, move, undo and accept handwriting.

M5 Group 1 evidence: `npm test` 348 files passed, 1 skipped; 5,888 tests
passed, 9 skipped. Typecheck, lint, lint:review, format:check and
`git diff --check` passed. No production build, deploy or device journey was
run for this group; touch/stylus hold and sticky drag still need a manual check.

### M5 Group 2 — Templates

The template catalogue and library UI now lives in the built-in plugin
`src/plugins/page-templates/` (id `page-templates`, capabilities `ui`,
`document`, `templates`, `commands`, `preferences`). It grew out of the
existing page templates plugin, so contribution ids and legacy aliases stay as
they were.

**Inventory.**

- "Add page" menu (toolbar legacy id `add-page`, sidebar "Add page
  before/after", the sidebar's last-page "Add page" slot): Before / After /
  Last page choice, recent templates at the current page's size (the
  notebook's paper first, then device-local recents in
  `goodobsidian:recent-templates`), "More from templates…".
- Full picker ("Paper" to add, "Change template" to change): page size
  (with "Current size"), paper colour and orientation; Paper / Lines / Spacing
  rows with swatches, a custom swatch and the colour mixer; My templates
  (vault papers, generator, import, gallery, share, remove) above every
  built-in template in sections, previewed with the real painter; selected
  card revealed on open; double tap applies; Cancel / Apply. Adding next to a
  cover preselects the notebook's paper; PDF backdrops start as blank.
- Change template / cover (toolbar legacy id `page-template`, sidebar
  "Change template" and "Change cover"): covers get designs and colours.
- "Save page as template" (strip/toolbar legacy id `save-template` and
  command), "Save notebook as template…", "New notebook from template…",
  "Browse template gallery…", "Share a template with the community…".
- Settings `templateFolder` and `templateGalleryUrl` in the unchanged settings
  tab. Undo: one step per added page or changed template, as before.

**Public API used.** `ui.toolbar`, `ui.pageAction`, `ui.openToolbarMenu`,
`ui.openDialog(view, title, controls, {width: "wide"})` with a `mount`
control, `HostMount.colorMixer`; `document.currentPage`; the new `templates`
capability (`src/sdk/templates.ts`); `commands.register` with reserved
`legacyObsidianId`s; `preferences.get` (read only). The plugin imports nothing
but `src/sdk`.

**Design.** The plugin owns the picker's layout, state and flow (style rows,
custom-colour swatches, selection, Apply/Cancel, double tap). Previews of
paper need the host renderer (`canvas/paper-style`, `canvas/backdrop`, which
are not pure) and My templates needs the vault, so the host draws two widgets
into elements the plugin supplies: `templates.paperControls` (size, colour,
orientation) and `templates.browser` (My templates plus every built-in card).
They reuse the parts the New notebook dialog is built from
(`src/view/template-picker.ts`, adapted by `src/ui/template-widgets.ts`), so
the two dialogs cannot drift. The alternative — a "paint this backdrop into my
canvas" service — would have duplicated the grid, the section list and My
templates in the plugin while Core still needed them for New notebook. Choices
come back as plain data (`TemplatePaper`, `TemplateSize`, opaque frozen
`LibraryPaper`) that the host validates and turns into one undoable edit. Recent
templates stay host-side: they are device-local raw backdrops only the host
can paint or validate.

**Parity mapping.**

| Old                                                                                                                  | New                                                                                                                                         |
| -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `TemplatePickerModal` (`src/view/template-picker.ts`)                                                                | `src/plugins/page-templates/template-picker.ts` in a wide plugin dialog; same classes and behaviour                                         |
| `PaperControls`, `TemplateGrid`, `MyTemplatesSection`                                                                | Unchanged in Core, lent through `templates.paperControls` / `templates.browser`                                                             |
| `renderColorMixer` in the picker                                                                                     | `HostMount.colorMixer(el, initial, use)`                                                                                                    |
| `pickers.templates` (`choices`, `add`, `more`)                                                                       | `templates.recent` (`choices`, `add`); "More…" opens the plugin picker after `templates.start`                                              |
| `pickers.changeTemplate`, `InkView` `openTemplatePicker`                                                             | Plugin picker in `{mode: "change"}`; `templates.start` / `apply` (`InkView.applyPluginTemplate`)                                            |
| `pickers.cover`                                                                                                      | `templates.cover` (same `CoverChoices`)                                                                                                     |
| Core commands `save-as-template`, `save-page-as-template`, `new-from-template`, `template-gallery`, `share-template` | `page-templates/save-notebook`, `/save-page`, `/new-notebook`, `/gallery`, `/share` with the same Obsidian ids (`RESERVED_COMMAND_ALIASES`) |
| Strip action `save-template` (`InkView.runStripAction`)                                                              | `page-templates/save-page-button` (`RESERVED_TOOLBAR_ALIASES["save-template"]`)                                                             |
| Dead `"change-template"` sidebar `PageAction` and `InkView` case                                                     | Removed; the plugin page action `page-templates/change-template` was already the only route                                                 |
| `.modal.finenotes-x-templates-modal`                                                                                 | `.modal.finenotes-x-plugin-dialog.is-wide`                                                                                                  |

Deliberate differences: the picker resolves its page by handle when Apply is
pressed instead of by the index captured on open (the modal blocks other
edits, so the page is the same). The palette shows the template commands only
while the plugin runs; with it disabled the commands, toolbar items and
sidebar actions disappear and pages keep their templates.

**Tests.** `tests/sdk/templates.test.ts` (new) ports the toolbar/sidebar test
from `tests/sdk/pickers.test.ts` (positions, recent add with position, add-before
invoker, add-last default, cover designs and colours, "Change cover", "page has
moved" refusal, unknown recent template, stale view) and covers the full picker
(controls, style rows, colour replacement, spacing, size change, built-in and
library apply, double tap, removed library file, Cancel), change mode from the
toolbar and the sidebar, the commands' Obsidian ids, the save-template toolbar
item, disable/enable closing the dialog and releasing the browser, provider
validation (paper, colour, style, size, target, forged library papers, frozen
copies, guarded callbacks, Unsupported/Stale) and the preference reservations.
`tests/ui/template-widgets.test.ts` covers the browser adapter;
`tests/ui/plugin-dialog.test.ts` the colour mixer mount and the wide dialog;
`tests/sdk/commands-and-ui.test.ts` the dialog width check;
`tests/view/plugin-pickers.test.ts` keeps the recents/undo and cover undo tests
against `InkView.pluginRecentTemplates`.

**Remaining Core dependencies (host-controlled backends).**

- Previews and widgets (`view/template-picker.ts`, `ui/template-widgets.ts`):
  the paper painter and PDF thumbnails are renderer internals, and New
  notebook uses the same widgets.
- My templates (`view/paper-library-host.ts` `VaultPaperLibrary`,
  `view/paper-generator.ts`), gallery fetch/install and share
  (`main.ts` `openTemplateGallery`, `openShareTemplate`, `view/template-ui.ts`),
  `.finetemplate` packages (`import/template-package.ts`): vault and network
  access stay out of plugins.
- Page edits, recents and undo (`InkView` `addTemplatePage`, `applyPaper`,
  `SetPageTemplate`, `rememberTemplate`), cover editing (`view/cover-picker.ts`,
  shared with New notebook), `model/templates.ts` (document/renderer
  infrastructure used by about a dozen Core files).
- Settings storage and the settings tab rows.

**Rollback.** No stored data changed: settings keys and shapes, the recents
key, command ids, toolbar legacy ids and the notebook format are identical, so
reverting this group's change restores the Core picker without migration.

M5 Group 2 evidence: `npm test` 350 files passed, 1 skipped; 5,908 tests
passed, 9 skipped. Typecheck, lint, lint:review, format:check and
`git diff --check` passed. No production build, deploy or device journey was
run for this group; the picker on iPad (wide dialog, colour mixer drag) still
needs a manual check.

### M5 Group 3 — Calculator and Mathematical Symbols

The calculator and the maths symbols are now two built-in plugins, so each can
be turned off on its own (a symbol table without a calculator, or the
reverse). They share no code; one combined plugin would have tied the toolbar
symbol grid to a 1,400-line calculator for no benefit.

- `src/plugins/calculator/` (id `calculator`, capabilities `ui`,
  `calculator`, `preferences`): the calculator window (`calculator-window.ts`,
  the former `src/view/calculator-popover.ts`, moved and adapted), and its
  algebra working (`algebra/`, moved from `src/model/algebra/`, used by nothing
  else).
- `src/plugins/math-symbols/` (id `math-symbols`, capabilities `ui`,
  `pickers`): the toolbar symbol grid and the pop-out symbol table window
  (`symbol-table.ts`, the former `symbol-grid` control of
  `src/ui/plugin-picker-controls.ts`, and `index.ts`, the former
  `src/view/math-symbol-popover.ts`).

**Inventory.**

- Calculator window (toolbar legacy id `calculator`, hidden in practice):
  keypad and hardware keys (digits, operators, Enter, Backspace, Escape,
  arrows, typed functions), tabs Basic / Trig / Calculus / Bases / Memory,
  DEG/RAD, fractions, number bases, Ans and memory (session only), the math
  display with caret, per-notebook history (newest first, reuse, clear), the
  algebra working (solve, derive, integrate, convert) with "Insert steps",
  "Insert" (sum and answer) and "Insert answer" as handwriting-style ink at
  `calculatorInkHeight` (or a text box when it cannot be ink), the graph pane (lines typed on the keys, add/edit/remove, angle,
  Insert graph, pop out to the graph window), one window place for every
  notebook, minimise to a pill, drag and resize. Settings `calculator` (prefs,
  history, graph window places, calculator window place) and
  `calculatorInkHeight`, edited on the unchanged settings tab page; a renamed
  or moved notebook keeps its history.
- Edit graph (a graph on the page) and a line of the graph window open the
  calculator on that graph or line; "Update graph" changes the page's graph
  as one undo step.
- Math symbols (toolbar legacy id `math-symbols`, hidden in practice): grouped
  symbol grid; tap or keyboard to place in the middle of the view, drag to
  place at a point (ghost under the pen, cancel off the page); "Teach
  FineNotes my symbols" practice sheet; "Pop out symbol table" into a floating window
  (toolbar button shown active while open; place kept for the session).

**Public API added.**

- `ui.floatingWindow(view, options, render(mount)): FloatingWindowHandle` —
  a host-drawn draggable, resizable, minimisable window over the notebook
  view (`src/view/floating-window.ts`, also used by Core's graph window) with
  a `FloatingWindowMount` (`HostMount` plus `isMinimised()`,
  `contains(target)`). Options: `className` (`finenotes-x-…`), `title`,
  `label`, `closeLabel?`, `minimise?`, `min?`, `firstPlace?(bounds)`,
  `place()`, `savePlace(place)`, `toolbarItem?` (own item, shown active),
  `closed?()`. The handle has `isOpen`, `raise()` and `dispose()`.
- The `calculator` capability (`src/sdk/calculator.ts`, reserved for the
  calculator plugin's graph editor): `notebook(view)`,
  `onSettingsChanged(view, listener)`, `insertScreen(view, expression,
answer, base)`, `insertText(view, text)`, `drawMath(element, text,
options?)`, `graph(view): CalculatorGraph` and `graphEditor({editLine,
editGraph})`. `CalculatorGraph` has `kind`, `angle`, `lines()`,
  `addLine(text)`, `setLine(id, text)`, `removeLine(id)`, `panel(element,
{angle, editLine, changed})`, `commit(angle)` and `popOut()`.
- Preference `calculator` (`CalculatorPreference`, read/write, calculator
  plugin only), decoded through `parseCalculatorData`.
- Pure calculator engine: `src/sdk/calculator-engine/`, shared with the host's
  ink math, graphs and settings and exported through the SDK.
- Removed: `PickerService.openSymbolWindow` and the `symbol-grid` control
  kind. `pickers.symbols`, `placeSymbol` and `practiceSymbols` remain (the
  math-symbols plugin uses them).

**Design.** The plugins own their windows' layout, state and keys. The host
keeps only what needs the page or the vault: putting a calculation on the
page with undo (`InkView.insertCalculatorScreen` / `insertCalculation`), the
graphs (the notebook graph is shared with the graph window and graph elements
are document content, M7), the math layout shared with the graph window
(`src/view/math-box.ts`, split out of the old popover), and symbol placement
and the practice sheet. The host draws the graph pane into a plugin element
(`src/view/plugin-calculator.ts`, adapting `src/view/calculator-graph.ts`), as
the template browser does. Edit graph and the graph window's lines reach the
plugin through `calculator.graphEditor`; with the plugin off they show a notice
instead of opening a Core calculator.

**Parity mapping.**

| Old                                                                      | New                                                                                       |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `CalculatorPopover` (`src/view/calculator-popover.ts`)                   | `CalculatorWindow` (`src/plugins/calculator/calculator-window.ts`) in `ui.floatingWindow` |
| `src/model/algebra/*`                                                    | `src/plugins/calculator/algebra/*` (unchanged)                                            |
| Math layout in the popover (`drawMath`, `renderBox`)                     | `src/view/math-box.ts`, lent as `calculator.drawMath`                                     |
| Core toolbar button `calculator`, `InkView.toggleCalculator`             | Plugin toolbar item `calculator/button` (`RESERVED_TOOLBAR_ALIASES.calculator`)           |
| `InkView.calculatorHost` (insert, graph, settings)                       | `calculator` capability (`src/plugin-host/calculator.ts`, `main.ts` ports)                |
| `saveCalculator` from the popover                                        | `preferences.set("calculator", …)`                                                        |
| Edit graph / graph window line → `CalculatorPopover`                     | `calculator.graphEditor` → plugin window (`InkView.editGraph`, `calculatorOnLine`)        |
| `MathSymbolPopover` (`src/view/math-symbol-popover.ts`)                  | `src/plugins/math-symbols/index.ts` in `ui.floatingWindow`                                |
| `symbol-grid` control (`src/ui/plugin-picker-controls.ts`)               | `renderSymbolTable` (`src/plugins/math-symbols/symbol-table.ts`) in a `mount` control     |
| `insertion/math-symbols` toolbar item, `pickers.openSymbolWindow`        | `math-symbols/button` (`RESERVED_TOOLBAR_ALIASES["math-symbols"]`), plugin window         |
| `InkView.togglePluginSymbolWindow`, `Toolbar.setCalculatorActive` (dead) | Removed                                                                                   |

Deliberate differences: the pop-out symbol table now uses the grid code of the
toolbar menu, so it gains its primary-button check, keyboard placement and
lost-pointer-capture cancel, and a drag in progress is cancelled when the
window closes. Edit graph and graph-window lines show a notice while the
calculator plugin is off. "Update graph" closes the calculator after the
graph changed; the graph pop-out button shows only for the notebook graph.
The math-symbols toolbar contribution id is now `math-symbols/button`
(the legacy id `math-symbols` is unchanged, so saved layouts keep it).

**Tests.** `tests/sdk/calculator-plugin.test.ts` (new): toolbar ownership,
open/close toggle, place and history in the `calculator` setting, settings
refresh, Escape, Edit graph and graph-line editing one window at a time,
disable/enable (window closed, document listeners and the settings watch
dropped, graph editor withdrawn), preference reservation, capability
validation (text sizes, bases, math options, graph lines, angles, a second
graph editor, page graphs that cannot pop out) and the host graph backend.
`tests/sdk/math-symbols.test.ts` (new): toolbar ownership and alias, the
ported symbol tap/drag/keyboard/cancel/ghost test, the pop-out window (options,
place, toggle), disable/enable closing the window and its drag ghost, and
`ui.floatingWindow` validation, place copying, cleanups and Unsupported.
`tests/sdk/calculator/algebra/*` are the moved algebra tests;
`tests/sdk/pickers.test.ts`, `tests/ui/plugin-picker-controls.test.ts`,
`tests/view/pdf-toolbar.test.ts`, `tests/sdk/reference-services.test.ts` and
`tests/sdk/import-boundary.test.ts` follow the moves.

**Remaining Core dependencies (host-controlled backends).**

- Ink and text insertion with undo (`InkView.insertCalculatorScreen`,
  `insertCalculation`, `ink/calculator-ink.ts`): page edits stay in the host.
- Graphs (`view/calculator-graph.ts`, `view/graph-window.ts`,
  `model/graph*.ts`, `canvas/graph-*`): graph elements are document content
  and graph element editing is M7 scope.
- Math layout (`view/math-box.ts`, `model/calc-display.ts`): shared with the
  graph window.
- Symbol list, placement and practice sheet (`model/math-symbols.ts`,
  `InkView.insertMathSymbol`, `createPracticeFile`): shared with recognition
  practice, and placement writes ink.
- Floating window frame (`view/floating-window.ts`, adapted by
  `ui/plugin-floating-window.ts`): also Core's graph window.
- Settings storage and the settings tab calculator page; history rename when
  a notebook moves (`main.ts` `calculatorFileMoved`).

**Rollback.** No stored data changed: the `calculator` and
`calculatorInkHeight` settings, toolbar legacy ids and the notebook format are
identical, so reverting this group's change restores the Core calculator and
symbol window without migration.

M5 Group 3 evidence: `npm test` 352 files passed, 1 skipped; 5,930 tests
passed, 9 skipped. Typecheck, lint, lint:review, format:check and
`git diff --check` passed. The production build deployed to the dedicated
`Development` test vault. Obsidian CLI verification after plugin reload found
all four migrated toolbar contributions. In the desktop UI, the calculator
evaluated `1+2` to `3`, saved and displayed its per-notebook history, and
opened its graph pane; the symbol menu and pop-out showed all 31 symbols and
closed cleanly; the sticker menu and wide template picker opened. No notebook
content was edited during this check. The calculator and symbol windows on
iPad (keyboard, drag, resize, symbol drag onto the page) still need a manual
check.

### M6 — Page decorations and document storage

The SDK decoration service now declares screen, thumbnail, export and print
targets plus paper-furniture and above-content placement. The host composes
them in viewport canvases, page thumbnails and image previews, the streaming
JPEG PDF writer, and transparent layers above PDF source vectors. Export lists
are captured before output starts; a failing opted-in decoration aborts export.
Watermark retains its page range, location, rotation, size, colour and opacity.
Screen and thumbnails show it when enabled; PDF/image export requires its
explicit opt-in. Print is a target contract; there is no separate native print
route in this release.

The `documentStorage` SDK service keeps per-notebook overrides in a visible
`<note basename>.fnplugins.json` companion. Opening a note does not create one.
Writes compare the companion revision, preserve other plugin records, reject
corruption and stale edits, and keep persistent companion-only undo/redo
history. The host moves companions on notebook rename or move and provides a
tested copy operation for whole-notebook copy callers. FineNotes has no
whole-notebook copy command; an external Obsidian duplicate does not identify
its source, so that action cannot automatically pair a companion. Existing
`.ink.md` and frontmatter-marked ink notes use the same companion convention.
No ink codec or notebook format changed.

Watermark offers notebook overrides through the host store and keeps its
existing global settings command. The bundled `page-furniture` plugin owns the
header and page-number controls in Notebook settings through the public SDK.
The host still applies `SetFurniture`, renders the saved content and shows its
original controls if the plugin is disabled.

Automated evidence: the full suite, typecheck, lint, lint:review,
format:check, `git diff --check`, the six-suite notebook compatibility set,
and an isolated production build to the `Development` vault pass. In the
desktop Development vault, the Watermark canvas contained 6,439 marked pixels
above content while export opt-in was off; the two UI-exported ordinary-page
PDFs differed only in the watermark region when opt-in changed. The
notebook-specific settings dialog created and later cleared an override in
the companion without changing the test notebook's checksum during this
verification. Reload after the asynchronous view-read race fix leaves both
Watermark and furniture active. Vector-backed PDF layering is covered by
contract tests; that vault has no PDF-backed notebook for a live check.
Physical iPad/mobile rendering, gestures and an independent native print flow
remain unverified.

### M7 — Document, event and editing API foundation

The public `document` service now provides version-1 detached snapshots of an
open document's page metadata, page inspection by generation-bound handle,
and a per-view ink revision. Page inspection supplies geometry, cover state,
element counts, sections and detached text-box summaries; raw strokes and
mutable element arrays stay in Core. The host validates a declarative batch against
that revision before applying it as one undo step. Supported intents are
bookmark, page title, page tab, inherited page insertion and plain text-box
insertion. Inserted text targets the exact page object even when stored page
IDs repeat; Core assigns fresh text IDs. The host retains serialization,
protection checks, page geometry validation, save scheduling and history.
Companion settings remain on their separate M6 history and cannot be mixed in
an ink batch.

The same service offers notebook undo/redo and scoped subscriptions. Events
carry a version, revision and typed cause (`edit`, `undo`, `redo`, `reload`);
page add/remove/move, active-page and selection changes are separate typed
notifications. Subscriptions are disposed on document replacement, view close
or plugin stop. The host copies event payloads per listener and batches a
commit's events before dispatch so a listener's nested edit cannot reorder
the original page lifecycle notifications. A page with a duplicated stored ID
has no unambiguous selection page handle; its selection event reports `null`
instead of attributing it to the wrong page.

The M7 batch uses the existing `document` capability rather than adding a
second reader/editor service beside the already shipped page operations.
Version-1 DTOs make the new contract explicit while the overall SDK remains
the draft `0.1.0`. The new atomic command restores completed steps if a
prepared edit fails. `History` leaves a failed undo/redo step on its original
stack. The supported intents have host-side validation before mutation;
arbitrary plugin commands, raw document arrays and notebook JSON writes are
not exposed.

This is the **API foundation**, not completion of the M7 feature-group row.
The existing SDK-backed page navigation, contents, bookmark and page-action
controls remain. Page transfer, image/scan editing, comments/tasks/links and
text/table/graph editor migration still require their own parity batches and
source-file integrity checks. M8's roadmap prerequisite remains open until
those M7 groups pass. No critical drawing engine was migrated.

Verification: `npm test` passed 354 files (1 skipped), 5,954 tests (9 skipped).
Typecheck, lint, lint:review, format:check and `git diff --check` passed.
The six-suite notebook compatibility set passed 153 tests. The isolated
production build deployed only to the `Development` test vault. After plugin
reload, its desktop Obsidian UI had the test notebook open with a version-1
two-page snapshot and page inspection reporting 1024 × 1448 geometry and one
text box on its first page; the toolbar was present and all bundled plugins
remained active. The test notebook checksum was unchanged. The new
edit API has contract and Core adapter tests but no production UI control yet,
so the live check exercised notebook loading and existing controls rather
than a live SDK batch edit. Physical mobile and stylus behavior remain open.

Migrate one coherent feature group at a time, prove feature parity, then remove
the obsolete implementation. Do not run old/new edit handlers together.
Internal APIs, settings and toolbar layouts may change; preserving them is not
a reason to retain technical debt. Existing user-facing features must remain.
Notebook content and codecs must remain readable and editable without silently
rewriting or migrating real files. Disabling a plugin retains document data and
host rendering; no drawing when no drawing tool remains.

## Milestones

Each row is independently reviewable. An implementation milestone may consist
of several focused PRs, but the acceptance boundary is not "files got smaller".

| Milestone / prerequisites                                     | Scope and affected components                                                                                                                                                                               | Acceptance                                                                                                                                                                      | Rollback                                                                                                                                                     |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| M0 architecture / none                                        | Publish these seven documents after approval; verify converter/input/UI gaps; reconcile historical-vs-current storage description without changing schema                                                   | Inventory coverage and unverified ledger explicit; owner approves draft contracts and defaults                                                                                  | Keep documents draft/session-only; no runtime rollback                                                                                                       |
| M1 characterization / M0                                      | Existing model goldens/wire/history, surface/controller/strip/ruler tests; add only missing failure/cleanup/fast-path characterization; record same-device performance                                      | No tests weakened; command/layout/input baseline captured; actual Obsidian/mobile journeys recorded or gate remains blocked                                                     | Test-only revert for own added characterization; do not remove existing tests                                                                                |
| M2 lifecycle kernel / M1                                      | Small `src/sdk/` public types, registry, scope/generation tracking, explicit bundled manifest list; no feature migration                                                                                    | Staged activation atomic; failure/disable/reload/duplicate/dependency/permission tests; scopes return to baseline; unchanged app behavior                                       | Turn off unused registry integration; retain existing app wiring; no data migration                                                                          |
| M3 shared UI adapter and low-risk help / M2                   | Host strip/dialog/command adapters; migrate shortcuts/help/changelog controls through SDK                                                                                                                   | Same labels, stable command aliases, focus/touch behavior, Back navigation; built-ins use public registration                                                                   | Group flag back to old actions; dispose SDK registrations first; settings remain unchanged                                                                   |
| M4 reference contract validation / M3                         | Isolated runnable pen host recipe adapter, ruler accessory and watermark page decoration; no replacement of default built-ins                                                                               | Examples use SDK only; missing gesture/DTO rules recorded for later milestones; error/resource tests pass; SDK remains draft                                                    | Disable reference plugins; remove registrations/layers; core adapters keep old behavior; keep stored settings                                                |
| M4.5 toolbar expansion / M4                                   | Replace Intelligent Strip presentation with shared, item-connected expansion; plugin-owned submenu definitions; preserve every existing strip consumer using compatibility adapters where necessary         | Standalone/grouped layout, overflow, nested navigation, keyboard/focus, touch/stylus and cleanup parity; legacy presentation removed only after equivalent behavior is verified | Restore legacy presentation and adapters; retain toolbar layout and plugin settings                                                                          |
| M5 low-risk bundled feature workflows / M4.5                  | One batch each: palette/sticker picker; template catalogue/library UI; calculator/symbol UI. Existing asset/content backends remain host-controlled                                                         | No source-private access in migrated plugins; aliases/settings preserved; enable/disable independent; specialized host mounts match UX                                          | Per-group legacy flag; old backend remains during parity window; no destructive data cleanup                                                                 |
| M6 target-aware composition and storage / M4.5                | Finish page decoration compositor across renderer/thumbnails/JPEG stream/vector PDF; global plugin storage and companion file with CAS/move/copy/history; migrate furniture UI after parity                 | Watermark independent-extension criterion passes; screen-only defaults; opt-in export exact; companion corrupt/conflict/rename/copy tests; no ink format change                 | Disable new decorations/overrides; leave companion data intact and readable; old furniture rendering retained until verified; older builds ignore companions |
| M7 read-only/page/content actions / M5,M6                     | One group per batch: page navigation/contents/bookmarks; page actions/transfer; images/scan; comments/tasks/links; text/table/graph editing. Expand typed intents and session operations only as needed     | Every feature from inventory covered; exact inverses and source-file integrity; locks enforced even when editor off; stale results refuse; transfer rollback tests              | Group flag restores old action/editor, not stored data; host codecs always retained; recover staged writes before retry                                      |
| M8 providers and semantic workflows / M7                      | One group each: search + typed recognition service; local HWR/training/word check; cloud AI/Ask/image; audio/replay/speech; import formats; export workflow. Keep bounded jobs/assets/consent/core composer | Existing parser fidelity/warnings, transcripts, keys, audio timing/capture and export semantics unchanged; public provider contracts tested; no direct secrets/vault access     | Disable provider group and route legacy pipeline; flush host critical audio/save jobs; preserve models/chats/attachments/settings                            |
| M9 critical drawing/editor migration / M4,M7,M8               | One group each: pen/highlighter recipes; shapes/gesture policies; ruler instruments; eraser; lasso/selection/ruled/protection editing. Host retains normalization/render/transactions                       | Same calibrated streams, pose/timing/ink bytes and undo; no full-document relayout on stroke; hardware/performance gates pass; no plugin-specific core branches                 | Restore group handler at gesture boundary; never duplicate input; discard only uncommitted new drafts; committed edits retain host inverses                  |
| M10 SDK freeze and legacy deletion / all migrated group gates | Independent package/declarations/test rig/docs; import-boundary enforcement; remove proven redundant implementation per group                                                                               | Built-ins/reference plugins import public SDK + documented pure libraries only; full CI and regression journeys; no renderer/codecs removed because editor disabled             | Prior release/group implementation remains until parity accepted; do not delete old adapters before reversible release checkpoint                            |
| M11 companion ecosystem / stable SDK, separate approval       | Developer template/package; optional public Obsidian companion bridge/discovery; policy recheck                                                                                                             | Load-order/host-presence/unload/version/mobile tests; user installation, no host executable installer                                                                           | Remove bridge registrations; standalone plugin disabled through Obsidian; persisted values retained                                                          |

M4 deliberately prototypes adapters before replacing any drawing feature.
M3/M5 prioritize low-risk UI; M9 migrates the critical drawing implementation
only after core/session/provider contracts are proven. M6 is a universal
decoration/storage capability, not special-case watermark code.

Do not silently rewrite notebook files or drop existing content decoders.
Settings and internal layouts may be changed deliberately; document such
breaking changes. Preserve command aliases where needed for feature parity.

## Feature-group acceptance template

For every group, require:

1. Inventory every capability and UI control, settings, presets, shortcuts,
   mouse/touch/stylus/keyboard interactions, persistence and document
   dependencies; list deliberate core/library residuals.
2. Public API used by migrated feature; no new private `InkView`/Toolbar/
   Renderer/App access hidden inside plugin. Extend the SDK with reusable,
   justified capabilities rather than dropping existing functionality.
3. Old/new snapshots agree for unchanged documents, effective settings,
   selected tool, UI placement, input sequence and resource counts.
4. Explicit feature-parity acceptance tests cover that group's controls,
   interactions, edge behavior and failures, comparing old and new behavior.
5. Disabling/reloading its plugin leaves committed content, undo/redo and
   shared host services working.
6. Exact commands/results and tested devices recorded. Failed/unrun gate is
   not marked complete.
7. Rollback restores old workflow using additive stored data; obsolete code
   removed only in a separately reviewable follow-up after parity.

Reference plugins are proofs of concept, not feature-complete replacements.
Every migrated built-in feature must retain all existing functionality; do not
simplify or redesign a feature to fit the current SDK. A failed or untested
parity gate blocks removal of its original implementation.

## Automated gates

### Public contract tests

New future `tests/sdk/` tests use public imports only:

- duplicate IDs, aliases, compatibility/dependency cycles and denied operations;
- staged registration and scope ownership, early unregister and reverse cleanup;
- event payload shape/order/affected pages and independent failing listeners;
- immutable snapshots, invalid data, stale view/document/page handles;
- typed edit batch prevalidation and injected mid-apply rollback;
- undo/redo after plugin unload, exact key absence/order and fresh IDs;
- global/CAS companion storage, unknown record retention, corrupt data, reload,
  rename/move/copy/delete and sync conflicts;
- targets/ordering/clipping/zoom/DPR; no stale cached decoration after disable;
- source-only SDK import boundary for built-ins and independent examples.

Contract tests must assert behavior, not just interface constants or registry
counts. Add new pure SDK modules to existing coverage includes; do not lower
thresholds. Current thresholds include global 80% lines/functions/statements,
70% branches and stricter per-module thresholds in `vitest.config.mts`.

### Integration and regression

Keep existing model byte goldens, renderer draw-log golden, real Pencil/ink
fixtures, pointer ordered logs and current UI tests. New integration tests
exercise actual registry-to-host adapters, not only private prototype methods.
Use injected failure at activation, controls, workers, file writes, async
results, decoration builds and disposal.

Run the smallest relevant selectors first, then required CI for code batches:

```sh
npm run lint
npm run lint:review
npm run typecheck
npm test
npm run format:check
npm run build
```

Production build **may deploy automatically** via configuration. During
implementation use the documented deploy-target mechanism with an explicitly
approved disposable target or disabled copy, never an uninspected real vault.
Do not casually run it as a planning check. SDK declarations and reference
examples must compile at their implementation gate.

### Performance and mobile

Record baseline and migrated builds on the same device/workload, using existing
`bench:scale` plus device input/frame diagnostics. Headless laptop benchmarks
do not certify iPad performance.

Candidate measurable gates to confirm against M1 noise:

- Preserve 6 ms moving-frame rasterization and 5 ms prefetch budgets
  (`ink-surface.ts:439,443`), tile size and existing cache limits.
- No additional full-document copy/index rebuild per pen move/commit; no
  Promise/event-bus hop on the wet-ink sample path.
- Compare p50/p95 input-to-wet-paint, missed frames, save latency and peak memory
  against baseline. Require measured parity; decide numeric tolerances during
  M1 characterization from same-device noise and owner-reviewed evidence.
  No percentage or absolute latency target is assumed in this pass.
- Stream 50/200-page typical notebooks, dense/zoomed/PDF-backed workloads and
  multi-view enable/disable cycles; distinguish JPEG streaming from PDF-vector
  composer memory behavior.
- Coalesced fallback, zero-pressure, tilt/twist/pose, stationary hold, missing
  lift, cancel-as-hold, barrel/Alt/Space and multi-finger undo/redo match logs.
- Physical iPad/Pencil and Android stylus journeys, desktop mouse/trackpad/
  keyboard, phone layout, theme contrast and accessibility/touch targets.
  Untested device gate remains open; never inferred from source.

## Current verification and open constraints

Implementation progress: M1 baseline in `BASELINE.md`; M2 lifecycle kernel
and M3 command/UI services landed with contract tests in `tests/sdk/`. M3
migrated only the changelog command (same Obsidian id and name, same dialog
title). Keyboard shortcuts and welcome stay in core for now: they read core
settings and the active tool state that the SDK does not expose yet.
M4 added `storage`, `tools`, `overlays` and `decorations` with three
runnable reference plugins (Pen, Ruler accessory, Watermark), off unless
"Reference plugins (developer preview)" is switched on; no production tool
was replaced, and `data.json` keeps its keys while the preview is off.
Touch/stylus routing of presses claimed by an overlay, and stylus pressure
through the reference pen, still need manual device testing.

Architecture pass baseline: ten targeted suites/333 tests passed;
`npm run typecheck` passed. No full CI, build/deployment, coverage,
benchmark/hardware journey or executable prototype is claimed.

Remaining design validation: view-scoped transform gesture events; public
specialized mount visuals; complete typed element/intent/provider DTOs;
companion cross-device sync coordination and source-aware external file copies;
actual native print route (none verified); safe partial-command rollback.
Each is assigned to a milestone rather than hidden behind an oversized
"plugin framework" implementation.

### M7 resumed batch — multi-page actions

Resumed from `6d0dfbb` and the existing uncommitted page-selection work.
`page-order`, `page-bookmarks` and `page-structure` now own the selection-bar
move/start/end, duplicate, bookmark and confirmed deletion actions. Sidebar
and overview drag use `ui.pageMove`; `document.editPages` resolves page handles,
checks the expected revision, protection and structural constraints, and applies
one existing undoable command. Selection order, fresh duplicate IDs, bookmark
key absence on undo and the last-page guard are preserved. Export stays in Core
(M8); transfer uses the previous batch's picker and rollback backend.

`ui.confirm` is owned by the invoking plugin's document lifetime. Closing that
lifetime closes the confirmation; a queued yes from a replaced document is
refused. Disabled plugins withdraw their selection actions and drag handler;
history and saved pages remain in Core. No notebook encoding or attachment
format changes. Regression coverage includes drag routing/revocation, pending
delete cancellation, replaced-document confirmation, exact command inverses,
read-only/conflict/all-page refusals and the existing transfer rollback tests.

Batch verification: `npm test` passed 355 files (1 skipped), 5,962 tests
(9 skipped). Typecheck, lint, lint:review, format:check and `git diff --check`
passed. The focused six-suite page/transfer/SDK run passed 56 tests.
Live UI and physical-device checks are not claimed for this batch.

### M7 resumed batch — image actions and scanner ownership

The `images` plugin now defines the selected-image menu through `ui.editingActions`.
Crop, clipboard, duplication, layer order, lock, flip, in-front, four opacity
choices and deletion retain the original labels, placement, state and host
commands. Menu operations are bound to the original selection, view generation
and document revision. Retained actions stop working after plugin disable or a
stale target; the original host menu remains the fallback while the plugin is
off. The host still owns the calibrated crop/transform gestures, clipboard,
image assets, locks, undo and rendering. Repeated opacity and layer adjustments
refresh their revision after each edit.

The plugin owns the existing `scan-document` command and a view-scoped scanner
through `content.openScanner`. The existing scanner widget, photo detection,
filters, file writes and undoable insertion remain host-controlled. Scans and
image sources capture the original notebook and page and refuse stale plugin,
view or revision results; saved attachments are retained after a late refusal.
The menu opens the scanner in the invoking view. Existing attachment bytes and
notebook formats are unchanged.

Automated evidence: `npm test` passed 357 files (1 skipped), 5,969 tests
(9 skipped); typecheck, lint, lint:review, format:check and `git diff --check`
passed. Eight focused suites passed 144 tests, including old/new menu parity,
repeated edits, scanner lifecycle, source bytes and exact scan undo/redo.
No live scan, camera, touch or physical-device verification was performed;
the broader M7 feature-group and device gates remain open.

### M7 resumed batch — annotation actions

The `annotations` plugin supplies the existing selection actions for comments,
handwritten tasks and links, the press-menu comment action, and comment-marker
activation. The unchanged host dialogs, recognition, task/link indexing and
undoable commands remain the backends. Dialogs opened through plugin actions
belong to the document lifetime: closing or replacing the view, or stopping the
plugin, closes them and refuses later results. Asynchronous task and link input
also refuses a changed revision. Legacy actions remain available if the plugin
is off, including read-only protections for removing tasks and links.

Comment edits now resolve the actual page object when duplicate stored page
IDs exist. A pending comment dialog refuses changes after its document or
revision changes, and protected notebooks cannot be changed. Existing comment
serialization and legacy ID-based command callers are preserved.

Automated evidence: `npm test` passed 358 files (1 skipped), 5,973 tests
(9 skipped). Eight focused suites passed 164 tests, including menu parity,
lock enforcement, stale results, lifetime cleanup, page identity and exact
comment/task undo. Typecheck, lint, lint:review, format:check and
`git diff --check` passed. Live touch, handwriting and device checks were not
performed; the broader M7 and device acceptance gates remain open.

### M7 resumed batch — text, table and graph editing

The table-editing and graph-editing plugins supply the existing table bar and
graph Explore/Edit controls through `ui.editingActions`. The host retains cell
input/focus and geometry, graph rendering/exploration, commands and history.
Switching the table contribution updates its controls without replacing the
focused input; when disabled, the original host controls return. Edits check
protection even if it changes while a text box, cell or resize gesture is open.
A graph edit rejects a changed document or stopped plugin, and its command now
resolves the actual page when stored IDs repeat.

`document.inspectPage` exposes generation-bound text-box handles and
`document.commit` accepts a validated `set-text` intent. Replacement refuses
stale handles, duplicate targets, protected notebooks and an active typing
session; it targets exact page/box objects and restores the prior text on undo.
Ordinary text typing now records one notebook history step for the typing
session, keeping the focused input in sync on undo/redo. The text formatting
plugin and host text rendering remain unchanged.

Automated evidence: `npm test` passed 359 files (1 skipped), 5,981 tests
(9 skipped); typecheck, lint, lint:review, format:check and `git diff --check`
passed. The six-suite notebook compatibility set passed 84 tests. An isolated
production build in a task-owned temporary directory passed without a deploy.
Desktop, camera and physical-device editing journeys remain to be verified;
the M7 feature-group and device gates are not yet marked complete.

### M7 resumed batch — page-action rollback

Disabling the page-order, page-bookmarks, page-structure or page-transfer
plugin now restores the corresponding host selection and drag workflows.
Only one handler runs per action. The fallback uses the existing undoable page
commands and refuses a deletion if the document revision, view or protection
changed while its confirmation was open.

Automated evidence: `npm test` passed 359 files (1 skipped), 5,982 tests
(9 skipped). Typecheck, lint, lint:review, format:check, `git diff --check`,
the 84-test notebook compatibility set and an isolated production build
passed. The five focused page/transfer suites passed 71 tests.

### M7 desktop regression — text history buttons

Desktop testing in a separate Development-vault notebook found that text undo
restored the text but left Redo disabled while the input retained focus. The
history controls now refresh after the typing-session baseline is updated.
The focused regression covers both undo and redo button states. `npm test`
passed 359 files (1 skipped), 5,982 tests (9 skipped); static checks, the
84-test notebook compatibility set and an isolated production build passed.
The corrected build passed the desktop redo recheck.

### M7 desktop verification and remaining gates

The corrected production build was tested only in the dedicated Development
vault, using separate notebook copies. Desktop checks covered page duplicate,
bookmark and delete with undo; cross-notebook move and undo; text undo and
redo; table creation, cell editing and row insertion; image insertion and
opacity; comments, tasks and links; graph creation and editing; and the scan
preview, including loading an existing image, rotation and greyscale. The
original notebook and the main verification copy have identical file hashes
after undo. The transfer destination was re-encoded, but its decompressed
notebook JSON and surrounding Markdown match the original.

The final full suite passed 359 files (1 skipped) and 5,982 tests (9 skipped).
Typecheck, lint, lint:review, format:check and `git diff --check` passed. The
six-suite notebook compatibility set passed 84 tests. The isolated production
build passed without deploying to the primary vault. Coverage passed its
thresholds: 94.07% statements, 88.12% branches, 94.54% functions and 95.72%
lines.

At this desktop batch, comprehensive feature parity and the physical-device
gates remained open. The finalization audit below records the later software
parity result. Core still owns the existing input, rendering, scanner
processing, file operations, protection and history backends; legacy action
fallbacks remain for rollback.

The Development vault retains the `UI Test/M7 verification 2026-11-26` and
`UI Test/M7 transfer destination 2026-11-26` notebook copies. Task-owned
temporary build directories were retained: `/private/tmp/finenotes-m7-build.dEY9oVW1`,
`/private/tmp/finenotes-m7-final.5LcroRSt`,
`/private/tmp/finenotes-m7-verified.Kto002Ie`,
`/private/tmp/finenotes-m7-ui.g7NkLhlg` and
`/private/tmp/finenotes-m7-desktop.YgDfVgoZ`.

### M7 finalization — software parity and desktop acceptance

The final source audit compared each migrated group with its host action and
the feature inventory. The SDK owns action definitions and lifecycle; Core
continues to provide the shared editor, rendering, scanner, file and history
services. No notebook codec or stored schema changed.

| Feature group                                  | Parity and regression evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Page navigation, contents, bookmarks and links | Bundled `page-contents`, `page-bookmarks`, `page-tabs` and `page-links` registrations preserve the host page controls. `tests/sdk/document-m7.test.ts`, `tests/sdk/page-selection.test.ts` and the prior desktop page/bookmark check cover snapshots, page identity, stale handles and undo.                                                                                                                                                                                                                                                                                                            |
| Page actions and transfer                      | `page-order`, `page-structure` and `page-transfer` route selection, drag, deletion and cross-notebook transfer through SDK operations. `tests/sdk/page-selection.test.ts` and `tests/view/ink-view-transfer.test.ts` cover confirmation cancellation, exact inverses, destination-first writes, rollback and source preservation. Desktop duplicate/undo and transfer were checked in the Development vault.                                                                                                                                                                                            |
| Images and scan                                | `images` supplies the original image menu and scanner command; `insertion` supplies image sources. `tests/view/plugin-image-actions.test.ts`, `tests/sdk/editing-actions.test.ts`, `tests/model/image-commands.test.ts` and `tests/model/scan-commands.test.ts` cover action metadata, repeated edits, stale results, scan bytes and exact undo/redo. The final regression uses repeated stored page and image IDs: image edits, crop, transform, cut, paste, duplicate and delete target the selected page by object identity. Desktop image insertion, repeated opacity changes and undo/redo passed. |
| Comments, tasks and links                      | `annotations` supplies selection, press and marker actions; host dialogs and indexing remain. `tests/view/plugin-annotations.test.ts` covers menu parity, protection, stale dialogs and exact comment/task inverses. The earlier desktop journey exercised all three.                                                                                                                                                                                                                                                                                                                                   |
| Text, tables and graphs                        | The text plugin supplies formatting, table and graph plugins supply editing controls, and `document.commit` supports revisioned text replacement. `tests/sdk/text.test.ts`, `tests/sdk/document-m7.test.ts`, `tests/view/plugin-text.test.ts` and model table/graph suites cover editing, focus, locks, undo and persistence. The earlier desktop journey exercised text undo/redo, table cells and graph editing.                                                                                                                                                                                      |

Host action fallbacks remain necessary when a bundled plugin is disabled or
stopped. The image, annotation, page and table/graph fallback paths run only
when the corresponding SDK contribution is absent; they do not run alongside
it. Core-owned input, rendering, scanner processing, file writes, protection,
history and codecs are reusable infrastructure. No fallback was removed solely
for architectural purity.

Final automated gates: `npm run lint`, `npm run lint:review`,
`npm run typecheck`, `npm run format:check`, `git diff --check` and
`npm test` passed (359 files passed, 1 skipped; 5,985 tests passed,
9 skipped). The six-suite notebook wire/render compatibility run passed
96 tests. Coverage passed its configured thresholds: 94.08% statements,
88.15% branches, 94.54% functions and 95.72% lines. The production build
deployed only to the canonical `Development` vault plugin directory.

In the Development vault, a disposable notebook showed the migrated page and
image controls. Page duplication and undo restored two pages. Vault image
insertion, two successive opacity changes, undo, redo and final undo worked.
The verification notebook and its source retained the same SHA-256 hash
(`2f0d9b4f31978bbe9b89fbc99fda7d955e6131ab2a1e1f531dd42dd388cd8c4d`)
after the UI journey. The transfer destination also retained its precheck
hash. Existing notebook content and the notebook format were preserved.

M7 software implementation is complete and ready as the M8 code prerequisite.
Manual device acceptance remains: iPad/Pencil and Android stylus input and
selection; touch focus and mobile keyboard/layout; camera capture and scan
gestures; and same-device input, frame, save and memory comparisons on dense
and PDF-backed notebooks. These checks require physical hardware and are not
inferred from desktop or headless tests. At that point M8 work had not begun.

### M8 preparation — parity inventory

M8 is authorized. The following requirements describe the existing workflows
to preserve before their respective migrations. All groups remain open.

- **Search and recognition:** Search typed text, notebook and sidecar
  transcripts and PDF text; preserve case/accent folding, query history,
  snippets, page navigation and ink/text highlights. Search remains available
  in protected notebooks. Preserve page hashes, stale-result checks, Tasks and
  link suggestions; disabling a reader must not delete transcripts. Recognition
  providers need typed, validated jobs and document-scoped cancellation.
- **Local handwriting:** Preserve Grape model selection and licensing,
  downloads, filtered ink, practice and training, corrections, spelling and
  learned data. Keep pen-busy scheduling, page hashes, stale-result refusal,
  worker cleanup and managed transcript persistence.
- **Cloud AI:** Preserve provider and endpoint configuration, OpenRouter,
  consent and secrets, handwriting requests, Ask conversations and
  attachments, tool permissions and confirmations, generated images, errors
  and document rebind guards. Plugins must not receive raw credentials or
  unrestricted vault access.
- **Audio and speech:** Preserve recording formats, microphone lifecycle,
  chunk flushing, clock and ink synchronization, recording browser, replay,
  seeking, local Whisper models, cloud transcription and transcript notes.
  Preserve cancellation, upload limits, window overlap and deduplication.
- **Import and export:** Preserve every existing format, sniff order, PDF page
  ranges and recovered annotations, fidelity warnings, staged writes and
  rollback. Export must preserve selected/current/all page ranges, cancellation,
  streaming raster and vector PDF paths, annotations, sharing and source files.

The current SDK provider interfaces in `PLUGIN_SDK_SPEC.md` are sketches, not
implemented contracts. M8 must add consumer-backed public contracts, validate
provider output, scope resources and cancel work on disable or document change.
Each batch requires regression and lifecycle tests and verified fallback before
removing its original orchestration. M9 is authorized; device acceptance gaps
do not block independent implementation, but must remain documented.

### M8 search — started, migration incomplete

Search index loading now refuses to open its modal if its originating file,
view, document generation or revision changes while loading. Retained query and
result callbacks also refuse a stale document or revision. The focused search
lifetime and notebook-search suites pass (23 tests), as do typecheck and lint
for the changed files. This is a lifecycle fix, not a completed SDK migration.

### M8.1 search — migrated

The bundled `search` plugin owns the `search-notebook` command, query history,
filtering requests and result selection. The toolbar routes to that command.
The typed public `search` service binds an index, query and navigation to the
originating view generation and revision. Core retains the search engine,
transcript index, Obsidian search modal, page navigation and ink/text highlight
rendering. The original command ID, dialog, search sources and read-only
behavior remain. Obsidian's own search result entry still uses the shared host
highlighting path.

The service rejects stale indexes and results; it checks again while the host
is reading handwriting or transcripts. Dialog resources close when their view
or document changes or the plugin stops. `tests/sdk/search.test.ts` covers
matching, navigation, document replacement, stale revisions and disable;
`tests/view/plugin-entry.test.ts` covers the command alias and the existing
notebook-search suite covers matching and source behavior.

Verification: the full suite passed 360 files (1 skipped), 5,988 tests
(9 skipped); typecheck, lint, review lint, format and diff checks passed. The
six-suite notebook compatibility run passed 96 tests. Coverage passed with
94.07% statements, 88.14% branches, 94.53% functions and 95.71% lines. A
production build passed in `/private/tmp/finenotes-m81-build.3UCIQBIP` and was
deployed only to the Development vault. In its disposable notebook, the command
opened the search dialog, `Dev` returned page 1, selection highlighted its text
box, reopening retained the query, and disabling the plugin closed the dialog;
the plugin was re-enabled. The notebook's SHA-256 remained
`2f0d9b4f31978bbe9b89fbc99fda7d955e6131ab2a1e1f531dd42dd388cd8c4d`.
Physical mobile keyboard, touch and stylus checks remain manual. Handwriting,
cloud AI, audio, import and export migrations remain outside this batch.

### M8.2 handwriting — practice commands batch

The bundled `handwriting` plugin owns the existing practice-set and symbol-sheet
command IDs. It selects the least-used set from the typed `handwriting` service;
the host validates the requested set and keeps the existing file creation,
placement and error handling. Settings and the AI menu still use the existing
practice backend. The service refuses invalid set numbers and calls retained
after plugin shutdown. The practice, lifecycle, catalogue, command and learning
suites passed 171 tests; typecheck, changed-file lint and diff checks passed.

M8.2 remains incomplete: migrate the reading, learning, background recognition,
word-check and correction workflows and their settings/UI integration through
typed SDK operations. Preserve model downloads, cancellation, document revision
checks and the existing training and transcript behavior. Verify the completed
workflow in the Development vault and run all milestone gates.

### M8.2 handwriting — on-device page-read batch

The `handwriting` plugin now owns the `read-handwriting-on-device` command,
model-loading status, reading, result display and error flow. The typed SDK
returns detached model and line summaries; the host retains the shared worker,
model selection, input filtering and Obsidian dialog. A document-generation and
revision bound session rejects results after edits, and a closed dialog or
stopped plugin cannot receive a result. The dialog is disposed on document
replacement or plugin shutdown. The existing command ID, disabled setting,
copy button and model timings are preserved.

The focused reading, practice, command and learning suites passed 116 tests;
typecheck, changed-file lint and diff checks passed. M8.2 remains open: the
training command and AI/settings controls, scheduled page reading, word checking,
correction and remaining semantic workflows still use their host paths. Their
SDK migration, full milestone gates and desktop/device checks remain required.

### M8.2 handwriting — learning command batch

The `handwriting` plugin owns the existing learning command. The AI menu and
settings learning and new-practice actions route through plugin commands;
settings still display the host learner's progress and offer Stop. The typed
service supplies the plugin lifetime to the host learner. Stopping or disabling
the plugin during preparation or training rejects late results, and concurrent
starts during preparation are refused. A model save already in progress is
allowed to finish so its file and settings stay consistent.

The learning, practice, reading and command suites passed 118 tests, including
preparation cancellation and plugin shutdown; typecheck, changed-file lint and
diff checks passed. M8.2 remains open: background recognition, word checking,
corrections and semantic selection workflows still use host paths, and full
milestone and desktop/device verification have not been performed.

### M8.2 handwriting — stale background results

The existing background reader now rechecks the original file, surface,
document, page and content hash after model loading before starting a read.
Word flags and handwritten-link suggestions also refuse results after their
page changes. Focused device-reading and transcript suites passed 29 tests;
typecheck, changed-file lint and diff checks passed. These checks harden the
existing host path; background recognition and semantic orchestration have
not yet been migrated to the plugin SDK.

Partial-batch verification: `npm test` passed 362 files (1 skipped), 5,997
tests (9 skipped); lint, review lint, typecheck, format and diff checks passed.
The notebook compatibility set passed 96 tests. Coverage passed at 94.03%
statements, 88.08% branches, 94.46% functions and 95.67% lines. The isolated
production build used `/private/tmp/finenotes-m82-build.YtpZeqin` and was
deployed to the Development vault. Its Grape 2 model loaded and the page-read
command displayed one recognized line from the disposable notebook; its
SHA-256 remained `2f0d9b4f31978bbe9b89fbc99fda7d955e6131ab2a1e1f531dd42dd388cd8c4d`.
Training with actual practice data, corrections, mobile keyboard and stylus
remain unverified. Next: migrate the `scheduleDeviceReading`/`readNextPageOnDevice`
and word-check/link suggestion lifecycles from `InkView` into plugin-owned
orchestration with typed, revision-bound SDK operations and tests. Preserve the
host reader, guard, caches, transcripts and file operations. Then migrate the
selection and correction actions and complete the M8.2 gates.

### M8.2 handwriting — background scheduling batch

The handwriting plugin now owns the per-document idle timer, retry timing,
model/read sequencing and cancellation decisions. It listens for document
changes through the public SDK. A typed `BackgroundStep` keeps page identity,
model execution, crash marking, transcript writes and the shared worker in the
host; retained jobs check their plugin lifetime and page content before applying
results. Pen activity and other readers defer the job. The host still owns
word checking, link suggestions and their UI; these remain the next M8.2 work.

The background, reader, practice, command and host parity suites passed 175
tests; typecheck, review lint and diff checks passed. A plugin-disable test
holds an in-flight read and confirms it cannot commit after shutdown. Desktop
verification of this batch and the remaining M8.2 quality gates are pending.

### M8.2 handwriting — word checking batch

The handwriting plugin now owns word-check scheduling and the sequence of
reading, classification, underline application and suggestions. The typed SDK
offers page-bound jobs and a settings-change subscription. The host retains the
shared reader, lexicon, word caches and underline renderer. Jobs reject changed
pages and stopped plugin lifetimes; closing a view or stopping the plugin
withdraws the subscription and clears its underlines. Existing settings and
the 1.5-second settle delay remain.

The word-check, background, page-reader, practice and command suites passed
118 tests, including plugin lifecycle and a page changed during classification.
Typecheck, review lint and diff checks passed. Correction popovers and semantic
selection orchestration remain in the host and are not yet migrated; desktop
verification and the complete M8.2 gates remain pending.

### M8.2 handwriting — word correction batch

The handwriting plugin now owns correction choices, their ordering and actions.
The SDK exposes page-bound correction sessions; the host retains the existing
popover and editor, lexicon, correction file, and learning data. Sessions reject
answers after the view, page ink, setting, or plugin lifetime changes, and close
open UI on view disposal. Focused SDK and view tests cover action ordering,
correction, stale callbacks and lifecycle cleanup. Desktop correction and model
training remain unverified. Next: migrate semantic selection and handwritten
link orchestration, then run the complete M8.2 gates.

### M8.2 handwriting — semantic selection and link batch

The handwriting plugin chooses cached versus fresh selection recognition,
coordinates spelling suggestion lookup and one retry, records selected-text
corrections, and drives handwritten-link discovery. The public handwriting SDK
exposes scoped selection, spelling, correction, and link jobs; Core retains the
recognition worker, lexicon and correction persistence, page ink snapshots,
link parsing and native dialogs. Results are guarded against changed page ink,
document replacement and plugin or view disposal. SDK regression tests cover
cached and fresh reads, suggestion ordering, correction recording, cancellation
and stale background link results.

Verification: the full suite passed (6,003 tests; 9 skipped), the six notebook
compatibility suites passed (96 tests), coverage thresholds and static checks
passed, and an isolated production build completed. In the Development vault,
the installed Grape 2 model read two lines from a disposable notebook. The
original test notebook's SHA-256 remained unchanged and the word-check setting
was restored. Correction popover, semantic-selection dialogs, learning/training, and touch or
stylus input were not verified on a device; the synthetic desktop ink did not
produce a correction popover. Next: use suitable handwritten words in the
Development vault to verify correction, selection and learning, then verify
touch and stylus behavior on a device before declaring M8.2 accepted.

### M8.3 cloud AI — transcription and image batches

The `cloud-ai` plugin owns automatic transcription scheduling, the existing
transcription command and page sequence, and image generation's consent,
request and placement sequence. The host retains provider configuration,
credentials, consent enforcement, rendering, transcript storage, image
attachments and undoable document edits. View and plugin lifetime guards reject
late work. The image menu and AI menu route through the plugin command.

The focused transcription, provider, view and plugin suites passed 220 tests;
the full suite subsequently passed 6,004 tests with 9 skipped. Typecheck,
changed-file lint and review lint passed. Isolated production builds were
deployed and reloaded only in the verified Development vault. The image command
reported that no image service was configured; the transcription command
opened the text layer in manual mode. No cloud request or generated image was
tested. At that point Ask AI's stale-session safety had been improved, but its
orchestration and other cloud workflows had not yet migrated. M8.3 and its milestone gates remain
open; see `AUTONOMOUS_PROGRESS.md` for the next action.

### M8.3 cloud AI — Ask conversation batch

The cloud AI plugin now owns the Ask conversation state and sequencing through
a view-scoped public SDK factory. The host retains the existing window and
sidebar, destination consent, provider requests, tool execution and restricted
chat and attachment storage. View replacement or plugin shutdown revokes the
factory and disposes the conversation. The SDK import boundary and focused Ask,
view and plugin suites pass. In Development, Ask remained disabled because no
AI key was configured; no cloud request was made. Cloud parity review, external
service acceptance and the remaining M8.3 milestone gates remain open.

### M8.3 cloud AI — tool sequencing and software gates

The cloud AI plugin sequences Ask tool rounds; the host retains vendor
protocols, credentials, consent and validated notebook tool execution. The image
menu contribution follows the plugin lifecycle. The unused transcription
adapter was removed and coverage follows the moved Ask modules. The coverage
run passed 6,009 tests (9 skipped) and all configured thresholds; typecheck,
lint, review lint, formatting, the eight-suite notebook/SDK compatibility set
(93 tests), and an isolated production build passed. No external AI request or
generated output was tested. M8.3 external-service and configured desktop
acceptance remain open while independent M8.4 work proceeds.

### M8.4 audio — transcription batches

The audio plugin sequences cloud and on-device transcription through
view-scoped SDK jobs. The host retains audio bytes, consent, model and speech
engines, progress UI and transcript storage. View changes cannot start stale
uploads or speech preparation; already-started results can still be saved to
their original destination. Focused audio, view and SDK suites passed 243 tests;
typecheck and review lint passed. In Development the recordings sidebar showed
its empty state. No microphone, external speech service or real-device speech
recognition was exercised. Recording, playback, picker and remaining audio
orchestration and milestone gates remain open.

### Subsequent migration batches

The audio plugin now also sequences recording startup and stop, discard,
playback, replay, recording removal, device-transcription cancellation and
transcript opening through scoped SDK jobs. The host keeps microphone and
speech engines, consent, file storage and undo. The latest removal and
transcript actions check the originating view and recording; removing a
recording from a notebook does not delete its audio file. Playback of a
disposable WAV was verified in Development. Microphone recording and real
on-device speech transcription remain unverified. See
`AUTONOMOUS_PROGRESS.md` for individual commits and checks.

Import and export have additional scoped plugin batches covering source and
format choices, conversion and insertion, PDF page selection, progress,
sharing and result handling. Disposable Development-vault Xournal imports and
PDF exports were checked. A disposable headless render also showed the built-in
watermark over a vector PDF backdrop and preserved extractable source text.
The Development PDF dialog produced plain and watermarked A4 vector files in
the disposable test folder. Both reopened with their original vector text.
Actual OS share destinations remain unverified.

M9 remains in progress. Pen, eraser, shape, selection and ruler policies now
have additional scoped plugin jobs. The host retains calibrated input,
geometry, rendering and history. Shape and table drafts check the source
document and revision. The Ruler companion entry uses the same plugin-owned
visibility as the toolbar. Desktop synthetic mouse and keyboard checks passed
for pen, highlighter, preset shapes, rectangular and freehand lasso, eraser,
and undo and redo. Recorded headless scale results are within the baseline
for erasing and PDF-backed export. Physical stylus and touch acceptance
remain open.

The approved non-distributive M11 foundation has validated manifests, local
management, example and template source, and redacted clipboard diagnostics.
The current private package is SDK 0.2.2, with scoped public editing
contributions for common lasso actions and selected shape styles. The package
rehearsal verifies the public declarations and runtime entry point. Remaining
acceptance and the 1.0 freeze are tracked in `AUTONOMOUS_PROGRESS.md`.
