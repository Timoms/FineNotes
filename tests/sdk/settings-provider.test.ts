import { expect, it, vi } from "vitest";
import { PluginHost } from "../../src/plugin-host/host";
import { storageProvider } from "../../src/plugin-host/storage";
import { referenceWatermarkPlugin } from "../../src/plugins/reference-watermark";
import type { JsonValue, DocumentStorageService } from "../../src/sdk";

it("opens disabled-plugin settings, persists values and revokes writes on close", async () => {
  const saved = new Map<string, JsonValue>();
  const definition = referenceWatermarkPlugin();
  const create = vi.spyOn(definition, "create");
  const host = new PluginHost({
    definitions: [definition],
    isEnabled: () => false,
    services: {
      storage: storageProvider({
        read: (id, key) => saved.get(`${id}/${key}`),
        write: async (id, key, value) => {
          saved.set(`${id}/${key}`, value);
        },
      }),
    },
    report: () => {},
  });
  await host.start();
  expect(host.status(definition.manifest.id)?.hasSettings).toBe(true);
  const first = await host.openSettings(definition.manifest.id);
  const text = first.controls.find((control) => control.kind === "text");
  if (text?.kind !== "text") throw new Error("Missing text setting");
  await text.change("Remember me");
  await first.dispose();
  await expect(text.change("late")).rejects.toMatchObject({ code: "StaleContext" });
  const second = await host.openSettings(definition.manifest.id);
  const reloaded = second.controls.find((control) => control.kind === "text");
  if (reloaded?.kind !== "text") throw new Error("Missing text setting");
  expect(reloaded.read()).toBe("Remember me");
  expect(create).not.toHaveBeenCalled();
  expect(host.status(definition.manifest.id)?.state).toBe("disabled");
  await second.dispose();
  await host.dispose();
  expect(host.liveResourceCount()).toBe(0);
});

it("waits for document settings and cancels their resources when the notebook changes", async () => {
  let signal: AbortSignal | undefined;
  const definition = referenceWatermarkPlugin();
  definition.settings = {
    scope: "document",
    open: async (context) => {
      signal = context.resources.signal;
      await Promise.resolve();
      return [{ kind: "note", id: "document", text: context.document!.view.document }];
    },
  };
  const host = new PluginHost({
    definitions: [definition],
    isEnabled: () => false,
    services: {
      storage: storageProvider({ read: () => undefined, write: async () => {} }),
      documentStorage: () => ({}) as DocumentStorageService,
    },
    report: () => {},
  });
  await expect(host.openSettings(definition.manifest.id)).rejects.toMatchObject({
    code: "Unsupported",
  });
  host.openView("view", "first");
  const session = await host.openSettings(definition.manifest.id, "view");
  expect(session.controls).toEqual([{ kind: "note", id: "document", text: "first" }]);
  host.changeViewDocument("view", "second");
  await session.dispose();
  expect(signal?.aborted).toBe(true);
  await host.dispose();
});
