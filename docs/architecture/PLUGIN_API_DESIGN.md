# Consumer-derived extension API design

## Approach and common guarantees

Use existing seams, then add only capabilities required by migrated consumers
or the three reference plugins. Interfaces are defined in
[PLUGIN_SDK_SPEC](./PLUGIN_SDK_SPEC.md); lifecycle details are in
[PLUGIN_LIFECYCLE](./PLUGIN_LIFECYCLE.md). Implementation status is recorded
in [PLUGIN_SDK_SPEC](./PLUGIN_SDK_SPEC.md).

All APIs share these rules:

- Registration is namespaced, staged during activation, returns an idempotent
  disposer and is automatically owned by the calling scope.
- Capabilities are checked when acquired **and when invoked**. They are host
  API permissions, not a JavaScript sandbox.
- Bad data rejects with `InvalidInput`; unavailable services with `Unsupported`
  or `DependencyUnavailable`; old view/document generations with `StaleContext`.
  Async cancellations differ from failures. Callback errors are diagnosed,
  isolated and never turned into success-shaped defaults.
- New behavior is compatible only within the advertised SDK range. Contribution
  IDs, command aliases, error codes, units and event order become contracts.
  A setting schema version never stands in for an SDK or notebook version.
- Host-managed resources disappear on contribution/view/plugin removal.
  Completed document edits and stored data remain.

## M4.5: toolbar expansion and consumer inventory

The required replacement for the Intelligent Strip is a host-owned expansion
attached to the activating item. Plugins supply their options and controls
through the public SDK; they do not supply a separate menu renderer. The host
owns layout, animation, focus, accessibility, input routing and cleanup.
This is a target design, **not an implementation or a parity claim**.
The experimental item-attached mount preserves the invoking control for
overflow and custom submenu actions, including nested expansions. The legacy
presentation paths have not been removed, and this is not a full feature-parity
claim.

The page-thumbnail action menu now uses the shared expansion rather than an
Obsidian native menu, so its invoking entry remains mounted while a child page
or cover picker is open. This intentionally changes that menu's presentation.

For a standalone toolbar item, its expansion connects visually to that item.
For an item in a user-created group, the same expansion mechanism connects to
the active item while retaining the group's identity, appearance and item
states. It must not cover adjacent toolbar items. The host must constrain and
scroll content when space is limited, allowing upward expansion when there is
insufficient room below. An action originating from a page or sidebar control
uses the same expansion attached to that control. The host must support mouse,
keyboard, touch and stylus. Expanded state, focus restoration, dismissal,
nested navigation and disposal need regression tests. Existing layout IDs and
saved positions remain unchanged.

The current presentation has these consumers, all requiring a parity
comparison before its removal:

| Consumer                  | Current presentation and behavior to retain                                                                                                                                                      |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Pen and highlighter       | The bundled pen plugin supplies colour hue/swatches, held favourites, theme ink, pen types, widths, auto-shape, saved pens, stabilization and gestures.                                          |
| Eraser                    | The bundled eraser plugin supplies all three modes, quick sizes, slider, reset, presets and erase filters; host retains editing and settings.                                                    |
| Shapes and tables         | The bundled shape plugin supplies shapes, connectors, colour, fill/line/corners/arrowhead style, table dimensions and header.                                                                    |
| Selection                 | The bundled selection plugin supplies the four existing lasso mode cards; hit testing, selection operations and settings remain host-owned.                                                      |
| Laser                     | The bundled laser plugin supplies the informational note; the host retains the fading, unsaved trail and input.                                                                                  |
| Text                      | The bundled text plugin supplies presets, colour, size preview, fonts, formatting, alignment, spacing, lists, fill, border, pin and delete through the host text service.                        |
| Ruler                     | The bundled ruler plugin supplies type, theme, unit, snapping and hide controls; its host-owned instrument retains gestures and saved settings.                                                  |
| Custom submenu and More   | User-defined groups and submenus, overflow actions, customization and nested levels unfolding inline.                                                                                            |
| AI and math symbols       | Plugin-owned assistance sections, availability reasons and switches; the insertion plugin supplies symbol tap/drag, practice and optional movable-window actions.                                |
| Add page and cover        | Plugin-owned page actions and toolbar menus supply insertion position, current/recent previews, full templates, cover design groups and colours. Actual page-control invokers anchor expansions. |
| Stickers and sticky notes | The stickers plugin draws its own gallery/favourites and sticky-note type/colour/opacity panels in host mounts and fills the radial quick palettes; the host saves and places pictures.          |
| Image and PDF             | The insertion plugin supplies dynamic image sources and separate PDF file/vault choices; host file pickers still start synchronously from the gesture.                                           |
| Reference pen             | SDK tool options, currently routed through the same strip detail.                                                                                                                                |

