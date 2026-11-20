# Plugin lifecycle and resource ownership

## Registration is not activation

A bundled manifest is read before any plugin code runs. Host validates unique
plugin/contribution IDs, API range, dependencies and requested capabilities.
The initial release has an explicit compile-time catalogue; no scan/download/
execution of vault JavaScript.

```mermaid
stateDiagram-v2
  [*] --> discovered
  discovered --> blocked: incompatible / unavailable dependency / denied requirement
  discovered --> disabled: configured off
  discovered --> activating: enabled and compatible
  activating --> active: staged contributions committed
  activating --> failed: throw / rejection / cancelled
  active --> deactivating: disable / reload / dependency loss / host unload
  active --> failed: callback failure, contributions revoked
  failed --> deactivating: cleanup remaining scopes
  deactivating --> disabled: clean shutdown
  disabled --> activating: explicit enable
  failed --> activating: explicit retry with fresh instance
```

Required dependency cycles block all involved plugins, without partially
activating them. Dependencies name public services/features, not private class
instances. Initially bundled dependency versions are build-time known.

## Scope tree

```text
Host session
  Plugin instance generation
    Contribution registrations
    View binding generation
      Mounted options/dialog/panel
      Selected tool / accessory activation
        Captured gesture / wet draft / temporary guide
      View-specific asset/job subscriptions
```

Closing one notebook view releases only its child scopes. Disabling a plugin
releases every view binding and registration for it. Two views must not share a
selection, ruler pose or live stroke accidentally. A document reload creates a
new document epoch within the view and cancels old gesture/job access.

Every registration returns a `Disposable` **and is automatically owned by the
calling scope**. Manual early dispose is idempotent. `resources.add` owns
additional specialized cleanup; host-created listeners/timers/observers/
workers/object URLs/mounts are already tracked. Child scopes close before
parents, resources within a scope dispose in reverse creation order.

View-taking APIs attach resources to that view binding. Plugin-wide APIs attach
to the plugin instance. An early disposal removes the resource from bookkeeping;
moving an already tracked resource into a child scope must not retain a parent
closure or double-count ownership. Scope add/dispose is identity-safe.

## Activation

1. Negotiate capabilities; don't send secrets or mutable host objects.
2. Create fresh context, abort signal and generation token.
3. Plugin loads/validates its own settings through the host.
4. Registration calls stage contributions. They are not clickable yet.
5. `activate` resolves; host validates references and commits all staged
   contributions together. Bind existing views, then future views.
6. If it rejects/cancels, destroy staged scopes, report the error and mark
   failure. No half-installed toolbar entries or global listeners.

A mounted tool/options callback gets its own scope; changing toolkit destroys
it before mounting the replacement. This extends the current
`Toolbar.openIntelligentTool`/`closePopover` cleanup contract
(`toolbar.ts:1488,4292`; `tests/view/intelligent-strip.test.ts`).

## Safe deactivation order

1. Revoke new dispatch and writes immediately; advance generation/abort jobs.
2. Stop consuming plugin commands/events/input. Cancel pointer capture/guide/
   wet previews with an explicit reason.
3. Resolve host-owned completed edits independently of plugin code. Existing
   WebKit interrupted-stroke handling is **not** the same as disabling a plugin.
   For disable/failure, discard only uncommitted drafts; preserve committed ink.
4. Close mount/tool scopes and view bindings; remove overlays/DOM; release
   capture, animation frames, timers, observers, subscriptions and assets.
5. Call optional async `deactivate` for private resources. Rejecting cleanup is
   reported but does not stop disposal of other resources.
6. Dispose remaining registrations/resources, even if callbacks failed.
7. Await accepted settings saves and host-owned critical file/audio finalization.
   A save error leaves explicit failed/unsaved status, not fake "disabled safely".
8. Publish lifecycle result. Keep persisted data and toolbar layout preferences.

Host-owned audio recorder finalization closes tracks and flushes captured
chunks even if its UI plugin fails. Unsupported/unfinished capture is surfaced.
Import/export cancellation rolls back only attempt-owned staged output, never
existing attachments/source files.

Async cleanup cannot block the UI forever. Any cleanup timeout must be
diagnostic and must revoke host handles first; it must not claim that arbitrary
JavaScript, hung native I/O or leaked external resources were forcibly stopped.
Timeout policy is finalized from characterization, not guessed in this draft.

## Error isolation

Wrap host dispatch boundaries: activation, events, command availability/run,
control callbacks, provider jobs, decoration construction and disposal.
Report plugin ID, phase and error through core diagnostics plus concise user
feedback; redact document text, raw audio and credentials.

- An optional provider exception terminates that job and revokes its context.
- A drawing callback exception clears its uncommitted draft/capture and marks
  the plugin failed. It cannot partially push a plugin-defined inverse.
- A decoration exception omits the failed contribution on screen with visible
  status; if required for an export, export fails before publishing output.
  Do not silently produce a clean-looking file missing an opted-in watermark.
- Availability predicate failure is diagnosed and disables that action.
- One disposer throwing does not skip the rest; report aggregated cleanup
  errors without changing committed notebook bytes.
- No automatic infinite restart. Explicit retry builds a fresh instance.

This isolates accidental faults only. An infinite loop, memory exhaustion or
global DOM/vault access in same-process code cannot be contained by `try/catch`.

## Late callbacks and reload

Every view handle and pending result includes plugin generation, view binding
and document epoch. Host checks these and any captured revision **at commit**,
not only before starting a job. A late result returns/rejects `StaleContext`;
it does not update the notebook now occupying that tab. Aborted tasks use
`Cancelled`, distinct from failures.

Reload = stop accepting work -> full deactivation -> fresh activation. Never
register over a live instance with the same ID. Old toolbar shortcuts cannot
retain obsolete closures. Persisted plugin settings survive and are validated
before rendering controls again.

Undo/redo after deactivation uses host-owned data and command implementations,
not unloaded plugin callbacks. Document settings history uses inert values and
host-managed I/O; it cannot smuggle private plugin lifecycle back into history.

## Required integration contracts

The future SDK test rig must count registrations, mounts, listeners, captures,
timers, frames, jobs, workers and URLs. Registration/enable/disable/reload loops
return to their initial counts. Test:

- activation fails before/after contributions are staged;
- two simultaneous views, close one, reload the document in the other;
- disable during pen-down/ruler pinch/drag/menu-hover;
- throw during callback and throw during one disposer;
- late provider result after disable or tab rebound;
- reload with the same plugin ID and no duplicate command;
- granted capability revoked/required dependency disabled;
- stored ink and undo/redo remain usable while feature is off;
- settings save/final audio write fails during close, and error is visible.

These are proposed tests, not tests already added or run.
