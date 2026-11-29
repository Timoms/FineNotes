import { describe, expect, it, vi } from "vitest";
import { emptyDocument } from "../../src/model/document";
import { makeTable, cellText } from "../../src/model/table";
import { makeGraph } from "../../src/model/graph-element";
import { PluginHost } from "../../src/plugin-host/host";
import { Scope } from "../../src/plugin-host/scope";
import { EditingActionsRegistry } from "../../src/plugin-host/editing-actions";
import { uiProvider, type UiPorts } from "../../src/plugin-host/ui";
import { graphEditingPlugin } from "../../src/plugins/graph-editing";
import { tableEditingPlugin } from "../../src/plugins/table-editing";
import { TABLE_BUTTONS } from "../../src/view/table-cell-editor";

vi.mock("obsidian", () => import("./fake-obsidian"));
const { InkSurface } = await import("../../src/view/ink-surface");
const { InkView } = await import("../../src/view/ink-view");

describe("content editing plugins", () => {
  it("preserves table bar labels and routes each action to the live table", async () => {
    const registry = new EditingActionsRegistry();
    const host = new PluginHost({
      definitions: [tableEditingPlugin(), graphEditingPlugin()],
      services: { ui: uiProvider({ editingActions: registry } as unknown as UiPorts) },
      report: (problem) => {
        throw problem.error;
      },
    });
    host.openView("view", "doc");
    await host.start();
    const doc = emptyDocument();
    const table = makeTable({
      id: "g1",
      x: 1,
      y: 2,
      w: 200,
      h: 100,
      rows: 2,
      cols: 2,
      color: "#000000",
      textColor: "#000000",
    });
    doc.pages[0]!.tables = [table];
    const run = vi.fn();
    const surface = Object.assign(Object.create(InkSurface.prototype), {
      doc,
      cellEdit: { pageId: doc.pages[0]!.id, table, row: 0, col: 0, before: "" },
      callbacks: { editingActions: registry.actions.bind(registry, "view") },
      tableAction: run,
    });
    expect(surface.tableButtons()).toEqual(TABLE_BUTTONS);
    surface.runTableAction("row-above");
    expect(run).toHaveBeenCalledExactlyOnceWith("row-above");
    await host.disable("table-editing");
    expect(surface.tableButtons()).toEqual(TABLE_BUTTONS);
    surface.runTableAction("header");
    expect(run).toHaveBeenLastCalledWith("header");
    await host.dispose();
  });

  it("refuses cell typing and structural edits after protection changes", () => {
    const doc = emptyDocument();
    const table = makeTable({
      id: "g1",
      x: 1,
      y: 2,
      w: 200,
      h: 100,
      rows: 2,
      cols: 2,
      color: "#000000",
      textColor: "#000000",
    });
    doc.pages[0]!.tables = [table];
    const before = JSON.stringify(doc);
    const surface = Object.assign(Object.create(InkSurface.prototype), {
      doc,
      cellEdit: { pageId: doc.pages[0]!.id, table, row: 0, col: 0, before: "" },
      cellEditor: { input: { value: "Changed" } },
      callbacks: { isLocked: () => true },
    });
    surface.typeInCell("Changed");
    surface.tableAction("row-above");
    surface.stepCellEdit(1);
    expect(surface.cellEditor.input.value).toBe(cellText(table, 0, 0));
    expect(JSON.stringify(doc)).toBe(before);
  });

  it("refuses graph commits from a changed document or stopped plugin", () => {
    const doc = emptyDocument();
    const graph = makeGraph({
      id: "g1",
      x: 1,
      y: 2,
      w: 200,
      h: 100,
      spec: { expressions: ["x"], xMin: -5, xMax: 5, yMin: -5, yMax: 5 },
      colors: ["#000000"],
    });
    doc.pages[0]!.graphs = [graph];
    let editor: { commit: (angle: "rad") => boolean } | undefined;
    const surface = { document: doc };
    const scope = new Scope("graph-editing");
    const view = Object.assign(Object.create(InkView.prototype), {
      surface,
      pluginView: "view",
      pluginRevision: 0,
      isProtected: () => false,
      applyGraphEdit: vi.fn(() => true),
      plugin: {
        calculatorEditors: {
          editGraph: (_id: string, value: typeof editor) => {
            editor = value;
            return true;
          },
        },
      },
    });
    view.editGraph(doc.pages[0]!.id, graph, scope.asResources());
    view.pluginRevision++;
    expect(editor!.commit("rad")).toBe(false);
    view.editGraph(doc.pages[0]!.id, graph, scope.asResources());
    scope.dispose();
    expect(editor!.commit("rad")).toBe(false);
    expect(view.applyGraphEdit).not.toHaveBeenCalled();
  });

  it("exposes graph exploration without exposing an unscoped editor", () => {
    const doc = emptyDocument();
    const page = doc.pages[0]!;
    const graph = makeGraph({
      id: "g1",
      x: 1,
      y: 2,
      w: 200,
      h: 100,
      spec: { expressions: ["x"], xMin: -5, xMax: 5, yMin: -5, yMax: 5 },
      colors: ["#000000"],
    });
    page.graphs = [graph];
    const selection = { pageId: page.id, strokes: [], images: [], textBoxes: [], graphs: [graph] };
    const exploreGraph = vi.fn();
    const surface = Object.assign(Object.create(InkSurface.prototype), {
      doc,
      selection,
      exploreGraph,
      groupBounds: () => null,
      callbacks: { editingActions: () => null, onEditGraph: vi.fn() },
    });
    const actions = surface.groupActions(selection);
    expect(actions.some((action: { id: string }) => action.id === "edit-graph")).toBe(false);
    actions.find((action: { id: string }) => action.id === "explore-graph").run();
    expect(exploreGraph).toHaveBeenCalledExactlyOnceWith(page.id, graph);
    expect(page.graphs).toEqual([graph]);
  });
});