All production option definitions now use SDK plugins and host-rendered controls.
The `pickers` capability supplies validated host operations and immutable menu
snapshots; `assistance` exposes only currently available, configured AI actions.
Page actions may declare `menu` instead of `run`; the host mounts their controls
at the actual sidebar action without exposing DOM elements to the plugin.
Template/cover previews are host-produced PNGs with opaque choice IDs, not
mutable notebook backdrop objects. The stickers plugin's gallery runs in a
host mount, including held favourites and cleanup, over the `content` and
`preferences` services. Symbol menus retain tap/drag,
keyboard insertion and practice, with an explicit pop-out for the movable,
minimisable window and its existing saved placement. Calculator windows are unchanged.
M4.5c removed `openIntelligentTool`/`closeIntelligentTool`, the obsolete popup
classes and the strip-only geometry and styles. Toolbar expansion is the only
menu presentation.

The current-page bookmark entry in More and the sidebar's bookmark action and
ribbon are provided by the `page-bookmarks` plugin through the public document
service, with the saved toolbar ID retained. Sidebar actions resolve an opaque
page identity when opened and refuse stale documents or changed page positions.
The `page-links` plugin contributes both current-page and sidebar copy-link
actions, including in protected notebooks. The `page-tabs` plugin contributes
the sidebar's undoable add/remove tab action, and `page-clearing` contributes
the existing clear-strokes action. Clearing targets the page object, even
when stored page IDs repeat. `page-order` and `page-structure` contribute
the existing move, duplicate and delete actions through undoable document
operations. `page-contents` owns page-title and heading actions and uses the host's
existing contents dialog, with view-bound cleanup; the Contents tab's entry controls
open their actions at the invoking control. Heading handles identify the original
heading object and are rechecked before editing. Page insertion, template and
cover actions are provided by the page-template plugin. The host composes the
page menu and resolves each action's actual invocation control.

The bundled pen plugin owns the pen/highlighter menu using a view-scoped `pen`
service and host-rendered controls. The host retains input, the existing pen
settings and presets, and the drawing pipeline; disabling the plugin removes
its toolbar contribution and stops the active pen. The bundled shape plugin
owns shape and table options through the view-scoped `shape` service; the host
retains geometry, table construction, settings and notebook editing. The bundled
text plugin owns all text menu definitions through the view-scoped `text`
service; host editing preserves default-key normalization, selection and undo.
The size slider previews without undo and commits once on release; cleanup
restores unfinished previews even if the plugin fails. SDK controls retain
the text colour/font/style indicators and multi-change formatting and border menus.
Target and undo updates refresh controls without replacing their invocation anchors.
The toolbar owns custom submenu and More layout. The ruler plugin supplies its
menu through the SDK; the host retains the existing instrument implementation.
SDK menus mount on their own expansion surface (`is-plugin-expansion`) and
share the tool-expansion detail markup and styling (`is-tool-expansion`). The lasso mode
cards and laser note are also plugin-defined; their gestures and actions remain in the host.
The eraser plugin supplies its mode entries and size/filter menus through the
public SDK; erasing, undo and persisted settings remain host-owned.
The assistance, insertion, stickers and page-template plugins own AI,
math-symbol, add-page, cover, sticker, sticky-note and image/PDF menu definitions through
public SDK services. The view retains the actual host operations and full dialogs.
The reference pen uses the SDK but is mounted through the same toolbar
presentation. `floating-window.ts` also detects the legacy strip class to
disable window dragging and resizing when embedded; removing that dependency
requires preserving its embedded behavior.

