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

/**
 * Pure modules shared by Core and bundled plugins (docs/architecture/PLUGIN_SDK_SPEC.md,
 * "Pure-library allow-list"). Plugin-only code belongs in the plugin's folder; a module
 * is listed here only when Core needs it too. Listed modules may import only each other.
 */
const PURE_LIBRARIES = [
  // Built-in sticker art and the sticker folder setting: welcome notebook, settings, stickers plugin.
  "src/model/stickers.ts",
  // Shared constants such as the ink PALETTE; it imports nothing.
  "src/constants.ts",
  // The calculator's maths (exact numbers, parsing, evaluation, calculus), its key
  // tables and its saved-data parser: Core's graphs, calculator ink and settings,
  // and the Calculator plugin.
  "src/model/calculator.ts",
  "src/model/calculus.ts",
  "src/model/calculator-keys.ts",
  "src/model/calculator-store.ts",
].map((path) => join(ROOT, path));

/** The allow-listed module `target` (an import resolved without extension) names, if any. */
function pureLibrary(target: string): string | null {
  return PURE_LIBRARIES.find((path) => path === target || path === `${target}.ts`) ?? null;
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
        .filter(
          (specifier) =>
            !specifier.startsWith(".") || !pureLibrary(resolve(dirname(file), specifier)),
        )
        .map((specifier) => resolvedOutside(file, specifier, [SDK, ownFolder]))
        .filter((leak) => leak !== null)
        .map((leak) => `${relative(ROOT, file)} -> ${leak}`);
    });
    expect(leaks).toEqual([]);
  });

  it("keeps the pure-library allow-list closed: listed modules import only each other", () => {
    const leaks = PURE_LIBRARIES.flatMap((file) =>
      importsOf(file)
        .filter((specifier) => {
          if (!specifier.startsWith(".")) return true;
          return !pureLibrary(resolve(dirname(file), specifier));
        })
        .map((specifier) => `${relative(ROOT, file)} -> ${specifier}`),
    );
    expect(leaks).toEqual([]);
  });
});
