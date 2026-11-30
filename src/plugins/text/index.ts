import type {
  Control,
  PluginDefinition,
  TextMenuGraphic,
  TextService,
  TextStylePatch,
  ViewContext,
} from "../../sdk";

function textOptions(text: TextService, view: ViewContext): readonly Control[] {
  const state = () => text.read(view);
  const initial = state();
  const patch = (value: TextStylePatch, rememberColor?: string): void =>
    text.change(view, { kind: "style", patch: value, rememberColor });
  const submenu = (
    id: string,
    label: string,
    textGraphic: () => TextMenuGraphic,
    children: readonly Control[],
    heading?: () => string,
  ): Control => ({
    kind: "submenu",
    id,
    label,
    presentation: "text",
    textGraphic,
    children,
    heading,
  });
  const colors = (target: "color" | "fill" | "borderColor"): Control => ({
    kind: "color-picker",
    id: target,
    label: target === "color" ? "Colour" : target === "fill" ? "Box fill" : "Border colour",
    presentation: "detail",
    closeOnChange: target !== "borderColor",
    read: () => {
      const current = state();
      return {
        current:
          target === "color"
            ? current.style.color
            : target === "fill"
              ? (current.style.fill ?? null)
              : (current.style.border?.color ?? null),
        extra:
          target === "fill"
            ? current.fills
            : [...current.extraColors, current.style.border?.color ?? current.style.color],
        recent: current.recentColors,
        notebook: current.notebookColors,
        allowNone: target === "fill",
      };
    },
    change: (color, remember) => {
      if (color === null && target !== "fill") throw new Error("A text colour is required");
      patch({ [target]: color }, remember && color ? color : undefined);
    },
    ...(initial.canPickFromPage
      ? { pickFromPage: () => text.pickColorFromPage(view, target) }
      : {}),
  });
  const flags = [
    { id: "bold", label: "Bold", text: "B" },
    { id: "italic", label: "Italic", text: "I" },
    { id: "underline", label: "Underline", text: "U" },
    { id: "strike", label: "Strikethrough", text: "S" },
    { id: "caps", label: "All capitals", text: "AA" },
  ] as const;
  const aligns = [
    { id: "left", label: "Align left" },
    { id: "center", label: "Centre" },
    { id: "right", label: "Align right" },
    { id: "justify", label: "Justify" },
  ] as const;
  const lists = [
    { id: "bullet", label: "Bullets" },
    { id: "number", label: "Numbering" },
    { id: "task", label: "Checklist" },
  ] as const;
  const spacingLabel = (value: number): string =>
    Number.isInteger(value) ? value.toFixed(1) : String(value);
  const borderWidths = [
    { id: "none", label: "No border", graphic: { kind: "border-width" as const, value: null } },
    ...initial.borderWidths.map((width) => ({
      id: String(width),
      label: `${width} px border`,
      graphic: { kind: "border-width" as const, value: width },
    })),
  ];
  return [
    {
      kind: "group",
      id: "text-options",
      label: "Text tools",
      presentation: "toolbar-row",
      children: [
        submenu(
          "preset-menu",
          "Text style",
          () => ({
            kind: "preset",
            value:
              state().presets.find((preset) => preset.id === state().selectedPreset)?.label ??
              "Style",
          }),
          [
            {
              kind: "option-choices",
              id: "presets",
              label: "Text style",
              layout: "presets",
              choices: initial.presets.map((preset) => ({
                id: preset.id,
                label: preset.label,
                sample: preset.sample,
              })),
              read: () => {
                const selected = state().selectedPreset;
                return selected ? [selected] : [];
              },
              change: (id) => {
                const preset = initial.presets.find((candidate) => candidate.id === id);
                if (!preset) throw new Error("Unknown text preset");
                patch(preset.patch);
              },
              closeOnChange: true,
            },
          ],
          () =>
            `Text style: ${state().presets.find((preset) => preset.id === state().selectedPreset)?.label ?? "custom"}`,
        ),
        submenu(
          "color-menu",
          "Text colour",
          () => ({ kind: "color", color: state().style.color }),
          [colors("color")],
        ),
        submenu(
          "size-menu",
          "Font size",
          () => ({
            kind: "size",
            value: String(Math.round(state().style.fontSize * 10) / 10),
          }),
          [
            {
              kind: "preview-size",
              id: "size-preview",
              label: "Font size",
              ...initial.sizeRange,
              read: () => state().style.fontSize,
              preview: (size) => text.previewSize(view, size),
              change: (fontSize) => patch({ fontSize }),
            },
            {
              kind: "option-choices",
              id: "sizes",
              label: "Size",
              layout: "grid",
              choices: initial.sizes.map((size) => ({ id: String(size), label: String(size) })),
              read: () => [String(state().style.fontSize)],
              change: (id) => {
                const fontSize = initial.sizes.find((size) => String(size) === id);
                if (fontSize === undefined) throw new Error("Unknown text size");
                patch({ fontSize });
              },
              closeOnChange: true,
            },
          ],
          () => `Font size ${state().style.fontSize}`,
        ),
        submenu(
          "font-menu",
          "Font",
          () => {
            const font = state().style.font ?? "sans";
            return {
              kind: "font",
              value: initial.fonts.find((choice) => choice.id === font)?.label ?? font,
              font,
            };
          },
          [
            {
              kind: "option-choices",
              id: "fonts",
              label: "Font",
              layout: "list",
              choices: initial.fonts.map((font) => ({ ...font, font: font.id })),
              read: () => [state().style.font ?? "sans"],
              change: (id) => {
                const font = initial.fonts.find((choice) => choice.id === id);
                if (!font) throw new Error("Unknown text font");
                patch({ font: font.id });
              },
              closeOnChange: true,
            },
          ],
          () =>
            `Font: ${initial.fonts.find((font) => font.id === (state().style.font ?? "sans"))?.label ?? "Sans"}`,
        ),
        submenu(
          "format-menu",
          "Bold, italic, underline, strikethrough",
          () => ({
            kind: "format",
            active: flags.some((flag) => flag.id !== "caps" && state().style[flag.id] === true),
          }),
          [
            {
              kind: "option-choices",
              id: "format",
              label: "Text style",
              layout: "row",
              choices: flags,
              read: () =>
                flags.filter((flag) => state().style[flag.id] === true).map((flag) => flag.id),
              change: (id) => {
                const flag = flags.find((choice) => choice.id === id);
                if (!flag) throw new Error("Unknown text format");
                patch({ [flag.id]: state().style[flag.id] !== true });
              },
            },
          ],
        ),
        submenu(
          "align-menu",
          "Alignment",
          () => ({
            kind: "alignment",
            value: state().style.align ?? "left",
          }),
          [
            {
              kind: "option-choices",
              id: "alignment",
              label: "Alignment",
              layout: "row",
              choices: aligns.map((align) => ({
                ...align,
                graphic: { kind: "alignment", value: align.id },
              })),
              read: () => [state().style.align ?? "left"],
              change: (id) => {
                const align = aligns.find((choice) => choice.id === id);
                if (!align) throw new Error("Unknown text alignment");
                patch({ align: align.id });
              },
              closeOnChange: true,
            },
          ],
          () =>
            `Alignment: ${aligns.find((choice) => choice.id === (state().style.align ?? "left"))!.label}`,
        ),
        submenu(
          "spacing-menu",
          "Line spacing",
          () => ({ kind: "spacing" }),
          [
            {
              kind: "option-choices",
              id: "spacing",
              label: "Line spacing",
              layout: "list",
              choices: initial.lineHeights.map((height) => ({
                id: String(height),
                label: `${spacingLabel(height)}${height === initial.defaultLineHeight ? " (default)" : ""}`,
              })),
              read: () => [String(state().style.lineHeight ?? state().defaultLineHeight)],
              change: (id) => {
                const lineHeight = initial.lineHeights.find((height) => String(height) === id);
                if (lineHeight === undefined) throw new Error("Unknown line spacing");
                patch({ lineHeight });
              },
              closeOnChange: true,
            },
          ],
          () =>
            `Line spacing ${spacingLabel(state().style.lineHeight ?? state().defaultLineHeight)}`,
        ),
        submenu(
          "list-menu",
          "Bullets and numbering",
          () => ({
            kind: "list",
            disabled: !state().target,
          }),
          [
            {
              kind: "option-choices",
              id: "lists",
              label: "Lists",
              layout: "row",
              choices: lists.map((list) => ({
                ...list,
                graphic: { kind: "list", value: list.id },
              })),
              read: () => [],
              change: (id) => {
                const list = lists.find((choice) => choice.id === id);
                if (!list) throw new Error("Unknown list");
                text.change(view, { kind: "list", value: list.id });
              },
              closeOnChange: true,
            },
          ],
        ),
        { kind: "divider", id: "box-divider" },
        submenu("fill-menu", "Box fill", () => ({ kind: "fill", color: state().style.fill }), [
          colors("fill"),
        ]),
        submenu(
          "border-menu",
          "Box border",
          () => ({
            kind: "border",
            border: state().style.border,
            rounded: state().style.radius !== undefined,
          }),
          [
            {
              kind: "option-choices",
              id: "border-widths",
              label: "Border",
              layout: "row",
              choices: borderWidths,
              read: () => [state().style.border ? String(state().style.border!.width) : "none"],
              change: (id) => {
                const width = borderWidths.find((choice) => choice.id === id);
                if (!width) throw new Error("Unknown border width");
                patch({ borderWidth: width.graphic.value });
              },
            },
            {
              kind: "option-choices",
              id: "corners",
              label: "Corners",
              layout: "row",
              choices: initial.corners.map((corner) => ({
                id: String(corner.radius),
                label: `${corner.label} corners`,
                graphic: { kind: "corner", value: corner.radius },
              })),
              read: () => [String(state().style.radius ?? 0)],
              change: (id) => {
                const corner = initial.corners.find((choice) => String(choice.radius) === id);
                if (!corner) throw new Error("Unknown corner radius");
                patch({ radius: corner.radius || null });
              },
            },
            {
              kind: "option-choices",
              id: "padding",
              label: "Padding",
              layout: "row",
              choices: initial.paddings.map((padding) => ({
                id: String(padding.padding),
                label: padding.padding === 0 ? "No padding" : `Padding ${padding.label}`,
                text: padding.label,
              })),
              read: () => [String(state().style.padding ?? 0)],
              change: (id) => {
                const padding = initial.paddings.find((choice) => String(choice.padding) === id);
                if (!padding) throw new Error("Unknown text padding");
                patch({ padding: padding.padding || null });
              },
            },
            { kind: "toolbar-label", id: "border-color-label", label: "Border colour" },
            colors("borderColor"),
          ],
        ),
        {
          kind: "toggle",
          id: "pinned",
          label: "Pin Text tool",
          presentation: "icon",
          icon: "pin",
          read: () => state().pinned,
          change: (value) => text.change(view, { kind: "pinned", value }),
        },
        { kind: "divider", id: "delete-divider" },
        {
          kind: "action",
          id: "delete",
          label: "Delete text box",
          icon: "trash-2",
          disabled: () => !state().target,
          run: () => text.change(view, { kind: "delete" }),
          closeOnRun: true,
        },
      ],
    },
  ];
}

