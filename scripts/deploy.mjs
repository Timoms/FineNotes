/**
 * Copy the current build artifacts to the configured Obsidian plugin folder.
 * Use after a build, or any time you want to re-push without rebuilding.
 *
 *   npm run deploy
 *
 * Configure the target with a `.deploy-target` file or $OBSIDIAN_PLUGIN_DIR.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import process from "node:process";
import { copyArtifacts, resolveDeployDir } from "./deploy-target.mjs";

/** The newest modification time of any file under `dir`, in ms. */
function newestFileTime(dir) {
  let newest = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    const time = entry.isDirectory() ? newestFileTime(path) : statSync(path).mtimeMs;
    newest = Math.max(newest, time);
  }
  return newest;
}

// A vault once kept running an old toolbar because an old `main.js` was
// copied into it. Copy a build only if it is newer than the source.
if (existsSync("main.js") && existsSync("src")) {
  const builtAt = statSync("main.js").mtimeMs;
  if (builtAt < newestFileTime("src")) {
    console.error(
      "main.js is older than the source in src/ — deploying it would install a stale build.\n" +
        "Run `npm run build` (or keep `npm run dev` running) first.",
    );
    process.exit(1);
  }
}

const dir = resolveDeployDir();
if (!dir) {
  console.error(
    "No deploy target set.\n" +
      "Create a `.deploy-target` file containing the plugin folder path, e.g.\n" +
      "  <vault>/.obsidian/plugins/finenotes-x\n" +
      "or set OBSIDIAN_PLUGIN_DIR in the environment.",
  );
  process.exit(1);
}

// Obsidian loads the plugin by its manifest id; a copy in a folder with any
// other name sits beside the real one and may be the one that runs.
const { id } = JSON.parse(readFileSync("manifest.json", "utf8"));
if (basename(dir) !== id) {
  console.warn(
    `Warning: the deploy target folder is "${basename(dir)}", but the plugin id is "${id}".\n` +
      `Obsidian expects <vault>/.obsidian/plugins/${id}.`,
  );
}

const copied = copyArtifacts(dir);
if (copied.length === 0) {
  console.error(`Nothing to deploy — no build artifacts found. Run \`npm run build\` first.`);
  process.exit(1);
}
console.log(`Deployed [${copied.join(", ")}] → ${dir}`);
