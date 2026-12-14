# FolioKit plugin SDK specification

## Status, package boundary and versioning

**Implementation status (M2):** `src/sdk/` holds the public types, errors,
version-range and id helpers; `src/plugin-host/` holds the private lifecycle
host and scope tree; `src/plugins/index.ts` is the explicit bundled catalogue.
Only services with a shipped consumer are in `ServiceMap`; the error-code union
grows the same way. Contract tests: `tests/sdk/`.

**Implementation status (M3):** `ServiceMap` adds `ui` (toolbar items,
host dialogs drawn from `Control` descriptions, notices). `commands` is
adapted onto Obsidian's palette by `src/plugin-host/commands.ts`; a legacy
Obsidian id is honoured only when `RESERVED_COMMAND_ALIASES` reserves it for
that exact contribution. Toolbar items appear in "Customize menu strip" and
start in the catalogue (off the strip); a plugin's saved strip position is
kept while it is disabled. The first migrated feature is
`src/plugins/changelog` (command `view-changelog`, optional strip action).
Deviations from the sketches below: `CommandService.execute` is not public; a
`markdown` control was added (the changelog needs it); `openDialog` accepts
`null` for plugin-wide dialogs; a control whose `change` throws does not
restore the value it displays.

**Implementation status (M4):** four additive services, each with a
reference consumer, behind the Settings → Advanced toggle "Reference plugins
(developer preview)" (off by default; the key is absent from `data.json`
until switched on):

- `storage.open(key, fallback, decode)` → `ValueStore` (`get`, `set`,
  `subscribe`): plain, finite, cycle-free JSON of at most 64 KiB per key,
  kept in the settings under `pluginData[pluginId]` (absent until a plugin
  saves). A saved value `decode` rejects is kept untouched and `set` refuses
  to overwrite it. Global only; per-document storage waits for M6.
- `tools.registerDrawing({ id, label, settings, options })`, `select`,
  `refresh`: a pen recipe (`pen`, `#rrggbb`, `0 < widthMm ≤ 5`) written by
  the host's own stroke pipeline (pressure, smoothing, palm rejection stay
  host-side). A `{ tool }` toolbar action picks it, or opens its options
  popover when it is already in hand. This replaces the sketched
  `ui.options`.
- `overlays.add(view, { paint, press })`: primitives in viewport CSS px;
  `press` may claim a pointer before the page sees it (topmost first).
- `decorations.add(view, { paint(page) })`: primitives in page mm on every
  page on screen, clipped to the sheet, following scroll and zoom.

Paint output is a small `PaintPrimitive` union (`path`, `text`); the host
drops what it cannot draw (non-finite values, over 2000 primitives, text over
500 characters). Overlays and decorations are screen-only: not saved,
exported or part of undo. Reference plugins: `src/plugins/reference-pen`,
`reference-ruler`, `reference-watermark`; contract tests in
`tests/sdk/reference-services.test.ts`, paint layer in
`tests/view/plugin-layer.test.ts`. Those checks used draft SDK `0.1.0`.
Gaps recorded at that point included decorations
in print/PDF export and thumbnails (the watermark saves its choice but cannot
honour it yet — M6); stroke snapping to an overlay edge and multi-touch
gestures (the ruler — M9); per-document storage (M6); an activation timeout.

**Implementation status (M7 API foundation):** the shipped `document` service
extends its existing page operations with version-1 detached document/page
snapshots, revision-checked declarative edit batches, notebook undo/redo and
view-scoped typed events. `inspectPage` returns geometry, cover state, counts,
sections and detached text-box summaries without exposing ink samples or
mutable document arrays. Core supports bookmark, title, tab, inherited page
and plain text-box intents; it owns command construction, validation, history
and saves. Per-document companion settings retain their separate history.
The `document` capability remains unified in this draft SDK, so existing
built-ins do not need duplicate reader/editor adapters. The broader M7
feature-group migrations described below are not yet implemented.

**M4.5b/c runtime (implemented; legacy removed in M4.5c):** replace the Intelligent Strip
presentation with host-owned expansion connected to the originating toolbar
item, including when that item is grouped. Plugins supply submenu definitions
and controls via public SDK contracts; the host handles layout, animation,
keyboard and pointer interaction, accessibility, dismissal and cleanup.
Standalone and grouped items use the same mechanism. Existing consumers and
their option functionality must remain equivalent, including nested navigation,
before legacy presentation code is removed. See the consumer inventory in
[PLUGIN_API_DESIGN](./PLUGIN_API_DESIGN.md).

The draft `ToolbarContribution.action.menu` callback supplies controls for an
independently contributed menu in its current view. It uses the same host
presentation port and lifecycle scope as tool options. The runtime
mount attaches options to the invoking control, including controls inside More
and custom submenus. Nested surfaces use the same host expansion component and
leave their parent menu mounted until the child closes. A `submenu` control
supplies nested controls to that host presentation; in a dialog it appears as
an inline expandable section. Its content is validated with its parent and
its rendered resources are released when the submenu closes. Activating an
open menu's trigger closes it and its descendants. The host tracks closures
that occur while a menu is opening without retaining the closed menu's handle.
The production plugins and reference pen's preset options exercise this API.
M4.5c removed the legacy external-content entry points, shell, popup classes
and strip-only CSS; toolbar expansion is the only menu presentation.
Visual viewport resizing and panning are covered by DOM tests, but
physical touch, stylus and Obsidian's mobile keyboard behavior have not been
verified. The expansion also follows Obsidian's reported keyboard height while
a menu text field is focused, including when its visual viewport does not
resize. The `Control` union supplies content-only specialized picker controls;
plugins own their definitions while host services own editing and persistence.
Arrow/Home/End navigation visits visible menu buttons and collapsible group
headings, without intercepting native slider, text-field or select keys.
Inline colour controls also resolve the actual overflow/custom invoker rather
than a hidden original toolbar item.
For constrained space, allow upward expansion when there is insufficient room
below. Actions opened from page/sidebar controls use the same expansion
attached to the invoking control, rather than routing to a toolbar item.
Overflow and vertical strips must retain a visible, usable anchor.