The toolbar also owns collapse/reopen on tool selection, keyboard-fit behavior,
active/hover/disabled states, press feedback, dismissal on drawing, theme and
orientation-specific positioning. Existing renderers and option behavior must
remain available until equivalent replacement behavior is verified. Individual
feature migrations require a capability, settings, shortcut, input,
persistence and document-dependency inventory and explicit parity tests; a
reference plugin is not evidence that a built-in feature is complete.

M4.5 regression gates must cover:

- Standalone and grouped items, including overflow and additional strips:
  active, hover, disabled and expanded states; no overlap with neighbours.
- Placement and scrolling at each viewport edge, including the approved
  upward fallback and expansions from page/sidebar controls.
- Nested controls unfolding inline, Escape, outside dismissal, keyboard navigation,
  focus restoration and editing without blurring an active text box.
- Changing tools, editing a layout, closing or replacing a view, plugin
  disable/reload and failure: close the expansion and release its resources.
- The controls and workflows in the inventory above, compared against the
  existing implementation; document and settings effects must match.
- Mouse, touch and stylus operation on real devices, including constrained
  mobile viewports. Automated DOM tests alone do not prove this gate.

## Extension-point matrix

Each row is justified by an existing consumer, except the watermark-specific
validation case, which also builds on existing furniture rendering.

