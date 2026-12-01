# Autonomous migration progress

## Current status: M8–M11 software checkpoint

The final entries record the software gates, Development evidence and
remaining device and service acceptance. SDK 0.2.2 is the locally verified
draft. Release acceptance and the stable SDK freeze remain open.

The starting checkout was clean at `73b4ebf`. The M8.2 plugin migration and
the previous full quality-gate results are recorded in `MIGRATION_ROADMAP.md`.
The user authorized M9, M10 and the non-distributive M11 foundation;
older statements in the roadmap requiring separate approval predate that grant.

Commit `3d26dd9` adds a regression for the real `WordCheck` storage path: a saved
correction survives a new instance, suppresses the corresponding flag, and
supplies labeled ink to training. The focused handwriting suites passed 28
tests. Typecheck, changed-file lint, formatting and diff checks passed. This is
automated coverage, not a substitute for the remaining UI checks.

On 2026-11-27 the active Obsidian window and vault label both showed
Development. In the disposable semantic-verification notebook, the learning
command reported that at least 10 copied or corrected examples are needed and
that this vault had none. No training was started. Suitable handwriting for
the correction and semantic-selection journey is still needed.

Commit `251dd8d` moves automatic transcription's 30-second idle timer
and its view lifetime. The host retains provider selection, destination consent,
credentials and transcription execution. Consent and the setting are checked
again before starting; view replacement or plugin shutdown prevents late sends
and writes. Focused cloud, lifecycle and view suites passed 191 tests;
typecheck, changed-file lint, review lint and diff checks passed. No external
request was made. This is a scheduling batch, not completion of cloud AI.

Commit `8df8b4a` moves the image-generation confirmation, request and
placement sequence to the cloud AI plugin. Both existing menu entries route to
its command. The host retains the dialog, provider configuration, credentials,
consent enforcement, attachment storage and undoable insertion. Closing the
dialog, replacing the view or disabling the plugin prevents late placement;
the host also rejects a request without consent. Four focused suites passed
193 tests; typecheck, changed-file lint and review lint passed. An isolated
production build was deployed and reloaded only in Development. The command
appeared in its palette and reported that an image service must first be
configured. No external request or generated output was tested.

Commit `052a847` moves the existing transcription command and per-page orchestration
to the cloud AI plugin. The host retains provider selection, destination
consent, rendering, progress notices and transcript storage. The original
command ID is preserved. Focused plugin, consent, request and view suites
passed 220 tests; typecheck, changed-file lint and review lint passed. An
isolated production build was deployed and reloaded only in Development, where
the manual provider command opened the text layer and showed its manual-mode
notice. No cloud request was made. Ask AI and the remaining cloud workflows had
not yet migrated. After that commit the full suite passed
6,001 tests, with 9 skipped.

Commit `49ffb5f` hardens Ask AI lifetime: an in-flight conversation previously remained live
after a notebook reload or close. The view now disposes its old session and
guards dialog actions against the original document; the tool request loop
stops before running a late tool or issuing another request. A request already
sent cannot be recalled. Focused Ask, view and cloud suites passed 168 tests;
typecheck, changed-file lint and review lint passed. The subsequent full suite
passed 6,004 tests, with 9 skipped. At that point Ask orchestration had not yet
migrated to the plugin.

Commit `85601d2` moves the Ask conversation implementation into the cloud AI plugin. A
view-scoped SDK factory supplies the conversation shared by the existing window
and sidebar; the host retains the UI, consent, provider, tool execution and
notebook storage. Disabling the plugin or replacing the view revokes the
factory, closes the Ask UI and disposes the conversation. The host restricts
saved-chat and attachment access to paths selected or created in the session,
and rejects requests without consent. Focused suites passed 178 tests; the full
suite passed 6,006 tests with 9 skipped after the final page-count validation.
Typecheck, lint and formatting passed. An isolated build was deployed and reloaded only in
Development; Ask was disabled in the UI because no AI key was configured.
No external request was sent. The final page-count validation was added after
that build and has not been deployed yet.

The draft cloud SDK contract and the verified M8.3 batches are also described
in `PLUGIN_SDK_SPEC.md` and `MIGRATION_ROADMAP.md`.

Commit `ff58006` registers the image menu's existing Generate with AI entry from the
cloud AI plugin through the SDK and removes it when that plugin stops. Its label,
order and configured-service availability remain unchanged. Focused SDK and
view suites passed 105 tests, including removal and retained-callback guards;
typecheck and changed-file lint passed. This batch has not been deployed to
Development.

Commit `aac26e7` moves the Ask tool-round loop into the plugin. A scoped SDK job keeps vendor
protocols, credentials and validated tool execution in the host; the host
rejects overlapping or out-of-order tool calls. The existing round limit,
error presentation and custom-endpoint fallback are preserved. Focused suites
passed 176 tests; typecheck, changed-file lint, review lint and an isolated
production build passed. No external request was sent and this batch has not
been deployed to Development.

M8.3 software verification after those batches: coverage run passed 6,009
tests (9 skipped), with 93.92% statements, 87.92% branches, 94.44% functions
and 95.61% lines; configured thresholds passed. Typecheck, lint, review lint,
formatting, the eight-suite notebook/SDK compatibility set (93 tests), and an
isolated production build passed. The obsolete `aiTranscriber` adapter was
removed and coverage now follows the moved Ask modules. Existing cloud-service
behavior, generated output and a fully configured Ask UI remain unverified;
M8.3 is not accepted until those checks can be performed.

Commit `73b9326` hardens audio lifetimes: cloud and on-device transcription capture
their originating note, document and transcript folder. If the view changes
while audio is read or consent is pending, cloud upload does not start. A
result already in flight is saved to the original destination and is linked
only if the original document still holds the recording. Focused audio,
recorder, provider and view suites passed 175 tests; typecheck, changed-file
lint and review lint passed. No microphone or external service was used.

Commit `4d1c260` moves cloud transcription sequencing to a view-scoped audio job;
the host retains confirmation, recording bytes, consent, notices and transcript
storage. The job enforces step order, stops before upload when its view or
plugin ends, and preserves an already-returning result at the original
destination. Focused audio, SDK, view and compatibility suites passed 219
tests; typecheck, changed-file lint and review lint passed. An isolated build
was deployed and reloaded only in Development, where the empty recordings
sidebar opened. No microphone or external service was used. A small subsequent
error-handling change was tested but is not yet in that deployed build.

Commit `a4e95b3` routes on-device transcription through the audio plugin, which sequences
repeat confirmation and job start. The host retains model management, speech
execution and transcript storage. A view that closes during model preparation
cannot start new speech work; already-started work may still save to its
original destination. Focused audio, view and SDK suites passed 243 tests;
typecheck, changed-file lint and review lint passed. No microphone or external
service was used. This batch has not been deployed to Development.

Commit `74407ec` moves the zero-, one- or multiple-recording choice for
both transcription modes. The host owns the picker; it closes with the view
or plugin and rejects removed recordings. Focused audio, view and SDK suites
passed 224 tests; typecheck, changed-file lint and review lint passed. This
picker batch has not been deployed or tested with real recordings.

Commit `6578767` moves replay timing, fade decisions and page-follow timing to the audio
plugin. The host still extracts the stroke timeline and controls the player,
input hooks and rendering. The plugin caches the timeline and repaints only
when the written-stroke count changes, as before. Disabling it closes an open
player and clears its input and fade hooks. Focused replay, audio, lifecycle
and SDK suites passed 201 tests; typecheck, changed-file lint and review lint
passed. Real playback and device performance remain unverified.

Commit `a945468` moves playback and tap-to-seek decisions through scoped
SDK jobs. The host retains audio loading, timestamp/recording lookup and player
controls. Focused audio, replay, view and SDK suites passed 229 tests; typecheck
and changed-file lint passed. Real playback has not yet been tested.

Commit `4268606` moves recording toggle and startup decisions into the audio plugin. The host
still invokes the microphone synchronously inside the original tap, owns the
recorder and flushes it when the plugin stops. A late permission result is
stopped, and a recording that finishes after document replacement is saved but
not attached to the replacement notebook. Focused fake-recorder, audio, view
and SDK suites passed 147 tests; typecheck, changed-file lint and review lint
passed. No microphone was activated.

Commit `e7ff946` moves recording stop and discard decisions into the audio plugin through scoped
jobs. The host independently flushes an active recorder if the handler stops or
returns early. If discard is interrupted after stopping, the saved file is kept
and the user is notified. Nine focused suites passed 154 tests with fake
recorders and fake trash; typecheck, changed-file lint and review lint passed.
Actual recording and deletion were not exercised.

The audio sidebar now disconnects its visibility observer when replaced or when
the view closes. Three focused suites passed 19 tests, including observer
cleanup; typecheck and changed-file lint passed. Before this small cleanup,
the full suite passed 6,042 tests with 9 skipped and coverage thresholds passed
(93.86% statements, 87.89% branches, 94.23% functions, 95.58% lines).
Typecheck, full lint, review lint, formatting, diff checks and an isolated
production build also passed at `e7ff946`. Re-run milestone gates after the
cleanup before claiming a final M8.4 gate.

At `3b4eee0`, the full suite passed 6,043 tests with 9 skipped; coverage
thresholds passed (93.86% statements, 87.89% branches, 94.23% functions,
95.58% lines). Typecheck, lint, review lint, formatting and an isolated
production build passed. Notebook compatibility is included in the suite.
M8.4 remains open for a final orchestration and real-device parity audit.

Commit `516acdf` fixes M8.5 cancellation: closing the import dialog while a PDF file is being read now
prevents conversion and saving. Closing during conversion also prevents a new
save; a save already started is allowed to finish. Three focused import suites
passed 27 tests and changed-file lint passed.

Commit `0225315` adds a public notebook-import service and a
built-in plugin that sequences files. The host retains the dialog, format
conversion, writes and rollback. Closing the dialog or disabling the plugin
stops new files and prevents a pending read from starting a save; an already
started save may finish. The SDK lifecycle test covers disable during a batch,
and modal tests cover cancellation while reading. Six focused suites passed
129 tests; typecheck, changed-file lint, review lint and an isolated production
build passed.

Commit `beda9c3` moves PDF versus notebook routing and per-result save
decisions into the built-in plugin. The host keeps bytes, parsers, PDF rendering,
staged writes and rollback, and rejects repeated or stale PDF saves. Tests cover
cancellation during PDF conversion, ordered notebook result saves and stale or
repeated PDF saves. Six focused suites passed 132 tests; typecheck, changed-file
lint, review lint and an isolated build passed. Import acceptance and a
complete lifecycle and format parity audit remain open.

Commit `8516571` makes the import parser check cancellation before single-file conversion and
before delivery after asynchronous PDF picture rendering. Focused import and
SDK suites passed 84 tests. The full suite passed 6,050 tests with 9 skipped;
coverage thresholds passed (93.86% statements, 87.89% branches, 94.24%
functions, 95.58% lines). Typecheck, lint, review lint, formatting, diff checks
and an isolated production build passed. One outdated bundled-plugin catalogue
expectation found in the first full run was updated and the suite rerun.

The verified build was deployed and reloaded in the Development vault after
checking its canonical destination and matching its SHA-256 with the isolated
build. In the Development window, a disposable Xournal fixture was imported;
the dialog reported one page and the opened notebook displayed its ink. The
created test notebook is `UI Test/FineNotes Disposable Import/` in Development.
The fixture remains at `/private/tmp/finenotes-import-ui.jQJk8Ec1/`.
Other formats, PDF output and mobile behavior were not verified in the UI.

Commit `6ee9557` makes the built-in import plugin choose the single-file format sniff order using
host-provided predicates; bytes stay in the host and invalid selections are
rejected. The original Noteful, Xournal, Supernote, reMarkable and Saber order
is preserved. Six focused suites passed 135 tests; typecheck, changed-file lint
and review lint passed.

Commit `dab1968` makes the plugin choose archive reader precedence through host-owned entry
predicates, and the host rejects a nonmatching choice. Eighteen focused suites
passed 342 tests, including every import format fixture, precedence and invalid
choice tests; typecheck, changed-file lint, review lint and an isolated build
passed.

Commit `bee7e72` makes the plugin sequence packed notebooks and package folders in nested
backups using bounded host jobs. The host owns decompression and enforces entry
order and job lifetime. Tests cover nested mixed backups, cancellation and
retained or repeated handles. Eighteen focused suites passed 344 tests;
typecheck, changed-file lint, review lint and an isolated build passed.

At `bee7e72`, the full suite passed 6,056 tests with 9 skipped; coverage
thresholds passed (93.86% statements, 87.90% branches, 94.26% functions,
95.59% lines). Typecheck, lint, review lint, formatting, diff checks and an
isolated build passed. The build was deployed only to Development and its hash
matched the isolated build. The desktop import dialog reported two one-page
Xournal notebooks from a disposable backup; test files were saved under the
existing disposable `UI Test/FineNotes Disposable Import/` folder.

Commit `b2f1602` prepares M8.6: a PDF export now checks its originating note and document
before starting, during streamed writes and before saving or opening output.
If the view changes during streaming, the partial file is removed by the
existing rollback. Seven focused export and entry suites passed 155 tests;
typecheck, changed-file lint, review lint and an isolated build passed. No
exported PDF was inspected in the UI for this batch. The export plugin migration
is still pending.

