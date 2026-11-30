import type { EditingAction, EditingState, PluginDefinition } from "../../sdk";

const TURN_INTO = { label: "Turn into", icon: "wand-sparkles" } as const;

export function annotationActions(state: EditingState): readonly EditingAction[] {
  switch (state.kind) {
    case "comment":
      if (state.location === "marker")
        return [
          {
            id: "open-comment",
            operation: "open-comment",
            icon: "message-square",
            label: "Comment",
            group: "comment",
          },
        ];
      return state.location === "selection"
        ? [
            {
              id: "comment",
              operation: "comment",
              icon: "message-square-plus",
              label: "Comment",
              group: "turn",
              submenu: TURN_INTO,
            },
          ]
        : [
            {
              id: "comment-here",
              operation: "comment-here",
              icon: "message-square-plus",
              label: "Comment",
              group: "press-text",
              enabled: state.enabled,
            },
          ];
    case "task":
      return [
        {
          id: "task",
          operation: "task",
          icon: "square-check-big",
          label: "Task",
          group: "turn",
          submenu: TURN_INTO,
        },
        ...(state.hasTasks
          ? [
              {
                id: "untask",
                operation: "untask",
                icon: "square-x",
                label: "Remove task",
                group: "link",
              } as const,
            ]
          : []),
      ];
    case "link":
      return [
        {
          id: "link",
          operation: "link",
          icon: "link",
          label: state.singleLink ? "Change link" : "Link to…",
          group: "turn",
          submenu: TURN_INTO,
        },
        ...(state.canOpen
          ? [
              {
                id: "open-link",
                operation: "open-link",
                icon: "external-link",
                label: "Open link",
                group: "link",
                bar: true,
              } as const,
            ]
          : []),
        ...(state.hasLinks
          ? [
              {
                id: "unlink",
                operation: "unlink",
                icon: "unlink",
                label: "Remove link",
                group: "link",
              } as const,
            ]
          : []),
      ];
    default:
      return [];
  }
}

export function annotationsPlugin(): PluginDefinition {
  return {
    manifest: {
      id: "annotations",
      name: "Comments, tasks and links",
      category: "Content",
      icon: "message-square",
      version: "1.0.0",
      api: "^0.2.0",
      capabilities: ["ui"],
    },
    create: () => ({
      activate(context) {
        const ui = context.service("ui");
        for (const kind of ["comment", "task", "link"] as const)
          ui.editingActions({ id: `annotations/${kind}`, kind, actions: annotationActions });
      },
    }),
  };
}