| API / public interface                                                          | Real consumer / existing seam                                                               | Responsibility and boundary                                                      | Capability                                             | Lifecycle, errors and compatibility                                                                                                        |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Manifest/activation: `FineNotesPlugin`, `PluginContext`                         | `main.ts` Obsidian onload registrations; image menu has registration disposal               | Describe/load a bundled feature; stage contributions; bind each view             | Manifest-declared services                             | Activation reject unwinds; dependency/API mismatch blocks before execution; fresh instance for reload                                      |
| Toolbar items: `UiService.toolbar`, `ToolbarContribution`                       | `toolbar-items.ts:28`; `toolbar.ts:1250`; AI/images/ruler/calculator/pen                    | Host renders and persists placements; plugin references tool/command only        | ui                                                     | Unknown plugin layout entries preserved dormant, not dropped; legacy aliases centrally owned; no global DOM                                |
| Nested menus/options: `Control`, `UiService.options`                            | `Toolbar.buildOptions`, `openPopover`, `openPluginPopover` in `toolbar.ts`                  | Host controls, shared picker/width previews, inline detail/Back                  | ui                                                     | Mount scope disposed before replacement; callback errors restore displayed persisted values; existing strip/hover/collapse behavior pinned |
| Selectable drawing tool: `DrawingTool`, `ToolService`                           | Pen/highlighter settings and surface `gestureOf`                                            | Plugin chooses recipe/options; host normalizes, previews and commits             | tools + document.edit; associated settings/storage     | Capture settings on pen-down; disable cancels uncommitted work; core stored `Tool` is not runtime plugin ID                                |
| Input/overlay interaction: `registerInteraction`, `InteractionEvent`            | Ruler drag/pinch/wheel; graph exploration; selection/crop                                   | Exclusive interaction on host-owned hit regions, after modal priority            | tools, overlays                                        | One captured session; explicit cancel reasons; normalized points only; no general raw-pointer subscription                                 |
| Coordinates: `CoordinateService`                                                | `InkSurface.pagePointAtClient`, `visiblePageRect`, ruler calibration                        | Page/client conversions and visibility, no layout internals                      | coordinates                                            | Invalid/missing handle rejects; no viewport-dependent stored geometry; positive scale and rounding behavior characterized                  |
| Transient overlays: `OverlayService`, `Guide`                                   | Ruler, laser trail, selection marks/crop, comment markers                                   | Host surface/clipping/capture and declarative primitives                         | overlays                                               | Remove capture/listeners/scenes on close; guide/material failure cancels interaction; no export unless separate permanent decoration       |
| Persistent-looking page layers: `DecorationService`                             | `paintFurniture`/headers/page numbers; watermark prototype                                  | Cache page-relative scene by revision and compose targets consistently           | page.decorations, document.read                        | Deterministic order, no plugin canvases/per-frame async; invalid data rejected; export inclusion failure aborts output                     |
| Read pages: `DocumentReader`                                                    | Search, AI rendering, page sidebar, tool placement                                          | Bounded immutable snapshots and stable scoped handles                            | document.read                                          | Revisions/epochs on each snapshot; detailed element snapshots added with first migrating consumer, not live models                         |
| Edit/undo/page operations: `DocumentEditor`, `EditIntent`                       | `InkSurface.applyCommand`; page/text/comment/table/image commands and Ask executor          | Validate declarative intents; host command/history/invalidation/save             | document.edit                                          | Prepare before apply; multi-edit rollback proved by failure tests; preserve exact inverses and fast stroke path                            |
| Commands/shortcuts: `CommandService`                                            | `main.ts` commands; surface/notebook keys, saved-pen bindings                               | Register actions/availability; host focus/modifier/shortcut routing              | commands                                               | Preserve Obsidian IDs and single-key precedence; unload unregisters; collisions reject instead of replacing a hotkey                       |
| Context menu/selection actions: `UiService.contextAction`                       | `selection-bar-model.ts`, surface actions, explorer PDF action, image-menu entries          | Contribute target-specific action metadata to existing host renderer             | ui, commands; edit/files if used                       | Availability checked against current target; destructive confirmation; a stale selection must not act on a new document                    |
| Settings: `SettingsService`                                                     | Obsidian setting groups; note settings; pen/ruler presets                                   | Contribute host form controls; validate values through scoped stores             | settings, ui                                           | Retain group/search/section preferences; validation/storage failure visible; no replacement of entire settings object                      |
| Plugin storage: `GlobalStorage`, `DocumentStorage`                              | Presets/calculator local data; existing per-note text sidecars; watermark override          | Namespaced versioned JSON; host ordered/CAS writes and companion management      | storage.global / storage.document                      | Disabled/unknown data preserved; corrupt values not overwritten; document override new-file/sync behavior documented separately            |
| Dialogs/panels/specialized mounts: `UiService`                                  | Confirm/shortcuts/new notebook/scan/Ask/calculator                                          | Host shell, focus, keyboard fit and lifecycle; specialized body only when needed | ui                                                     | No floating tool options; close aborts owned work and restores focus; existing renderer retained behind adapter                            |
| Import/export providers: `ImportService`, `ExportService`                       | Current sniffing importer; PDF export/streaming writer                                      | Provider conversion/job; host file staging, validation, composition and output   | files.import / files.export; assets/jobs               | Cancellation/failure cleans only own output; exact format/fidelity and PDF blend ordering; provider DTO specialization gated               |
| Background/template catalogues: `TemplateService`                               | `TEMPLATE_SECTIONS`, covers, generated paper and vault library                              | Offer supported host backdrop/geometry; provider UI is separate                  | templates                                              | Legacy IDs/painters remain core; unknown custom codecs not admitted; async assets outside paint callback                                   |
| Events: `HostEventMap`, `EventService`                                          | Surface onChange/onStatus/onPen; asset readiness; update subscriptions                      | Post-commit observations, viewport/idle invalidation                             | events                                                 | Ordered edits, coalesced display updates; one listener error cannot break others; never per-sample event bus                               |
| Plugin communication: `SharedServiceRegistry`                                   | Math selection -> handwriting reader; search/word check -> recognition; calculator -> graph | Typed versioned public service acquisition, not internal object exchange         | services + consumer's underlying read/jobs permissions | Required provider lifetime invalidation; explicit unavailable status; implement only when first coherent cross-plugin consumer migrates    |
| Safe assets/jobs/connections: `AssetService`, `JobService`, `ConnectionService` | Images/PDF caches; background reading/model downloads; cloud AI/audio                       | Host bounded resources, request consent, opaque connection secrets               | assets/jobs/connections plus operation gates           | Rebind/abort checks at completion; gesture-bound capture; no native/vault handles or credentials exposed                                   |

