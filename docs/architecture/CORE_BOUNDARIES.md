# FineNotes Core boundaries

## Decision

Keep a small **set of responsibilities**, not an artificially tiny file count.
Stored content codecs, calibrated ink, bounded caches and Obsidian integration
are legitimate core code. Feature workflows and their controls are plugins.
Pure algorithms shared by several consumers are libraries, not services
registered through a dependency-injection container.

```mermaid
flowchart TB
  O[Obsidian Plugin / Vault / Workspace] --> B[Host bridge]
  B --> C[FineNotes Core]
  C --> D[Document sessions / commands / history / save guards]
  C --> I[Input arbitration / calibration / coordinates]
  C --> R[Rendering / tiles / assets / export composition]
  C --> U[UI shells / contribution registry / lifecycle scopes]
  C --> S[Storage / consent / secrets / background jobs]
  P[Built-in feature plugins] --> SDK[Public Plugin SDK]
  E[Reference plugins] --> SDK
  SDK --> C
  P --> L[Pure shared libraries]
  C --> L
```

There is one-way feature-to-SDK-to-host dependency. The host discovers bundled
plugins in an explicit composition file. Core must not import feature
implementations to branch on their IDs. Built-ins use the same registrations
and capability checks; only migration adapters may translate legacy calls.

## Ownership

| Concern       | Core owns                                                                                                              | Feature plugin may do                                                          | Forbidden public access                                                                  |
| ------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Documents     | Validated sessions, stable handles/revisions, invariants, ID allocation, locked/read-only/held-load enforcement        | Read bounded immutable snapshots; submit typed edit intents                    | Live `InkDocument`, mutable arrays, arbitrary `Command.apply`/`invert`                   |
| Undo/redo     | Command construction, exact inverse data, grouping, redo branch, offscreen navigation, indexes/invalidation            | Request an edit/undo through host; build UI previews                           | Own undo stack for notebook content; retain plugin closures in historical commands       |
| Persistence   | Existing serializer, managed Markdown markers, ordering, worker epochs, file identity and saves                        | Scoped settings/companion values, attachment requests                          | Raw vault adapter, payload/frontmatter replacement, changing user prose                  |
| Rendering     | Canvas allocation/transforms/clipping/DPR, wet/dry order, tiles/LRU, all existing element painters                     | Return small validated display lists; register supported page decorations      | Live Canvas/Renderer, unlimited layers/caches, per-frame I/O, arbitrary canvas mutations |
| Input         | Capture, palm rejection, browser quirks, coalescing, pressure fallback/pose, modifiers, gestures/focus                 | Register a tool recipe or exclusive normalized interaction in its host surface | Global raw pointer listeners, replace browser routing, steal fingers from navigation     |
| UI            | Intelligent Strip/detail Back, dialogs/panels, responsive layout, theme/contrast, focus/IME, touch/keyboard activation | Contribute declarative controls and scoped specialized content                 | Private Toolbar DOM/state, own floating tool-option popouts                              |
| Assets/jobs   | Attachment naming/paths, staging/rollback, PDF.js/cache, worker pools, consent/secrets                                 | Use narrow cancellable services                                                | Direct secret reads, Node/Electron dependencies in mobile feature code                   |
| Feature state | Selected tool/selection/overlay arbitration in a view; plugin enablement in host                                       | Own private algorithm/draft/options state, with view scope                     | Single shared global tool object mutated by several plugins                              |

## Existing representations must remain host-readable

The current schema has fixed `Tool`, `ShapeKind`, `Ruling`, image/text/table/
graph/sticky/recording structures (`model/document.ts:21,149,324,421,484,567,715`).
Do not merely replace these unions with arbitrary strings: serialization
currently normalizes unknown values. New registered toolbar/tool IDs are runtime
identities; persisted ink still uses supported host representations.

Initial SDK features can emit supported strokes/text/images/tables/graphs,
existing papers, and non-destructive text/path decorations. That is enough for
the requested watermark without a custom element type. A future plugin-defined
persisted element codec would require unknown-data preservation, safe fallback
rendering, export/selection semantics and a separate schema contract. It is
deliberately not part of this pass.

