import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => import("../fakes/obsidian"));
vi.mock("../../src/view/dialog-keyboard", () => ({
  DialogKeyboard: class {
    watch(): void {}
    end(): void {}
  },
}));

const { NoteSettingsModal } = await import("../../src/view/note-settings-modal");
const { notices, Setting } = await import("../fakes/obsidian");

beforeEach(() => {
  notices.length = 0;
});

describe("notebook settings rename", () => {
  it("restores the stored name and reports a rejected rename", async () => {
    const rename = vi.fn(async () => {
      throw new Error("A file with that name already exists");
    });
    const app = {
      vault: {
        on: () => ({ id: "rename" }),
        offref: vi.fn(),
      },
    };
    const modal = new NoteSettingsModal(app as never, {
      single: false,
      scrollDirection: () => "vertical",
      setScrollDirection: vi.fn(),
      readOnly: () => false,
      setReadOnly: vi.fn(),
      info: () => ({
        name: "Lecture",
        pages: 3,
        bytes: 100,
        created: 0,
        modified: 0,
        folder: "Notes",
      }),
      rename,
      openPluginSettings: vi.fn(),
    });
    modal.open();
    const field = modal.contentEl.find("finenotes-x-ns-name-input") as unknown as
      { value: string; dispatch(type: string): unknown } | undefined;
    if (!field) throw new Error("Rename field was not rendered");

    field.value = "Taken";
    field.dispatch("change");
    await Promise.resolve();
    await Promise.resolve();

    expect(rename).toHaveBeenCalledWith("Taken");
    expect(field.value).toBe("Lecture");
    expect(notices[0]).toContain("could not rename the notebook");
    expect(notices[0]).toContain("already exists");
  });
});

describe("plugin notebook furniture controls", () => {
  it("keeps the page-number dropdown and commits a header on field change", async () => {
    Setting.created.length = 0;
    const edits: string[] = [];
    const modal = new NoteSettingsModal({ vault: { on: () => ({}), offref: () => {} } } as never, {
      single: false,
      scrollDirection: () => "vertical",
      setScrollDirection: vi.fn(),
      readOnly: () => false,
      setReadOnly: vi.fn(),
      info: () => ({ name: "Draft", pages: 2, bytes: 100, created: 0, modified: 0, folder: "" }),
      rename: vi.fn(),
      openPluginSettings: vi.fn(),
      furnitureControls: () => ({
        guard: (callback) => callback,
        controls: [
          {
            kind: "select",
            id: "numbers",
            label: "Page numbers",
            hint: "Not on the cover; in exports too.",
            choices: [
              { id: "none", label: "None" },
              { id: "right", label: "Bottom right" },
            ],
            read: () => "none",
            change: (value) => {
              edits.push(`numbers:${value}`);
            },
          },
          {
            kind: "text",
            id: "header",
            label: "Header",
            hint: "{title}, {page} and {pages} are filled in.",
            commit: "change",
            placeholder: "{title}",
            read: () => "",
            change: (value) => {
              edits.push(`header:${value}`);
            },
          },
        ],
      }),
    });
    modal.open();
    const numbers = Setting.created.find((row) => row.nameEl.text === "Page numbers");
    const header = Setting.created.find((row) => row.nameEl.text === "Header");
    expect(numbers?.descEl.text).toBe("Not on the cover; in exports too.");
    await numbers?.dropdowns[0]?.pick("right");
    await header?.texts[0]?.type("Lecture");
    expect(edits).toEqual(["numbers:right"]);
    header?.texts[0]?.inputEl.dispatch("change");
    expect(edits).toEqual(["numbers:right", "header:Lecture"]);
    modal.close();
  });

  it("shows the host furniture controls when the editor plugin is disabled", async () => {
    Setting.created.length = 0;
    const setFurniture = vi.fn();
    const modal = new NoteSettingsModal({ vault: { on: () => ({}), offref: () => {} } } as never, {
      single: false,
      scrollDirection: () => "vertical",
      setScrollDirection: vi.fn(),
      readOnly: () => false,
      setReadOnly: vi.fn(),
      info: () => ({ name: "Draft", pages: 2, bytes: 100, created: 0, modified: 0, folder: "" }),
      rename: vi.fn(),
      openPluginSettings: vi.fn(),
      furniture: () => ({}),
      setFurniture,
      furnitureControls: () => null,
    });
    modal.open();
    const numbers = Setting.created.find((row) => row.nameEl.text === "Page numbers");
    expect(numbers?.dropdowns[0]?.options).toEqual({
      none: "None",
      center: "Bottom centre",
      right: "Bottom right",
    });
    await numbers?.dropdowns[0]?.pick("right");
    expect(setFurniture).toHaveBeenCalledWith({ numbers: "right" });
    modal.close();
  });
});