## Reference A: pen plugin

Purpose: prove public tool/toolbar/options/preset contracts while leaving the
calibrated drawing engine on the host. Do not reimplement pressure/coalescing/
timing/nib algorithms in the plugin. The recipe's stroke commits must produce
the same bytes and wet/dry continuity as existing code.

Documented prototype (plugin-local validator and control builders are plain
functions, not special core APIs):

```ts
interface PenPreset {
  type: InkSettings["penType"];
  color: string;
  widthMm: number;
}
interface PenPreferences {
  schemaVersion: 1;
  selected: number;
  presets: PenPreset[];
}
declare const defaultPenPreferences: PenPreferences;
declare function decodePenPreferences(value: JsonValue): PenPreferences;
declare function penControls(
  store: ValueStore<PenPreferences>,
  mount: MountContext,
): readonly Control[];

export const referencePen: FineNotesPlugin = {
  manifest: {
    id: "reference-pen",
    name: "Reference pen",
    version: "0.1.0",
    api: "^0.1.0",
    capabilities: ["ui", "tools", "document.edit", "storage.global"],
  },
  async activate(context) {
    const ui = context.service("ui");
    const tools = context.service("tools");
    const store = await context
      .service("storage.global")
      .open("presets", defaultPenPreferences, decodePenPreferences);
    tools.registerDrawing({
      id: "reference-pen/write",
      create: () => ({
        settings: () => {
          const preset = store.value.presets[store.value.selected];
          return {
            ink: preset.type === "highlighter" ? "highlighter" : "pen",
            penType: preset.type,
            color: preset.color,
            widthMm: preset.widthMm,
            pressure: preset.type === "fountain" || preset.type === "brush",
            stabilization: 0,
            holdToSnap: true,
            autoShape: false,
          };
        },
        options: (mount) => {
          mount.resources.add(store.subscribe(() => mount.invalidate()));
          return penControls(store, mount);
        },
      }),
    });
    ui.toolbar({
      id: "reference-pen/button",
      label: "Pen",
      icon: "pen-tool",
      action: { tool: "reference-pen/write" },
    });
  },
};
```

`penControls` returns a group containing preset and pen-type selection, shared
color picker and width control with `unit: "mm"`, plus deeper preset-edit
groups. Changes validate selection/preset counts and use `store.update` with
its revision; host dispatch displays failures. The validator guarantees a
nonempty list and valid selected index before settings can be requested.
Reference simplicity (zero stabilization and basic pressure choice) is **not**
permission to drop existing pen preferences during migration. Built-in pen adds
all current gestures, inks, stabilization, saved slots and aliases through the
same contract and expanded host recipe.

Tests to design: toolbar selects tool; nested Back works; colors and width
update preset; reload restores values; coalesced/zero-pressure/pose stream
parity; brush/calligraphy/highlighter differences; disable mid-draft; no pen
plugin leaves navigation only. No global raw stylus listener in plugin.

## Reference B: ruler plugin

Ruler is an **accessory alongside a pen**, not a replacement freehand tool.
Requiring it to become the selected pen would break current use. Activation
has a toggle command and opens its options; overlay interaction runs only while
the accessory is enabled.