**M4.5 visual recovery (implemented, verified in Obsidian 1.15):**
`ToolbarExpansion` wraps the invoking control and its panel in one anchor that
keeps the control's place in the bar. The panel floats out of the bar beside
the control: below it on a top bar, above it near the bottom edge, and to the
side on a vertical rail. A tab behind the control runs into the panel's edge,
so the two read as one component. The bar and its group keep their size and
neighbours. Panels are 280px by default and widen to their content up to the
room available. They are clamped to the viewport, the status bar and the
on-screen keyboard, and scroll inside when content is taller than the room.
A panel narrower than its tab is centred under the control. Nested levels
(a submenu, a More entry, a custom submenu) unfold inline as a well after
the control that opened them, so there is no Back button. Panels are named by
`aria-labelledby` (a toolbar title, or the entry text), not `aria-label`.
Obsidian shows the nearest `aria-label` as a tooltip, so toolbars and groups
set `--no-tooltip` while their controls keep their tooltips. Moving a focused
control into or out of an anchor keeps its focus, and Escape closes the open
expansion and restores focus to its control even while focus rests on the
page. The reference watermark's toolbar item now unfolds its settings as a
toolbar `menu`; its command still opens them in a dialog. Geometry, focus and
the stylesheet contract are covered in `tests/view/toolbar-expansion.test.ts`.

The `document` capability exposes the current page snapshot and an undoable
bookmark edit. Page handles are host-minted and scoped to the view and document
generation; stored page IDs are not necessarily unique. Edits reject stale
views, unknown pages and read-only documents. The bundled `page-bookmarks`
plugin contributes the More-panel current-page bookmark action, sidebar page
menu entry and thumbnail ribbon through this API. Page actions are registered
with `ui.pageAction`, resolve per-view page snapshots, and are revoked when
their plugin stops. An open action refuses to run if its document or page
position changes. Its reserved `legacyToolbarId` retains existing placements; only the
designated plugin may claim that ID. A toolbar action may also supply a guarded
view-specific `run` callback without adding a command to Obsidian's palette.
Practice-page ribbons remain usable, while the toolbar item stays hidden there.
The `page-links` plugin uses the same page action registry and a document
service operation to copy a link without requiring edit permission. Page menu
actions can appear around the host's page-detail controls. Its command
retains the existing Obsidian ID so saved shortcuts continue to work.
The `page-tabs` plugin contributes tab controls, with tab edits performed as
undoable host operations; single-page and practice documents do not offer tabs.
The `page-clearing` plugin contributes the existing clear-strokes controls,
including on practice pages. Clearing is undoable and resolves the intended
page by identity rather than relying on potentially duplicated stored IDs.
The `page-order` and `page-structure` plugins contribute page movement,
duplication and deletion. The host checks boundaries and read-only state, uses
the existing undo commands and never permits deleting the last page.
The `page-contents` plugin registers page-title and heading rename/remove actions. The host
provides the existing contents-title dialog, scoped to the current view and
document; editing and submission check page identity, heading identity and read-only state.

The `ruler` capability exposes the existing host-owned instrument's visibility
and validated settings. The bundled ruler plugin registers its saved toolbar
slot as an accessory and supplies the existing type cards, theme, units,
snapping and hide controls. A view-scoped pointer route chooses a ruler drag,
drawing guide or free input for pen and touch starts, including pinch re-anchoring. The plugin decides when a moving or released stroke must stop at the
instrument, and sequences ruler touch movement and settings persistence; scoped
jobs expire after each event. The host retains hit testing, drawing-edge snapping,
the remaining pointer gestures and existing settings storage. Disabling the
plugin cancels an unfinished ruler drag without starting an ink stroke. Instrument visibility requested by
the plugin survives a document change and is released on view close or plugin
deactivation. SDK menus mount in a separate
surface using the shared expansion machinery, but still share legacy detail
markup and styling; physical stylus and touch behavior remains unverified.

The pen plugin chooses between highlighter text-mark and ink startup through a
view-scoped job. The host owns calibrated samples, stroke rejoining and history;
start jobs expire immediately after the decision.

The `nativeTools` capability exposes host-controlled pen, shape, text, selection, laser and eraser tools,
with per-view ownership that survives document changes. When an active owner
stops, the host prefers an available non-writing tool if the pen is disabled.
Automatic returns and text-session restoration also resolve tool availability.
Practice permits only available pen/eraser tools; if neither remains, the host
keeps a neutral selection state and rejects drawing input until a tool is enabled.
The `selection`
capability exposes the persistent lasso mode. The bundled selection plugin
supplies the four existing mode cards; the bundled laser plugin supplies the
existing informational note. The host retains hit testing, selection
operations, the laser trail, shortcuts and settings.
The `eraser` capability exposes its mode, size, filter and size-picker data
without exposing notebook internals. The bundled eraser plugin declares the
three toolbar entries and uses host-rendered quick sizes, a slider with preview
and presets, and mutually exclusive filter switches. The host persists the
existing settings and owns erasing and undo. Physical touch and stylus behavior
has not been verified.

The `pen` capability exposes a validated snapshot and changes for the existing
pen/highlighter preferences and presets. The bundled pen plugin owns its toolbar
entry and menu definitions; host controls render the hue strip, pen illustrations,
width picker and grouped switches. The host retains stroke input, persistence
and document editing. Menu refresh listeners and held-swatch timers are disposed
when their expansion closes. No notebook codec or stored content changes.

The `shape` capability exposes validated shape mode, colour, style and table
preferences. The bundled shape plugin supplies the shape groups, 8-by-8 table
picker, header switch and fill, line, corner and arrowhead options. Shared host
controls provide the color picker, page eyedropper and keyboard/hover grid
preview; the host still owns geometry, persistence and document edits.

The `text` capability exposes current/default whole-box style, presets and menu
choices, pinning, lists, deletion, page colour picking and scoped size previews.
Style edits use the existing surface commands and history, not plugin mutations
of notebook data. The bundled text plugin supplies all submenu definitions.
Host-rendered `option-choices`, `preview-size`, text submenu indicators and
toolbar rows preserve typography, focus and repeated edits. Preview cleanup is
owned by both the open menu and the view generation, so disabling/reloading the
plugin or replacing the document cannot retain an uncommitted font size.
Text menus intentionally attach to their invoking item/control, replacing the
old detached pill presentation. The toolbar still supplies shared anchoring,
viewport/keyboard fitting, dismissal and focus restoration.

The `pickers` capability supplies image/PDF sources and symbol
insertion/practice/pop-out. M5 Group 2 moved the template members
(`templates`, `cover`, `changeTemplate` and their types) to the `templates`
capability below.
Host-produced previews preserve the complete private backdrop, including
custom paper properties, without exposing editable notebook objects to plugins.
Every edit rechecks the current view/document and host protection rules. File
and camera requests remain synchronous inside the source-selection gesture.
M5 Group 1 removed the never-stable sticker members (`stickers`,
`insertSticker`, `saveStickerFavorites`, `insertStickyNote`, the
`StickerSelection` type and the `sticker-picker`/`sticky-note-picker` control
kinds); the stickers plugin now uses the `content`, `preferences` and `ui`
APIs below. That migration used draft SDK `0.1.0`.

