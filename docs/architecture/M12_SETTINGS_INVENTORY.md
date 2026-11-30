# M12 settings inventory

Migration status: Stickers and Page Templates now provide folder/gallery
controls through the settings SDK; their duplicate Core controls have been
removed and the replacements inspected in Development. Existing storage keys
remain as compatibility paths. Other rows below remain the migration checklist.

This is the pre-migration inventory. Names below are existing persisted keys,
not a proposal to change the notebook format. Ownership is the intended owner;
some values are currently read or written by host services. Settings embedded in
notebooks must retain their existing serialization and rendering when a plugin
is disabled.

## Global settings and state

| Intended owner                                                 | Existing keys                                                                                                                                                                                                                                                  |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Core: notebook and storage                                     | `paperWidth`, `newNotebookFolder`, `notebookOwnFolder`, `showNewNotebookInContextMenu`, `showNewNotebookInExplorer`, `folderNotebooks`, `lastNotebookChoices`, `pageAppearance`, `invertPdfPages`                                                              |
| Core: input, navigation and UI                                 | `defaultTool`, `desynchronizedCanvas`, `fingerTapUndo`, `returnToPenOnReselect`, `returnToPenAfterUse`, `toolbarItems`, `companionActions`, `hideCompanionAfterSelection`, `showScrollControls`, `hideObsidianNavigation`, `smartClipPosition`                 |
| Core: lifecycle and internal state                             | `disabledBundledPlugins`, `pluginData`, `scribbleNoticeShown`, `scribbleTipDismissed`, `lastSeenVersion`, `checkForUpdates`, `settingsOpen`                                                                                                                    |
| Developer                                                      | `referencePlugins`, `debugHud`                                                                                                                                                                                                                                 |
| Pen and highlighter                                            | `drawAndHold`, `defaultColor`, `defaultSize`, `highlighterAlpha`, `penAutoShape`, `penGestures`, `penColors`, `penInks`, `penStabilization`, `pressureWidth`, `savedPens`, `lastPen`, `barrelButton`, `penCursor`, `straightHighlighter`, `handwritingCleanup` |
| Shared color picker (ownership needs a dedicated contribution) | `customColors`, `recentColors`, `recentPenColors`, `colorWheelPins`                                                                                                                                                                                            |
| Eraser                                                         | `eraserMode`, `eraserSize`, `eraserFilter`                                                                                                                                                                                                                     |
| Selection                                                      | `lassoMode`, `lassoFilter`                                                                                                                                                                                                                                     |
| Text                                                           | `textStyle`, `textToolPinned`, `textDragSize`, `textHintShown`, `textHintDismissed`                                                                                                                                                                            |
| Shape                                                          | `shapeColor`, `shapeStyle`                                                                                                                                                                                                                                     |
| Stickers                                                       | `stickerFolder`, `stickerFavorites`                                                                                                                                                                                                                            |
| Images                                                         | `imagesFolder`                                                                                                                                                                                                                                                 |
| Audio                                                          | `recordingsFolder`, `transcriptsFolder`, `speechModel`, `speechLanguage`, `replayInk`                                                                                                                                                                          |
| Cloud AI                                                       | `llmVendor`, `llmModel`, `llmApiKey`, `llmBaseUrl`, `llmCustomApiKey`, `apiKeys`, `imageVendor`, `imageModel`, `imageAspect`, `askSaveChats`, `askLayout`, `cloudConsentGiven`, `customConsentGiven`, `autoRecognize`, `chatsFolder`                           |
| Handwriting                                                    | `recognitionProviderId`, `handwritingOnDevice`, `checkHandwrittenWords`, `hwrModelPath`, `handwritingModel`, `grape2Model`, `grape2ModelPrevious`, `handwritingModelPrevious`, `useLearnedHandwriting`, `practiceNotebookPath`                                 |
| Notebook export                                                | `exportsFolder`                                                                                                                                                                                                                                                |
| Page templates                                                 | `templateFolder`, `templateGalleryUrl`                                                                                                                                                                                                                         |
| Table editing                                                  | `tableHeader`                                                                                                                                                                                                                                                  |
| Calculator                                                     | `calculator`, `calculatorInkHeight`                                                                                                                                                                                                                            |
| Ruler                                                          | `ruler`                                                                                                                                                                                                                                                        |
| Legacy retained for compatibility                              | `colorWheelPosition`; legacy cloud-key fields above are migrated by the existing key store where possible                                                                                                                                                      |

The current root tab groups Writing, Pens and shortcuts, Pages, Models, AI,
and Advanced. Its Tools & plugins page builds tool pages from toolbar metadata,
then adds a separate Bundled plugins page from host status. Settings rows are
partly moved by host-side key and label matching. Model downloads, learning,
credentials, folder selection and custom controls are still orchestrated in
`src/settings.ts`; moving their rows alone would not transfer ownership.

## Notebook settings

Scroll direction and read-only are host document/view settings. Page numbers
and header are provided by page-furniture and remain notebook content metadata.
Paper, template, and attachment-folder overrides belong with the relevant
document or feature contributions; they must continue to use their current
document persistence. Plugin `documentStorage` is a separate companion store,
not a license to rewrite existing notebook fields.

## Catalogue and migration constraints

`src/plugins/index.ts` registers 33 feature plugins and three reference plugins.
Each has a manifest and host-managed activation; the reference examples are
currently controlled together. The host validates dependencies, stages
contributions and disposes scopes on deactivation. Global plugin storage is
namespaced in `pluginData`; document storage uses companion files. Reserved
legacy preferences are mediated by `plugin-host/preferences.ts` and do not yet
constitute plugin-owned schemas. Secrets belong in the existing key store, never
in catalogue metadata or diagnostics.

Migration must retain existing readers and defaults until each owning plugin
has an equivalent validated settings provider and persistence path. Disabling a
plugin must leave saved content renderable and configuration intact. The shared
color picker and mixed host/tool preferences need explicit ownership decisions
before removing their existing UI.