```ts
interface InstrumentState {
  position: Point;
  angle: number;
  scale: number;
  kind: "ruler" | "triangle" | "protractor";
}
declare function instrumentScene(
  state: InstrumentState,
  pageScale: number,
): readonly PaintPrimitive[];
declare function materialHit(state: InstrumentState, client: Point): boolean;
declare function materialCrosses(state: InstrumentState, a: Point, b: Point): boolean;
declare function guideAt(state: InstrumentState, client: Point): Guide | null;
declare function updateInstrument(state: InstrumentState, event: InteractionEvent): void;

function mountInstrument(context: PluginContext, view: ViewContext): Disposable {
  const overlays = context.service("overlays");
  const tools = context.service("tools");
  const coordinates = context.service("coordinates");
  const pages = context.service("document.read");
  const state: InstrumentState = {
    position: { x: 200, y: 200 },
    angle: (-8 * Math.PI) / 180,
    scale: 1,
    kind: "ruler",
  };
  const interaction = tools.registerInteraction(view, {
    id: "reference-ruler/move",
    create: () => ({
      start: (event) => materialHit(state, event.client),
      update: (event) => {
        updateInstrument(state, event);
        overlays.invalidate(view, "reference-ruler/instrument");
      },
    }),
  });
  const overlay = overlays.register(view, {
    id: "reference-ruler/instrument",
    space: "viewport",
    interaction: "reference-ruler/move",
    scene: () => {
      const page = pages
        .pages(view)
        .find((candidate) => coordinates.visiblePageRect(view, candidate.id) !== null);
      return page ? instrumentScene(state, coordinates.pageScale(view, page.id)) : [];
    },
    materialHit: (point) => materialHit(state, point),
    materialCrosses: (a, b) => materialCrosses(state, a, b),
    guideAt: (point) => guideAt(state, point),
  });
  return {
    dispose() {
      overlay.dispose();
      interaction.dispose();
    },
  };
}
```

The sketch exposes a needed rule: interaction definitions belong to **view
bindings**, so duplicate IDs across separate views must be scoped by the host.
Plugin-wide contributions are globally unique; view-bound interaction IDs are
unique within that plugin/view. Host routing normalizes pinch/rotation/wheel
gestures before `updateInstrument`; `InteractionEvent` needs a discriminated
gesture extension for scale/rotation/wheel at the ruler milestone. Do not
pretend pointer points alone implement all existing instrument gestures.

Reuse current pure line/arc projection and markings algorithms as public/shared
helpers; drawing projection and material-crossing enforcement are host-owned.
The host snapshots a client-space guide and converts projected points into the
gesture's page coordinates without changing time/pressure/pose.

Prototype tests: client/page inverse under vertical/horizontal layouts and
zoom; line/arc projection; material crossings between sparse samples; hollow
protractor remains writable; touch pinch/wheel priority; mm ticks unchanged by
zoom; explicit toggle/close cleanup; disable during drag. A host-created
specialized instrument shell may reuse current visual styling; no ruler-only
branch in the core, only generic overlay/guide behavior.

## Reference C: watermark plugin

This is the independent-extension test: no special core ID, no private surface/
renderer/export import, no new stored ink type, no added watermark text box on
each page.

Configuration: enabled flag; text (example `"ENTWURF"`); all or selected stable
page references; relative anchor `(0..1, 0..1)`; rotation; supported font/font size;
color/opacity; independent export/print inclusion. Default is disabled; once
enabled, screen/thumbnail only. Settings are global with an optional per-document
override. Selected pages require document scope; global defaults always mean
all pages, never IDs belonging to another notebook.

```ts
interface WatermarkSettings {
  enabled: boolean;
  text: string;
  pages: "all" | PageReference[];
  x: number;
  y: number;
  rotation: number;
  font: "sans" | "serif" | "times" | "mono" | "verdana" | "trebuchet";
  fontSize: number;
  color: string;
  opacity: number;
  includeExport: boolean;
  includePrint: boolean;
}
function watermarkScene(
  page: PageSnapshot,
  settings: Readonly<WatermarkSettings>,
): readonly PaintPrimitive[] {
  if (!settings.enabled) return [];
  if (settings.pages !== "all" && !settings.pages.includes(page.reference)) return [];
  return [
    {
      kind: "text",
      text: settings.text,
      x: page.geometry.width * settings.x,
      y: page.geometry.height * settings.y,
      rotation: settings.rotation,
      font: settings.font,
      fontSize: settings.fontSize,
      color: settings.color,
      opacity: settings.opacity,
      align: "center",
    },
  ];
}
function watermarkTargets(settings: Readonly<WatermarkSettings>): RenderTarget[] {
  return [
    "screen",
    "thumbnail",
    ...(settings.includeExport ? ["export" as const] : []),
    ...(settings.includePrint ? ["print" as const] : []),
  ];
}
function mountWatermark(
  context: PluginContext,
  view: ViewContext,
  global: ValueStore<WatermarkSettings>,
  document: ValueStore<WatermarkSettings | null>,
): Disposable {
  const decorations = context.service("page.decorations");
  let layer: Disposable | null = null;
  const settings = () => document.value ?? global.value;
  const rebuild = () => {
    layer?.dispose();
    layer = decorations.register(view, {
      id: "reference-watermark/text",
      placement: "above-content",
      targets: watermarkTargets(settings()),
      revision: () => global.revision + document.revision,
      build: (page) => watermarkScene(page, settings()),
    });
  };
  const globalChanges = global.subscribe(rebuild);
  const documentChanges = document.subscribe(rebuild);
  rebuild();
  return {
    dispose() {
      documentChanges.dispose();
      globalChanges.dispose();
      layer?.dispose();
    },
  };
}
```