The `content` capability (`src/sdk/content.ts`) is the plugin side of
host-controlled asset backends. `library(name)` lists a reserved vault library
(`"stickers"`: the sticker folder setting) as `{folder, images, folders}` with
host-made preview URLs. `insertImage(view, source, placement?)` places either
a checked SVG (`{kind: "svg", svg, name}`; no script, `foreignObject`,
`iframe`, `on*` handlers or `javascript:`; at most 512 KB) or a picture inside
the library (`{kind: "library", library, path}`), optionally at a client point
and optionally as a sticky note (`sticky: {color, type?}`), which keeps the
existing `image.sticky` notebook format. The host saves the attachment and
owns placement, undo, protection and stale checks: a picture read that
finishes after the view, document or plugin generation moved on is refused.
`offerSelectionSave({library, collection})` makes the selection's "Save as
sticker" action available while the offer lives; Core still renders the PNG
and saves it into `<library folder>/<collection>`. Libraries are reserved per
plugin id (`stickers` → plugin `stickers`); others get `PermissionDenied`.

The `preferences` capability exposes existing host settings by reservation
instead of moving them: `get(key)` returns a decoded copy and `set(key, value)`
validates, then saves through the normal settings path. The stickers plugin may
read `stickerFolder` (read-only, `ReadOnly` on write; edited in the settings
tab) and read/write `stickerFavorites`. Keys, stored shapes and the settings
tab are unchanged; later groups add their keys to the same table. Writes after
the plugin stopped are refused with `StaleContext`.

`ui.companionPalette({slot, items(view, ink), choose(view, id, at, ink)})`
fills one of the radial pen menu's quick palettes (`stickers`, `sticky`; both
reserved for the stickers plugin). The host draws the items (`{id, label, svg,
color?}`, SVG checked like content SVG, at most 200, unique ids, a colour for
sticky notes), runs choices through the plugin guard, and hides the ring
button while no plugin fills the slot, so disabling the plugin removes it.

The `mount` control (`{kind: "mount", id, label?, render(mount)}`) is the
escape hatch for specialised panels that the declarative controls cannot
express (sticker gallery, later template library, calculator and symbol
windows). `HostMount` gives the plugin its own `element`, an `overlay` host
for floating parts, `icon(el, name)`, `close()`, `onClose(cleanup)`,
`guard(fn)` and `refresh()`. Cleanups run when the toolbar menu, dialog or
plugin closes, and every handler wrapped in `guard` stops the plugin on error.
This is the only place the SDK uses DOM types.

`HostMount.colorMixer(el, initial, use)` draws the host colour mixer (the
same one as the ink colour picker) into a plugin element; `use(color)` gets a
lowercase `#rrggbb` through the plugin guard. `ui.openDialog(view, title,
controls, {width?: "normal" | "wide"})` opens a wide dialog for library-sized
panels; any other width is `InvalidInput`.

The `templates` capability (`src/sdk/templates.ts`, reserved in practice for
the page templates plugin) is the plugin side of the template catalogue and
paper library. Data is plain and validated: `TemplatePaper {ruling,
color, style: {paper?, rule?, spacing?}}`, `TemplateSize {sizeId, landscape}`
(`sizeId: "keep"` keeps the page's size), `TemplateTarget` (`{mode: "add",
position: "before" | "after" | "last"}` or `{mode: "change"}`) and opaque, frozen
`LibraryPaper`s that only the host can resolve.

```ts
interface TemplateService {
  catalogue(): TemplateCatalogue; // paper colours, swatches, spacing steps
  recent(view: ViewContext, page: PageHandle): RecentTemplates; // {choices, add(id, position)}
  start(view: ViewContext, page: PageHandle, target: TemplateTarget): TemplateStart | null;
  paperControls(view: ViewContext, el: HTMLElement, options: PaperControlsOptions): void;
  browser(
    view: ViewContext,
    page: PageHandle,
    el: HTMLElement,
    options: TemplateBrowserOptions,
  ): TemplateBrowser;
  apply(
    view: ViewContext,
    page: PageHandle,
    target: TemplateTarget,
    choice: TemplateChoice,
  ): Promise<void>;
  cover(view: ViewContext, page: PageHandle): CoverChoices;
  savePage(view: ViewContext, page: PageHandle): Promise<void>;
  saveNotebook(view: ViewContext): Promise<void>;
  openGallery(): Promise<void>;
  share(): Promise<void>;
  newNotebookFromTemplate(): void;
}
```

`start` returns the picker's starting paper, style and size (`null` for a PDF
or cover page that cannot change). `paperControls` and `browser` draw
host-rendered widgets (size/colour/orientation; My templates plus every
built-in card with the real paper painter) into a plugin element, because
previews need the renderer and My templates needs the vault; both are shared
with the New notebook dialog. The browser's `repaint(paper, size)`, `show(selection)`
and `reveal()` steer it; its `onSelect`, `onActivate` and `onRemoved`
callbacks run through the plugin guard; it is released when disposed, when the
view closes or when the plugin stops. `apply` rechecks the view, document,
page and protection and makes one undoable edit (adding a page also remembers
it in the device-local recents). The save, gallery, share and new-notebook
entries open the existing host dialogs. Unknown targets, colours, rulings,
spacings, sizes, recent ids and forged library papers are `InvalidInput`;
stale views are `StaleContext`.

The preferences table reserves `templateFolder` and `templateGalleryUrl` for
the page templates plugin (read-only; edited in the settings tab). The
reserved command aliases map `save-as-template`, `save-page-as-template`,
`new-from-template`, `template-gallery` and `share-template` to the plugin's
`save-notebook`, `save-page`, `new-notebook`, `gallery` and `share` commands;
the toolbar alias `save-template` maps to `page-templates/save-page-button`.

Bundled plugins import only the public SDK and their own folder; the boundary
is checked in `tests/sdk/import-boundary.test.ts`. The pure calculator engine,
sticker catalogue and ink palette are SDK modules shared with the host.
Plugin-only code (sticky-note paper art, picker UI and calculator algebra
working) lives in the plugin folder.

`ui.floatingWindow(view, options, render(mount))` opens a host-drawn floating
window over the notebook view (drag by its bar, resize by its grip, optional
minimise to a pill) and returns a `FloatingWindowHandle` (`isOpen`, `raise()`,
`dispose()`). `options`: `className` (`finenotes-x-…`, also the stem of its
parts' classes), `title`, `label`, `closeLabel?`, `minimise?`, `min?: {w, h}`,
`firstPlace?(bounds)`, `place()` and `savePlace(place)` (the plugin keeps
places; `FloatingPlace {x, y, w, h, minimised?}`), `toolbarItem?` (one of the
plugin's own items, shown active while open) and `closed?()`. `render` gets a
`FloatingWindowMount`: a `HostMount` plus `isMinimised()` and
`contains(target)`. It runs before `floatingWindow` returns; the window closes
when the handle is disposed, the view goes away or the plugin stops, and
`mount.onClose` cleanups and `closed` run once. Bad options are
`InvalidInput`; a host without floating windows is `Unsupported`.

The `calculator` capability (`src/sdk/calculator.ts`) is the host side of the
calculator plugin, which owns the window, keys, history and working:

```ts
interface CalculatorService {
  notebook(view: ViewContext): string; // history/graph key, "" for none
  onSettingsChanged(view: ViewContext, listener: () => void): Disposable;
  insertScreen(
    view: ViewContext,
    expression: string | null,
    answer: string,
    base: CalculatorBase,
  ): boolean; // ink at calculatorInkHeight, one undo step
  insertText(view: ViewContext, text: string): boolean; // ink maths or a text box
  drawMath(
    element: HTMLElement,
    text: string,
    options?: CalculatorMathOptions,
  ): { ending: string } | null;
  graph(view: ViewContext): CalculatorGraph; // the notebook's graph
  graphEditor(editor: CalculatorGraphEditor): Disposable; // one at a time
}

