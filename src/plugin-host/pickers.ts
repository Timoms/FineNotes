import { parseHexColor } from "../model/colors";
import { PluginHostError } from "../sdk/errors";
import type {
  AssistanceService,
  AssistanceSnapshot,
  CoverChoices,
  InsertPosition,
  MenuRow,
  PageHandle,
  PickerService,
  TemplateChoices,
  ViewContext,
  ViewHandle,
} from "../sdk";
import type { PluginSession } from "./host";

export interface PickerPorts {
  ready(view: ViewHandle): boolean;
  templates(view: ViewHandle, epoch: number, page: PageHandle): TemplateChoices;
  cover(view: ViewHandle, epoch: number, page: PageHandle): CoverChoices;
  changeTemplate(view: ViewHandle, epoch: number, page: PageHandle): void;
  imageSources(view: ViewHandle, pdf: boolean): readonly MenuRow[];
  insertImage(view: ViewHandle, pdf: boolean, source: string): void;
  symbols: readonly { label: string; symbols: readonly string[] }[];
  placeSymbol(view: ViewHandle, symbol: string, at: { x: number; y: number } | null): Promise<void>;
  practiceSymbols(view: ViewHandle): Promise<void>;
  openSymbolWindow(view: ViewHandle): void;
}

function current(session: PluginSession, view: ViewContext): void {
  if (!session.isCurrent(view))
    throw new PluginHostError("StaleContext", session.pluginId, "The view has moved on");
}

export function pickerProvider(ports: PickerPorts): (session: PluginSession) => PickerService {
  return (session) => {
    const invalid = (message: string): never => {
      throw new PluginHostError("InvalidInput", session.pluginId, message);
    };
    const check = (view: ViewContext): void => {
      current(session, view);
      if (!ports.ready(view.id))
        throw new PluginHostError(
          "Unsupported",
          session.pluginId,
          "No editable notebook in this view",
        );
    };
    const position = (value: InsertPosition): void => {
      if (!["before", "after", "last"].includes(value)) invalid("Invalid page insertion position");
    };
    return {
      changeTemplate: (view, page) => {
        check(view);
        ports.changeTemplate(view.id, view.documentEpoch, page);
      },
      templates: (view, page) => {
        check(view);
        const picker = ports.templates(view.id, view.documentEpoch, page);
        return {
          choices: picker.choices.map((choice) => ({ ...choice })),
          add: (id, at) => {
            check(view);
            position(at);
            if (!picker.choices.some((choice) => choice.id === id)) invalid("Unknown template");
            picker.add(id, at);
          },
          more: (at) => {
            check(view);
            position(at);
            picker.more(at);
          },
        };
      },
      cover: (view, page) => {
        check(view);
        const picker = ports.cover(view.id, view.documentEpoch, page);
        return {
          read: () => {
            check(view);
            const state = picker.read();
            return {
              ...state,
              choices: state.choices.map((choice) => ({ ...choice })),
              colors: state.colors.map((color) => ({ ...color })),
            };
          },
          change: (id, color) => {
            check(view);
            const state = picker.read();
            if (
              !state.choices.some((choice) => choice.id === id) ||
              typeof color !== "string" ||
              !parseHexColor(color)
            )
              invalid("Invalid cover choice");
            picker.change(id, color);
          },
        };
      },
      imageSources: (view, pdf) => {
        check(view);
        if (typeof pdf !== "boolean") invalid("Invalid image source");
        return ports.imageSources(view.id, pdf).map((row) => ({ ...row }));
      },
      insertImage: (view, pdf, id) => {
        check(view);
        if (
          typeof pdf !== "boolean" ||
          !ports.imageSources(view.id, pdf).some((row) => row.id === id && row.enabled)
        )
          invalid("Unavailable image source");
        ports.insertImage(view.id, pdf, id);
      },
      symbols: (view) => {
        check(view);
        return ports.symbols.map((group) => ({ ...group, symbols: [...group.symbols] }));
      },
      placeSymbol: (view, symbol, at) => {
        check(view);
        if (
          !ports.symbols.some((group) => group.symbols.includes(symbol)) ||
          (at !== null && (!at || !Number.isFinite(at.x) || !Number.isFinite(at.y)))
        )
          invalid("Invalid symbol placement");
        return ports.placeSymbol(view.id, symbol, at ? { ...at } : null);
      },
      practiceSymbols: (view) => {
        check(view);
        return ports.practiceSymbols(view.id);
      },
      openSymbolWindow: (view) => {
        check(view);
        ports.openSymbolWindow(view.id);
      },
    };
  };
}

export interface AssistancePorts {
  read(view: ViewHandle): AssistanceSnapshot | null;
  run(view: ViewHandle, id: string): void;
  toggle(view: ViewHandle, id: string, on: boolean): Promise<void>;
}

export function assistanceProvider(
  ports: AssistancePorts,
): (session: PluginSession) => AssistanceService {
  return (session) => {
    const read = (view: ViewContext): AssistanceSnapshot => {
      current(session, view);
      const state = ports.read(view.id);
      if (!state)
        throw new PluginHostError("Unsupported", session.pluginId, "No assistance in this view");
      return { ...state, items: state.items.map((item) => ({ ...item })) };
    };
    const item = (view: ViewContext, id: string, toggle: boolean): void => {
      const found = read(view).items.find((row) => row.id === id);
      if (!found?.enabled || (found.on !== undefined) !== toggle)
        throw new PluginHostError(
          "InvalidInput",
          session.pluginId,
          "Unavailable assistance action",
        );
    };
    return {
      read,
      run: (view, id) => {
        item(view, id, false);
        ports.run(view.id, id);
      },
      toggle: (view, id, on) => {
        item(view, id, true);
        if (typeof on !== "boolean")
          throw new PluginHostError("InvalidInput", session.pluginId, "Invalid assistance switch");
        return ports.toggle(view.id, id, on);
      },
    };
  };
}
