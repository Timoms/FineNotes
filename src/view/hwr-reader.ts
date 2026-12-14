/**
 * "Show this page read on this device": the page in view, read by the
 * on-device recogniser (`handwriting.ts`), line by line, with the timings.
 * Nothing leaves the device.
 */

import { type App, Modal, Notice, Setting } from "obsidian";
import type { HandwritingModel, HandwritingReading } from "../sdk";
import { writeSystemText } from "./system-clipboard";

/**
 * A model's name as people know it: the bundled model's file still carries
 * its build name (its bytes are the published Grape 1.0), and a learned one
 * is named after it.
 */
export function modelLabel(name: string): string {
  return name.replace(/^(finenotes-hwr|grape)-1\.0/, "Grape 1.0");
}

/** The page's lines as read, with the letters as written where the LM changed them. */
export class HwrReadingModal extends Modal {
  private readonly statusEl: HTMLElement;

  constructor(
    app: App,
    pageNumber: number,
    private readonly closed: () => void,
  ) {
    super(app);
    this.titleEl.setText(`Page ${pageNumber}, read on this device`);
    this.modalEl.addClass("finenotes-x-dialog", "finenotes-x-hwr");
    this.contentEl.createDiv({
      cls: "finenotes-x-beta-note",
      text:
        "Beta: reading handwriting is new in FolioWorks and misreads some words. " +
        "Check the text before you rely on it.",
    });
    this.statusEl = this.contentEl.createDiv({
      cls: ["finenotes-x-hwr-meta", "setting-item-description"],
    });
  }

  status(text: string): void {
    this.statusEl.setText(text);
  }

  show(info: HandwritingModel, reading: HandwritingReading, totalMs: number): void {
    const network = reading.lines.reduce((ms, l) => ms + l.timings.network, 0);
    const decode = reading.lines.reduce((ms, l) => ms + l.timings.greedy + l.timings.beam, 0);
    const frames = reading.lines.reduce((n, l) => n + l.frames, 0);
    this.status(
      `${modelLabel(info.name)} (${info.layers}×${info.hidden} BLSTM${info.lmContexts ? ", 6-gram LM" : ""}, ` +
        `${info.simd ? "WebAssembly SIMD" : "plain JavaScript"}; ` +
        `read on this device). ${reading.lines.length} lines, ${frames} frames ` +
        `in ${Math.round(totalMs)} ms: network ${Math.round(network)} ms, decoding ` +
        `${Math.round(decode)} ms, lines ${Math.round(reading.segment)} ms.`,
    );
    const list = this.contentEl.createDiv({ cls: "finenotes-x-hwr-lines" });
    if (reading.lines.length === 0) list.createDiv({ text: "No handwriting found on this page." });
    for (const line of reading.lines) {
      const row = list.createDiv();
      row.createDiv({ text: line.text || "…" });
      const meta = row.createDiv({ cls: ["finenotes-x-hwr-meta", "setting-item-description"] });
      if (line.greedy !== line.text) meta.appendText(`as written: ${line.greedy} · `);
      meta.appendText(
        `${line.frames} frames, ${Math.round(line.timings.network)} + ` +
          `${Math.round(line.timings.greedy + line.timings.beam)} ms`,
      );
    }
    new Setting(this.contentEl)
      .addButton((button) =>
        button.setButtonText("Copy text").onClick(() => {
          const text = reading.lines.map((l) => l.text).join("\n");
          writeSystemText(text).then(
            () => new Notice("FolioWorks: page text copied."),
            () => new Notice("FolioWorks: could not copy here; select the text instead."),
          );
        }),
      )
      .addButton((button) =>
        button
          .setButtonText("Close")
          .setCta()
          .onClick(() => this.close()),
      );
  }

  override onClose(): void {
    this.contentEl.empty();
    this.closed();
  }
}
