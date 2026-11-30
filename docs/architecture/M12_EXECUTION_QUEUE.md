# M12 execution queue

Status describes migration completion, not feature activation. Existing legacy
keys remain persistence compatibility paths. A group is completed after its
provider replaces Core UI and focused regression checks pass; desktop and final
acceptance are tracked separately.

| Order | Group and existing preference keys                                                                                                                                                                                                                  | Status      |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| 1     | Stickers: stickerFolder, stickerFavorites                                                                                                                                                                                                           | Completed   |
| 2     | Page Templates: templateFolder, templateGalleryUrl                                                                                                                                                                                                  | Completed   |
| 3     | Calculator: calculator, calculatorInkHeight                                                                                                                                                                                                         | Completed   |
| 4     | Images: imagesFolder                                                                                                                                                                                                                                | Completed   |
| 5     | Notebook export: exportsFolder                                                                                                                                                                                                                      | Completed   |
| 6     | Eraser: eraserMode, eraserSize, eraserFilter                                                                                                                                                                                                        | Completed   |
| 7     | Selection: lassoMode, lassoFilter                                                                                                                                                                                                                   | Completed   |
| 8     | Text: textStyle, textToolPinned, textDragSize, textHintShown, textHintDismissed                                                                                                                                                                     | Completed   |
| 9     | Shape: shapeColor, shapeStyle, penAutoShape ownership resolution                                                                                                                                                                                    | In progress |
| 10    | Ruler: ruler                                                                                                                                                                                                                                        | Pending     |
| 11    | Pen and highlighter: drawAndHold, defaultColor, defaultSize, highlighterAlpha, penAutoShape, penGestures, penColors, penInks, penStabilization, pressureWidth, savedPens, lastPen, barrelButton, penCursor, straightHighlighter, handwritingCleanup | Pending     |
| 12    | Shared color picker: customColors, recentColors, recentPenColors, colorWheelPins; assign ownership from usage                                                                                                                                       | Pending     |
| 13    | Audio: recordingsFolder, transcriptsFolder, speechModel, speechLanguage, replayInk and model downloads                                                                                                                                              | Pending     |
| 14    | Handwriting: recognitionProviderId, handwritingOnDevice, checkHandwrittenWords, hwrModelPath, handwritingModel, grape2Model, grape2ModelPrevious, handwritingModelPrevious, useLearnedHandwriting, practiceNotebookPath and learning/model actions  | Pending     |
| 15    | Cloud AI: llmVendor, llmModel, llmApiKey, llmBaseUrl, llmCustomApiKey, apiKeys, imageVendor, imageModel, imageAspect, askSaveChats, askLayout, cloudConsentGiven, customConsentGiven, autoRecognize, chatsFolder and credential/connect actions     | Pending     |
| 16    | Table editing: tableHeader; verify existing plugin control ownership                                                                                                                                                                                | Pending     |
| 17    | Reference plugins and remaining catalogue: verify provider coverage and distinguish internal state from user preferences                                                                                                                            | Pending     |
| 18    | Core-only General, Notebook & Storage, Plugins, About & Diagnostics; remove legacy routing                                                                                                                                                          | Pending     |
| 19    | Desktop acceptance across groups, reload, disabled access and measured narrow viewport                                                                                                                                                              | Pending     |
| 20    | Full gates, notebook compatibility and isolated production build                                                                                                                                                                                    | Pending     |

Retain legacy colorWheelPosition and credential migration fields without adding
obsolete controls. Do not migrate notebook serialization or existing attachment
overrides into new formats. Core host preferences are listed in
M12_SETTINGS_INVENTORY.md and are not plugin migration targets.
