import type { ViewContext } from "./types";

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

/** Host-owned insertion and picker state; no access to mutable notebook objects. */
export interface PickerService {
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