interface CalculatorGraph {
  readonly kind: "notebook" | "page";
  readonly angle: CalculatorAngle | null;
  lines(): CalculatorGraphLine[];
  addLine(text: string): boolean;
  setLine(id: string, text: string): void;
  removeLine(id: string): void;
  panel(element: HTMLElement, options: CalculatorGraphPanelOptions): CalculatorGraphPanel;
  commit(angle: CalculatorAngle): boolean; // Insert graph / Update graph, one undo step
  popOut(): void; // notebook graph only; Unsupported for a page graph
}
```

Text, bases, angles, math options and graph lines are checked
(`InvalidInput`); a view without a notebook page is `Unsupported`; a second
graph editor is `DuplicateContribution`. Edit graph on a page and a line of
the host's graph window call the registered `CalculatorGraphEditor`
(`editLine(view, id)`, `editGraph(view, graph)`); with none they show a notice.
The preferences table reserves `calculator` (`CalculatorPreference`: prefs,
per-notebook history, graph window places, calculator window place;
read/write, decoded by `parseCalculatorData`) for the calculator plugin;
`calculatorInkHeight` stays host-side (`insertScreen` uses it). The toolbar
aliases `calculator` and `math-symbols` map to `calculator/button` and
`math-symbols/button`.
The separate `assistance` capability returns the configured action availability
and reasons and rechecks them before execution or word-check toggling.

Shared `preview-choices`, `swatches` and `menu-list` controls draw content
only (the symbol grid is the math-symbols plugin's own `mount` panel). Plugins own
definitions; the expansion owns anchoring, nesting, fitting and dismissal.
`ui.openToolbarMenu` supports dynamic plugin actions without private DOM access;
IDs remain plugin-owned and open menus are scoped resources.
Page action contributions accept exactly one of `run` and `menu`. Menu actions
use their actual invoking control; the `add-page` slot serves the sidebar's
last-page tile without duplicating that entry in its action list.

The current declarations and runtime helpers are exported by
[`src/sdk/index.ts`](../../src/sdk/index.ts). The interface sketches below
record the original SDK design. Use the entry point for current signatures
and `npm run sdk:rehearse` to verify the private SDK package with
independent TypeScript and JavaScript consumers.

Bundled features live in `src/plugins/<feature>/`. Built-ins and examples
import the single SDK entry point and their own source files. The package
exports the same public entry point and has no Obsidian implementation
dependency or runtime singleton. Lifecycle activation and capability services
are supplied by FineNotes.

SDK `0.2.0` requires the Audio sidebar transcription handler and the Ruler
companion toggle handler. The notebook import archive selector now inspects
format matches synchronously before inflation, and `null` leaves the host to
check for a backup. SDK `0.2.1` adds the `selection` editing state and the
`shrink-selection` operation. Selection contributions describe common lasso
actions using detached state. The host resolves the original selection and
document before applying any operation. The bundled selection plugin declares
`^0.2.1`; other bundled manifests and examples accept `^0.2.0`.

SDK `0.2.2` adds the `shape-style` editing state and its fill, line, corner
and arrowhead operations. The shape plugin declares `^0.2.2`. The host
summarizes the selection's current styles and applies edits through its
existing history and rendering services.

SDK version, FineNotes app version, plugin version, settings schema and ink
schema are independent. At draft stage require a matching tested SDK range;
before stable 1.0 freeze behavior, error codes and supported contribution shapes.
Stable major releases may break APIs; compatible minor additions are optional.
Deprecation needs documentation, an adapter and a published removal release,
not silent reinterpretation of old IDs.

## Common contracts

```ts
export type JsonValue =
  null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export type PluginId = string;
export type ContributionId = string;
export type DocumentHandle = string;
export type PageHandle = string;
export type PageReference = string;
export type ViewHandle = string;
export type RenderTarget = "screen" | "thumbnail" | "export" | "print";
export interface Point {
  readonly x: number;
  readonly y: number;
}
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
export interface Disposable {
  dispose(): void;
}
export interface Resources {
  readonly signal: AbortSignal;
  add(resource: Disposable): Disposable;
}
export type ErrorCode =
  | "PermissionDenied"
  | "IncompatibleApi"
  | "DuplicateContribution"
  | "DependencyUnavailable"
  | "InvalidInput"
  | "ReadOnly"
  | "HeldLoad"
  | "StaleContext"
  | "Conflict"
  | "Cancelled"
  | "Unsupported"
  | "StorageFailure"
  | "ProviderFailure";
