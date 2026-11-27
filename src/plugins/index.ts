/**
 * The bundled plugin catalogue: every SDK plugin FineNotes ships, in
 * activation order. Explicit on purpose — nothing is scanned, downloaded or
 * loaded from the vault. Plugins here import FineNotes only through `src/sdk`.
 *
 * Build-time data a plugin needs (the bundled changelog, say) is handed in
 * by the caller, so plugins never import core modules to get it.
 */

import type { PluginDefinition } from "../sdk";
import { changelogPlugin } from "./changelog";
import { searchPlugin } from "./search";
import { handwritingPlugin } from "./handwriting";
import { cloudAiPlugin } from "./cloud-ai";
import { audioPlugin } from "./audio";
import { notebookImportPlugin } from "./notebook-import";
import { notebookExportPlugin } from "./notebook-export";
import { pageBookmarksPlugin } from "./page-bookmarks";
import { pageLinksPlugin } from "./page-links";
import { pageTabsPlugin } from "./page-tabs";
import { pageContentsPlugin } from "./page-contents";
import { pageClearingPlugin } from "./page-clearing";
import { pageOrderPlugin } from "./page-order";
import { pageTransferPlugin } from "./page-transfer";
import { pageStructurePlugin } from "./page-structure";
import { pageFurniturePlugin } from "./page-furniture";
import { rulerPlugin } from "./ruler";
import { selectionPlugin } from "./selection";
import { laserPlugin } from "./laser";
import { eraserPlugin } from "./eraser";
import { penPlugin } from "./pen";
import { shapePlugin } from "./shape";
import { textPlugin } from "./text";
import { assistancePlugin } from "./assistance";
import { tableEditingPlugin } from "./table-editing";
import { graphEditingPlugin } from "./graph-editing";
import { annotationsPlugin } from "./annotations";
import { imagesPlugin } from "./images";
import { insertionPlugin } from "./insertion";
import { stickersPlugin } from "./stickers";
import { pageTemplatesPlugin } from "./page-templates";
import { mathSymbolsPlugin } from "./math-symbols";
import { calculatorPlugin } from "./calculator";
import { PEN_PLUGIN_ID, referencePenPlugin } from "./reference-pen";
import { RULER_PLUGIN_ID, referenceRulerPlugin } from "./reference-ruler";
import { WATERMARK_PLUGIN_ID, referenceWatermarkPlugin } from "./reference-watermark";

export interface BundledData {
  /** Every released section of CHANGELOG.md, as markdown. */
  releaseNotes: () => string;
}

/**
 * The reference plugins: examples of the SDK that replace nothing. The host
 * runs them only while "Reference plugins" is on (Settings → Advanced).
 */
export const REFERENCE_PLUGIN_IDS: readonly string[] = [
  PEN_PLUGIN_ID,
  RULER_PLUGIN_ID,
  WATERMARK_PLUGIN_ID,
];

export function bundledPlugins(data: BundledData): readonly PluginDefinition[] {
  return [
    changelogPlugin(data.releaseNotes),
    searchPlugin(),
    handwritingPlugin(),
    cloudAiPlugin(),
    audioPlugin(),
    notebookImportPlugin(),
    notebookExportPlugin(),
    pageBookmarksPlugin(),
    pageLinksPlugin(),
    pageContentsPlugin(),
    pageTabsPlugin(),
    pageClearingPlugin(),
    pageOrderPlugin(),
    pageTransferPlugin(),
    pageStructurePlugin(),
    pageFurniturePlugin(),
    rulerPlugin(),
    selectionPlugin(),
    laserPlugin(),
    eraserPlugin(),
    penPlugin(),
    shapePlugin(),
    textPlugin(),
    assistancePlugin(),
    insertionPlugin(),
    imagesPlugin(),
    annotationsPlugin(),
    graphEditingPlugin(),
    tableEditingPlugin(),
    stickersPlugin(),
    pageTemplatesPlugin(),
    mathSymbolsPlugin(),
    calculatorPlugin(),
    referencePenPlugin(),
    referenceRulerPlugin(),
    referenceWatermarkPlugin(),
  ];
}