Commit `5f270f1` adds a view-scoped public SDK export job. The plugin
chooses streamed raster or vector-preserving PDF composition; the host owns
rendering, watermark decorations, partial-file rollback and storage. Disable,
view changes and handler completion prevent stale jobs from starting or
continuing writes. Ten focused suites passed 220 tests, including both PDF
paths and lifecycle checks; typecheck, changed-file lint, review lint and an
isolated build passed. This is a partial migration: page selection, progress,
sharing and remaining export orchestration still need review and migration.

Commit `43093a9` makes the export plugin control page scope, ordering, deselection and shift
selection through its view-scoped handler. Pure page-selection helpers are
public SDK exports; closed views and disabled plugins cannot use retained
handlers. Ten focused suites passed 221 tests; typecheck, changed-file lint,
review lint and an isolated build passed. Multi-page desktop selection still
needs verification.

Commit `a52eba8` routes typed export ranges through the view-scoped plugin using the public
SDK parser. Tests cover reversed ranges, invalid input and calls after view
closure. Ten focused suites passed 221 tests; typecheck, changed-file lint,
review lint and an isolated build passed.

A Development multi-page UI test exposed an Obsidian `Modal.selection`
property collision with the dialog's `selection()` method. Commit `b8b36a6` renamed the method and added a regression test. Eleven focused suites
passed 222 tests; typecheck, changed-file lint, review lint and an isolated
build passed. The fixed build was deployed only to Development. A disposable
three-page Xournal notebook was exported with range `3, 1`; the dialog showed
that order, and `pdf-lib` inspection confirmed the saved PDF contains two pages
with dimensions 499.94 × 599.93 and 299.96 × 399.95 points, respectively.

Commit `bc7f6f2` makes the export plugin sequence dialog start, rendering, success and failure
through a view-scoped job. The host retains controls, progress text and PDF
storage. Tests cover failures and cancellation before presentation. Eleven
focused suites passed 223 tests; typecheck, changed-file lint, review lint and an
isolated build passed. The verified build was deployed to Development. Its
multi-page dialog exported all three disposable pages; `pdf-lib` confirmed the
saved PDF contains all three expected page sizes in order.

The export plugin now initiates sharing through a synchronous, view-scoped
job so the native share sheet remains tied to the user's tap. Fake-share tests
cover synchronous invocation and stale jobs; no real share was initiated.
Eleven focused suites passed 224 tests; typecheck, changed-file lint, review
lint and an isolated build passed.

Before the share batch, the full suite passed 6,065 tests with 9 skipped;
coverage thresholds passed (93.84% statements, 87.84% branches, 94.18%
functions, 95.58% lines), including the relocated SDK page-selection helper.
Typecheck, full lint, review lint, formatting and an isolated build passed.
After commit `2281c63`, the full suite passed 6,066 tests with 9 skipped;
coverage thresholds passed (93.83% statements, 87.83% branches, 94.15%
functions, 95.58% lines). Typecheck, full lint, review lint, formatting,
notebook compatibility within the suite, diff checks and an isolated build
passed. Device, real share, PDF-backdrop and watermark output acceptance remain
open.

The verified export build was deployed and reloaded only in Development after
checking its destination and matching the isolated build hash. A disposable
one-page notebook was exported to PDF, opened in Obsidian and visually checked:
the source ink was visible. The result is in the test notebook's `Exports/`
folder. PDF-backdrop and watermark output remain unverified in the UI.

Commit `a62c549` starts M9: the pen plugin decides whether auto-shape runs when a pen
or highlighter stroke lifts. The Shape tool stays independent; the host retains
calibrated samples, geometry, rendering, mutation and history. The callback runs
once per completed stroke, not on pointer samples. Focused pen, surface and SDK
suites passed 224 tests; typecheck, changed-file lint, review lint and an
isolated build passed. This was the first pen policy, not complete M9.

Commit `2cb0cb4` extends the pen policy to decide whether enabled scribble erase, circle-to-lasso
and line straightening may run. Practice restrictions and original tool checks
are preserved; geometry, hit testing, transactions and history remain in the
host. Disabled settings are short-circuited; callbacks run at gesture boundaries,
not per pointer sample. Five focused suites passed 274 tests, including pointer
controller tests; typecheck, changed-file lint, review lint and an isolated
build passed. At `2cb0cb4`, the full suite passed 6,067 tests with 9 skipped;
coverage thresholds passed (93.83% statements, 87.84% branches, 94.14%
functions, 95.57% lines). Typecheck, full lint, review lint, formatting, diff
checks, notebook compatibility within the suite and an isolated build passed.

Commit `1dbd832` routes highlighter line-straightening eligibility through the pen plugin's same
view-scoped gesture policy. Geometry is unchanged and the callback runs on
stroke completion. Six focused suites passed 282 tests, including highlighter
geometry and pointer-controller tests; typecheck, changed-file lint, review
lint and an isolated build passed. This batch has not been deployed.

The pen plugin now decides whether a recognized line is accepted as a shape;
the production policy retains the existing pen/highlighter refusal while the
Shape tool still accepts lines. This is evaluated only after recognition. Six
focused suites passed 524 tests, including recognition and pointer tests;
typecheck, changed-file lint, review lint and an isolated build passed. This
batch has not been deployed.

The verified build was deployed only to Development. Computer use returned
`cgWindowNotFound` three times, including after the Development CLI reopened
the disposable notebook. The assumption that its window is accessible to
computer use is unconfirmed; stop retrying that UI check until the environment
changes. Mouse interaction and real stylus behavior remain unverified.

Two headless quick scale runs on the baseline's Node v26.13.0 workload (50 and
200 typical pages; reading and PDF workloads skipped) measured 200-page first
save 646.9/646.4 ms, edit save 652.0/644.5 ms and parse 451.5/431.8 ms,
compared with M1's 682.8/691.5, 707.1/703.9 and 457.2/456.6 ms. The first
run overlapped an isolated build. This benchmark does not measure pen callback
latency, frames or stylus behavior; those hardware gates remain open. Results
are in `/private/tmp/finenotes-m9-bench.QREXlG2I/`.

Commit `00e5abe` starts the M11 foundation independently: Tools & plugins lists the
compiled-in plugins with state, version, SDK range, capabilities and errors,
and lets users persistently enable or disable each built-in feature. Reference
examples remain controlled by their existing preview switch. Startup restores
disabled choices; a settings-write failure leaves the running plugin unchanged.
No external code is discovered or loaded. Four focused suites passed 258 tests
with 4 skipped; typecheck, changed-file lint, review lint and an isolated build
passed. The settings page has not been checked in the desktop UI because the
Development window is currently inaccessible to computer use. Commit `a015f02` adds a typechecked local plugin template in `examples/plugin-template/` that shows a
manifest, command, capability declaration and lifecycle cleanup. Three focused
SDK suites passed 45 tests; typecheck, changed-file lint, review lint and an
isolated build passed. It is never loaded automatically. Additional developer
examples, diagnostics and SDK stabilization remain open.

Commit `f3ca4cb` adds a declaration-only TypeScript configuration that emits the public SDK without
private Core imports. An in-memory regression test checks emission and import
boundaries; an independently generated declaration set compiled a consumer
example. Three focused suites passed 5 tests; typecheck, changed-file lint,
review lint and an isolated build passed. This is draft SDK 0.1.0, not a published or stabilized package.

Commit `77d9ee7` makes re-enabling a bundled plugin retry enabled dependents that stopped only
because that dependency was unavailable, including transitive dependents.
Manually disabled plugins remain disabled. Five focused lifecycle and settings
suites passed 220 tests with 4 skipped; typecheck, changed-file lint, review
lint and an isolated build passed.

At `77d9ee7`, the full suite passed 6,074 tests with 9 skipped; coverage
thresholds passed (93.82% statements, 87.84% branches, 94.14% functions,
95.57% lines). Typecheck, full lint, review lint, formatting, notebook
compatibility within the suite, diff checks and an isolated build passed.

Rapid local plugin enable/disable changes are now serialized so preferences
and runtime state stay ordered. A failed save does not block a later change.
Three focused suites passed 202 tests with 4 skipped; typecheck, changed-file
lint, review lint and an isolated build passed. Re-run the full gates after this
batch.

Commit `d61f272` makes the separate PDF insertion workflow retain its original note, surface and
document across file or vault picking, page measurement and attachment saving.
A reload cannot redirect an insertion into a replacement document; a file
already saved before a change is retained. Four focused suites passed 135
tests, including fake picker and delayed attachment tests; typecheck,
changed-file lint, review lint and an isolated build passed. This fixes a
lifetime gap.

Commit `7d93a27` moves PDF insertion preparation through a view-scoped import plugin job;
the plugin sequences reading, measurement and dialog opening. The host retains
PDF bytes, measurement, attachment saving and document history. Stopping the
plugin closes its PDF dialogs and blocks pending or retained actions. Six
focused suites passed 146 tests; typecheck, changed-file lint, review lint and
an isolated build passed. Commit `68abc19` moves PDF insertion dialog range parsing and sequencing into the plugin.
The host validates page indices, retains attachment writes and history, and expires
retained jobs when the dialog, view or plugin closes. Six focused suites passed
149 tests; typecheck, changed-file lint, review lint and an isolated build passed.
These PDF insertion changes have not been verified in the Development UI.

Commit `1169124` closes the vault PDF picker when its view-scoped import plugin
stops, and a retained picker selection cannot start an import. Four focused
suites passed 47 tests; typecheck, changed-file lint, review lint and an isolated
build passed. The picker has not been checked in the Development UI.

Commit `ec4e2c8` makes PDF source menu choices reflect whether the import plugin is active, and
retained menu actions cannot start after it stops. Image choices are unchanged.
Four focused suites passed 25 tests; typecheck, changed-file lint, review lint
and an isolated build passed. The menu state has not been checked in the UI.

At `ec4e2c8`, the full suite passed 6,089 tests with 9 skipped; coverage
thresholds passed (93.81% statements, 87.81% branches, 94.12% functions,
95.57% lines). Typecheck, full lint, review lint, formatting, notebook
compatibility within the suite, diff checks and an isolated build passed.
This does not complete the M8.5 acceptance criteria.

Commit `8d6015a` moves the per-file progress message to the import plugin
before reading; the host supplies scoped file names and owns dialog rendering.
Four focused suites passed 24 tests; typecheck, changed-file lint, review lint
and an isolated build passed. Re-run full gates after this batch.

Commit `bb5ae38` moves completed-results headings and descriptions into the import plugin
from a scoped metadata snapshot. The host retains saved notebooks, warnings,
open actions and dialog rendering. Retained result jobs expire after the
handler; a missing result presentation shows a stopped state and saved count.
Five focused suites passed 34 tests; typecheck, changed-file lint, review lint
and an isolated build passed. The updated results UI has not been checked in
Development. At `bb5ae38`, the full suite passed 6,093 tests with 9 skipped;
coverage thresholds passed (93.81% statements, 87.81% branches, 94.12% functions,
95.57% lines). Typecheck, full lint, review lint, formatting, notebook
compatibility within the suite, diff checks and an isolated build passed.

Commit `56c317f` makes the import dialog reject retained picker, save-folder, import and open
result actions once it closes or the plugin stops. Three focused suites passed
25 tests; typecheck, changed-file lint, review lint and an isolated build
passed.

Commit `3db92d1` closes the import plugin's global import dialogs and their
owned vault and folder pickers; dismissed dialogs unregister themselves. Three
focused suites passed 120 tests; typecheck, changed-file lint, review lint and
an isolated build passed. System file pickers cannot be closed programmatically,
but their late selections are rejected. This has not been checked in the
Development UI. At `3db92d1`, the full suite passed 6,096 tests with 9 skipped;
coverage thresholds passed (93.81% statements, 87.81% branches, 94.12% functions,
95.57% lines). Typecheck, full lint, review lint, formatting, notebook
compatibility within the suite, diff checks and an isolated build passed.

Commit `4ea567c` moves result opening and return-to-picker sequencing into the import plugin.
The host restricts each open action to its selected saved notebook, allows it
once after dialog close, and expires retained actions. Four focused suites
passed 31 tests; typecheck, changed-file lint, review lint and an isolated
build passed. The updated actions have not been checked in the Development UI.
Re-run full gates after this batch.

Commit `422b806` moves dropped-file selection and unsupported-file messages into the import
plugin. The host retains format checks, revalidates selected indices and rejects
unsupported files before reading. Guarded selection stops when the plugin is
disabled. Six focused suites passed 154 tests; typecheck, changed-file lint,
review lint and an isolated build passed. The updated drop UI has not been
checked in Development. At `422b806`, the full suite passed 6,099 tests with
9 skipped; coverage thresholds passed (93.8% statements, 87.8% branches, 94.1%
functions, 95.57% lines). Typecheck, full lint, review lint, formatting,
notebook compatibility within the suite, diff checks and an isolated build
passed.

Commit `4bf7f79` moves system file picker selection to the plugin. The host
still validates supported formats, opens the system picker within the gesture,
silently filters unsupported choices and rejects late results after shutdown.
Four focused suites passed 34 tests; typecheck, changed-file lint, review lint
and an isolated build passed. This picker has not been rechecked in the
Development UI. At `4bf7f79`, the full suite passed 6,101 tests with 9 skipped;
coverage thresholds passed (93.8% statements, 87.8% branches, 94.1% functions,
95.57% lines). Typecheck, full lint, review lint, formatting, notebook
compatibility within the suite, diff checks and an isolated build passed.

