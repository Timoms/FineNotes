import { execFileSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { URL, fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const repo = fileURLToPath(new URL("../", import.meta.url));
const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc");
const workspace = await mkdtemp(join(tmpdir(), "finenotes-sdk-rehearsal-"));
const name = "@finenotes-x/sdk";
const sdk = join(workspace, "node_modules", name);
const entry = join(sdk, "index.mjs");
await mkdir(sdk, { recursive: true });

const bundle = await build({
  absWorkingDir: repo,
  entryPoints: ["src/sdk/index.ts"],
  outfile: entry,
  format: "esm",
  platform: "neutral",
  target: "es2020",
  bundle: true,
  metafile: true,
  write: false,
});
for (const source of Object.keys(bundle.metafile.inputs)) {
  if (!source.startsWith("src/sdk/")) throw new Error(`SDK runtime imports ${source}`);
}

await writeFile(entry, bundle.outputFiles[0].contents);
const { SDK_VERSION } = await import(pathToFileURL(entry).href);
await writeFile(
  join(sdk, "package.json"),
  JSON.stringify(
    {
      name,
      version: SDK_VERSION,
      private: true,
      type: "module",
      license: "GPL-3.0-or-later",
      exports: { ".": { types: "./index.d.ts", import: "./index.mjs" } },
    },
    null,
    2,
  ) + "\n",
);
await copyFile(join(repo, "LICENSE"), join(sdk, "LICENSE"));
execFileSync(process.execPath, [tsc, "-p", "tsconfig.sdk.json", "--outDir", sdk], {
  cwd: repo,
  stdio: "inherit",
});

// Compile from outside the repository and resolve through the package manifest.
await writeFile(
  join(workspace, "consumer.ts"),
  `
import { SDK_VERSION, type AudioRecordingHandler, type PluginDefinition,
  type EditingState, type RulerPointerHandler, type SelectArchiveNotebookFormat } from "${name}";
const plugin: PluginDefinition = {
  manifest: { id: "example", name: "Example", version: "0.1.0", api: SDK_VERSION, capabilities: [] },
  create: () => ({ activate() {} }),
};
const sidebar: AudioRecordingHandler["transcribeFromSidebar"] = (job) => {
  if (job.current) job.start("device");
};
const toggle: RulerPointerHandler["toggle"] = () => {};
const archive: SelectArchiveNotebookFormat = (matches) => matches("notability") ? "notability" : null;
const selection: EditingState = { kind: "selection", hasInk: true, inkLocked: false,
  canPaste: false, showShrink: true, canShrink: true };
const shapeStyle: EditingState = { kind: "shape-style", fillable: true, fill: "none",
  dash: null, roundable: true, rounded: false, headed: false, headStart: false,
  headEnd: false, headFilled: false };
void plugin;
void sidebar;
void toggle;
void archive;
void selection;
void shapeStyle;
`,
);
execFileSync(
  process.execPath,
  [
    tsc,
    "--strict",
    "--noEmit",
    "--target",
    "ES2020",
    "--module",
    "ESNext",
    "--moduleResolution",
    "Bundler",
    "consumer.ts",
  ],
  { cwd: workspace, stdio: "inherit" },
);
execFileSync(
  process.execPath,
  [
    "--input-type=module",
    "-e",
    `
import { strictEqual } from "node:assert";
import { SDK_VERSION, satisfiesRange } from "${name}";
strictEqual(satisfiesRange(SDK_VERSION, SDK_VERSION), true);
`,
  ],
  { cwd: workspace, stdio: "inherit" },
);
process.stdout.write(`Verified private SDK package: ${sdk}\n`);
