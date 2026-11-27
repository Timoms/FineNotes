import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, dirname } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(__dirname, "../..");
const SDK = join(ROOT, "src/sdk");
const PLUGINS = join(ROOT, "src/plugins");

function sourceFiles(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return path.endsWith(".ts") ? [path] : [];
  });
}

/** Every `from "…"` and `import("…")` specifier in a file. */
function importsOf(file: string): string[] {
  const text = readFileSync(file, "utf8");
  return [...text.matchAll(/(?:from\s+|import\(\s*)["']([^"']+)["']/g)].map((match) => match[1]!);
}

function resolvedOutside(file: string, specifier: string, allowed: string[]): string | null {
  if (!specifier.startsWith(".")) return specifier;
  const target = resolve(dirname(file), specifier);
  return allowed.some((folder) => target === folder || target.startsWith(`${folder}/`))
    ? null
    : relative(ROOT, target);
}

describe("SDK import boundary", () => {
  it("keeps the SDK free of FineNotes internals, Obsidian and packages", () => {
    const leaks = sourceFiles(SDK).flatMap((file) =>
      importsOf(file)
        .map((specifier) => resolvedOutside(file, specifier, [SDK]))
        .filter((leak) => leak !== null)
        .map((leak) => `${relative(ROOT, file)} -> ${leak}`),
    );
    expect(leaks).toEqual([]);
  });

  it("lets bundled plugins import only the SDK and their own folder", () => {
    const leaks = sourceFiles(PLUGINS).flatMap((file) => {
      // The catalogue at the folder root lists every plugin; a plugin sees only its own folder.
      const ownFolder = relative(PLUGINS, file).includes("/")
        ? join(PLUGINS, relative(PLUGINS, file).split("/")[0]!)
        : PLUGINS;
      return importsOf(file)
        .map((specifier) => resolvedOutside(file, specifier, [SDK, ownFolder]))
        .filter((leak) => leak !== null)
        .map((leak) => `${relative(ROOT, file)} -> ${leak}`);
    });
    expect(leaks).toEqual([]);
  });
});