Commit `438439f` adds rollback regression tests covering a later attachment write failure and an
additional cleanup failure, including reporting both errors and refusing to
create the notebook. Three focused suites passed 47 tests; typecheck,
changed-file lint and diff checks passed. These are automated fake-vault tests.

Commit `c1ba9a4` removes duplicate host single-format precedence, archive
precedence or backup-traversal fallbacks: its only production caller already
supplies these policies from the plugin. Existing format tests now exercise
the same plugin policies. Six focused suites passed 79 tests; typecheck,
changed-file lint, review lint and an isolated build passed. At `c1ba9a4`,
the full suite passed 6,103 tests with 9 skipped; coverage thresholds passed
(93.8% statements, 87.8% branches, 94.1% functions, 95.57% lines). Typecheck,
full lint, review lint, formatting, notebook compatibility within the suite,
diff checks and an isolated build passed. Format and desktop acceptance remain
open.

Commit `c3492ea` makes the view-scoped PDF export plugin close its open dialogs;
dismissed dialogs unregister themselves and running export cancellation still
rolls back its partial file. Three focused suites passed 13 tests; typecheck,
changed-file lint, review lint and an isolated build passed. This lifecycle
change has not been checked in the Development UI.

Commit `d0d8ea1` moves per-page rendering and saving progress
messages; the host keeps rendering, status controls and cancellation. Four
focused suites passed 16 tests; typecheck, changed-file lint, review lint and
an isolated build passed. This progress UI has not been checked in Development.
Re-run full gates after this batch.

Commit `e0c4436` moves completed-export opening into the PDF export plugin. The host allows
only that dialog's saved PDF to open, once after closing, and expires retained
actions. Four focused suites passed 17 tests; typecheck, changed-file lint,
review lint and an isolated build passed. The result action has not been checked
in the Development UI. At `e0c4436`, the full suite passed 6,105 tests with
9 skipped; coverage thresholds passed (93.8% statements, 87.8% branches,
94.11% functions, 95.57% lines). Typecheck, full lint, review lint, formatting,
notebook compatibility within the suite, diff checks and an isolated build passed.

Commit `17c7313` makes PDF page-range formatting a public SDK helper; the export plugin
chooses the selection summary, error display and export availability. The host
retains output naming, dialog controls and rendering. Five focused suites passed
36 tests; typecheck, changed-file lint, review lint and an isolated build
passed. The updated summary has not been checked in the Development UI.
At `17c7313`, the full suite passed 6,106 tests with 9 skipped; coverage
thresholds passed (93.8% statements, 87.8% branches, 94.1% functions, 95.57%
lines). Typecheck, full lint, review lint, formatting, notebook compatibility
within the suite, diff checks and an isolated build passed.

Commit `8a77e7c` routes vault import picker candidates through the plugin selection policy;
the host enumerates and filters supported files first, so the plugin receives
only candidate names and never vault file contents or unrelated filenames. Four
focused suites passed 37 tests; typecheck, changed-file lint, review lint and
an isolated build passed. The picker has not been checked in Development since
this change. At `8a77e7c`, the full suite passed 6,107 tests with 9 skipped;
coverage thresholds passed (93.8% statements, 87.8% branches, 94.1% functions,
95.57% lines). Typecheck, full lint, review lint, formatting, notebook
compatibility within the suite, diff checks and an isolated build passed.

Commit `bdd94b2` moves production eraser dab routing to standard, whole-stroke or
ruled handling through a view-scoped SDK job. The host keeps calibrated input,
swept geometry, filtering, previews, document edits and undo. Rule-free pages
still fall back to standard erasing; retained jobs expire after each dab and
plugin shutdown revokes the handler. Six focused suites passed 156 tests,
including real host stroke removal, filter behavior and undo; typecheck,
changed-file lint, review lint and an isolated build passed.

Two same-machine headless scale runs measured the existing model erase benchmark
at 0.8 / 0.9 ms for 50 pages and 2.6 / 2.6 ms for 200 pages, versus the M1
baseline of 0.8 / 0.9 ms and 2.5 / 2.3 ms. Short-operation noise is substantial.
A separate reused-job microbenchmark measured a median 16.58 ms per million
guarded plugin calls versus 4.18 ms direct; it excludes job allocation, hit
testing, rendering and pointer input. Neither measurement verifies pointer
latency, frame rate or stylus behavior. Physical-device and Development UI
eraser acceptance remain open. At `bdd94b2`, the full suite passed 6,113 tests
with 9 skipped; coverage thresholds passed (93.79% statements, 87.79% branches,
94.08% functions, 95.57% lines). Typecheck, full lint, review lint, formatting,
notebook compatibility within the suite, diff checks and an isolated build passed.

Commit `d415a2b` makes eraser plugin shutdown discard any uncommitted preview and
clears its active gesture, including a temporarily borrowed stylus eraser.
Committed history is untouched. Six focused suites passed 188 tests; typecheck,
changed-file lint, review lint and an isolated build passed. This shutdown
path has not been tested with a physical stylus or in the Development UI.

Commit `f5eaea3` makes the eraser plugin sequence pointer down, move, lift and cancel through
view-scoped SDK jobs. The host retains calibrated samples, hit testing,
preview drawing, document edits and history; a retained job expires after its
event. Shutdown also clears a borrowed eraser press before its first dab.
Seven focused suites passed 194 tests, including a full eraser gesture and
undo; typecheck, changed-file lint, review lint and an isolated build passed.
The new gesture dispatch has not been measured with pointer hardware or
exercised in Development. At that commit standalone surface tests still had a
host fallback.
A synthetic 500,000-event benchmark of the actual guarded move routing with a
no-op dab measured a 106.15 ms median versus 3.57 ms for the host fallback;
this includes gesture-job allocation but excludes dab routing, hit testing,
rendering and pointer hardware. It is not comparable to the M1 scale erase
benchmark or a device latency result. At `f5eaea3`, the full suite passed
6,119 tests with 9 skipped; coverage thresholds passed (93.78% statements,
87.78% branches, 94.07% functions, 95.56% lines). Typecheck, full lint, review
lint, formatting, notebook compatibility within the suite, diff checks and an
isolated build passed.

Commit `3966942` removes the unused host fallback for eraser dab and gesture
orchestration. The only production surface supplies view-scoped plugin callbacks,
and a disabled plugin cannot fall back to legacy erasing. Seven focused suites
passed 194 tests; typecheck, changed-file lint, review lint and an isolated
build passed. The earlier synthetic fallback timing was recorded before this
removal. Pointer and physical-device acceptance remain open. At `3966942`, the full
suite passed 6,119 tests with 9 skipped; coverage thresholds passed (93.78%
statements, 87.78% branches, 94.07% functions, 95.56% lines). Typecheck, full
lint, review lint, formatting, notebook compatibility within the suite, diff
checks and an isolated build passed.

Commit `e6d6be0` moves shape-preset and table pointer phases through a view-scoped plugin
job; the host retains coordinates, geometry, preview, document mutation and
history. Normal pointer cancellation still finishes the preset; plugin shutdown
discards an uncommitted preview. Retained operations expire after each event.
Seven focused suites passed 239 tests, including real rectangle and table
creation, undo, redo and cancellation; typecheck, changed-file lint, review
lint and an isolated build passed. A synthetic 500,000-event benchmark of
guarded shape move routing with a no-op geometry action measured a 96.02 ms
median versus 0.45 ms direct. It includes job allocation and excludes geometry,
rendering and pointer hardware; it is not a device latency result. At
`e6d6be0`, the full suite passed 6,127 tests with 9 skipped; coverage thresholds
passed (93.78% statements, 87.78% branches, 94.06% functions, 95.56% lines).
Typecheck, full lint, review lint, formatting, notebook compatibility within
the suite, diff checks and an isolated build passed. Physical-device and
Development UI behavior remain unverified.

Commit `bf23037` moves lasso pointer down, move, lift and cancel sequencing
through view-scoped SDK jobs. The host retains selection geometry, Smart Clip,
line insertion, rendering, document mutation and history. Normal pointer
cancellation keeps its existing finish behavior; plugin shutdown discards an
unfinished path while preserving a settled selection. Eight focused suites
passed 252 tests, including line insertion and shutdown; typecheck, changed-file
lint, review lint and an isolated build passed. Pointer performance, physical
devices and Development UI behavior remain unverified. At `bf23037`, the full
suite passed 6,130 tests with 9 skipped; coverage thresholds passed (93.77%
statements, 87.78% branches, 94.05% functions, 95.55% lines). Typecheck, full
lint, review lint, formatting, notebook compatibility within the suite, diff
checks and an isolated build passed.

Commit `d358a4f` moves completed lasso outcome decisions into the plugin: held press,
single or small tap, line-space insertion, protection, Smart Clip, lined
selection or region selection. The host retains geometry and bounded actions;
only one outcome may run and retained actions expire. Eight focused suites
passed 268 tests, including real line insertion, tap points, protection,
Smart Clip, region selection and stale-view checks; typecheck, changed-file
lint, review lint and an isolated build passed. Physical pointer and
Development UI acceptance remain open. At `d358a4f`, the full suite passed
6,146 tests with 9 skipped; coverage thresholds passed (93.77% statements,
87.79% branches, 94.05% functions, 95.55% lines). Typecheck, full lint, review
lint, formatting, notebook compatibility within the suite, diff checks and an
isolated build passed.

Commit `99e9559` makes the selection plugin choose the starting lasso mode from host-supplied
geometry facts, including forced rectangles, unruled fallback and margin-space
insertion. The host validates the decision before changing selection state.
Eight focused suites passed 277 tests; typecheck, changed-file lint, review lint
and an isolated build passed. Physical pointer and Development UI acceptance
remain open. At `99e9559`, the full suite passed 6,155 tests with 9 skipped;
coverage thresholds passed (93.77% statements, 87.79% branches, 94.05%
functions, 95.55% lines). Typecheck, full lint, review lint, formatting, notebook
compatibility within the suite, diff checks and an isolated build passed.

Commit `bae136a` moves lasso movement sequencing into the selection plugin: press cancellation,
freehand points, current point updates, line-space previews, Smart Clip
previews and ordinary lasso previews. The host retains calibrated points and
rendering, validates each operation and expires the job after the event. Eight
focused suites passed 287 tests; typecheck, changed-file lint, review lint and
an isolated build passed. A synthetic 500,000-event single-selection move
benchmark measured a 148.67 ms guarded-plugin median versus 4.97 ms for a
reconstructed direct baseline. It includes job allocation and point updates
but excludes real pointer delivery, other modes and rendering; it is not a
device latency result. Physical pointer and Development UI acceptance remain
open. Re-run full gates after this batch.

Commit `5d09064` moves selection tap hit ordering into the plugin: parked/held text, text boxes,
ink, graphs, tables and images. The host keeps hit tests and document objects,
limits the job to the current document and expires retained operations. Nine
focused suites passed 320 tests, including held text, ink priority, table ink
and stale actions; typecheck, changed-file lint, review lint and an isolated
build passed. Physical pointer and Development UI acceptance remain open.
At `5d09064`, the full suite passed 6,175 tests with 9 skipped; coverage
thresholds passed (93.78% statements, 87.8% branches, 94.06% functions,
95.56% lines). Typecheck, full lint, review lint, formatting, notebook
compatibility within the suite, diff checks and an isolated build passed.

Commit `9c5b769` moves enabled selection-category decisions into the plugin.
The host performs all hit tests, excludes locked pictures, retains notebook
objects, requires every enabled category before committing, and expires jobs
after return. Nine focused suites passed 324 tests, including line and region
geometry, filters, locked pictures and retained jobs; typecheck, changed-file
lint, review lint and an isolated build passed. This behavior has not been
checked in Development or on physical pointer hardware. At `9c5b769`, the full
suite passed 6,179 tests with 9 skipped; coverage thresholds passed (93.78%
statements, 87.8% branches, 94.06% functions, 95.56% lines). Typecheck, full
lint, review lint, formatting, notebook compatibility within the suite, diff
checks and an isolated build passed.

Commit `e11dbce` moves ruler pen-down routing into the
view-scoped ruler plugin. Host hit testing and calibrated guides remain in place;
disabling the plugin safely discards an unfinished drag. Six focused suites
passed 238 tests, including disposal and interrupted-drag regression checks.
Typecheck, changed-file lint, review lint, diff checks and an isolated production
build passed. Development UI and physical pointer behavior were not verified.
The subsequent full suite and coverage thresholds passed (93.78% statements,
87.8% branches, 94.05% functions, 95.56% lines). Full lint, review lint,
formatting and diff checks also passed; notebook compatibility is in the suite.

Commit `882f443` routes pan and pinch starts through the same
view-scoped plugin policy. The host still performs calibrated hit testing and
instrument transforms. Disabling the plugin suppresses further movement until
the fingers lift, while preserving already applied settings. Five focused suites
passed 216 tests, including re-anchoring and unavailable-plugin checks. Typecheck,
changed-file lint, review lint and an isolated production build passed. This is
headless coverage; physical touch and desktop interaction are not verified.

