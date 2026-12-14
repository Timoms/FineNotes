/**
 * Resolve where to copy the three Obsidian plugin artifacts and copy them.
 *
 * Target resolution (first hit wins):
 *   1. $OBSIDIAN_PLUGIN_DIR environment variable
 *   2. the trimmed contents of a gitignored `.deploy-target` file at repo root
 *
 * `npm run build-main` uses the gitignored `.deploy-target-main` file instead.
 *
 * The target is the plugin folder itself, e.g.
 *   <vault>/.obsidian/plugins/finenotes-x
 *
 * For iCloud-stored vaults this path lives under
 *   ~/Library/Mobile Documents/iCloud~md~obsidian/Documents/<Vault>/...
 * and iCloud syncs the copied files to the iPad. (Symlinks do NOT sync over
 * iCloud, which is why we copy real files.)
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";

const ARTIFACTS = ["manifest.json", "styles.css", "main.js"];

/**
 * @param {"default" | "main"} target
 * @returns {string | null} absolute/relative plugin dir, or null if unset.
 */
export function resolveDeployDir(target = "default") {
  if (target === "main") {
    const dir = readDeployTarget(".deploy-target-main");
    if (!dir) {
      throw new Error(
        "Set the main vault plugin folder path in `.deploy-target-main` before running `npm run build-main`.",
      );
    }
    return dir;
  }

  const env = process.env.OBSIDIAN_PLUGIN_DIR;
  if (env && env.trim()) return env.trim();
  return readDeployTarget(".deploy-target");
}

/** @param {string} file */
function readDeployTarget(file) {
  if (!existsSync(file)) return null;
  return readFileSync(file, "utf8").trim() || null;
}

/**
 * Copy the built artifacts into `dir` (created if needed). Writes an empty
 * `.hotreload` marker so the desktop Hot-Reload plugin will pick up changes.
 * @param {string} dir
 */
export function copyArtifacts(dir) {
  mkdirSync(dir, { recursive: true });
  const copied = [];
  for (const file of ARTIFACTS) {
    if (existsSync(file)) {
      copyFileSync(file, join(dir, file));
      copied.push(file);
    }
  }
  writeFileSync(join(dir, ".hotreload"), "");
  return copied;
}