export interface PluginHostError extends Error {
  readonly code: ErrorCode;
  readonly pluginId: PluginId;
}
export interface PluginManifest {
  id: PluginId;
  name: string;
  version: string;
  api: string;
  capabilities: readonly Capability[];
  dependencies?: readonly {
    id: PluginId;
    version: string;
    optional?: boolean;
  }[];
}
export interface ViewContext {
  readonly id: ViewHandle;
  readonly document: DocumentHandle;
  readonly documentEpoch: number;
  readonly resources: Resources;
}
export interface FineNotesPlugin {
  activate(context: PluginContext): void | Promise<void>;
  deactivate?(): void | Promise<void>;
}
/** Catalogue entry: manifest read before code runs; `create` per activation. */
export interface PluginDefinition {
  manifest: PluginManifest;
  create(): FineNotesPlugin;
}
export interface PluginContext {
  readonly id: PluginId;
  readonly resources: Resources;
  service<K extends Capability>(capability: K): ServiceMap[K];
  onView(bind: (view: ViewContext) => void | Promise<void>): Disposable;
}
```

IDs are namespaced `plugin-id/local-id` and checked at runtime; no needless
brand-casting APIs. Opaque handles are host-minted, document-scoped and
generation-checked. They are not vault paths or stored raw page IDs. Registry
duplicates reject; replacement requires disposing the old instance first.

`PageReference` is a persistent, document-scoped selection token backed by
existing stored page identity, without changing ink bytes. It survives reopen;
it is not a generation-bound `PageHandle`. Host owns mapping on document copy
and exposes deleted/unresolved selections to settings UI. Global settings must
not contain another notebook's references.

JSON boundary validates finite numbers, supported shapes, paths and bounded
sizes. TypeScript is not runtime validation. Borrowed read-only buffers are
host-owned; plugins may copy them outside the input path but never retain a
mutable reference to document storage.

## Capabilities and safe service access

```ts
export interface ServiceMap {
  commands: CommandService;
  ui: UiService;
  tools: ToolService;
  "document.read": DocumentReader;
  "document.edit": DocumentEditor;
  coordinates: CoordinateService;
  overlays: OverlayService;
  "page.decorations": DecorationService;
  settings: SettingsService;
  "storage.global": GlobalStorage;
  "storage.document": DocumentStorage;
  events: EventService;
  "files.import": ImportService;
  "files.export": ExportService;
  templates: TemplateService;
  assets: AssetService;
  jobs: JobService;
  connections: ConnectionService;
  services: SharedServiceRegistry;
}
export type Capability = keyof ServiceMap;
```

Access is restricted to manifest-declared, granted capabilities. `service`
throws `PermissionDenied` otherwise, including access from old scopes.
Document edits, connections and microphone/camera/clipboard services are
additionally operation-/consent-gated. No `App`, `Vault`, renderer or secret
store is exposed. Permissions limit SDK use, not arbitrary same-process code.

Asset operations include attachment creation, PDF/image resolution and
gesture-bound clipboard/camera/audio facilities **when their migrating
consumer needs them**. Do not implement all such services before that batch.
Built-ins have no implicit privileged bypass.

## Commands and consistent UI (first usable milestone)

```ts
export interface CommandSpec {
  id: ContributionId;
  label: string;
  available?: (view: ViewContext | null) => boolean;
  run: (view: ViewContext | null) => void | Promise<void>;
  legacyObsidianId?: string;
}
export interface CommandService {
  register(spec: CommandSpec): Disposable;
  execute(id: ContributionId, view: ViewContext | null): Promise<void>;
}
export type Control =
  | {
      kind: "action";
      id: string;
      label: string;
      icon?: string;
      run: () => void | Promise<void>;
    }
  | {
      kind: "number";
      id: string;
      label: string;
      min: number;
      max: number;
      step: number;
      unit?: "mm" | "page-px" | "degrees" | "percent";
      read: () => number;
      change: (value: number) => void | Promise<void>;
    }
  | {
      kind: "toggle";
      id: string;
      label: string;
      read: () => boolean;
      change: (value: boolean) => void | Promise<void>;
    }
  | {
      kind: "text" | "color";
      id: string;
      label: string;
      read: () => string;
      change: (value: string) => void | Promise<void>;
    }
  | {
      kind: "select";
      id: string;
      label: string;
      choices: readonly { id: string; label: string }[];
      read: () => string;
      change: (value: string) => void | Promise<void>;
    }
  | { kind: "group"; id: string; label: string; children: readonly Control[] };
export interface MountContext {
  readonly view: ViewContext;
  readonly resources: Resources;
  invalidate(): void;
}
export interface ToolbarContribution {
  id: ContributionId;
  label: string;
  icon: string;
  action: { command: ContributionId } | { tool: ContributionId };
  legacyLayoutId?: string;
}
export interface UiService {
  toolbar(item: ToolbarContribution): Disposable;
  options(
    view: ViewContext,
    title: string,
    build: (mount: MountContext) => readonly Control[],
  ): Disposable;
  contextAction(
    spec: CommandSpec & {
      target: "page" | "selection" | "image" | "text" | "file";
      group?: string;
      destructive?: boolean;
    },
  ): Disposable;
  openDialog(
    view: ViewContext,
    title: string,
    controls: readonly Control[],
    options?: { width?: "normal" | "wide" },
  ): Disposable;
  openPanel(view: ViewContext, title: string, controls: readonly Control[]): Disposable;
  confirm(view: ViewContext, message: string): Promise<boolean>;
  notice(message: string): void;
}
```

Groups render as headed sections; submenu controls unfold nested host-owned
expansions inline beneath their control, not plugin floating popouts. Toolbar _layout_ containers
are host-owned and keep current capacity/overflow/order settings; they are not
another plugin API. IDs whose plugin is disabled are kept dormant in persisted
layouts and restored on enable. Existing built-in aliases preserve hotkeys/layouts;
aliases cannot impersonate another plugin. Host reserves shipped aliases
centrally.

Controls reuse current picker, mm/stroke-width previews, range fill, tap
binding, focus, theme-ink swatch and keyboard-safe shells. Specialized
calculator/scan/chat content needs a later scoped host mount with a dedicated
template/stylesheet, not a universal JSX/render framework or arbitrary global
DOM. UI API support is added with its actual consumer and tests.

## Tools, normalized interaction and overlays

```ts
export interface InkSettings {
  ink: "pen" | "highlighter";
  penType: "fountain" | "ball" | "brush" | "calligraphy" | "highlighter";
  color: string;
  widthMm: number;
  pressure: boolean;
  stabilization: number;
  holdToSnap: boolean;
  autoShape: boolean;
}
export interface DrawingTool {
  id: ContributionId;
  create(view: ViewContext): {
    settings: () => InkSettings;
    options: (mount: MountContext) => readonly Control[];
  };
}
export interface InteractionEvent {
  readonly phase: "start" | "move" | "end" | "cancel";
  readonly pointerType: "pen" | "mouse" | "touch";
  readonly points: readonly Point[];
  readonly client: Point;
  readonly pressure: number;
  readonly time: number;
  readonly cancelReason?: "browser" | "tool-change" | "disable" | "reload";
}
export interface ToolService {
  registerDrawing(tool: DrawingTool): Disposable;
  select(view: ViewContext, id: ContributionId | null): void;
  registerInteraction(
    view: ViewContext,
    spec: {
      id: ContributionId;
      create: (view: ViewContext) => {
        start: (event: InteractionEvent) => boolean;
        update: (event: InteractionEvent) => void;
      };
    },
  ): Disposable;
}
export interface CoordinateService {
  clientToPage(view: ViewContext, client: Point): { page: PageHandle; point: Point } | null;
  pageToClient(view: ViewContext, page: PageHandle, point: Point): Point;
  visiblePageRect(view: ViewContext, page: PageHandle): Rect | null;
  pageScale(view: ViewContext, page: PageHandle): number;
}
export type Guide =
  | { kind: "line"; origin: Point; direction: Point }
  | { kind: "arc"; center: Point; radius: number };
