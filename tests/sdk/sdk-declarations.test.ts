import { expect, it } from "vitest";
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
});
