import { describe, expect, it, vi } from "vitest";
import { emptyDocument } from "../../src/model/document";
import type { PageComment } from "../../src/model/document";
import { History } from "../../src/model/history";
import type { Command } from "../../src/model/commands";
import { Scope } from "../../src/plugin-host/scope";
import { PluginHost } from "../../src/plugin-host/host";
import { EditingActionsRegistry } from "../../src/plugin-host/editing-actions";
import { uiProvider, type UiPorts } from "../../src/plugin-host/ui";
import { annotationsPlugin } from "../../src/plugins/annotations";

const dialog = vi.hoisted(() => ({
  closed: null as null | (() => void),
  closeCount: 0,
  taskSubmit: null as null | ((text: string) => void),
  linkChoose: null as null | ((target: string | null) => void),
  actions: null as null | {
    save?: (text: string) => void;
    resolve?: (value: boolean) => void;
    remove?: () => void;
  },
}));
vi.mock("obsidian", () => import("./fake-obsidian"));
vi.mock("../../src/view/comment-modal", () => ({
  CommentModal: class {
    constructor(
      _app: unknown,
      _comment: unknown,
      _page: unknown,
      actions: typeof dialog.actions,
      private readonly closed?: () => void,
    ) {
      dialog.actions = actions;
    }
    open() {}
    close() {
      dialog.closeCount++;
      this.closed?.();
    }
  },
}));
vi.mock("../../src/view/task-modal", () => ({
  TaskModal: class {
    constructor(
      _app: unknown,
      _current: unknown,
      submit: (text: string) => void,
      private readonly closed?: () => void,
    ) {
      dialog.taskSubmit = submit;
    }
    open() {}
    close() {
      dialog.closeCount++;
      this.closed?.();
    }
    suggest() {}
  },
}));
vi.mock("../../src/view/link-modal", () => ({
  LinkSuggestModal: class {
    private readonly done?: () => void;
    constructor(
      _app: unknown,
      host: { choose: (target: string | null) => void; closed?: () => void },
    ) {
      dialog.linkChoose = host.choose;
      this.done = host.closed;
    }
    open() {}
    close() {
      dialog.closeCount++;
      this.done?.();
    }
    suggest() {}
  },
}));
const { InkSurface } = await import("../../src/view/ink-surface");
const { InkView } = await import("../../src/view/ink-view");

