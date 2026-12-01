import { expect, it, vi } from "vitest";
import { PluginHost } from "../../src/plugin-host/host";
import { preferenceProvider } from "../../src/plugin-host/preferences";
import { storageProvider } from "../../src/plugin-host/storage";
import { penPlugin } from "../../src/plugins/pen";
import { FakeEl } from "../fakes/obsidian";
import type { HostMount, SettingsUi } from "../../src/sdk";
import { defaultSavedPens } from "../../src/model/saved-pens";

it("creates, edits, deletes and restores presets without overwriting concurrent edits", async () => {
  const first = { type: "ball", color: "#123456", size: 2 };
  const saved: Record<string, unknown> = { savedPens: [first], highlighterAlpha: 0.4 };
  const editors: Parameters<SettingsUi["editPen"]>[0][] = [];
  let answer!: (yes: boolean) => void;
  const notice = vi.fn();
  const closed = vi.fn();
  const host = new PluginHost({
    definitions: [penPlugin()],
    isEnabled: () => false,
    settingsUi: {
      editPen: (options) => {
        editors.push(options);
        return { dispose: closed };
      },
      confirm: () => ({
        answer: new Promise<boolean>((resolve) => {
          answer = resolve;
        }),
        dispose() {},
      }),
      notice,
      recentColors: (recent) => recent,
    },
    services: {
      storage: storageProvider({ read: () => undefined, write: async () => {} }),
      preferences: preferenceProvider({
        read: (key) => saved[key],
        write: async (key, value) => {
          saved[key] = value;
        },
      }),
    },
    report: () => {},
  });
  const session = await host.openSettings("pen");
  const control = session.controls.find((item) => item.id === "saved-pens");
  if (control?.kind !== "mount") throw new Error("Missing saved pen editor");
  const element = new FakeEl("div");
  control.render({ element, onClose: () => {} } as unknown as HostMount);
  const buttons = (): FakeEl[] => {
    const visit = (el: FakeEl): FakeEl[] => [el, ...el.children.flatMap(visit)];
    return visit(element).filter((el) => el.tag === "button");
  };
  const click = (text: string) => {
    const button = buttons().find((button) => button.text.startsWith(text));
    if (!button) throw new Error(`Missing ${text}`);
    button.dispatch("click");
  };
  click("Add a pen");
  editors.at(-1)!.onSave({ type: "brush", color: "#654321", size: 3 });
  await vi.waitFor(() => expect(saved.savedPens).toHaveLength(2));
  click("Pen 1:");
  editors.at(-1)!.onSave({ type: "ball", color: "#abcdef", size: 4 });
  await vi.waitFor(() =>
    expect(saved.savedPens).toMatchObject([{ color: "#abcdef" }, { type: "brush" }]),
  );
  await vi.waitFor(() =>
    expect(buttons().some((button) => button.text.includes("0.82 mm"))).toBe(true),
  );
  click("Pen 1:");
  saved.savedPens = [{ ...first, size: 6 }];
  editors.at(-1)!.onSave({ type: "ball", color: "#ffffff", size: 3 });
  await vi.waitFor(() => expect(notice).toHaveBeenCalled());
  expect(saved.savedPens).toEqual([{ ...first, size: 6 }]);
  // A stale list's delete is also guarded.
  click("Delete");
  await vi.waitFor(() => expect(notice).toHaveBeenCalledTimes(2));
  click("Restore the default pens");
  answer(false);
  await Promise.resolve();
  expect(saved.savedPens).toHaveLength(1);
  click("Restore the default pens");
  answer(true);
  await vi.waitFor(() => expect(saved.savedPens).toHaveLength(8));
  expect(saved.savedPens).toEqual(defaultSavedPens());
  expect(
    (buttons().find((button) => button.text === "Add a pen") as unknown as { disabled: boolean })
      .disabled,
  ).toBe(true);
  click("Delete");
  await vi.waitFor(() => expect(saved.savedPens).toHaveLength(7));
  await session.dispose();
  expect(closed).toHaveBeenCalled();
  const before = saved.savedPens;
  editors.at(-1)!.onSave({ type: "ball", color: "#ffffff", size: 3 });
  await Promise.resolve();
  expect(saved.savedPens).toBe(before);
  await host.dispose();
});
