import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, dirname } from "node:path";
import { describe, expect, it } from "vitest";
import ts from "typescript";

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

/** Collect every static import, re-export, dynamic import and require call. */
function importsIn(text: string): string[] {
  const source = ts.createSourceFile("boundary.ts", text, ts.ScriptTarget.Latest, true);
  const imports: string[] = [];
  const add = (node: ts.Node | undefined): void => {
    imports.push(node && ts.isStringLiteralLike(node) ? node.text : "<dynamic import>");
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier) add(node.moduleSpecifier);
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference)
    ) {
      add(node.moduleReference.expression);
    } else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === "require"))
    ) {
      add(node.arguments[0]);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      add(node.argument.literal);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return imports;
}

function importsOf(file: string): string[] {
  return importsIn(readFileSync(file, "utf8"));
}

function resolvedOutside(file: string, specifier: string, allowed: string[]): string | null {
  if (!specifier.startsWith(".")) return specifier;
  const target = resolve(dirname(file), specifier);
  return allowed.some((folder) => target === folder || target.startsWith(`${folder}/`))
    ? null
    : relative(ROOT, target);
}

describe("SDK import boundary", () => {
  it("detects import forms and rejects nonliteral module loading", () => {
    expect(
      importsIn(`
      import "./side-effect";
      export { x } from "./exported";
      import("./lazy");
      require("./commonjs");
      type Value = import("./types").Value;
      import(variable);
    `),
    ).toEqual([
      "./side-effect",
      "./exported",
      "./lazy",
      "./commonjs",
      "./types",
      "<dynamic import>",
    ]);
  });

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
