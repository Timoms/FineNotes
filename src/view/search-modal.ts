/**
 * The toolbar's search button: "Search this notebook". Obsidian's own
 * search list (the quick switcher's), so it looks and types like the rest
 * of the app, with the field at the top of the screen where the iPad
 * keyboard cannot cover it. Each result is a page, with the words around
 * each match; tapping one closes the list and turns to that page.
 *
 * What is searched is decided in `src/search/notebook-search.ts`: the
 * page's transcription (the note's text layer, and the transcript server's
 * `.transcript.md` file) and its typed text boxes.
 */

import { type App, SuggestModal } from "obsidian";
import type { SearchDialog, SearchHit } from "../sdk/search";
import { DialogKeyboard } from "./dialog-keyboard";

export class NotebookSearchModal extends SuggestModal<SearchHit> {
  private readonly transcribed: boolean;
  /**
   * Keeps Obsidian's keyboard cap off the notebook behind the list while the
   * keyboard is up, so the page is still there — at its size — to turn to.
   */
  private readonly keyboard: DialogKeyboard;

  constructor(
    app: App,
    private readonly host: SearchDialog,
    private readonly closed: () => void,
  ) {
    super(app);
    this.transcribed = host.hasTranscripts;
    this.keyboard = new DialogKeyboard(this.modalEl);
    this.modalEl.addClass("finenotes-x-search-modal");
    this.limit = 500;
    this.setPlaceholder("Search this notebook");
    this.emptyStateText = this.hint(false);
  }

  override async onOpen(): Promise<void> {
    await super.onOpen();
    this.keyboard.start(this.inputEl);
    if (!this.host.initial) return;
    // Opening empties the field; write the last query after, and select it
    // so typing replaces it.
    this.inputEl.value = this.host.initial;
    this.inputEl.dispatchEvent(new Event("input"));
    this.inputEl.select();
  }

  override onClose(): void {
    super.onClose();
    this.keyboard.end();
    this.closed();
  }

  getSuggestions(query: string): SearchHit[] {
    const result = this.host.find(query);
    this.emptyStateText = this.hint(result.hasTerms);
    return result.hits;
  }

  renderSuggestion(hit: SearchHit, el: HTMLElement): void {
    el.addClass("finenotes-x-search-hit");
    const head = el.createDiv({ cls: "finenotes-x-search-page" });
    head.createSpan({ text: `Page ${hit.pageIndex + 1}` });
    head.createSpan({
      cls: "finenotes-x-search-count",
      text: hit.count === 1 ? "1 match" : `${hit.count} matches`,
    });
    for (const snippet of hit.snippets) {
      const line = el.createDiv({ cls: "finenotes-x-search-snippet" });
      line.createSpan({
        cls: "finenotes-x-search-kind",
        text: snippet.kind === "handwriting" ? "Handwriting" : "Text",
      });
      line.appendText(snippet.before);
      line.createSpan({ cls: "suggestion-highlight", text: snippet.match });
      line.appendText(snippet.after);
    }
  }

  onChooseSuggestion(hit: SearchHit): void {
    this.host.choose(hit.pageIndex, this.inputEl.value);
  }

  /** What an empty list says: how to search, or why nothing was found. */
  private hint(hasTerms: boolean): string {
    if (!hasTerms) {
      return this.transcribed
        ? "Search the transcribed handwriting and typed text on every page."
        : "Search typed text on every page. Handwriting is searchable once it is transcribed (AI → Transcribe whole notebook).";
    }
    return this.transcribed
      ? "No page has all of these words."
      : "No page has all of these words in typed text. Handwriting is searchable once it is transcribed (AI → Transcribe whole notebook).";
  }
}
