# Plugin settings providers (draft SDK)

A plugin definition may supply `settings: { scope, open }`. The registry exposes
provider presence as `hasSettings`; the host draws the gear automatically.
`open` returns the existing public `Control[]` model, including toggles, text,
numbers, sliders, selections, colors, buttons, sections and controlled mounts.
Plugins import these contracts only from `src/sdk`.

The provider receives a separate resource scope and the existing namespaced
storage service. Define defaults and a decoder with `storage.open`; unreadable
saved data is retained and writes rejected by the storage boundary. Secrets
must use a dedicated credential service rather than catalogue metadata.

Settings do not activate the plugin feature. Closing a settings session releases
its resources, and host shutdown releases all remaining sessions. The page
renderer owns controlled-mount cleanup and suppresses callbacks after closure.
Failures displayed in settings use generic messages to avoid exposing secrets.

`scope` declares global, document or both. A host caller may supply a notebook
view handle to `PluginHost.openSettings`; document storage then writes
the existing companion file. The gear offers global and notebook forms when
both are supported and a notebook is active. View changes close document
sessions. Desktop navigation and persistence acceptance remain incomplete.

Reference Watermark demonstrates a global default and document overrides using
the same controls and storage key as its existing commands. The SDK remains a
draft; this does not freeze SDK 1.0.

Specialized provider dialogs are available through optional `context.ui`.
`editPen` renders the existing pen editor; its returned handle must be added to
the settings resource scope. The plugin supplies draft values, palette and save
callbacks and owns persistence. `confirm` returns an answer and a disposable
handle so closing settings can cancel the question. `notice` shows safe feedback.
The host's `recentColors` helper preserves the existing palette normalization.

`preferences.setIfUnchanged(key, expected, next)` performs a guarded legacy
preference write and rejects with `Conflict` when another editor changed the
decoded value. Preset providers should capture the list when opening a dialog
and use that snapshot when saving; stale edits must leave the current list
untouched. This also applies to a delayed restore-default confirmation.
