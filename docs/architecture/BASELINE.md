# M1 baseline: behavior, compatibility and performance

Recorded before any plugin SDK code was added (commit `5779b3a`, version
2.8.1). Later milestones compare against these numbers on the **same machine**.
Headless laptop numbers do not certify iPad or Android performance.

## Environment

- Apple M4 Max (macOS), Node v26.13.0
- `npm run bench:scale` (quick mode: 50 and 200 typical pages)

## Quality gates

| Command                | Result                                  |
| ---------------------- | --------------------------------------- |
| `npm run lint`         | passed, 0 warnings                      |
| `npm run lint:review`  | passed, 0 warnings                      |
| `npm run format:check` | passed                                  |
| `npm run build`        | passed (includes `tsc --noEmit`)        |
| `npm test`             | 319 files passed, 1 skipped; 5615 tests |
|                        | passed, 9 skipped                       |

`npm run build` copies the bundle into the folder named by `.deploy-target`
or `$OBSIDIAN_PLUGIN_DIR`. Verification builds for the plugin milestones set
`OBSIDIAN_PLUGIN_DIR` to a temporary folder so no vault is touched.

## Characterization added in M1

`tests/view/plugin-entry.test.ts` now also pins:

- every command's palette name, next to the existing pinned command ids;
- that the changelog command is offered anywhere, and keyboard shortcuts only
  in a notebook (and call the view's `toggleShortcuts`);
- that the image menu rows registered by `onload` disappear on unload.

Already pinned by existing suites and relied on by M2–M4: command ids
(`plugin-entry`), toolbar layout parsing including dropped unknown ids
(`model/toolbar-items`), strip/submenu/More rendering (`view/intelligent-strip`,
`view/toolbar-editor-modal`), the ink format goldens (`model/goldens`), pointer
routing (`input/*`, `view/*surface*`) and ruler behavior (`view/ruler*`).

## Performance (two consecutive runs, same machine)

Milliseconds unless stated. "Spread" is the larger run divided by the smaller,
a rough indication of noise; treat changes inside it as no change.

| Measure (typical density) | 50 pages run 1 / 2 | 200 pages run 1 / 2 | Spread (200) |
| ------------------------- | ------------------ | ------------------- | ------------ |
| firstSave                 | 165.8 / 164.7      | 682.8 / 691.5       | 1.3 %        |
| editSave                  | 152.1 / 150.9      | 707.1 / 703.9       | 0.5 %        |
| parse                     | 125.6 / 126.4      | 457.2 / 456.6       | 0.1 %        |
| indexRebuild              | 16.6 / 17.6        | 75.3 / 96.3         | 28 %         |
| addPage                   | 17.9 / 19.5        | 78.0 / 83.6         | 7 %          |
| undo                      | 15.7 / 16.4        | 74.5 / 71.9         | 4 %          |
| erase                     | 0.8 / 0.9          | 2.5 / 2.3           | 9 %          |
| search                    | 0.3 / 0.4          | 1.4 / 1.5           | 7 %          |
| keystroke                 | 0.2 / 0.3          | 0.7 / 0.6           | 17 %         |
| openHeapMB                | 21.6 / 21.5        | 85.8 / 85.8         | 0 %          |

Other measures (run 1 / run 2): on-device reading 377.6 / 386.7 ms per typical
page and 922.4 / 928.3 ms per dense page; PDF-backed export of 100 pages
10833 / 11070 ms, 3.5 MB output, peak heap 2.4 / 2.8 MB.

Short operations (under about 20 ms) vary by up to roughly 30 % between runs.
Use several runs and medians before calling a change in those a regression.

## Not measurable headlessly: manual device gates

These remain **open** until someone runs them on hardware and records the
device, OS and stylus. Source reading does not close them.

- Input-to-wet-ink latency, missed frames and stroke smoothness with Apple
  Pencil (iPad) and an Android stylus (Samsung S Pen or USI pen).
- Pressure, tilt, hover (Pencil hover must never draw), barrel button,
  palm rejection and multi-finger undo/redo.
- Ruler drag, pinch-resize and drawing along its edge with a stylus.
- Toolbar strip, submenu and More menu on phone and tablet layouts, light and
  dark themes, touch target size.
- Memory and frame rate scrolling 200-page and PDF-backed notebooks on an older
  iPad.

Each later milestone that touches input, rendering or the toolbar must restate
which of these it ran.