export interface OverlayService {
  register(
    view: ViewContext,
    spec: {
      id: ContributionId;
      space: "viewport" | "page";
      page?: PageHandle;
      scene: () => readonly PaintPrimitive[];
      interaction?: ContributionId;
      materialHit?: (client: Point) => boolean;
      materialCrosses?: (from: Point, to: Point) => boolean;
      guideAt?: (client: Point) => Guide | null;
    },
  ): Disposable;
  invalidate(view: ViewContext, id: ContributionId): void;
}
```

`registerDrawing` delegates stylus handling to the calibrated host pipeline.
Registering an editing recipe requires `tools` and `document.edit`; host checks
document writability and the owning plugin's grant again before gesture commit.
It does not put `Promise`, plugin event-bus dispatch or document cloning between
samples and wet ink. Settings are captured at gesture start. Pen pose,
coalescing/fallback, min distance, nib multipliers, highlighter blending, timed
commit, sticky-local ink and cancellation remain host-controlled.

Future eraser/selection/shape migration adds corresponding typed session
operations backed by existing algorithms; do not falsely implement them as
freehand drawing tools. Normalized pose sample type can expose the existing
`PointerSample` fields when a real custom-tool consumer needs them. The ruler
only needs normalized point/gesture/coordinate data.

Interaction claims apply only on host-owned registered overlay hit regions.
Interaction registrations are owned by the passed view binding and their IDs
are scoped to that plugin/view; drawing-tool definitions are plugin-wide.
Host gives modal/UI first priority, then overlay interaction, then modifier/
active-tool routing, with fingers otherwise reserved for navigation. A claim
binds the session until end/cancel; lower-priority consumers cannot see the
same gesture as their own edit. Guide acquisition and material crossing are
deterministic; only one guide wins per drawing gesture. Line directions must
be finite normalized nonzero vectors; radius positive. No arbitrary input
transform that could alter pressure or timestamps.

Overlay scenes use the same host primitives as page decorations but are never
saved/exported. Ruler viewport anchoring intentionally differs from a page
watermark. Host overlays own hit routing/capture; plugins cannot capture global
events directly.

## Page decorations: sufficient for watermark and furniture

```ts
export type PaintPrimitive =
  | {
      kind: "text";
      text: string;
      x: number;
      y: number;
      font: "sans" | "serif" | "times" | "mono" | "verdana" | "trebuchet";
      fontSize: number;
      color: string;
      opacity: number;
      rotation: number;
      align: "left" | "center" | "right";
    }
  | {
      kind: "path";
      points: readonly Point[];
      color: string;
      width: number;
      opacity: number;
      closed: boolean;
    };
export interface PageSnapshot {
  readonly id: PageHandle;
  readonly reference: PageReference;
  readonly revision: number;
  readonly geometry: { readonly width: number; readonly height: number };
  readonly index: number;
  readonly cover: boolean;
}
export interface DecorationService {
  register(
    view: ViewContext,
    spec: {
      id: ContributionId;
      placement: "paper-furniture" | "above-content";
      targets: readonly RenderTarget[];
      revision: () => number;
      build: (page: PageSnapshot) => readonly PaintPrimitive[];
    },
  ): Disposable;
  invalidate(view: ViewContext, id: ContributionId): void;
}
```

Rotation is radians clockwise around `(x,y)`; text font size and path width
are page pixels for page decorations, CSS pixels for viewport overlays.
Host validates, clips and resets alpha/blend/transform state between lists.
Text alignment uses the anchor as the horizontal alignment origin; baseline is
alphabetic. `stabilization` must use existing native slider units/range, proved
at the drawing adapter milestone, not an invented percentage.
Decoration ordering is deterministic by placement then stable contribution ID;
no priority wars or arbitrary insertion between every renderer operation.

`paper-furniture` preserves current header/footer semantics. `above-content`
is replayed above page content, including front images and text. Export
composition must preserve that order across JPEG streaming and vector-backed
PDF overlay paths. Print target is a contract for a future print route; current
code has PDF export, not an independently verified native print subsystem.

Export captures lists, settings revisions and page snapshots before output is
published. If opted-in contribution building fails, fail export clearly; user
may retry with explicit exclusion. Plugin disable cannot leave stale tile
decorations or silently drop captured required export data.

## Document reading and edits (incremental family expansion)

The shipped M7 addition extends the existing `DocumentService` (which already
has bookmark, contents and page-action methods):

```ts
interface DocumentSnapshot {
  readonly version: 1;
  readonly revision: number;
  readonly pages: readonly PageSnapshot[];
}
type DocumentEditIntent =
  | { kind: "bookmark"; page: PageHandle; bookmarked: boolean }
  | { kind: "set-page-title"; page: PageHandle; title: string | null }
  | { kind: "set-page-tab"; page: PageHandle; tabbed: boolean }
  | { kind: "add-page"; after: PageHandle }
  | {
      kind: "add-text";
      page: PageHandle;
      text: string;
      x: number;
      y: number;
      width: number;
      fontSize: number;
      color: string;
    };
