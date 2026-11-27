import { expect, it } from "vitest";
import { dirname, resolve, sep } from "node:path";
import ts from "typescript";

it("emits public SDK declarations without private Core imports", () => {
  const config = ts.readConfigFile("tsconfig.sdk.json", ts.sys.readFile);
  expect(config.error).toBeUndefined();
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, process.cwd());
  const program = ts.createProgram(parsed.fileNames, parsed.options);
  const output = new Map<string, string>();
  const result = program.emit(undefined, (path, content) => output.set(path, content));
  const errors = [...ts.getPreEmitDiagnostics(program), ...result.diagnostics].filter(
    (diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error,
  );
  expect(errors.map((error) => ts.flattenDiagnosticMessageText(error.messageText, "\n"))).toEqual(
    [],
  );
  expect([...output.keys()].some((path) => path.endsWith("/index.d.ts"))).toBe(true);
  for (const [path, content] of output) {
    expect(path).toMatch(/\.d\.ts$/);
    expect(content).not.toMatch(/from ["']\.\.\//);
  }

  const files = new Map([...output].map(([path, content]) => [resolve(path), content]));
  const index = [...files.keys()].find((path) => path.endsWith(`${sep}index.d.ts`));
  expect(index).toBeDefined();
  const consumer = resolve(dirname(index!), "consumer.ts");
  files.set(
    consumer,
    `
    import { calculate, PALETTE, STICKERS, type PluginDefinition, type AudioRecordingHandler } from "./index";
    const plugin: PluginDefinition | null = null;
    const recording: AudioRecordingHandler | null = null;
    void [calculate, PALETTE, STICKERS, plugin, recording];
  `,
  );
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2020,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    noEmit: true,
    types: [],
  };
  const host = ts.createCompilerHost(options);
  const readFile = host.readFile.bind(host);
  const fileExists = host.fileExists.bind(host);
  const directoryExists = host.directoryExists?.bind(host);
  host.readFile = (path) => files.get(resolve(path)) ?? readFile(path);
  host.fileExists = (path) => files.has(resolve(path)) || fileExists(path);
  host.directoryExists = (path) =>
    [...files.keys()].some((file) => file.startsWith(`${resolve(path)}${sep}`)) ||
    (directoryExists?.(path) ?? false);
  const getSourceFile = host.getSourceFile.bind(host);
  host.getSourceFile = (path, languageVersion, onError, shouldCreateNewSourceFile) => {
    const text = files.get(resolve(path));
    return text === undefined
      ? getSourceFile(path, languageVersion, onError, shouldCreateNewSourceFile)
      : ts.createSourceFile(path, text, languageVersion);
  };
  const consumerProgram = ts.createProgram([consumer], options, host);
  const consumerErrors = ts
    .getPreEmitDiagnostics(consumerProgram)
    .filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error);
  expect(
    consumerErrors.map((error) => ts.flattenDiagnosticMessageText(error.messageText, "\n")),
  ).toEqual([]);
});
