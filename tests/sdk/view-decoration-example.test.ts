import { expect, it, vi } from "vitest";
import { viewDecorationExample } from "../../examples/view-decoration";
import { PluginHost } from "../../src/plugin-host/host";
import { LayerRegistry } from "../../src/plugin-host/layers";

it("keeps the example screen-only and releases it with the view and plugin", async () => {
  const layers = new LayerRegistry();
  const report = vi.fn();
  const host = new PluginHost({
    definitions: [viewDecorationExample()],
    services: { decorations: layers.decorations },
    report,
  });
  const page = { index: 0, count: 1, widthMm: 210, heightMm: 297 };
  await host.start();
  host.openView("view", "document");
  expect(layers.pagePrimitives("view", page)).toMatchObject([{ text: "Example" }]);
  expect(layers.pagePrimitives("view", page, "export")).toEqual([]);
  host.closeView("view");
  expect(layers.pagePrimitives("view", page)).toEqual([]);
  host.openView("view", "next");
  expect(layers.pagePrimitives("view", page)).toHaveLength(1);
  await host.disable("view-decoration-example");
  expect(layers.pagePrimitives("view", page)).toEqual([]);
  expect(report).not.toHaveBeenCalled();
  await host.dispose();
});
