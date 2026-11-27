import type { Disposable, Resources, ViewContext } from "./types";

export interface SearchSnippet {
  kind: "handwriting" | "text";
  before: string;
  match: string;
  after: string;
}

export interface SearchHit {
  pageIndex: number;
  count: number;
  snippets: SearchSnippet[];
}

/** A search index bound to one document revision. */
export interface SearchSession {
  readonly hasTranscripts: boolean;
  readonly current: boolean;
  find(query: string): SearchHit[];
  hasTerms(query: string): boolean;
  show(pageIndex: number, query: string): Promise<void>;
}

export interface SearchDialog {
  initial: string;
  hasTranscripts: boolean;
  find(query: string): { hits: SearchHit[]; hasTerms: boolean };
  choose(pageIndex: number, query: string): void;
}

export interface SearchService {
  /** Resources lasting until this view closes or the plugin stops. */
  viewLifetime(view: ViewContext): Resources;
  index(view: ViewContext): Promise<SearchSession | null>;
  dialog(view: ViewContext, options: SearchDialog): Disposable;
}