Open stores during activation/view binding with strict local decoders; register
a toolbar command and settings/dialog controls via public commands/UI/settings.
`null` document value means inherit global. Per-document change is undoable
through `DocumentStorage.setUndoable`; global defaults use ordinary settings
save. Remove an override explicitly instead of silently overwriting it.

Decoders reject nonfinite/range-invalid values, unsupported fonts, invalid
page reference tokens and over-budget strings. Deleted selections are retained
as explicitly unresolved, not discarded or decoded as corruption. No HTML/markdown interpretation.
Migration handles stable page references and revision tokens; `revision` in
this sketch is for invalidation, not a substitute for the host's complete
plugin/document/page/target cache key.

Re-registering targets must remove old resource accounting, tile/preview
invalidation and callback closures immediately; it must not accumulate
disposed registration records in a long-lived scope.

Validation matrix:

| Case                                                         | Expected outcome                                                                                      |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| All/selected pages, mixed portrait/landscape/custom geometry | Exactly one list for each selected page; no viewport-derived stored coordinates                       |
| 0.5x, 1x, 2x, 8x; horizontal layout, scroll, DPR 1/2/3       | Text anchor/font/rotation/opacity follow host page transform; no double scaling                       |
| Settings edit/undo/redo/reopen/global inheritance            | Same effective values; ordered persistence; corrupt/conflicting companion is reported                 |
| Default screen-only                                          | Visible page/thumbnail; omitted from ordinary and vector-backed PDF output                            |
| Opt-in export                                                | Included once above content in both PDF paths; highlighter multiply remains unchanged                 |
| Export snapshot while settings change/plugin disables        | Snapshot remains consistent, or cancellation reported; never silently missing required layer          |
| Missing/unsupported font/source or layer failure             | Explicit failure before final export file; no lossy success                                           |
| Print target                                                 | Contract scenario only until real print path exists; no claim native print works now                  |
| Enable/disable/reload, page delete/copy/transfer             | No stale layer/ID/resource; companion ownership behavior follows documented rules                     |
| Independent extension                                        | Test imports SDK and local helpers only; installing built example needs no core/built-in source edits |

## Weaknesses exposed by the prototypes

1. Static toolbar/tool unions cannot accept plugin IDs, and current normalization
   drops unknown items. Add a runtime catalogue plus lossless dormant layout
   entries, not `string as ToolbarItemId`.
2. Drawing needs a host recipe/session API; public `applyCommand` would lose the
   incremental commit path and allow corrupt edits.
3. Ruler needs accessory lifetimes, view-scoped interaction IDs, material
   crossings, line/arc guides, and normalized transform gestures. A generic
   pointer callback is insufficient.
4. Watermark needs permanent target-aware page decorations and shared export
   composition, not only transient overlays or DOM.
5. Per-document settings are not supported by current serializer; companion
   persistence needs explicit sync/move/history semantics.
6. Current fake/prototype tests are useful characterization but not SDK
   conformance. Actual adapter resource counts and device baselines are gates.

This design intentionally leaves specialized provider DTOs, full edit families,
instrument visuals/gesture unions and native print binding for their milestone.
They are specified acceptance work, not hidden implemented functionality.
