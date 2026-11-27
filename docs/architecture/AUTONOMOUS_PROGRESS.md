# Autonomous migration progress

## Current batch: M8.3 cloud AI

The starting checkout was clean at `73b4ebf`. The M8.2 plugin migration and
the previous full quality-gate results are recorded in `MIGRATION_ROADMAP.md`.
The user has now authorized M9, M10 and the non-distributive M11 foundation;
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

The following image-generation batch moves the confirmation, request and
placement sequence to the cloud AI plugin. Both existing menu entries route to
its command. The host retains the dialog, provider configuration, credentials,
consent enforcement, attachment storage and undoable insertion. Closing the
dialog, replacing the view or disabling the plugin prevents late placement;
the host also rejects a request without consent. Four focused suites passed
193 tests; typecheck, changed-file lint and review lint passed. An isolated
production build was deployed and reloaded only in Development. The command
appeared in its palette and reported that an image service must first be
configured. No external request or generated output was tested.

## Pending acceptance

- Exercise a correction, semantic selection and handwritten links with suitable
  handwriting in a disposable Development-vault notebook. Verify persistence and
  applicable undo/redo behavior. Exercise training with disposable practice data.
- Verify touch, stylus and mobile behavior on physical devices. Hardware checks
  do not block independent implementation.
- Complete M8.3–M8.6, M9, M10 and the approved non-distributive M11 foundation;
  run the requested milestone gates and desktop checks. Do not load third-party
  executable plugins or send notebook data to unconfigured external services.

## Environment and next action

The only authorized live vault is `/Users/theckel/ObsidianTest/Development`.
The configured `.deploy-target` points to its plugin directory; recheck its
canonical destination before each deployment. Before UI actions, verify the
active window still belongs to Development.

Next: continue M8.3 cloud AI by migrating the transcription workflow. The
`recognize-handwriting` command and `runRecognition` in `src/main.ts`, and
`recognize`, `transcribe` and `scheduleAutoTranscription` in
`src/view/ink-view.ts`, are the starting points for the transcription workflow.
Inventory the AI menu and its other callers, consent, request and result
lifetimes before migrating that complete workflow through a public SDK contract.
Keep credentials and unrestricted vault access in the host. Do not mark desktop,
device or external-service checks as passed without performing them.