Commit `1233cf1` moves the ruler obstruction decision into the
plugin, retaining calibrated geometry and stroke finalization in the host. Jobs
expire after each move, and hidden rulers skip the plugin callback. Six focused
suites passed 251 tests, including fast crossings and retained-job protection;
typecheck, changed-file lint, review lint and an isolated build passed. A headless
50/200-page scale run measured erase at 0.8/2.7 ms versus the 0.8/2.5 ms
baseline; this benchmark does not exercise ruler input. Device pointer latency,
physical touch and Development UI remain unverified. A synthetic 500,000-move
microbenchmark measured 7.34 ms for the plugin job versus 0.66 ms for a direct
no-obstruction branch; it excludes host session guards, real hit tests, rendering
and pointer delivery. At `1233cf1`, the full suite passed 6,187 tests with 9
skipped; coverage passed (93.77% statements, 87.8% branches, 94.04% functions,
95.56% lines). Full lint, review lint, formatting and diff checks passed.

Commit `e89da41` moves the ruler final-point decision into the
plugin, with host-controlled hit tests and expiring jobs. A release across the
instrument ends at the last safe sample, and retained jobs or disabled plugins
cannot change later actions. Six focused suites passed 253 tests; typecheck,
changed-file lint, review lint and an isolated production build passed. Desktop
and device testing remain open. At `e89da41`, the full suite passed 6,189 tests
with 9 skipped; coverage passed (93.77% statements, 87.79% branches, 94.03%
functions, 95.56% lines). Full lint, review lint, formatting, notebook
compatibility within the suite and diff checks passed.

Commit `f4e1484` routes ruler pan, pinch and pinch-end persistence
through expiring plugin jobs. Geometry and validated settings stay in the host;
plugin shutdown saves an already-applied pinch once and suppresses remaining
touch movement. Six focused suites passed 255 tests, with additional stale-handler
checks; typecheck, changed-file lint, review lint and an isolated build passed.
Actual touch hardware and Development UI have not been verified.

Commit `606f31a` routes ruler pointer-drag movement through the plugin while
the host retains calibrated coordinates and instrument transforms. Move jobs
expire immediately, and disabling the plugin cancels an unfinished drag. Six
focused suites passed 256 tests; typecheck, changed-file lint, review lint and an
isolated build passed. Development UI and physical pointer testing remain open.
At `606f31a`, the full suite passed 6,192 tests with 9 skipped; coverage passed
(93.76% statements, 87.79% branches, 94.01% functions, 95.56% lines). Full
lint, review lint, formatting, notebook compatibility within the suite and diff
checks passed. An earlier run overlapped source edits and is not counted.

Commit `415263d` routes group cut and delete ordering through the
selection plugin. The host retains lock checks, clipboard data, one-step history
and notebook mutation; failed copies do not remove content and scoped jobs expire
on return. Six focused suites passed 292 tests, including real undo/redo, locked
notes and stale callbacks. Typecheck, changed-file lint, review lint and an
isolated production build passed. Development UI remains unverified. At
`415263d`, the full suite passed 6,199 tests with 9 skipped; coverage passed
(93.77% statements, 87.79% branches, 94.01% functions, 95.56% lines). Full
lint, review lint, formatting, notebook compatibility within the suite and diff
checks passed.

Commit `4e694c9` moves group translation, scaling and rotation preview
sequencing into the selection plugin. The host retains calibrated geometry,
preview rendering and one-step history. Plugin shutdown discards an unfinished
group draft; retained transform jobs cannot act. Six focused suites passed 324
tests; typecheck, changed-file lint, review lint and an isolated build passed.
A synthetic 500,000-move benchmark measured 105.87 ms for plugin job sequencing
versus 0.80 ms for a direct increment; it excludes host guards, actual geometry,
rendering and pointer delivery. Physical interaction and Development UI are not
verified. At `4e694c9`, the full suite passed 6,205 tests with 9 skipped;
coverage passed (93.76% statements, 87.78% branches, 94% functions, 95.56%
lines). Full lint, review lint, formatting, notebook compatibility within the
suite and diff checks passed.

Commit `75a9b47` lets the selection plugin choose whether to
commit a changed translation, scale or rotation. The host checks the original
document and page, retains geometry and creates one history command; cancelled
or stale jobs cannot commit. Six focused suites passed 328 tests, including real
translation undo/redo, and a separate lifecycle suite passed 42 tests. Typecheck,
changed-file lint, review lint and an isolated build passed. Development UI and
physical input remain unverified. At `75a9b47`, the full suite passed 6,209
tests with 9 skipped; coverage passed (93.75% statements, 87.79% branches,
93.99% functions, 95.56% lines). Full lint, review lint, formatting, notebook
compatibility within the suite and diff checks passed.

Commit `c52f234` moves group category collection and clipboard completion into the
selection plugin. The host keeps clipboard data private, requires all categories,
excludes locked pictures and preserves the separate single-image copy path.
Six focused suites passed 306 tests, including a complete group cut with undo and
redo, incomplete and retained jobs, and stale plugin callbacks. Typecheck,
changed-file lint, review lint and an isolated build passed. Development UI
remains unverified. At `c52f234`, the full suite passed 6,213 tests with 9
skipped; coverage passed (93.75% statements, 87.78% branches, 93.98% functions,
95.56% lines). Full lint, review lint, formatting, notebook compatibility within
the suite and diff checks passed.

Commit `9a4fa88` moves the recording-removal workflow into the audio
plugin. The host checks the original document, current recording and protected
state, closes matching playback, creates the undoable removal and never deletes
the audio file. Five focused suites passed 47 tests, including real in-memory
undo/redo, disabled and stale jobs, and locked notes. Typecheck, changed-file
lint, review lint and an isolated build passed. No microphone or real recording
was used. At `9a4fa88`, the full suite passed 6,216 tests with 9 skipped;
coverage passed (93.75% statements, 87.78% branches, 93.96% functions, 95.56%
lines). Full lint, review lint, formatting, notebook compatibility within the
suite and diff checks passed.

Commit `147ae0c` routes device-transcription cancellation from both the audio sidebar and
notebook menu controls through the scoped audio plugin. The host retains the
speech engine; disabled or expired bindings cannot cancel a later job. Six
focused suites passed 151 tests; typecheck, changed-file lint, review lint and an
isolated build passed. No microphone or speech job was started. Device UI
verification remains open. At `147ae0c`, the full suite passed 6,219 tests with
9 skipped; coverage passed (93.75% statements, 87.78% branches, 93.95%
functions, 95.56% lines). Full lint, review lint, formatting, notebook
compatibility within the suite and diff checks passed.

Commit `ffad40f` routes the audio transcript-opening action through the plugin.
The host checks the original view, notebook, recording and transcript link before
opening it; retained or disabled actions cannot open a stale link. Five focused
suites passed 53 tests; typecheck, changed-file lint, review lint and an isolated
build passed. No actual transcript or external service was opened. At `ffad40f`,
the full suite passed 6,222 tests with 9 skipped; coverage passed (93.75%
statements, 87.78% branches, 93.94% functions, 95.56% lines). Full lint, review
lint, formatting, notebook compatibility within the suite and diff checks passed.

Commit `23e31f8` moves the shared pure sticker catalogue and ink
palette into the SDK, preserving the existing artwork, settings and host uses.
The built-in sticker plugin no longer imports private Core modules, and its
former allow-list exceptions were removed. Coverage still includes the catalogue.
Five focused suites passed 81 tests; typecheck, changed-file lint, review lint
and an isolated production build passed. At `23e31f8`, the full suite passed
6,222 tests with 9 skipped; coverage passed (93.75% statements, 87.78% branches,
93.94% functions, 95.56% lines). Full lint, review lint, formatting, notebook
compatibility within the suite and diff checks passed.

Commit `84355b5` moves the four shared pure calculator modules
into the SDK and exports the operations the built-in calculator uses. Host graph,
ink-math and settings callers use the same modules; algorithms and persisted data
are unchanged. The plugin import-boundary test now permits only the SDK and each
plugin's own folder, with no private-Core allow-list. Eight focused suites passed
367 tests; typecheck, review lint and an isolated production build passed. The
full suite passed 6,221 tests with 9 skipped; coverage passed (93.75% statements,
87.78% branches, 93.94% functions, 95.56% lines). Full lint, review lint,
formatting, notebook compatibility within the suite and diff checks passed.
SDK versioning and stabilization remain open.

The SDK boundary scanner now parses TypeScript imports and exports, including
side-effect imports, dynamic imports, import types and require calls; nonliteral
module loading fails the check. The boundary suite passed 3 tests and changed-file
lint and diff checks passed. This strengthens verification only; SDK versioning,
lifecycle audit and the remaining migrations are still open.

A disposable headless-browser export used the actual PDF export renderer,
`watermarkScene` and a generated vector PDF backdrop. PDFKit extracted the
source text from the output, and its rasterized page was visually inspected:
the red watermark appeared over the source page. The fixture supplied the
plugin scene directly, so this does not verify plugin registration or the
Obsidian dialog. The PDF, PNG, fixture source and isolated browser profiles
remain in `/private/tmp/finenotes-pdf-render.vQqbBQhc`. A regression now checks
that the resulting PDF content stream places both decoration images after the
embedded source page; three focused suites passed 22 tests and changed-file lint
and diff checks passed. Real Obsidian watermark/PDF-backdrop and share checks
remain open.

Commit `5b3d3dc` moves audio sidebar newest-first ordering into the audio
plugin. The host checks that returned indices are a complete permutation and
falls back to the original list for invalid or unavailable handlers; it keeps
file and transcript availability checks. The sidebar refreshes when its binding
starts or stops. Five focused suites passed 56 tests, including invalid and
sparse orders, lifecycle refresh and disabled callbacks; typecheck, changed-file
lint, review lint and an isolated build passed. No real recording or device UI
was exercised. At `5b3d3dc`, the full suite passed 6,225 tests with 9 skipped;
coverage passed (93.75% statements, 87.78% branches, 93.93% functions, 95.56%
lines). Full lint, review lint, formatting, notebook compatibility within the
suite and diff checks passed.

A second disposable headless export combined an ordinary ink page and a vector
PDF-backdrop page, both with the built-in watermark scene. PDFKit reported two
pages and extracted the source text from the second. Visual inspection of both
rendered PNGs showed the watermark and, respectively, the ink and source page.
The fixture and outputs remain under `/private/tmp/finenotes-pdf-render.vQqbBQhc`.
It bypasses plugin registration and Obsidian UI; those checks remain open.

The mixed-export fixture was then rerun with the actual watermark plugin
registered through `PluginHost` and `LayerRegistry`, using in-memory stub
storage and UI providers. Both rendered pages again showed the watermark;
source text remained extractable. The fixture also verified that disabling the
export setting or the plugin removes the export decoration. This is headless
integration evidence; the Obsidian dialog, real vault storage and device UI
remain unverified. The task-owned fixture and outputs are retained at the same
`/private/tmp/finenotes-pdf-render.vQqbBQhc` path.

Commit `15720d5` rejects manifest version components outside the
safe integer range, avoiding inaccurate compatibility comparisons. Three focused
suites passed 54 tests; typecheck, changed-file lint, review lint and an isolated
build passed. This does not authorize or implement third-party code loading.

Commit `7e10b58` validates runtime manifest field shapes before catalogue
processing, rejects invalid dependencies and safely reports blocked plugin
status. A malformed entry cannot prevent an unrelated healthy plugin from
starting. Three focused suites passed 56 tests; typecheck, changed-file lint,
review lint and an isolated build passed. No third-party loader was added. At
`7e10b58`, the full suite passed 6,229 tests with 9 skipped; coverage passed
(93.74% statements, 87.79% branches, 93.93% functions, 95.56% lines). Full
lint, review lint, formatting, notebook compatibility within the suite and diff
checks passed.

Commit `deb1276` catches rejected cross-realm promises and thenables
from guarded callbacks, rather than relying on same-realm `instanceof Promise`.
Only the failing plugin is stopped. Three focused suites passed 57 tests;
typecheck, changed-file lint, review lint and an isolated production build
passed. At `deb1276`, the full suite passed 6,230 tests with 9 skipped; coverage
passed (93.74% statements, 87.79% branches, 93.93% functions, 95.56% lines).
Full lint, review lint, formatting, notebook compatibility within the suite and
diff checks passed.

Commit `be1f98d` adds a local view-decoration example with a public SDK manifest and a
screen-only, view-scoped decoration. A host-backed test checks that the example
is excluded from export and released on view closure and plugin disable. Four
focused suites passed 6 tests; typecheck, changed-file lint and review lint passed.
The example is not automatically loaded or distributed.

Commit `e8aebc2` routes malformed, duplicate and incompatible
manifest diagnostics through the host's guarded reporter. A reporter exception
cannot prevent healthy plugins from starting. Three focused suites passed 58
tests; typecheck, changed-file lint, review lint and an isolated build passed.
At `e8aebc2`, the full suite passed 6,232 tests with 9 skipped; coverage passed
(93.74% statements, 87.79% branches, 93.93% functions, 95.56% lines). Full lint,
review lint, formatting, notebook compatibility within the suite and diff checks
passed.

Commit `be0be0b` rejects a converted notebook when the plugin
returns without saving it, rather than counting it as imported. A disposable
Xournal fixture verifies the error and confirms no notebook is created. Three
focused suites passed 49 tests; typecheck, changed-file lint, review lint and an
isolated build passed. The change has not been tested in Obsidian. At `be0be0b`,
the full suite passed 6,233 tests with 9 skipped; coverage passed (93.74%
statements, 87.79% branches, 93.93% functions, 95.56% lines). Full lint, review
lint, formatting, notebook compatibility within the suite and diff checks passed.