describe("annotations plugin", () => {
  it("matches the existing task and link menus, respects locks, and revokes stale selections", async () => {
    const registry = new EditingActionsRegistry();
    const host = new PluginHost({
      definitions: [annotationsPlugin()],
      services: { ui: uiProvider({ editingActions: registry } as unknown as UiPorts) },
      report: (problem) => {
        throw problem.error;
      },
    });
    host.openView("view", "doc");
    await host.start();
    const doc = emptyDocument();
    const page = doc.pages[0]!;
    const stroke = { id: "s1" } as (typeof page.strokes)[number];
    page.strokes.push(stroke);
    page.tasks = [{ id: "ck1", strokes: ["s1"], text: "Task" }];
    page.links = [{ id: "l1", strokes: ["s1"], target: "Notes" }];
    const sel = { pageId: page.id, strokes: [stroke], images: [], textBoxes: [] };
    let locked = false;
    const history = new History();
    const surface = Object.assign(Object.create(InkSurface.prototype), {
      doc,
      selection: sel,
      callbacks: {
        isLocked: () => locked,
        onMakeTask: vi.fn(),
        onLinkStrokes: vi.fn(),
        onOpenLink: vi.fn(),
        editingActions: registry.actions.bind(registry, "view"),
      },
      applyCommand: (command: Command) => history.push(doc, command),
      clearSelection: vi.fn(),
    });
    const metadata = (actions: Array<Record<string, unknown>>) =>
      actions.map(({ run: _run, operation: _operation, ...rest }) =>
        Object.fromEntries(Object.entries(rest).filter(([, value]) => value !== undefined)),
      );
    const tasks = surface.taskActions(sel, 0);
    const links = surface.linkActions(sel, 0);
    expect(metadata(tasks)).toMatchInlineSnapshot(`
      [
        {
          "group": "turn",
          "icon": "square-check-big",
          "id": "task",
          "label": "Task",
          "submenu": {
            "icon": "wand-sparkles",
            "label": "Turn into",
          },
        },
        {
          "group": "link",
          "icon": "square-x",
          "id": "untask",
          "label": "Remove task",
        },
      ]
    `);
    expect(metadata(links)).toMatchInlineSnapshot(`
      [
        {
          "group": "turn",
          "icon": "link",
          "id": "link",
          "label": "Change link",
          "submenu": {
            "icon": "wand-sparkles",
            "label": "Turn into",
          },
        },
        {
          "bar": true,
          "group": "link",
          "icon": "external-link",
          "id": "open-link",
          "label": "Open link",
        },
        {
          "group": "link",
          "icon": "unlink",
          "id": "unlink",
          "label": "Remove link",
        },
      ]
    `);
    locked = true;
    tasks.find((action: { id: string }) => action.id === "untask").run();
    links.find((action: { id: string }) => action.id === "unlink").run();
    expect(page.tasks).toHaveLength(1);
    expect(page.links).toHaveLength(1);
    locked = false;
    tasks.find((action: { id: string }) => action.id === "untask").run();
    expect(page.tasks).toBeUndefined();
    history.undo(doc);
    expect(page.tasks).toHaveLength(1);
    surface.selection = null;
    links.find((action: { id: string }) => action.id === "unlink").run();
    expect(page.links).toHaveLength(1);
    await host.disable("annotations");
    surface.selection = sel;
    expect(surface.taskActions(sel, 0)).toEqual([]);
    expect(surface.linkActions(sel, 0)).toEqual([]);
    tasks.find((action: { id: string }) => action.id === "untask").run();
    links.find((action: { id: string }) => action.id === "unlink").run();
    expect(page.tasks).toHaveLength(1);
    expect(page.links).toHaveLength(1);
    expect(host.liveResourceCount()).toBe(0);
    await host.dispose();
  });

  it("refuses a comment submitted after a document changes or is protected", () => {
    const doc = emptyDocument();
    const history = new History();
    const surface = {
      document: doc,
      applyCommand: (command: Command) => history.push(doc, command),
    };
    let locked = false;
    const view = Object.assign(Object.create(InkView.prototype), {
      surface,
      pluginRevision: 0,
      isProtected: () => locked,
      requestSave: vi.fn(),
    });
    view.startComment(0, { x: 2, y: 3 });
    view.pluginRevision++;
    dialog.actions!.save!("Stale");
    expect(doc.pages[0]!.comments).toBeUndefined();
    view.startComment(0, { x: 2, y: 3 });
    locked = true;
    dialog.actions!.save!("Locked");
    expect(doc.pages[0]!.comments).toBeUndefined();
    locked = false;
    view.startComment(0, { x: 2, y: 3 });
    dialog.actions!.save!("Saved");
    expect(doc.pages[0]!.comments![0]!.text).toBe("Saved");
    history.undo(doc);
    expect(doc.pages[0]!.comments).toBeUndefined();
  });
  it("closes dialogs and rejects late task, link and comment results when their owner stops", async () => {
    const doc = emptyDocument();
    const surface = { document: doc, applyCommand: vi.fn() };
    const view = Object.assign(Object.create(InkView.prototype), {
      surface,
      pluginRevision: 0,
      isProtected: () => false,
      requestSave: vi.fn(),
      linkableNotes: () => [],
      readSelection: () => Promise.resolve({ text: "", fixes: [], words: [] }),
    });
    const scope = new Scope("annotations");
    const resources = scope.asResources();
    dialog.closeCount = 0;
    view.startComment(0, { x: 1, y: 2 }, resources);
    view.makeInkTask(0, ["s1"], resources);
    view.linkInk(0, ["s1"], null, undefined, resources);
    expect(scope.liveCount()).toBe(3);
    scope.dispose();
    expect(dialog.closeCount).toBe(3);
    dialog.actions!.save!("Late comment");
    dialog.taskSubmit!("Late task");
    dialog.linkChoose!("Late link");
    await Promise.resolve();
    expect(surface.applyCommand).not.toHaveBeenCalled();
    expect(doc.pages[0]!.comments).toBeUndefined();
  });

  it("keeps existing comments readable without an annotation editing scope", () => {
    const doc = emptyDocument();
    const page = doc.pages[0]!;
    const comment: PageComment = {
      id: "c1",
      x: 2,
      y: 3,
      text: "Existing note",
      author: "you",
      created: 0,
    };
    page.comments = [comment];
    const view = Object.assign(Object.create(InkView.prototype), {
      surface: { document: doc, applyCommand: vi.fn() },
      pluginRevision: 0,
      isProtected: () => false,
    });
    view.openComment(0, comment);
    expect(dialog.actions).toEqual({});
    const scope = new Scope("annotations");
    view.openComment(0, comment, scope.asResources());
    expect(dialog.actions?.save).toBeTypeOf("function");
    scope.dispose();
    expect(page.comments).toEqual([comment]);
  });

  it("does not offer unscoped comment creation after the contribution stops", () => {
    const doc = emptyDocument();
    const page = doc.pages[0]!;
    const press = { pageId: page.id, at: { x: 2, y: 3 }, locked: null };
    const surface = Object.assign(Object.create(InkSurface.prototype), {
      doc,
      pressMenu: press,
      canPasteHere: () => false,
      callbacks: { editingActions: () => null, onAddComment: vi.fn() },
    });
    expect(surface.pressActions(press).map((action: { id: string }) => action.id)).toEqual([
      "paste",
      "text-here",
      "select-page",
    ]);
  });
});
