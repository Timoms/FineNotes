/**
 * Changelog: the "Show the changelog" command, and an optional menu strip
 * action for it. The first built-in feature that runs on the plugin SDK.
 *
 * The command keeps the Obsidian id it shipped with (`view-changelog`), so
 * hotkeys users assigned keep working. The "what's new" notes shown once
 * after an update stay in core: they belong to startup and settings.
 */

import type { PluginDefinition } from "../../sdk";

export const CHANGELOG_TITLE = "What's new in FineNotesX";

/** @param releaseNotes Every released section of the bundled changelog, as markdown. */
export function changelogPlugin(releaseNotes: () => string): PluginDefinition {
  return {
    manifest: {
      id: "changelog",
      name: "Changelog",
      category: "Utilities",
      icon: "history",
      version: "1.0.0",
      api: "^0.2.0",
      capabilities: ["commands", "ui"],
    },
    create: () => ({
      activate: (context) => {
        const ui = context.service("ui");
        context.service("commands").register({
          id: "changelog/show",
          label: "Show the changelog",
          legacyObsidianId: "view-changelog",
          run: () => {
            ui.openDialog(null, CHANGELOG_TITLE, [
              { kind: "markdown", id: "notes", markdown: releaseNotes() },
            ]);
          },
        });
        // Not on the strip by default: users place it via "Customize menu strip".
        ui.toolbar({
          id: "changelog/button",
          label: "Show the changelog",
          icon: "scroll-text",
          action: { command: "changelog/show" },
        });
      },
    }),
  };
}
