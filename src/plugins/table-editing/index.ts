import type { EditingAction, EditingState, PluginDefinition } from "../../sdk";

export function tableActions(state: EditingState): readonly EditingAction[] {
  if (state.kind !== "table") return [];
  return [
    {
      id: "row-above",
      operation: "row-above",
      icon: "arrow-up-to-line",
      label: "Add row above",
      shortLabel: "Row above",
      group: "table",
    },
    {
      id: "row-below",
      operation: "row-below",
      icon: "arrow-down-to-line",
      label: "Add row below",
      shortLabel: "Row below",
      group: "table",
    },
    {
      id: "col-left",
      operation: "col-left",
      icon: "arrow-left-to-line",
      label: "Add column left",
      shortLabel: "Column left",
      group: "table",
    },
    {
      id: "col-right",
      operation: "col-right",
      icon: "arrow-right-to-line",
      label: "Add column right",
      shortLabel: "Column right",
      group: "table",
    },
    {
      id: "delete-row",
      operation: "delete-row",
      icon: "trash-2",
      label: "Delete row",
      shortLabel: "Row",
      group: "table",
    },
    {
      id: "delete-col",
      operation: "delete-col",
      icon: "trash-2",
      label: "Delete column",
      shortLabel: "Column",
      group: "table",
    },
    {
      id: "header",
      operation: "header",
      icon: "heading",
      label: "Header row",
      shortLabel: "Header",
      group: "table",
    },
  ];
}

export function tableEditingPlugin(): PluginDefinition {
  return {
    manifest: {
      id: "table-editing",
      name: "Table editing",
      category: "Content",
      icon: "table",
      version: "1.0.0",
      api: "^0.2.0",
      capabilities: ["ui"],
    },
    create: () => ({
      activate(context) {
        context
          .service("ui")
          .editingActions({ id: "table-editing/actions", kind: "table", actions: tableActions });
      },
    }),
  };
}
