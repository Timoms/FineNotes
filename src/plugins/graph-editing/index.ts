import type { EditingAction, EditingState, PluginDefinition } from "../../sdk";

export function graphActions(state: EditingState): readonly EditingAction[] {
  if (state.kind !== "graph") return [];
  return [
    {
      id: "explore-graph",
      operation: "explore-graph",
      icon: "move",
      label: "Explore",
      group: "graph",
      bar: true,
    },
    ...(state.canEdit
      ? [
          {
            id: "edit-graph",
            operation: "edit-graph",
            icon: "function-square",
            label: "Edit graph",
            group: "graph",
            bar: true,
          } as const,
        ]
      : []),
  ];
}

export function graphEditingPlugin(): PluginDefinition {
  return {
    manifest: {
      id: "graph-editing",
      name: "Graph editing",
      category: "Content",
      icon: "chart-no-axes-combined",
      version: "1.0.0",
      api: "^0.2.0",
      capabilities: ["ui"],
    },
    create: () => ({
      activate(context) {
        context
          .service("ui")
          .editingActions({ id: "graph-editing/actions", kind: "graph", actions: graphActions });
      },
    }),
  };
}