interface DocumentService {
  snapshot(view: ViewContext): DocumentSnapshot;
  page(view: ViewContext, id: PageHandle): PageSnapshot;
  inspectPage(view: ViewContext, id: PageHandle): PageInspection;
  commit(
    view: ViewContext,
    request: { label: string; expectedRevision: number; intents: readonly DocumentEditIntent[] },
  ): DocumentEditReceipt;
  undo(view: ViewContext): void;
  redo(view: ViewContext): void;
  subscribe(view: ViewContext, listener: (event: DocumentEvent) => void): Disposable;
}
```

These intents are the initial host-owned boundary, **not the set sufficient to
migrate every feature**. Add image, selection, graph, table,
comments/tasks/links, page-transfer and protection operations with their own
batches. A page insertion currently inherits paper from the preceding page;
template selection remains in the existing `templates` service. Published
intents are declarative values mapped to host commands, never plugin-defined
`apply` callbacks. Core validates the complete batch and rolls back completed
steps on failure. Missing/stale targets are explicit errors. Fast drawing uses
its host pipeline, not this generic edit method. No raw page arrays, file paths
or arbitrary document JSON writes.

## Settings, storage and events

The following remains an early design sketch for a wider event catalogue.
M7 ships document, page and selection notifications through
`DocumentService.subscribe`, with version-1 `DocumentEvent` payloads and
view-scoped automatic disposal; it does not ship the general `EventService`
shown here. M4/M6 storage is implemented through the current `storage` and
`documentStorage` services described above.

```ts
export interface ValueStore<T> {
  readonly value: Readonly<T>;
  readonly revision: number;
  update(value: T, expectedRevision: number): Promise<void>;
  subscribe(changed: () => void): Disposable;
}
export interface GlobalStorage {
  open<T>(key: string, fallback: T, decode: (raw: JsonValue) => T): Promise<ValueStore<T>>;
}
export interface DocumentStorage {
  open<T>(
    view: ViewContext,
    key: string,
    fallback: T,
    decode: (raw: JsonValue) => T,
  ): Promise<ValueStore<T>>;
  setUndoable<T>(view: ViewContext, key: string, value: T, expectedRevision: number): Promise<void>;
}
export interface SettingsService {
  register(spec: {
    id: ContributionId;
    label: string;
    controls: () => readonly Control[];
  }): Disposable;
}
export interface HostEventMap {
  "document.changed": {
    view: ViewHandle;
    revision: number;
    pages: readonly PageHandle[];
    cause: "edit" | "undo" | "redo" | "reload";
  };
  "view.changed": {
    view: ViewHandle;
    reason: "viewport" | "theme" | "active-page";
  };
  "tool.changed": { view: ViewHandle; tool: ContributionId | null };
  "activity.changed": { view: ViewHandle; penDown: boolean; idle: boolean };
  "asset.ready": { asset: string };
}
export interface EventService {
  on<K extends keyof HostEventMap>(name: K, listener: (event: HostEventMap[K]) => void): Disposable;
}
```

Storage keys are plugin-scoped automatically. Host validates size/JSON,
serializes saves, compares revisions, preserves disabled/unknown records and
reports failures. Decoder exceptions retain original data and disable that
store until corrected, rather than overwriting with fallback. Fallback applies
only to an absent record. JSON store types must serialize safely; reject
functions, cyclic objects, bigint and nonfinite values.

Global preset UI writes are not document history. `setUndoable` companion
changes use host-managed persistent history with inert inverse values and
stale-revision guards, separate from synchronous ink batches. See
[CORE_BOUNDARIES](./CORE_BOUNDARIES.md) for copy/move/sync behavior.

Events are typed post-commit observations, not edit hooks or a per-sample bus.
Deliver document changes after indexes/history/invalidation are consistent;
batch affected pages once per commit. Isolate each listener; disconnect on scope
end. Reload is distinguishable from user edits. Asset/viewport invalidation may
coalesce, but edit/history event order cannot be reordered.

## Provider and shared-service contracts (later consumer-backed milestones)

The M8.1 `search` capability is implemented in `src/sdk/search.ts`. Its
document-scoped index provides typed matches, query-term detection and guarded
navigation; the host renders the search dialog and highlights. Search sessions
become stale after a revision, document or plugin lifetime change. Dialogs are
disposed with the document, while `viewLifetime` supports query history until
the view closes. The bundled search plugin owns the command and workflow.

The draft `cloudAi` capability in `src/sdk/cloud-ai.ts` supplies view-scoped
transcription and image-generation jobs. The bundled cloud AI plugin owns the
idle timer, transcription page sequence, and image confirmation/request/placement
sequence. The host selects providers, enforces destination consent, keeps
credentials, renders pages and dialogs, and owns transcript and image writes.
Jobs refuse late work after their view or plugin lifetime ends. Image generation
also requires the host's successful consent check before its request can run.
The original transcription command ID is retained. This capability is still
under development: other cloud workflows have not yet migrated,
and this contract does not authorize loading external executable plugins.

`registerAsk` binds a plugin-created conversation factory to one view. The
plugin owns conversation state and sequencing; the host owns presentation,
consent, page rendering, tools and restricted chat/attachment storage. The
binding is removed with the document view or plugin lifetime, and outstanding
sessions are disposed. The window and sidebar share the same conversation.
The cloud plugin also registers its image-menu contribution through this
capability; the host removes it when the plugin stops and resolves the active
view before invoking it.
Ask tool rounds are sequenced by the plugin through a scoped job. Provider
dialects and validated notebook tool execution remain in the host; the job
rejects overlapping or out-of-order calls.

The draft `audio` capability registers a view-scoped cloud transcriber. Its
job keeps audio bytes, consent and transcript storage in the host while the
plugin sequences confirmation, reading, sending and saving. A stopped plugin
cannot start an upload; a request already in flight can finish saving to its
original destination. On-device transcription also uses a view-scoped job;
the host retains model and speech execution and may finish saving an already
started job.
The plugin also chooses the transcription recording; the host owns and scopes
the picker and rejects a recording removed before selection.
Replay timing and page-follow decisions run in the audio plugin; the host
provides a detached stroke timeline and retains player, input and rendering
control. The binding closes playback and clears rendering hooks on shutdown.
Playback and tap-to-seek choices also use scoped audio jobs; the host keeps
recording lookup and player operations.
The plugin orders the recording list and routes device-transcription
cancellation and transcript opening;
the host retains the speech engine and validates the original recording and view. Recording startup is sequenced by the plugin without deferring the synchronous
microphone request; the host owns and flushes the recorder. Stop and discard
are sequenced by the plugin. Recording removal is also plugin-sequenced, while
the host checks protection and keeps the audio file and undo history intact. A
host fallback saves the recording if
the handler is interrupted. Interrupted discard preserves the saved file.

The draft `selection` capability binds lasso pointer-event and group cut/delete jobs to a view;
the plugin sequences them, including move previews, and selects the starting
mode, completed lasso outcome, tap hit order, enabled category collection and
group transform preview and commit sequencing and group clipboard copying.
`SelectionPasteJob` supplies only the copied bounds, destination geometry and
an overlap query. The selection plugin chooses the placement with the shared
`pastePlacement` helper. The host validates the proposed offset after the
handler returns, mints IDs and records one undoable insertion. The shared
clipboard can still place internal content without the selection plugin.
Native clipboard, Smart Clip and attachment routing stay in the host.

The draft `shape` capability binds preset pointer-event jobs to a view; the
plugin sequences them while the host owns geometry, preview and undo.
The pen's `hold-shape` gesture policy controls draw-and-hold recognition,
including practice mode and plugin shutdown. The host owns the timer,
calibrated samples, recognizer and preview, and rechecks the decision at
recognition and lift. Moving an existing hold re-arms the host timer locally.

The draft `eraser` capability binds a view-scoped dab handler: the plugin
chooses standard, whole-stroke or ruled routing and sequences pointer-event
phases while the host owns calibrated input, swept hit testing, previews and
history. Dab operations expire as soon
as the handler returns.

The draft `notebookImport` capability registers a lifecycle-scoped batch
handler. The built-in plugin sequences picked files, reports per-file progress, selects dropped, system-picked and supported vault files, formats results and sequences result actions through scoped jobs, routes PDF and notebook
conversion, chooses single-file and archive sniff precedence, and decides when
each converted result is saved. It also sequences packed notebooks and package
folders in backups through scoped, ordered host jobs. The host importer requires
these plugin-supplied format and traversal policies. The host owns the
dialog, parsers, staged writes and rollback. Closing the dialog or stopping the
plugin prevents the next operation from starting; retained file jobs cannot
write after the handler ends. PDF insertion preparation is separately bound to
the originating view and closes its dialogs when the plugin stops. The plugin
selects PDF page ranges and sequences insertion; the host validates indices,
controls dialog lifetime and owns attachment writes and history.

The draft `notebookExport` capability binds a PDF export handler to a view.
The plugin selects streaming or vector-preserving composition and owns page
scope, ordering, tap selection, typed page-range parsing, selection summaries, dialog run sequencing, progress messages, saved-file opening and synchronous share
initiation. The host owns rendering, decorations and
storage. Jobs expire with the handler, view or plugin. Progress and presentation workflows remain to be migrated.

```ts
export interface ImportedNotebook {
  readonly data: JsonValue;
  readonly warnings: readonly string[];
  readonly attachments: readonly { name: string; bytes: Uint8Array }[];
}
export interface ImportService {
  register(spec: {
    id: ContributionId;
    accepts: (header: Uint8Array, name: string) => boolean;
    read: (bytes: Uint8Array, signal: AbortSignal) => Promise<ImportedNotebook>;
  }): Disposable;
}
export interface ExportSnapshot {
  readonly pages: readonly PageSnapshot[];
  readonly signal: AbortSignal;
}
export interface ExportService {
  register(spec: {
    id: ContributionId;
    label: string;
    run: (
      snapshot: ExportSnapshot,
      output: {
        write(chunk: Uint8Array): Promise<void>;
      },
    ) => Promise<void>;
  }): Disposable;
}
export interface TemplateService {
  register(spec: {
    id: ContributionId;
    label: string;
    geometry: { width: number; height: number };
    backdrop: JsonValue;
  }): Disposable;
}
export interface AssetService {
  insertImage(
    view: ViewContext,
    bytes: Uint8Array,
    mime: string,
    page: PageHandle,
    bounds: Rect,
  ): Promise<EditReceipt>;
}
export interface JobService {
  run<T>(view: ViewContext, task: (signal: AbortSignal) => Promise<T>): Promise<T>;
}
export interface ConnectionService {
  request(connection: string, payload: JsonValue, signal: AbortSignal): Promise<JsonValue>;
}
export interface SharedServiceRegistry {
  provide<T>(id: ContributionId, api: string, value: T): Disposable;
  acquire<T>(id: ContributionId, api: string): { value: T; lifetime: AbortSignal };
}
```

These sketches expose unresolved specialization explicitly:

- Import result must become a validated SDK DTO equivalent to current
  `ImportResult`, not arbitrary `JsonValue` passed into the document. Host owns
  sniff precedence/ambiguity UI, archive/PDF budgets, parser jobs, path checks,
  attachment relinking, writes/rollback and per-notebook warning summaries.
- PDF export needs public host composition/source services, not source PDF.js
  or private Renderer imports. `output` is a bounded staged writer and the host
  owns final file/rename/share/cleanup. Add its detailed descriptor at that batch.
- Template backdrop accepts only current validated supported representations.
  New arbitrary backdrop kind/codec registration is deferred.
- `jobs.run` is cancellation/epoch ownership, not worker isolation for arbitrary
  functions. Recognition gets a typed provider job/data contract based on
  existing `recognition/provider.ts`, with explicit result validation.
- Connections use configured opaque host connections with existing consent,
  endpoints/size limits and secrets. Audio/camera/clipboard need gesture tokens
  from host UI; they are not implied by the generic image method.
- Shared service generic types are authoring convenience, not runtime proof.
  Freeze concrete public recognition/calculator service contracts before use;
  host checks API/dependency/capabilities and lifetime. No untyped topic bus or
  private instance exchange. Defer this registry until math/search actually
  require cross-plugin reading.

The broad catalogue is a migration specification, **not an instruction to
implement every interface in the first SDK batch**.

## Developer docs and test utilities

Ship a fake host/view clock, immutable fixture reader, counting resource scopes,
injected failure/permission/stale-epoch scenarios, drawing stream driver and
recording page-paint sink. Reuse current Obsidian fake, pointer controller rig,
real-ink fixtures, model goldens and renderer draw log. New tests import the SDK
only; do not build them with `Object.create(InkSurface.prototype)` or private
toolbar methods, although existing characterization tests remain unchanged.

Documentation must explain first plugin setup, manifests/capabilities,
settings migrations, lifecycle/disposal, UI controls, coordinates/units,
render targets/export, supported edit intents, compatibility/deprecations,
error codes, performance/mobile constraints, licensing and testing.

Acceptance: build/test a watermark that imports only SDK types/services plus
its own pure helpers, with no core or built-in edits. SDK host conformance and
real device tests are separate gates from headless example-plugin tests.