Disabling a plugin unregisters editors, commands and overlays, not saved data or
core codecs. Rendering a notebook without the pen plugin still shows its ink.
If no drawing tool is enabled, the core routes navigation only; it never
silently re-enables the pen or draws under a retired tool.

## Coordinate and rendering boundaries

Current pipeline: client CSS pixels -> layout -> page-local coordinates ->
device pixels at render time. Geometry is intrinsic and never viewport-derived
(`ink-surface.ts:4918`; `renderer.ts:1`; `tile-grid.ts:23`).

- Pointer gesture binds to a page handle for its lifetime; page removal/reload
  ends it. Ruler uses a viewport anchor but page-calibrated linear markings.
- Guides are generic finite line/arc geometry, copied at gesture start. They
  cannot change pressure/time/pose. The host checks material crossings.
- Permanent decorations are composed in page coordinates at named positions in
  the existing paint order. Ruler/laser/selection UI are transient overlays,
  not permanent page content.
- Page decoration output is computed on relevant page/settings revisions,
  cached by host and replayed for tiles/previews/export. No callback per point
  or full-page plugin canvas. Watermark zoom scales the same geometry rather
  than recalculating font size from window dimensions.
- Preserve current image/table/graph/ink/front-image/text ordering and distinct
  PDF highlighter multiply layers. A PDF-only exporter hook would miss ordinary
  streaming output and thumbnails; a DOM-only watermark would miss exports.

## Persistence decision

Existing document/settings keys, marker names, suffixes and encoder bytes stay
unchanged. Current historical schema v3 page-per-file proposals are out of scope.

Plugin-global values are namespaced under a **new additive** settings map while
legacy built-ins initially use key-specific compatibility adapters. The host
preserves unknown plugin records and disabled contributions instead of passing
them through the current closed `toolbarItemsOf` catalogue.

Per-document plugin values use an opt-in companion file, initially a draft
convention `<note basename>.fnplugins.json`, beside the note, never dot-prefixed.
Do not create it just by opening a notebook. Envelope:

```ts
interface DocumentPluginFile {
  format: 1;
  revision: number;
  plugins: Record<string, { schemaVersion: number; value: JsonValue }>;
}
```

The host serializes compare-and-set writes; preserves other plugin records;
renames/moves/copies companion files with the notebook; keeps persistent page
references distinct from generation-bound handles; and reports conflicts/corrupt data explicitly.
Existing note without a companion has no per-document override.

This is new auxiliary persistence, **not guaranteed atomic with a note file or
between syncing devices**. Initial per-document settings edits touch the
companion only. No SDK batch may mix ink edits and companion writes until
recoverable cross-file coordination is implemented. Host history for companion
settings stores inert before/after values and refuses stale revisions; it must
not pretend an asynchronous write is a synchronous `Command`.

Copying a whole notebook copies its companion. Page-only transfer does not
copy document-global settings; it remaps selected-page references only where a
specific contribution declares that behavior. Watermark selection uses current
document-scoped persistent references, not transient handles or bare global IDs; duplicate/import ambiguity is a
characterization gate.

## Rejected abstractions

- No service locator exposing `App`, no general command with executable plugin
  inverses, no all-purpose message bus, no class hierarchy for every tool.
- No plugin per swatch, shape, parser primitive or toolbar spacer.
- No new framework, renderer, storage format, worker-per-plugin or full document
  clone on each input sample.
- No capability claim that same-process JavaScript is sandboxed.
- No automatic adoption of an old quality-roadmap item's "completed" status as
  proof of current mobile validation.

## Compatibility risks requiring gates

`History.push` records only after `apply` succeeds, but it does not roll back a
partially mutating command; undo/redo also call commands directly
(`model/history.ts:35,118`). **Do not expose that directly as safe plugin
transactions.** Host intents need validation/preparation before mutation and
tested host-owned rollback for multi-operation edits.

`InkSurface.applyCommand` currently rebuilds indexes and invalidates everything
(`ink-surface.ts:2282`); drawing has an incremental path (`:6511`). Preserve that
fast path behind the SDK. Never migrate pen commits to generic full relayout.

Private Obsidian routing/embed/explorer hooks remain isolated in the bridge and
characterized. Community plugins must not need them. Permission checks and
cleanup are API discipline, not protection against a plugin that imports global
objects or loops forever.