The SDK declaration check now compiles an independent in-memory consumer against
the emitted declarations, including calculator, sticker and audio contracts.
Three focused suites passed 5 tests; typecheck, changed-file lint and diff checks
passed. This verifies declaration usability, not SDK stability or distribution.

Commit `898cd07` waits for an import save started by a handler even if
the handler does not await it. Failed or duplicate detached saves are contained,
and a handler failure after a successful save is reported without hiding the
saved notebook. Three focused suites passed 53 tests; typecheck, changed-file
lint, review lint and an isolated build passed. The tests use disposable Xournal
fixtures and fake vault writes. At `898cd07`, the full suite passed 6,237 tests
with 9 skipped; coverage passed (93.74% statements, 87.79% branches, 93.93%
functions, 95.56% lines). Full lint, review lint, formatting, notebook
compatibility within the suite and diff checks passed.

A further import regression closes the dialog during a detached in-flight save
and verifies that the completed notebook is reported in the stopped notice.
Three focused suites passed 54 tests; changed-file lint and diff checks passed.
The test uses a fake vault and does not modify a notebook.

Commit `f930d28` moves the choice between highlighter text marks and ink
startup into the view-scoped pen plugin. The host retains calibrated samples,
stroke builders and rejoin/history operations; jobs expire on return and reject
out-of-order or stale actions. Four focused suites passed 228 tests, including a
real in-memory stroke rejoin, text-mark routing and disabled callbacks; typecheck,
changed-file lint, review lint and an isolated build passed. A synthetic 500,000
start benchmark measured 73.19 ms for plugin job sequencing versus 0.83 ms for
a direct increment; it excludes host guards, geometry, rendering and real input.
Physical pointer and Development UI acceptance remain open. At `f930d28`, the
full suite passed 6,243 tests with 9 skipped; coverage passed (93.74% statements,
87.79% branches, 93.92% functions, 95.56% lines). Full lint, review lint,
formatting, notebook compatibility within the suite and diff checks passed.

The pen lifecycle batch finishes an in-progress pen or highlighter gesture when
its active plugin binding is disposed, guarded by the original surface and
document. On unloading the same file, it finishes and saves the gesture before
the normal unload. In-memory regression tests cover rejoined stroke undo/redo,
replacement bindings and documents, and unload ordering; no live notebook was
modified. Five focused suites passed 271 tests; typecheck, changed-file lint,
review lint, formatting, diff checks and an isolated production build passed.
At commit `81b6dd8`, the full suite passed 6,251 tests with 9 skipped; coverage
passed (93.74% statements, 87.81% branches, 93.92% functions, 95.56% lines).
Full lint, review lint, formatting, notebook compatibility within the suite and
diff checks passed.
Document replacement while a stroke is in progress still needs investigation:
the original-document guard prevents finishing it into the replacement, but the
surface replacement path must also prevent a stale gesture from continuing there.

Clipboard lifecycle hardening captures the originating document for delayed
iOS and keyboard paste fallbacks, and rejects pending system-clipboard results
after document replacement or surface destruction. Tests cover an active paste,
same-page-ID replacement, closure and keyboard fallback. Three focused suites
passed 216 tests; typecheck, changed-file lint, review lint, formatting, diff
checks and an isolated production build passed. This does not complete the
selection plugin's remaining paste migration or desktop clipboard acceptance.
At `0922963`, the full suite passed 6,255 tests with 9 skipped; coverage passed
(93.74% statements, 87.81% branches, 93.93% functions, 95.56% lines). Full
lint, review lint, formatting, notebook compatibility within the suite and diff
checks passed.

The import plugin now suppresses an asynchronous read/conversion failure after
its job is cancelled. The host still reports notebooks saved before stopping.
Three focused suites passed 55 tests, including a late rejection; typecheck,
changed-file lint, formatting and diff checks passed. No vault files were used.

The unload path now checks the original file and document again after awaiting
audio shutdown before its explicit forced save. In-memory tests cover a file or
document changing during that await; three focused suites passed 243 tests and
typecheck, changed-file lint, formatting and diff checks passed. This is only an
unload race fix: the pen transaction and external-edit conflict protection remain
open, including Obsidian's own save behavior. The batch was committed as
`a124fd5`. Its isolated production build passed and its three build artifacts
were deployed to the canonically verified Development plugin directory; the
deployed `main.js` SHA-256 matched the isolated build. Obsidian's CLI reported
that Obsidian was not running, so this build was not reloaded or tested in UI.

The integrity batch stages a rejoin in the existing wet stroke builder. The
original stroke stays in the document, index and undo stack while drawing. The
dry renderer hides it temporarily. On a valid lift, the host replaces the
original command as one history step. The draft checks its originating document,
page and edit revisions. Replacement, conflict and stale shutdown release the
pointer and discard the draft. Normal browser cancellation and unloading can
still finish valid ink. The view attempts the guarded unload save on close.

Notebook saves now compare the full last loaded or successfully saved text
inside `Vault.process`. A stale file, document or baseline aborts before any
write. Each view serializes its writes, and a conflict blocks subsequent writes
until a fresh load. A matching notification for this view's own save does not
reset history. The notebook format and encoding are unchanged.

The conflict boundary is Obsidian's vault adapter queue. On the installed
desktop build, the adapter reads, runs the callback, and writes while holding
that queue. Independent filesystem clients can bypass it, and the adapter
does not guarantee rollback if a device or process fails after writing starts.
FineNotes does not attempt an automatic rollback that could overwrite external
data. Regression fixtures cover cancellation before the write, a rejected
commit that leaves bytes intact, and retries with the previous baseline. They
do not simulate a partial physical write.

Verification used disposable in-memory notebook fixtures. The six focused
suites passed 337 tests, and the six compatibility suites passed 122 tests.
The full coverage run passed 6,268 tests with nine skipped using two workers.
Coverage passed at 93.74% statements, 87.80% branches, 93.93% functions and
95.57% lines. Typecheck, lint, review lint and the isolated production build
passed. Two earlier full runs hit time limits in unchanged large-file,
declaration or geometry tests under higher concurrency. Desktop Obsidian and
physical Pencil behavior were not exercised in this batch.

### Closing-save blocker found when resuming from `d74869a`

The user authorized drawing migration to resume within the Obsidian vault
queue's consistency boundary, with a stop for any newly discovered silent data
loss. A disposable fixture reproduced such a loss during view close. No live
vault or drawing code was changed.

In the revision-checked write fixture in `tests/view/ink-view-file.test.ts`,
set an initial body edit, then use `delay` to set a second body edit and call
`requestBodySave()` inside the pending vault callback. Call `onClose()` and
assert that the persisted body contains the second edit. At `d74869a` the
assertion failed because only the first edit was on disk. There was no notice.
The temporary assertion was removed after reproducing the failure.

`InkView.writeFile` clears the view after a closing save if the encoder's page
edit count is unchanged. The text layer's input handler continues to update
`noteBody` and calls `requestBodySave`, which does not advance that count.
Closing can therefore clear the later body edit and invalidate the queued save.
The vault compare still protects the external revision, so this is a separate
loss of a local edit within the same view.

### Closing-save correction

The snapshot revision now combines page and notebook edits tracked by the
encoder with manual text and transcript edits. Text-only edits leave the
page cache intact. The background worker carries the captured revision to
the writer. The writer checks it in the existing `Vault.process` callback
and credits only that revision if the transaction succeeds.

Close retries up to three snapshots. It clears the view only if the current
revision has been accepted on disk. An external change to a dirty notebook
keeps the local document and history visible and blocks writes to the original.
If the accepted disk contents return, the same view can save again. If the
view closes or is replaced while still dirty, FineNotes attempts to create
a separate recovery notebook in the original folder. If that write fails,
the serialized snapshot remains in memory and the persistent notice gives
the “Save pending notebook recovery copies” command. That fallback requires
Obsidian to stay open until a recovery file can be created. There is no
automatic merge.

The tests drive the text edit that originally went missing, consecutive
writes, an unload behind an in-flight save, mixed ink and text with undo/redo,
external conflicts, document replacement, bounded retry and recovery after
a simulated vault failure. The notebook format and vault compare boundary
are unchanged.

The final focused save, load-guard, pen and surface suites passed 284 tests.
The full run passed 6,275 tests with nine skipped using two workers.
Coverage passed at 93.74% statements, 87.80% branches, 93.93% functions and
95.57% lines. The six notebook compatibility suites passed 122 tests.
Typecheck, lint, review lint, formatting, diff checks and an isolated
production build passed.
The first full run found two command catalogue expectations
that needed the new recovery command. They passed on rerun. Verification
used disposable fixtures. No live vault or device was used.

### Selection clipboard placement

Commit `3252cf2` makes the selection plugin choose internal clipboard placement through
`SelectionPasteJob`. The SDK helper preserves original-position, viewport,
press-point, cascade and page-edge behavior. The host validates the current page
and clipboard entry, clamps the proposed offset, mints IDs and inserts one
undoable step. The shared internal clipboard works when the selection plugin
is unavailable. Native clipboard and Smart Clip routing are unchanged.

Six focused suites passed 333 tests with placement parity, fresh IDs, real
in-memory undo/redo, stale page and view bindings, Smart Clip and the existing
notebook save regressions. Typecheck, changed-file lint, review lint, formatting,
diff checks and an isolated production build passed. A headless smoke benchmark
took 2.79 ms for 200,000 placements with one occupied probe and 32.72 ms for
200,000 with 40 occupied probes. This measures placement arithmetic with
synthetic predicates and excludes host hit testing, rendering and physical input.
Obsidian was not running, so desktop and device parity remain open.

### Pen shape-hold policy

Commit `e782c7d` lets the built-in pen plugin control draw-and-hold eligibility through
`hold-shape`. The surface keeps the hold timer, calibrated samples, geometry
recognition and preview. It checks eligibility when arming, when the timer
fires and when lift or cancel completes a hold. A moving hold re-arms without
another plugin call. The separate Shapes preset tool, recognition settings,
practice behavior and non-destructive rejoin paths stay intact. The hold
preview uses one copy of the input points for recognition and diagnostics.

Five focused suites passed 511 tests, including a real recognized rectangle,
a pending hold declined by the plugin, plugin disable, the time-critical
movement call count, and existing notebook save protections. Typecheck,
lint, review lint, formatting, diff checks and an isolated production build
passed. Physical hold timing and stylus behavior remain unverified.
At `e782c7d` the full suite passed 6,281 tests with nine skipped. Coverage
passed at 93.74% statements, 87.80% branches, 93.93% functions and 95.57%
lines. Notebook compatibility passed within the suite.

### PDF import save lifecycle

Commit `d671498` makes the import modal wait for a PDF save that has already started, even if the
handler returns without awaiting it. It blocks another file or PDF result
from starting while that save is pending and publishes the stopped count
after the write settles. A disposable fixture cancels the dialog while an
attachment is being staged and verifies that the complete notebook is reported
and its attachment kept. The existing staged-write rollback remains host-owned.

All 16 import format, workflow and SDK suites passed 268 tests. Typecheck,
changed-file lint, review lint, formatting, diff checks and an isolated
production build passed. No live vault was used in these tests.

### Development verification

The build at `d671498` was copied only to the canonical Development plugin
directory, byte compared against the isolated build and reloaded. The
Development-scoped desktop CLI confirmed the vault path and checked that
open FineNotes tabs were empty or disposable before reload.

In a fresh disposable notebook, the text layer persisted an initial edit.
A subsequent `Vault.process` modification preserved the external text
in the original file and kept the unsaved local text visible. Closing the
tab produced `FineNotes Disposable Save Lifecycle 20261129 (recovered).notebook.md`
with the local edit. The original still held the external text.

The import dialog opened a one-page, one-stroke Xournal fixture under
`FineNotes Disposable Migration 20261129/`. Internal paste produced a distinct
stroke ID; undo returned the count to one and redo restored two. The saved
notebook matched the view's serialized text. Export through the real dialog
created one PDF in the fixture's Exports folder. Reopening the 42,782-byte file
with PDF-lib confirmed one 612.13 × 791.76 point page and a content stream.
The checks used desktop commands and DOM controls scoped to Development.
No external service or physical stylus was exercised.

### Page template PDF export lifecycle

Commit `a6e4538` carries the templates SDK view lifetime into page PDF rendering and
storage. Replacing the notebook, removing the page or stopping the plugin
before the write cancels the operation. Template storage rechecks the source
after measuring the PDF and before creating its file. The source notebook,
export settings, PDF renderer and library naming remain host-owned.

Four focused suites passed 88 tests. The full suite passed 6,287 tests with
nine skipped, including notebook compatibility. Coverage passed at 93.74%
statements, 87.80% branches, 93.94% functions and 95.57% lines. Typecheck,
lint, review lint, formatting, diff checks and an isolated production build
passed. The initial build found an untyped test spy; the typed spy passed the
rerun and made no runtime change.

The verified `a6e4538` build was deployed and byte compared only in Development.
The live Save page as template command used an in-memory library destination
inside the disposable fixture folder. It produced a 42,789-byte one-page
PDF with a content stream. The source notebook stayed byte-for-byte unchanged,
and the previous library setting was restored without saving a settings change.

### Local SDK package rehearsal

