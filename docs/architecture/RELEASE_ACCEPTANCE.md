# Release acceptance procedures

Status: open. Record the date, FineNotes commit, app version, vault, device,
OS, input device, result and any issue for each run. Use the Development vault
and disposable notebooks and media. Keep a copy of each fixture before editing.
Capture screenshots or timings when a result differs from the expectation.

## Stylus and drawing

1. On an iPad with Apple Pencil and an Android tablet with a supported stylus,
   create a disposable notebook. Draw with each pen and highlighter preset,
   varying pressure, tilt, speed and zoom. Confirm line width, orientation,
   color, smoothing and saved appearance after closing and reopening.
2. Test hover, barrel controls and palm rejection where supported. Test ordinary
   erasing, stroke and ruled erasing, shapes, hold recognition, ruler edge
   drawing, ruler drag and pinch, and both lasso modes. Confirm shortcuts,
   presets, protection, copy/paste and one-step undo/redo.
3. Interrupt a stroke with navigation, app backgrounding and plugin disable.
   Reopen and check that completed content and history remain correct. Test
   actual external edits only on a disposable copy and preserve both versions.
4. On the same devices, compare input-to-ink latency, missed frames, memory and
   save time with the recorded baseline in BASELINE.md using dense 200-page and
   PDF-backed notebooks. Record method, sample count and measurements.

## Mobile and capture

1. On each supported phone and tablet, open the disposable notebook in portrait
   and landscape. Exercise touch scrolling, zoom, selection, menus, keyboard
   focus, text entry and two- and three-finger history gestures.
2. Exercise camera capture and scanning with disposable images, including
   cancel and permission denial. Import a disposable image and PDF, then
   confirm page order, annotations, persistence and undo after reopening.

## Microphone and transcription

1. With explicit permission to record, use a disposable notebook and a short
   spoken test phrase. Test permission denial and grant, start, pause, stop,
   discard, playback, seeking and reopen. Check audio attachment and timing.
2. With a locally installed speech model, transcribe the disposable recording.
   Check progress, text, saved destination, cancellation and a second job.
   Test view closure and plugin disable while a job is pending.
3. Exercise cloud transcription only with an existing authorized provider and
   synthetic audio. Confirm consent, destination, cancellation and visible
   errors. Never include private notebook content or credentials in results.

## Cloud AI

1. With an existing authorized provider configuration, use synthetic notebook
   content. Exercise Ask conversation history and page context, image
   generation and transcription for each configured provider.
2. Check model and prompt settings, cancellation, invalid configuration,
   provider errors and result presentation. Change or close the notebook and
   disable the plugin during a delayed request. Confirm stale results do not
   alter the replacement document.
3. Save a synthetic Ask conversation, edit its file externally, then save the
   pending conversation. Confirm the external file remains intact and the
   local answer is retained in a conflict copy.

## Native sharing and desktop gaps

1. Export a disposable PDF with and without the watermark. Open both and
   inspect page order, ink, images, source vector text and watermark placement.
   Use the native share action to send only the disposable export to an
   authorized local destination and reopen the received file.
2. The Shape tool's nested Style controls, state changes and dismissal passed
   in Development on 2026-11-29. The visible selection menu also passed
   consecutive style changes, undo and redo. The enabled and disabled
   comment-marker check passed.
3. Invoke bundled plugin diagnostics using an authorized clipboard workflow.
   Confirm the copied report contains versions and plugin states without
   notebook content, paths, credentials or raw errors.

Copy Shape Diagnostics passed with an actual clipboard read, an exclusively
created report, an injected filename collision and an injected write error.

## SDK 1.0 decision

After all applicable runs pass, review public declarations, compatibility
semantics, lifecycle and failure isolation, examples, documentation and the
import-boundary test. Record any supported-platform exceptions and unresolved
defects. Approve a stable version only after those results are reviewed.
