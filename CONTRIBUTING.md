# Contributing to FolioWorks

Thanks for helping. FolioWorks is a small project, and bug reports from real
use are what make it better.

## Reporting a bug or an idea

- Open an [issue](https://github.com/Timoms/FineNotes/issues). The bug-report
  form asks for:
  - your device;
  - the plugin and Obsidian versions;
  - the steps that reproduce the bug.
- **For anything about writing, erasing, scrolling or zooming on an iPad,**
  attach a screen recording. Switch on **Show or hide the input debug overlay**
  from the command palette first, so the recording shows what the plugin saw.
  Many iPad bugs cannot be reproduced any other way.
- **Security problems** go through
  [private vulnerability reporting](https://github.com/Timoms/FineNotes/security/advisories/new),
  never a public issue. See [SECURITY.md](SECURITY.md).

## Working on the code

You need Node 22 (see `.nvmrc`).

```
npm install
npm run dev          # watch-mode build
npm test             # unit tests (vitest)
npm run typecheck    # tsc --noEmit
npm run lint         # eslint, no warnings allowed
npm run lint:review  # Obsidian's plugin-review rules
npm run format:check # prettier
npm run build        # production build
```

To try your build in a vault:

1. Use a dedicated test vault with disposable notebooks. Put the plugin
   folder's path (`<vault>/.obsidian/plugins/finenotes-x`) in a `.deploy-target`
   file at the repo root. The file is gitignored. Check `OBSIDIAN_PLUGIN_DIR`
   too: it overrides that file. Verify the resolved destination before building.
2. Build: every build is then copied into that folder. `npm run deploy`
   re-copies the last build; it refuses a `main.js` older than `src/`, and
   warns when the folder is not named after the plugin id.
3. Reload Obsidian.

To configure an explicit production build for your main vault, put its plugin
folder path in a gitignored `.deploy-target-main` file at the repo root and run
`npm run build-main`. This command deploys using `.deploy-target-main` and
requires that file to contain a path.

CI runs lint, the review lint, the type check, the tests and the build on every
push. A pull request needs all of them green.

## Android

FolioWorks is one plugin for every platform: the same `main.js` runs on the
iPad, on Android and on the desktop. There is no separate Android build. What
differs is the browser engine under Obsidian:

- **iPad:** WebKit. Much of the input code works around it:
  - cancelling `touchstart` and `touchmove` for the stylus, so iPadOS's long
    press and Scribble do not take the stroke;
  - reading the keyboard's height from Obsidian's `--keyboard-height`;
  - falling back when `getCoalescedEvents` is missing (before iPadOS 18.2).
- **Android:** Chromium (Android System WebView). Pen pressure, hover, palm
  rejection, the keyboard and the stylus button may all behave differently.

Rules for Android work:

- **Do not break the iPad to fix Android.** Put behaviour that is truly
  Android-only behind `Platform.isAndroidApp`. If the fix is a decision (which
  touches to ignore, what a reading means), put it in a pure module with tests,
  like the rest of `src/input/` and `src/ink/`.
- **Debug on the device.** Unlike the iPad, Android can be inspected live:
  1. Switch on USB debugging in the tablet's developer options.
  2. Connect it by USB.
  3. Open `chrome://inspect` in a desktop Chrome.
  4. Pick Obsidian's page. You get the console, breakpoints and the DOM.
- **Use the plugin's own diagnostics.** **Show or hide the input debug
  overlay** shows what the plugin sees while you write. **Copy shape
  diagnostics** copies the recent strokes as JSON, with the platform and
  whether coalesced and predicted pointer events exist.
- **Try a build on the tablet.** Point `.deploy-target` at the plugin folder
  of a vault that syncs to the tablet, then reload Obsidian there.
- **Say which device and stylus you tested with** in the pull request. A
  Samsung S Pen, a USI pen and a finger are three different inputs.

## House rules

- **Pure logic lives in pure modules.**
  - `src/model/`, `src/ink/` and much of `src/canvas/` use no DOM, no
    Obsidian and no network. That is what keeps them testable.
  - Put new logic there, with tests.
  - Add each new pure module to the coverage `include` list in
    `vitest.config.mts`; otherwise it goes silently untested.
- **A warning is a failure.** `npm run lint` runs with `--max-warnings 0`.
  `npm run lint:review` enforces Obsidian's review rules, which plain lint does
  not.
- **The note format is a contract.**
  - `contracts/api.md` describes it.
  - The goldens in `tests/model/goldens/` pin its exact bytes.
  - A format change needs a migration, an updated contract and new goldens.
  - Never store a coordinate that depends on the window's size: strokes live
    in page coordinates.
- **Never touch the user's own text.** FolioWorks writes only:
  - its frontmatter keys;
  - its `%%goodobsidian` ink block;
  - its `<!--goodobsidian-text-->` section.
- **Mobile is not optional.** Everything must work on the iPad (the plugin's
  `isDesktopOnly` is `false`). Test gestures on a device, or say in the pull
  request that you could not.
- **Buttons carry `clickable-icon`.** Obsidian restyles plain buttons, and on
  the iPad it pads each one by 20 px.
- **Old names are compatibility, not branding.** Keep `goodobsidian` where it
  appears in CSS classes, note markers, the view type and Keychain ids.
- **Only your own code.** FolioWorks began as a fork of InkedMark and was
  rewritten so that it inherits none of its code. Do not copy code in from
  InkedMark, or from any project whose licence is not compatible with the
  GPL 3.0.

## Who is working on what

An issue with an assignee is being worked on. Before starting on one, check
that nobody is assigned to it, and say so in the issue (or open a draft pull
request) so two people do not build the same thing.

## Pull requests

- Keep each pull request to one change, with tests for the logic.
- Say how you tested it, and on which devices.
- By contributing, you agree that your contribution is licensed under the
  project's licence, the [GNU General Public License v3.0 or later](LICENSE).

Releases are cut by the maintainer, following [RELEASE.md](RELEASE.md).

## Tool UI: attached expansions

Plugins define their options through the public
[Plugin SDK](docs/architecture/PLUGIN_SDK_SPEC.md); FolioWorks owns rendering,
placement, focus, dismissal and cleanup. Reuse the shared `ToolbarExpansion`
instead of introducing another popup system or restoring the removed Intelligent
Strip APIs.

An expansion belongs to its actual invoking control, including grouped,
overflow and page/sidebar controls. Keep the control and panel visually joined
without moving neighbouring toolbar items. Expand upward when there is not
enough room below, or sideways from vertical rails. Constrain the panel to the
available viewport and scroll its content rather than clipping it. Nested
options unfold inline beneath their control, without a Back button. Preserve
the production controls, saved settings, theme contrast and theme-ink swatch.

For visual changes, unit tests are necessary but not visual acceptance. Verify
the loaded plugin folder and artifact hashes, reload the plugin, and inspect
the actual Obsidian DOM, computed styles and rendered screenshots. On versions
with the developer CLI, check `obsidian help` for `dev:dom`, `dev:css`,
`dev:errors`, `dev:cdp` and `dev:screenshot`; do not assume they are available.
An offscreen Electron window can return a stale screenshot: confirm that the
capture shows the currently open menu before accepting it. Retain screenshots,
geometry, test commands and results, and distinguish desktop checks from
unverified touch, stylus and mobile-keyboard behaviour.

Pencil hover must never draw or change tool state by itself. Tool previews dwell for 500 ms; commit only on interaction, dispose timers on exit/unload, and keep all controls tappable without hover.