`8130cbb` adds `npm run sdk:rehearse`, which creates a private SDK package under a new temporary
directory. The script bundles only SDK source, emits SDK declarations, compiles
a TypeScript consumer outside the repository and imports the package by name
in Node. The package continues to advertise draft SDK 0.1.0. FineNotes remains
the runtime for plugin activation and services. No distribution mechanism was
added.
The rehearsal, the three declaration, boundary and template suites (five
tests), changed-file lint, formatting and diff checks passed. The successful
artifact was left in its task-owned temporary directory.

### SDK fallback cleanup and Development plugin management

The production surface already receives the pen and selection clipboard
callbacks in every view. The host no longer duplicates the pen plugin's
gesture policy in an unreachable fallback. The shared clipboard still works
when the selection plugin is disabled through the explicit unbound result.
Five focused suites passed 291 tests. The full suite passed 6,287 tests
with nine skipped and all coverage thresholds, including notebook
compatibility. Typecheck, lint, review lint, formatting, diff checks and an
isolated production build passed.

In Development, the real FineNotes settings controller exposed the
Selection catalogue row with state, version, SDK range and capabilities.
Disabling Selection changed its status to disabled; re-enabling restored
the prior setting and active status. The disposable notebook bytes were
unchanged. This exercised the native settings controller directly.
Automated navigation to the nested settings page did not complete.

### Shape diagnostics create-only output

The `Copy shape diagnostics` command previously called `vault.modify` on
any file named `FineNotes shape diagnostics.md`. It now uses `Vault.create`
with a new random 128-bit filename suffix per report. A reservation covers
pending commands on this host, and known filename collisions are retried up
to five attempts. The command reports the actual saved path or a write
failure. Clipboard fallback still saves the report when copying is unavailable.
The disposable fake-vault tests cover exact preservation of the old path,
indexed and unindexed collisions, concurrent commands, I/O failure and
retry, collision exhaustion, and user feedback. All 105 command tests passed.
Obsidian's public create API performs its own check before the underlying
write. Random names avoid a predictable race with an independent writer,
but the API gives no atomic exclusivity against an independent filesystem
writer that targets the same newly generated pathname. The regression used
disposable fake-vault data; no overwrite was attempted in a live vault.
The fix is recorded in `3b370ad`.

### M11 bundled plugin diagnostics

The **Copy bundled plugin diagnostics** command now exposes the FineNotes and
SDK versions, live resource count and compiled-in plugin status. It copies
safe fields and typed errors only, with no error messages, stacks, credentials,
document paths or notebook contents. The command requires a live host and
reports clipboard failure. Its tests exercise the real host catalogue, missing
dependencies, SDK incompatibility, failed activation and cleanup. Focused
tests passed (238 passed, four skipped). The full suite passed 6,294 tests
with nine skipped and coverage of 93.74% statements, 87.81% branches, 93.94%
functions and 95.57% lines. Typecheck, lint, review lint, formatting, diff checks
and an isolated production build passed. The private SDK package rehearsal and
66 focused notebook format, wire and golden compatibility tests passed.
The approved local M11 foundation at `3f8f46f` has manifests, compatibility
validation, local settings, templates, developer examples and diagnostics.
SDK 1.0 stability and final acceptance remain open.

The verified build was deployed only to Development and byte compared before
reload. In the disposable import notebook, the registered shape diagnostics
command saved a synthetic report under a unique name; the source notebook was
unchanged. The desktop CLI did not provide a reliable clipboard interceptor,
so bundled and shape clipboard output remain verified by automated tests only.

### M8.4 Audio sidebar transcription and output storage

The audio plugin now chooses the transcription destination through the
view-scoped SDK. With no cloud transcription provider available, a tap starts
the device path. With a provider configured, the existing menu offers both
destinations. The host checks the originating file, document, recording,
panel and binding before starting a choice, and prevents repeat use of a
menu callback. Provider configuration and consent still belong to the host.
Panel replacement and disposal release the menu and observer. Eight focused
audio and SDK suites passed 52 tests at `b81b709`, including stale menu and
disabled plugin cases.

Two disposable tests reproduced same-path collisions when two transcripts
saved at once or two recorders flushed their first chunks at once. The shared
host audio output writer reserves pending paths across views, keeps the existing
numbered filename convention, and retries vault-reported collisions. Regressions
check separate files, ordered binary chunks, exact preservation of colliding
content and recovery after a failed write. The reservation covers FineNotes
audio writers sharing an Obsidian vault, and the public vault API provides no
atomic create guarantee against independent filesystem writers.
Twelve focused suites passed 135 tests. The full suite passed 6,305 tests with
nine skipped and coverage of 93.74% statements, 87.81% branches, 93.93%
functions and 95.56% lines. Ninety focused format and recording regression tests
passed. Typecheck, lint, review lint, formatting, diff checks and an isolated
production build passed. No device recording, speech model run or cloud
request was made.

The verified build at `266e1ee` was deployed only to Development. A generated
one-second silent WAV played through the real Audio sidebar and reopened the
player. The sidebar dispatched one on-device selection to a stub. With a
synthetic configured provider, the destination menu opened; its native menu
items were not verified through the desktop CLI. The disposable notebook's
bytes stayed unchanged. No recording, model run or cloud request was made.

### M8.5 Archive dispatch and cancellation

The existing public selector now chooses the archive reader before full
inflation for a single notebook, a packed backup entry or an unpacked package
folder. The host inspects file names and only reads entry data during a
reMarkable probe. Backup ordering and the existing package candidates stay in
place. The host validates the selector result and expires its probe after use.
Cancelling Notability import during PDF measurement prevents later measurement
and conversion. Focused importer, modal and SDK suites passed 279 tests. The
full suite passed 6,307 tests with nine skipped and coverage of 93.76%
statements, 87.81% branches, 93.96% functions and 95.59% lines. Sixty-six
focused notebook compatibility tests passed, as did typecheck, lint, review
lint, formatting, diff checks and an isolated production build. The committed
batch is `c5406c2`. A synthetic backup containing a Goodnotes notebook created
`Archive Export aDHBy2vE/Nested/Nested.notebook.md` through the installed
Development import dialog.

### M8.6 PDF output conflicts and cleanup

Focused disposable fixtures reproduced same-path writes in both the streamed
and composed paths. The host now reserves each staging and final name across
FineNotes saves in the same vault and retries known destination conflicts. It
also checks the staged file identity before append, publish and cleanup. A
sharing read failure keeps the already saved PDF and reports its path. The SDK
export selection and rendering flow remain unchanged. The reservation does not
make Obsidian's create or rename APIs atomic against independent filesystem
writers. Ten focused PDF and audio storage suites passed 115 tests. The full
suite passed 6,312 tests with nine skipped and coverage of 93.76% statements,
87.81% branches, 93.96% functions and 95.59% lines. Sixty-six focused notebook
compatibility tests, typecheck, lint, review lint, formatting, diff checks and
an isolated production build passed. The verified build was deployed and byte
compared only in Development.
Commit `73468b1` records the change. The real Development export from the
disposable archive notebook produced a 24,767-byte PDF and no partial file.
PDFKit reopened and rendered one 448.78 × 580.74 pt page with the expected red
stroke. The imported notebook's bytes stayed unchanged. Real sharing and a
live watermark overlay on a PDF backdrop remain open.

The Node v26.13.0 scale run measured erase at 0.8 and 2.4 ms (50 and 200 pages),
within the 0.8–0.9 and 2.3–2.5 ms baseline ranges. The 100-page PDF-backed
export took 11,010 ms and produced 3.5 MB with 2.8 MB peak heap, within the
recorded 10,833–11,070 ms baseline. This is a headless result.

### M9 Ruler companion ownership

The pen companion's ruler toggle now calls the scoped ruler plugin. The
plugin reads visibility and sets the next value through its existing public
service, so a ruler shown from the companion is hidden when its owner stops.
Tests reproduce the old direct Core call and check detachment, disabled
callbacks, toolbar state and settings persistence. Focused SDK, surface and
ruler suites passed 249 tests. Typecheck, changed-file lint, review lint,
formatting and diff checks passed. No physical pointer test was performed.
The batch is committed as `975e2d9`.

### M9 Shape and table draft consistency

Preset shapes and tables now carry the same original document, page and host
content revision as pen drafts. The host checks the token before dispatch,
before plugin effects and on commit. A stale draft clears the input and preview
without writing history; a valid browser cancel still finishes the shape as
before. Disposable regressions cover rectangle and table releases after
replacement, a revision change and plugin shutdown. Existing completion tests
also exercise rectangle undo/redo and table undo. Focused suites passed 269
tests. The full suite passed 6,319 tests with nine skipped and coverage of
93.76% statements, 87.81% branches, 93.96% functions and 95.59% lines. Full
lint, review lint, formatting, diff checks and an isolated production build
passed. The full suite includes notebook compatibility.
Commit `7098904` records the fix. Its build was deployed to Development. A
ruler shown from the companion was hidden on disable and the original active
state was restored. The desktop automation returned no visible page geometry
for the synthetic pointer check; shape pointer and keyboard behavior in the
installed view remain unverified.

### M10 Legacy shape routing and SDK entry point

Removed the obsolete freehand Shape-tool recognition branches. Production
Shape presses use the scoped preset handler for shapes and tables, and the pen
and highlighter still use plugin policy for hold and lift recognition. The
legacy `auto` preference still normalizes to rectangle. The boundary regression
now requires both bundled plugins and examples to use the SDK entry point and
verifies that SDK subpaths and Core imports are rejected. Updated the SDK
specification to point to the current declarations and private package
rehearsal. Six focused suites passed 251 tests, 66 compatibility tests passed,
and the private package rehearsal, typecheck, lint, review lint, formatting and
diff checks passed. SDK 1.0 remains open.
The batch is committed as `ceb90f9`.

### M8.5 Concurrent notebook creation and rollback

The importer and ordinary notebook creation now share an ordered host write
queue per vault. Name allocation and staged attachments stay inside the same
operation. A queued import can cancel before staging, and a failed operation
does not stop later saves. Import rollback checks both the saved path and file
identity before trashing a staged attachment. The queue does not provide atomic
create against independent filesystem writers. Disposable tests reproduced
the same-name race and verified collision handling, queued cancellation, failed
write recovery and protected replacements. The focused run passed 447 tests,
including notebook compatibility. The full suite passed 6,324 tests with nine
skipped, and coverage passed at 93.76% statements, 87.81% branches, 93.96%
functions and 95.59% lines. Typecheck, lint, review lint, formatting, diff checks
and an isolated production build passed.
The storage changes are committed as `7c5bdd1`.

The local Grape model was ready in Development. An exclusively created
synthetic fixture with 28 strokes was read as `hello world`, `helo world` and
`[[hel20]]`. This verified real model execution with no cloud request.

### M8.2 Development handwriting acceptance

The real word checker flagged `helo` and the correction popover offered
`hello` as its closest word. Semantic selection read the selected stroke IDs
as `helo`. The real correction action saved the corrected label to an isolated
store. A fresh store reloaded the training example and suppressed the same
flag; the notebook was unchanged by correction. A later check used the actual
text-entry dialog. It prefilled and focused `helo`, accepted `hello` on Enter,
closed, saved exactly one isolated training example and suppressed the flag
after a fresh store load. The notebook bytes were unchanged. The handwritten
link suggestion prefilled the real link picker. Selecting another disposable notebook as the
target created a link, which passed keyboard undo, redo, saving and reload with
all 28 strokes preserved. A separate isolated learner took 12 synthetic
examples, loaded the local model, completed one training step and cancelled
without committing a learned model or settings. No physical input or cloud
service was used.
A second isolated run reached all 100 training steps and returned without
publishing a learned model or writing settings. A later instrumented run
captured the actual evaluation. It trained on ten synthetic examples, held
out two and read all ten held-out characters correctly with both models.
The accuracy gate kept the built-in model. The test recorded no model or
settings writes and preserved the synthetic training data.

### M8.3 Saved Ask chat consistency

Open and newly saved chats now retain their exact file bytes and identity as
the revision that the next save must match. The comparison runs inside
`Vault.process`, including a check that the originating view remains active.
On conflict the original stays unchanged and the current conversation is
saved to a new path with user feedback. Turning saving off checks the saved
identity and bytes before trashing. Revision checks apply to Obsidian-coordinated
writes and do not make direct filesystem writes or trash operations atomic.
Six new tests exercise ordinary updates, overlapping saves, concurrent external
changes, stale views, failed writes and protected replacements. Focused Ask,
SDK and format suites passed 206 tests. The full suite passed 6,330 tests with
nine skipped, and coverage passed at 93.76% statements, 87.81% branches, 93.96%
functions and 95.59% lines. Typecheck, lint, review lint, formatting, diff
checks and an isolated production build passed. No external AI request was
made.
The batch is committed as `e673446`.

### M10 SDK 0.2.0 compatibility version

SDK 0.2.0 versions the required Audio sidebar and Ruler companion handlers
and the archive selector's synchronous probe contract. Bundled plugins and
examples now declare `^0.2.0`; the catalogue rejects the previous draft range.
An independent, private package rehearsal compiled consumer declarations for
the three changed contracts and loaded the public SDK from JavaScript.
Focused SDK and integration suites passed 581 tests with four skipped. The
full suite passed 6,331 tests with nine skipped and coverage of 93.76%
statements, 87.81% branches, 93.96% functions and 95.59% lines. Typecheck,
lint, review lint, formatting, diff checks and an isolated production build
passed. The batch is committed as `4b09f43`. The 1.0 freeze remains gated on
remaining acceptance.

