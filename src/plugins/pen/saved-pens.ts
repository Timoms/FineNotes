import type { Control, PenPreset, PluginSettingsContext } from "../../sdk";

const DEFAULTS: readonly PenPreset[] = [
  { type: "ball", color: "#1971c2", size: 2 },
  { type: "ball", color: "#e03131", size: 2 },
  { type: "ball", color: "#2f9e44", size: 2 },
  { type: "fountain", color: "#1971c2", size: 5 },
  { type: "fountain", color: "#1a1a1a", size: 3 },
  { type: "ball", color: "#1a1a1a", size: 1.22 },
  { type: "brush", color: "#9c36b5", size: 3 },
  { type: "highlighter", color: "#fab005", size: 5 },
];

const NAMES = {
  ball: "Ball pen",
  fountain: "Fountain pen",
  brush: "Brush pen",
  calligraphy: "Calligraphy pen",
  highlighter: "Highlighter",
};

/** Preset editing belongs to Pen; the host supplies the existing visual editor. */
export function savedPenControls(context: PluginSettingsContext): Control {
  const { preferences, ui, resources } = context;
  if (!preferences || !ui)
    return {
      kind: "note",
      id: "saved-unavailable",
      text: "Saved pen editor is unavailable in this host.",
    };
  return {
    kind: "mount",
    id: "saved-pens",
    label: "Saved pens",
    render: (mount) => {
      let active = true;
      const lifetime = resources.add({
        dispose: () => {
          active = false;
        },
      });
      mount.onClose(() => {
        active = false;
        lifetime.dispose();
      });
      const save = async (before: readonly PenPreset[], next: readonly PenPreset[]) => {
        if (!active || resources.signal.aborted) return;
        try {
          await preferences.setIfUnchanged("savedPens", before, next);
          if (active) draw();
        } catch {
          ui.notice("Saved pens changed or could not be saved. Reopen the editor and try again.");
        }
      };
      const edit = (index: number | null) => {
        const before = preferences.get("savedPens");
        if (index === null && before.length >= 8) return;
        const pen =
          index === null
            ? (preferences.get("lastPen") ?? { type: "ball" as const, color: "#1a1a1a", size: 2 })
            : before[index];
        if (!pen) return;
        resources.add(
          ui.editPen({
            pen,
            index,
            pens: before,
            highlighterAlpha: preferences.get("highlighterAlpha"),
            recent: preferences.get("recentColors"),
            palette: preferences.get("customColors"),
            onCustomColor: (color) => {
              if (!active) return;
              const recent = preferences.get("recentColors");
              void preferences
                .setIfUnchanged("recentColors", recent, ui.recentColors(recent, color))
                .catch(() => ui.notice("Could not save recent colour."));
            },
            onSave: (value) => {
              const next =
                index === null
                  ? [...before, value]
                  : before.map((item, at) => (at === index ? value : item));
              void save(before, next);
            },
          }),
        );
      };
      const draw = () => {
        mount.element.empty();
        mount.element.createEl("p", {
          text: "Up to eight pens with their own type, colour and width, picked from the star in the pen's toolbar or with the keys 1 to 8. Add one with + here or with that star; tap one to change it. The arrow restores FolioWorks' own eight.",
        });
        const pens = preferences.get("savedPens");
        const add = mount.element.createEl("button", { text: "Add a pen" });
        add.disabled = pens.length >= 8;
        add.addEventListener("click", () => edit(null));
        const reset = mount.element.createEl("button", { text: "Restore the default pens" });
        reset.addEventListener("click", () => {
          const before = preferences.get("savedPens");
          const question = ui.confirm({
            title: "Restore the default pens?",
            message: "Your saved pens are replaced by FolioWorks' own eight.",
            cta: "Restore",
          });
          const owned = resources.add(question);
          void question.answer.then(async (yes) => {
            owned.dispose();
            if (yes)
              await save(
                before,
                DEFAULTS.map((pen) => ({ ...pen })),
              );
          });
        });
        pens.forEach((pen, index) => {
          const row = mount.element.createDiv({ cls: "setting-item" });
          const editButton = row.createEl("button", {
            text: `Pen ${index + 1}: ${NAMES[pen.type]}, ${((pen.size * 210) / 1024).toFixed(2)} mm`,
          });
          editButton.addEventListener("click", () => edit(index));
          const remove = row.createEl("button", { text: "Delete" });
          remove.setAttribute("aria-label", `Delete saved pen ${index + 1}`);
          remove.addEventListener("click", () => {
            void save(
              pens,
              pens.filter((_, at) => at !== index),
            );
          });
        });
      };
      draw();
    },
  };
}