/** Production text options; editing, preview rollback and history belong to the host. */
export function textPlugin(): PluginDefinition {
  return {
    settings: {
      scope: "global",
      open: ({ preferences }) => {
        if (!preferences) throw new Error("Text preferences are unavailable");
        return [
          {
            kind: "toggle",
            id: "drag-size",
            label: "Drag to size text boxes",
            read: () => preferences.get("textDragSize"),
            change: (value) => preferences.set("textDragSize", value),
          },
          {
            kind: "note",
            id: "drag-description",
            text: "With the Text tool, drag on the page to draw a new text box's size. Off, every new box fits its text as you type. A tap makes a box either way.",
          },
          {
            kind: "toggle",
            id: "pinned",
            label: "Keep Text active after insertion",
            read: () => preferences.get("textToolPinned"),
            change: (value) => preferences.set("textToolPinned", value),
          },
          {
            kind: "note",
            id: "pin-description",
            text: "Create several text boxes without selecting Text again.",
          },
          {
            kind: "number",
            id: "font-size",
            label: "Font size",
            hint: "Size in page pixels for new text boxes.",
            min: 8,
            max: 96,
            step: 1,
            read: () => preferences.get("textStyle").fontSize,
            change: (fontSize) => {
              if (!Number.isFinite(fontSize) || fontSize < 8 || fontSize > 96)
                throw new Error("Invalid font size");
              return preferences.set("textStyle", { ...preferences.get("textStyle"), fontSize });
            },
          },
          {
            kind: "toggle",
            id: "bold",
            label: "Bold",
            read: () => preferences.get("textStyle").bold === true,
            change: (bold) =>
              preferences.set("textStyle", { ...preferences.get("textStyle"), bold }),
          },
        ];
      },
    },
    manifest: {
      id: "text",
      name: "Text",
      category: "Drawing",
      icon: "type",
      version: "1.0.0",
      api: "^0.2.0",
      capabilities: ["nativeTools", "text", "ui", "preferences"],
    },
    create: () => ({
      activate: (context) => {
        const text = context.service("text");
        const tools = context.service("nativeTools");
        context.onView((view) => tools.own(view, "text"));
        context.service("ui").toolbar({
          id: "text/button",
          legacyToolbarId: "text",
          label: "Text box (T)",
          optionsTitle: "Text tools",
          icon: "type",
          hideInPractice: true,
          action: {
            selectable: {
              active: (view) => tools.active(view, "text"),
              activate: (view) => tools.select(view, "text"),
              options: (view) => textOptions(text, view),
            },
          },
        });
      },
    }),
  };
}