### M8.3 and M8.6 Development acceptance

The installed SDK 0.2.0 build used the real scoped Ask storage service with
synthetic conversation data. An independently edited source chat retained its
exact text and a new copy held the pending local answer. The disposable
notebook was unchanged. No provider request was made.

The real Export PDF dialog produced a plain and a watermarked one-page A4
vector PDF from the same disposable notebook. PDFKit reopened both and
extracted the same source text. Rendered pages retained the title and rule,
with the watermark visible only when opted in. Notebook bytes were unchanged
and the watermark plugin's original state was restored. External share
destinations were not exercised.

### M10 Image and annotation actions

Removed the duplicated image, task and handwritten link action definitions
from the surface. The active SDK contributions supply the production menus;
the host retains selection guards, rendering, persisted link taps, content
mutations and history. Focused view and SDK suites passed 328 tests, and three
annotation tests verified production menu metadata and shutdown. Image,
task and link menu fixtures capture parity with the removed definitions and
verify that retained callbacks cannot edit after plugin deactivation.

The full suite passed 6,332 tests with nine skipped. Coverage passed
(93.76% statements, 87.84% branches, 93.96% functions, 95.59% lines).
Notebook compatibility and SDK boundary checks passed 146 tests. Typecheck,
lint, review lint, formatting, diff checks and an isolated production build
passed. The build was installed and byte-verified in Development.
The batch is committed as `e8c251f`.

### M8.4 On-device speech startup and cancellation

The host reserves one local job before checking the model or opening a
confirmation. Competing starts receive the existing busy notice. Release and
shutdown invalidate pending checks. Worker cancellation invalidates delayed
model and runtime reads, and the job checks cancellation before starting
recognition or writing a result. The worker uses the model store chosen by
that job, including when settings change while decoding runs.
The distinction between preflight and a running job is preserved, so an
active transcription may still finish after its notebook view closes.

Focused audio tests passed 85 checks. Full coverage passed with 6,337 tests
and nine skipped (93.76% statements, 87.84% branches, 93.96% functions and
95.59% lines). Notebook compatibility and SDK boundary checks passed 146
tests. Typecheck, lint, review lint, formatting, diff checks and an isolated
production build passed. The Development vault had no cached speech model,
so this batch used local fixtures for transcription and cancellation.
The batch is committed as `ea49e45`.

### M9 Development pointer and keyboard acceptance

The installed build handled synthetic desktop mouse events in a foregrounded
disposable PDF-backed notebook. Pen, highlighter, preset shape, rectangular and
freehand lasso, and eraser passed using the actual input handlers and tool
shortcuts. A cancelled ordinary lift preserved valid ink, as on WebKit, and
keyboard undo and redo restored and replayed the stroke. The full drawing
journeys were undone and saved, preserving the original notebook bytes.

### M9 Group selection actions and SDK 0.2.1

The selection plugin now supplies the lasso's Lock ink, Cut, Copy, Duplicate,
Paste, Shrink selection and Delete controls through the public editing-action
contribution. The host keeps target identity, clipboard access, protection,
history and menu layout, including contributions from other features. A
retained action is rejected after the selection or document changes or after
the plugin is disabled. SDK 0.2.1 adds the selection editing state and shrink
operation while retaining compatibility with the general 0.2.0 range.

The final byte-verified Development build showed all seven actions. Clicking
Duplicate created a second stroke, followed by working undo and redo.
Disabling the plugin released the tool and blocked the retained Delete
action. The plugin state, tool settings and notebook bytes were restored.

The six-tool benchmark used 20 synthetic pointer samples per gesture and the
median of 12 timed gestures per tool. The prior build measured 2.9 ms pen,
3.4 ms highlighter, 3.4 ms shape, 3.5 ms selection, 3.5 ms eraser and 0.5 ms
ruler. The candidate measured 4.4, 3.6, 4.4, 4.9, 4.6 and 0.5 ms. A separate
prior-build run measured 4.0, 3.9, 5.0, 5.2 and 5.3 ms for the first five tools.
These short timings varied across all tools. This measures synchronous
desktop event work and provides no evidence about physical stylus latency
or frame delivery. The durable scale baseline comparison is recorded above.

Focused view and SDK coverage passed 426 tests, and the final placement
check passed 278 tests. Full coverage passed 6,337 tests with nine skipped
(93.76% statements, 87.84% branches, 93.96% functions and 95.60% lines).
Notebook compatibility and SDK boundary checks passed 146 tests. Typecheck,
lint, review lint, formatting, diff checks, an isolated production build and
the standalone SDK declaration and JavaScript rehearsal passed.
The batch is committed as `0846622`.

### M10 Graph and comment read access

Removed duplicate graph edit and comment creation menu handlers. The active
SDK contributions still invoke the original commands and dialogs with a
view lifetime. Persisted graphs remain explorable with the graph editor
disabled, and comment markers still open a read-only comment with annotation
editing disabled. Protected notebooks also show the comment read-only.
Existing persisted task, link and table rendering is unchanged.

Three regressions reproduced the unscoped graph editor, comment creation and
mutable comment when the editing contribution was absent. The focused
editor, surface and SDK tests passed 226. All 6,340 tests passed with nine
skipped (coverage 93.76% statements, 87.84% branches, 93.96% functions,
95.60% lines). Notebook compatibility and SDK boundary checks passed 146
tests. Typecheck, lint, review lint, formatting, diff checks and an isolated
production build passed.
The batch is committed as `9f167c4`.

### M9 Selected shape styles and SDK 0.2.2

The shape plugin now contributes the established Fill, Line, Corners and
Arrows controls for selected shapes. The host computes the applicable style
summary, validates the originating document and selection, and applies the
restyle through the existing history command and renderer invalidation.
Visible menus now refresh after the host advances the document revision.
This also keeps other contributed actions usable across consecutive edits.

The installed runtime applied two consecutive styles to disposable ink and
verified undo, redo and revocation of a retained action after plugin disable.
The canvas window was hidden during this check, so it exercised actual
registered actions instead of a visible selection menu. The same runtime
opened the existing comment read-only with annotation editing disabled.
The live marker and enabled edit dialog were not verified in that hidden
window. Focused automated coverage verifies both branches. All fixture
changes were undone, and the original notebook bytes matched.

Development rendered the real 480 × 679 template preview PNG. It decoded
successfully and contained 1,190 blue pixels from the source PDF rule.
The diagnostics clipboard sink could not be intercepted in the app.

Focused shape, surface and SDK tests passed 386. The full run passed 6,341
tests with nine skipped. Coverage passed (93.76% statements, 87.82% branches,
93.96% functions and 95.60% lines). Notebook compatibility and SDK boundary
checks passed 146 tests. Typecheck, lint, review lint, formatting, diff checks,
isolated production build and private SDK rehearsal passed. Development's
installed files matched the isolated build byte-for-byte.
The batch is committed as `f75a15e`.

### M8.6 Selected sticker PNG export

The PNG destination is bound to the originating selection, notebook revision
and active sticker contribution. Encoding checks the scope before passing
bytes to storage. The attachment writer rechecks it after preparing the
folder and reserves each path until its create-only write finishes. It
preserves existing files, releases a failed reservation, and prevents two
FineNotes attachment writes in the same vault from selecting the same name.
An already started successful write is reported and retained. These
reservations govern FineNotes writers in this app process.

The installed Development build saved two simultaneous exports as separate
files in a fresh disposable folder. Both decoded to the same 252 × 189 PNG,
with 5,874 blue pixels and 41,754 fully transparent pixels. A retained
action attempted after disabling the stickers plugin created no third file.
The plugin and folder settings were restored, and undo restored the source
notebook byte-for-byte.

Focused image, surface and SDK checks passed 240 tests. The full run passed
6,344 tests with nine skipped. Coverage passed (93.77% statements, 87.83%
branches, 93.98% functions and 95.61% lines). Notebook compatibility and SDK
boundary checks passed 146 tests. Typecheck, lint, review lint, formatting,
diff checks, isolated production build and private SDK rehearsal passed.
The installed SDK 0.2.2 catalogue reported 36 active built-ins and zero
blocked or failed entries. The last implementation commit is `cc8ca9a`.
A fresh isolated build from that checkpoint matched all three installed
Development artifacts byte-for-byte.

## Release acceptance

| Scope            | Verified software and Development evidence                                                                                                                                                                                        | Acceptance still open                                                                                                                                                       |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M8.1–M8.2        | Scoped search and handwriting workflows. Real Grape output, correction and its saved training example, semantic selection, handwritten link with history and reload, training cancellation and accuracy gate.                     | Physical handwriting and touch journeys on target devices.                                                                                                                  |
| M8.3–M8.4        | Cloud and audio plugins sequence jobs, cancellation and presentation through SDK contracts. The host retains provider connections and consent. Scoped Ask chat conflict recovery and desktop WAV playback verified.               | Configured cloud providers, real microphone permission/recording and on-device audio transcription. The Development speech model was absent.                                |
| M8.5–M8.6        | Scoped archive, import and PDF/export workflows. Disposable Xournal, Goodnotes and PDF imports, plain and watermarked vector PDFs and decoded PNGs. Compatibility and fault-injection fixtures cover stored formats and rollback. | Native share delivery and physical/mobile capture and picker journeys.                                                                                                      |
| M9               | Production drawing policies and controls are supplied through scoped contributions. Desktop synthetic pointer and keyboard journeys, local history, SDK lifecycle and headless scale tests passed.                                | Pressure, tilt, hover, barrel input, palm rejection, touch, ruler pinch and latency/frame/memory checks on target devices.                                                  |
| M10–approved M11 | SDK 0.2.2 declarations and runtime compile for an independent consumer. Entry-point import boundary, built-in manifest validation, local enable/disable, templates, examples and redacted diagnostics are implemented.            | The SDK 1.0 freeze awaits the required acceptance. Diagnostics clipboard output was verified in tests; the native clipboard sink was unavailable to the desktop automation. |

The host retains calibrated input, geometry and rendering, codecs, provider
credentials, persistence and history. Existing notebook recovery behavior
remains covered. Revision-checked writes rely on Obsidian's `Vault.process`
queue. Independent filesystem writers remain outside that guarantee.

## Environment and next action

The only authorized live vault is `/Users/theckel/ObsidianTest/Development`.
Verify its canonical plugin destination before each deployment and confirm
the active view belongs to the disposable fixture before any UI action.

Next: resume with the open release acceptance checks above. Use disposable
notebooks on the authorized devices, and use synthetic data for provider
checks with existing user-authorized configuration. Record the device, OS,
stylus and exact results in this journal before closing the matching gate.
Review the stable SDK freeze after those gates pass.

### Final release review on 2026-11-29

The checkout at `5a58f2d` passed 6,344 tests with nine skipped. Coverage
passed at 93.77% statements, 87.83% branches, 93.98% functions and 95.61%
lines. The 146 notebook compatibility and SDK boundary checks, private package
rehearsal, typecheck, lint, review lint, formatting and isolated production
build passed. The built `main.js`, `manifest.json` and `styles.css` matched
the canonical Development installation byte-for-byte. The Development host
reported 36 active bundled plugins.

In a visible Development window, a disposable comment marker opened an
editable dialog with annotations enabled and a read-only dialog after disable.
Re-enabling the plugin and undoing the test restored the notebook byte-for-byte.
The template README's stale SDK version was corrected to 0.2.2.

The reproducible remaining procedures and evidence requirements are in
`RELEASE_ACCEPTANCE.md`. The visible shape-style menu, system clipboard,
physical device, microphone, configured cloud and native share tests remain
open. Full production feature parity and SDK 1.0 acceptance depend on those
outstanding checks.

### Desktop shape acceptance on 2026-11-29

On macOS 27.2.1 arm64 with Obsidian 1.15.1, the Development vault and the
disposable vector notebook, the visible Shape tool's nested Style menu
offered and successfully switched all three fill choices, three line choices,
rounded corners and three arrowhead choices at each end. The original settings
were restored. The trigger toggled the submenu, Escape closed it and returned
focus, and a press on the notebook canvas dismissed it.

A press outside the notebook host initially left the menu open. The toolbar
now also listens for document pointer presses and removes that listener on
disposal. A regression covers the outside-host press and cleanup. The
installed development build then closed the visible submenu on that press.
The visible selection menu applied a dashed line and soft fill consecutively,
then undid and redid the fill. Undo restored the disposable notebook to its
original bytes.

Copy Shape Diagnostics created a fresh report containing the exact exported
diagnostics, and the actual system clipboard matched the report. A simulated
vault collision caused a retry and a second new report. A simulated write error
showed the failure notice. An existing disposable report remained unchanged
through both tests. Existing automated tests cover indexed and reported
collisions, concurrent writes and exhaustion. As previously recorded,
`Vault.create` does not provide an atomic exclusive create against an
independent filesystem writer.

After the fix, 6,345 tests passed with nine skipped and coverage of 93.77%
statements, 87.83% branches, 93.98% functions and 95.61% lines. The 146
notebook compatibility and SDK boundary checks passed, along with typecheck,
lint, review lint, formatting, diff checks and an isolated production build.
All three installed Development artifacts matched that build byte-for-byte.
Physical and external-service acceptance remain open.

