import type { PageHandle, ViewContext } from "./types";

/** Host-rendered previews, not notebook content or editable backdrop objects. */
export interface PreviewChoice {
  id: string;
  label: string;
  description?: string;
  group?: string;
  image: string;
}

export type InsertPosition = "before" | "after" | "last";

export interface MenuRow {
  id: string;
  label: string;
  icon: string;
  enabled: boolean;
  reason?: string;
  footer?: boolean;
  on?: boolean;
}

export interface AssistanceSnapshot {
  items: readonly (MenuRow & { section?: "device" | "key" })[];
  keyFolded: boolean;
}

export interface TemplateChoices {
  choices: readonly PreviewChoice[];
  add(id: string, position: InsertPosition): void;
  more(position: InsertPosition): void;
}

export interface CoverChoices {
  read(): {
    choices: readonly PreviewChoice[];
    selected: string;
    color: string;
    colors: readonly { label: string; color: string }[];
  };
  change(id: string, color: string): void;
}

/** Host-owned insertion and picker state; no access to mutable notebook objects. */
export interface PickerService {
  templates(view: ViewContext, page: PageHandle): TemplateChoices;
  cover(view: ViewContext, page: PageHandle): CoverChoices;
  changeTemplate(view: ViewContext, page: PageHandle): void;
  imageSources(view: ViewContext, pdf: boolean): readonly MenuRow[];
  insertImage(view: ViewContext, pdf: boolean, source: string): void;
  symbols(view: ViewContext): readonly { label: string; symbols: readonly string[] }[];
  placeSymbol(
    view: ViewContext,
    symbol: string,
    at: { x: number; y: number } | null,
  ): Promise<void>;
  practiceSymbols(view: ViewContext): Promise<void>;
  openSymbolWindow(view: ViewContext): void;
}

/** Runs only the host's available, user-configured assistance actions. */
export interface AssistanceService {
  read(view: ViewContext): AssistanceSnapshot;
  run(view: ViewContext, id: string): void;
  toggle(view: ViewContext, id: string, on: boolean): Promise<void>;
}