### M12 initial inventory and metadata batch, 2026-11-30

`M12_SETTINGS_INVENTORY.md` records existing keys, proposed ownership and
the current persistence boundaries. Plugin manifests can now supply optional
description, icon, author and category; the catalogue validates these fields
and the host exposes them in status snapshots. No settings have been migrated
and the existing settings UI and lifecycle controls are unchanged. M12 remains
open: settings providers, unified UI, plugin migrations, persistence and
desktop acceptance have not been implemented or verified.

The full suite passed (6,346 tests; nine skipped), as did typecheck, both lint
checks, formatting, coverage thresholds and an isolated production build.
Coverage was 93.77% statements, 87.82% branches, 93.98% functions and 95.61%
lines. No Development vault deployment or desktop UI test was performed.

### M12 settings error display

The existing bundled-plugin list no longer displays raw lifecycle error text,
which can contain private request details. The list and settings migration are
otherwise unchanged; M12 remains open.

### M12.1 registry list, desktop acceptance pending

The Plugins page now takes rows from the runtime host, including reference
plugins, groups declared categories, displays capability badges and uses
plugin lifecycle controls. Legacy tool pages remain available. Reference
plugins can be enabled individually while preserving the old preview default.
No settings-provider gear is present because no provider contract exists yet.
Most bundled manifests do not yet declare icon or category metadata.

The focused tests, full suite (6,346 passed, nine skipped), coverage,
typecheck, lint, review lint, formatting and isolated build passed. An initial
parallel coverage run timed out in the SDK declaration test; the standalone
rerun passed. The build was deployed to the Development vault. Desktop
acceptance is incomplete: after Hot Reload, computer-use actions repeatedly
returned `noWindowsAvailable`, so the new page, search, toggles and narrow
layout were not verified in the running application. M12.1 remains open.

### M12.1 desktop follow-up

On 2026-11-30 computer use reconnected to Obsidian's open Development vault;
the Obsidian vault registry resolves that vault to
`/Users/theckel/ObsidianTest/Development`. The Plugins page showed capability
badges, and the Changelog toggle changed its status to disabled and back to
active. Obsidian settings search returned Handwriting and its plugin page.
All 36 manifests now supply categories and icons; after deployment the page
showed multiple category headings and visible icons. The settings window at
its observed width displayed these rows without clipping. A drag did not resize
the window, so a narrower layout has not been verified. Settings-provider
gears and the remaining M12 migration are still outstanding.

During the UI session, a stale accessibility index selected the notebook area
instead of the command palette; typed shortcut characters changed tool state
and made Undo available. Undo was invoked immediately. The notebook's original
bytes were not recorded, so exact restoration was not verified.

### M12.2 integrity inspection and provider implementation

Read-only inspection identified `Dev/Dev.notebook.md` as the affected file:
1,510 bytes, SHA-256
`af717888043f53b199f97b17ffee79913eb774890c5551e63ba37e428d48c79f`.
The vault has no Git repository and no second matching notebook filename was
found. No earlier checksum or exact fixture match was established; restoration
is unproven. The notebook was not overwritten or restored speculatively.

The draft provider contract, independent settings host lifetime, automatic gear
and Reference Watermark provider are implemented. A regression verifies access
while disabled, persistence across settings sessions and revocation on close.
Document navigation, full UI acceptance and the preference migration remain
open. No further notebook UI interaction was performed for this batch.

The SDK now also waits for asynchronous document controls and revokes document
sessions when the source view changes. The dedicated empty fixture
`FineNotes Disposable M122 20261130.notebook.md` was created exclusively and
opened before subsequent UI interaction. The original Dev notebook checksum
remained unchanged from the inspection above. The running Plugins page showed
the Reference Watermark gear and global/notebook scope menu. Full control
rendering, saving, reload and narrow-layout acceptance were not observed. A
scope-menu document-target fix was deployed after the initial UI attempt.
Typecheck, lint and review lint passed. Desktop acceptance remains open.
The final sequential coverage run passed 6,349 tests with nine skipped and
coverage thresholds satisfied. Formatting and the isolated production build
also passed. The parallel run's SDK declaration timeout did not recur.

### M12 acceptance follow-up and initial legacy preference providers

The gear now opens settings directly; a host-rendered action switches between
global and notebook settings. In Development, global text persisted across a
plugin reload. A disposable notebook companion override saved and reopened.
Both forms opened while Reference Watermark was disabled. Its original enabled
state and global `ENTWURF` text were restored. Every control was reachable by
scrolling at the observed dialog size; a smaller window remains untested.
Dev notebook SHA-256 remained unchanged from the inspection above.

Stickers and Page Templates now supply provider controls for their existing
folder/gallery preferences. The settings context exposes reserved preferences
only when the manifest declares that capability. Writes retain legacy keys
for compatibility with current feature consumers. A regression verifies
editing/reopening sticker preferences while disabled without resetting the
existing folder or favourites. Legacy UI removal and desktop acceptance of
this group remain pending. M12.3 is not complete.
The sequential full coverage run passed 6,350 tests with nine skipped and
coverage thresholds met; focused preference tests, typecheck, formatting and
an isolated production build passed. The earlier parallel run exposed the two
obsolete read-only assertions, which now verify owned writes and denied access
from other plugins. Its SDK declaration timeout did not recur sequentially.

### Sticker and template legacy UI removal

Removed the duplicate Core sticker-folder control and tool subpage, plus the
Core template folder/gallery controls. Their plugin-owned providers retain the
original explanatory text and placeholders. A settings regression ensures
these legacy keys are no longer exposed by Core definitions. Development UI
verification opened both provider gears and observed the existing values
(`FineNotes stickers`, `FineNotes templates`, empty custom gallery) unchanged.
The template dialog displayed without clipping at the observed window size.
No notebook content was edited. The remaining drawing, recognition, AI, audio
and other settings groups and final root structure are still pending; this
entry does not mark M12 complete.
Validation passed: 6,351 tests with nine skipped, coverage thresholds,
typecheck, lint, review lint, formatting, diff checks and an isolated production
build. The original Dev notebook checksum is unchanged.

### M12 execution queue: calculator, images and export

Added `M12_EXECUTION_QUEUE.md` to track every remaining inventory group.
Calculator now supplies angle units, exact fractions and inserted ink height
through its provider; Images and Notebook Export supply their attachment-folder
preferences. Existing keys are retained and their Core controls/navigation are
removed. Focused tests verify disabled access, folder preservation and editing,
calculator history/window preservation and invalid height rejection. The
combined focused suite and typecheck passed. Desktop acceptance remains pending
for these groups. The next queue entry is Eraser.

### M12 execution queue: eraser

Eraser now defines mode, diameter and filter controls through its public
settings provider. Existing persisted keys and defaults are retained; the
duplicate Core tool settings page is removed. Focused regressions cover
disabled access, preserved values, edits and invalid numeric writes, alongside
the existing eraser behavior tests and settings navigation checks. Typecheck
passed. Desktop acceptance is still pending. The exact next pending group is
Selection (`lassoMode`, `lassoFilter`), followed by Text.

### M12 execution queue: selection

Selection now provides its selection method and seven content filters through
the SDK. The Core Select options page is removed. A regression opens settings
while disabled with legacy partial filters, preserves explicit false values,
defaults newer content types to included, and verifies edits. Existing
selection and settings regressions and typecheck passed. Desktop acceptance
remains pending. The exact next pending group is Text (`textStyle`,
`textToolPinned`, `textDragSize` and internal hint state).

### M12 sprint checkpoint

Final sequential gates for this checkpoint passed: 6,356 tests with nine
skipped, coverage thresholds (93.72% statements, 87.75% branches, 93.96%
functions, 95.57% lines), typecheck, lint, review lint, formatting, diff checks
and isolated production build. The full suite includes notebook compatibility
and SDK boundary checks. The initial concurrent build/test run timed out only
in SDK declaration compilation; the sequential run passed. No new desktop
acceptance or Development deployment was performed for these five groups.
Dev notebook checksum remains unchanged. M12 remains open; resume at queue
entry 8, Text. Keep saved text-style fields and internal hint state intact,
move the existing text options and remove their Core rows after focused parity.

### M12 execution queue: text

Text owns the existing drag-sizing, pinning, font-size and bold controls through
its provider. The duplicate Core Text box page and writing row were removed.
The provider retains the legacy preference keys, default decoder and help text.
The disabled-plugin regression verifies style fields and hint state survive
edits and reopening, and rejects invalid font sizes. Focused text, provider and
settings tests passed (87 passed, four skipped), as did typecheck. Desktop
verification remains pending. Next: Shape, including `penAutoShape` ownership.
The full sequential quality gates passed: 6,357 tests, nine skipped, coverage
thresholds, both linters, formatting and isolated production build. Shape is in
progress: `penAutoShape` is a pen gesture persisted by the toolbar, while
`shapeStyle` also contains arrowheads that must survive edits to other fields.
No Shape code has been changed yet. Next: expose these preferences with their
existing semantics and ensure edits retain arrowheads and notify open views.

### M12 execution queue: shape

Shape now owns the existing auto-shape, fill, outline and rounded-corner
settings controls through its provider. The duplicate Core Shape settings page
is removed. Reserved legacy values are retained; preference writes refresh open
tool options. A disabled-plugin regression verifies persisted values, invalid
selection rejection, shape color and arrowhead preservation, and reopening.
Focused Shape, provider and settings tests passed (88 passed, four skipped),
as did typecheck. Desktop acceptance is pending. Next: Ruler (`ruler`),
including type, theme, units and rotation snapping without resetting scale.

### M12 execution queue: ruler

Ruler owns its type, appearance, units and rotation snapping settings. Its
legacy `ruler` key and parser remain in use; editing preserves calibration
scale. Focused ruler, settings and provider tests passed (90 passed, four
skipped), including disabled access, validation and reopening, and typecheck
passed. The duplicate Core Ruler page was removed. Desktop acceptance is
pending. Next: Pen and highlighter, including saved pens and gesture options.
The subsequent sequential gates passed: 6,359 tests with nine skipped,
coverage thresholds, typecheck, lint, review lint, formatting and isolated
production build. No Development UI checks were performed in this batch.
The next action is to migrate the Pen page, saved-pen editor and highlighter
options while preserving gesture state and open notebook refresh behavior.

### M12 execution queue: pen provider started

The Pen provider now exposes hold-to-shape, pressure and handwriting cleanup
using reserved legacy preferences. Pressure writes call the existing redraw
path for open notebooks; other preference writes retain the existing refresh
path. A focused regression verifies disabled-plugin access, persistence and
saved-pen preservation. Pen, provider and settings tests passed (90 passed,
four skipped), as did typecheck. The existing controls remain until complete
parity is established. The exact next action is to migrate pen cursor, barrel
button, highlighter opacity/straightening, saved-pen editing and other Pen
preferences, then remove duplicates and test open-view updates. Queue entry 11
remains in progress; no desktop acceptance was performed in this batch.

### M12 execution queue: pen controls continued

Pen provider now also exposes cursor, stylus side button, highlighter opacity
and straightening through the existing preference keys. Cursor updates use the
existing open-notebook cursor path. A focused regression checks saved values,
percentage conversion and invalid opacity rejection while disabled. Pen,
provider and settings tests passed (91 passed, four skipped); typecheck passed.
The legacy rows remain until saved-pen creation/edit/delete and the remaining
Pen controls reach parity. Exact next action: implement a plugin-owned saved-pen
editor with the existing eight-pen limit, confirmation, presets and validation;
preserve the existing dialog behavior and avoid overwriting concurrent edits.
No desktop verification was performed for this batch.

### M12 saved pen editor implementation

The Pen plugin now owns saved-pen creation, editing, deletion and confirmed
default restoration. The public settings UI extension reuses the existing
SavedPenModal for type selection, width validation, duplicate detection,
preview, colour selection and keyboard handling. The plugin uses guarded
preference writes to prevent stale dialogs or confirmations from overwriting
new presets, preserves the eight-pen limit and original default presets, and
closes owned dialogs with settings resources. Saved-pen writes refresh the
presets in open notebooks. Recent custom colours use the existing normalization.

Regression coverage exercises create/edit/delete, restore cancellation, the
eight-pen limit, identical defaults, stale save/delete rejection and callbacks
after closure. All sequential gates passed: 6,362 tests with nine skipped,
coverage thresholds, typecheck, lint, review lint, formatting and isolated
production build. The additional default-equality assertion passed its focused
rerun. Legacy Core Pen UI remains until complete visual and preference parity
is verified. No Development UI test was performed for this implementation.
Next: inspect the saved-pen provider in Development, finish remaining Pen
settings parity, then remove the legacy Pen editor and controls; queue 11 stays
in progress.

### Saved pen editor desktop inspection

Deployed the verified build only to Development. With the dedicated disposable
notebook active, the Pen gear rendered the eight existing saved pens and
disabled Add at the limit. Editing Pen 1 opened the existing preview, type,
width and colour dialog; entering 99 mm showed invalid-field styling while
retaining the original preview. Cancel preserved the pen. Restore defaults
opened the existing confirmation; Cancel left presets intact. The nested
dialogs rendered without clipping at the observed window size and Escape
returned focus to the Pen gear. Actual save/create/delete and narrow-window
desktop cases remain unverified; automated coverage exercises those operations.
No notebook content was edited. Full Pen parity and legacy removal remain open.
