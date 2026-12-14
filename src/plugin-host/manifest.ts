/**
 * Checking the plugin catalogue before any plugin code runs.
 *
 * A plugin is blocked when its manifest is malformed, wants an SDK version
 * this build does not provide, asks for an unknown or withheld capability, or
 * needs a dependency that is missing, of the wrong version, blocked itself or
 * part of a required-dependency cycle.
 *
 * Pure: no DOM, no Obsidian.
 */

import { PluginHostError } from "../sdk/errors";
import { isPluginId } from "../sdk/ids";
import type { Capability, PluginId, PluginManifest } from "../sdk/types";
import { isVersionRange, parseVersion, satisfiesRange } from "../sdk/version";

export interface CatalogueRules {
  sdkVersion: string;
  /** Every capability the SDK defines. */
  knownCapabilities: ReadonlySet<string>;
  /** Whether the host grants `capability` to this plugin. */
  grant: (manifest: PluginManifest, capability: Capability) => boolean;
}

/** Problems of one manifest on its own, ignoring the rest of the catalogue. */
export function manifestProblem(
  manifest: PluginManifest,
  rules: CatalogueRules,
): PluginHostError | null {
  const id = manifest.id;
  const invalid = (message: string) => new PluginHostError("InvalidInput", id, message);
  if (typeof id !== "string" || !isPluginId(id))
    return invalid(`Plugin id "${id}" must be lowercase words joined by "-"`);
  if (typeof manifest.name !== "string" || manifest.name.trim() === "")
    return invalid("The plugin needs a name");
  for (const field of ["description", "icon", "author", "category"] as const) {
    const value: unknown = manifest[field];
    if (value !== undefined && (typeof value !== "string" || value.trim() === "")) {
      return invalid(`The plugin ${field} must be a non-empty string`);
    }
  }
  const capabilities: unknown = manifest.capabilities;
  if (
    !Array.isArray(capabilities) ||
    (capabilities as unknown[]).some((value) => typeof value !== "string")
  )
    return invalid("Capabilities must be a list of names");
  const dependencies: unknown = manifest.dependencies;
  if (dependencies !== undefined) {
    if (!Array.isArray(dependencies)) return invalid("Dependencies must be a list");
    const malformed = (dependencies as unknown[]).some((dependency) => {
      if (!dependency || typeof dependency !== "object") return true;
      const value = dependency as Record<string, unknown>;
      return (
        typeof value.id !== "string" ||
        !isPluginId(value.id) ||
        typeof value.version !== "string" ||
        (value.optional !== undefined && typeof value.optional !== "boolean")
      );
    });
    if (malformed) return invalid("Dependencies must have valid ids, versions and optional flags");
  }
  if (!parseVersion(manifest.version)) {
    return invalid(`Version "${manifest.version}" is not major.minor.patch`);
  }
  if (!isVersionRange(manifest.api)) return invalid(`API range "${manifest.api}" is malformed`);
  if (!satisfiesRange(rules.sdkVersion, manifest.api)) {
    return new PluginHostError(
      "IncompatibleApi",
      id,
      `Needs SDK ${manifest.api}; this FolioWorks provides ${rules.sdkVersion}`,
    );
  }
  for (const capability of manifest.capabilities) {
    if (!rules.knownCapabilities.has(capability)) {
      return invalid(`Unknown capability "${capability}"`);
    }
    if (!rules.grant(manifest, capability)) {
      return new PluginHostError("PermissionDenied", id, `Capability "${capability}" is withheld`);
    }
  }
  for (const dependency of manifest.dependencies ?? []) {
    if (!isVersionRange(dependency.version)) {
      return invalid(`Dependency range "${dependency.version}" is malformed`);
    }
  }
  return null;
}

/**
 * The blocked plugins of a catalogue with unique ids, and why. Plugins not in
 * the result may be activated.
 */
export function blockedPlugins(
  manifests: readonly PluginManifest[],
  rules: CatalogueRules,
): Map<PluginId, PluginHostError> {
  const byId = new Map(manifests.map((manifest) => [manifest.id, manifest]));
  const blocked = new Map<PluginId, PluginHostError>();
  for (const manifest of manifests) {
    const problem = manifestProblem(manifest, rules) ?? missingDependency(manifest, byId);
    if (problem) blocked.set(manifest.id, problem);
  }
  for (const id of requiredCycleMembers(
    manifests.filter((manifest) => !blocked.has(manifest.id)),
  )) {
    if (!blocked.has(id)) {
      blocked.set(
        id,
        new PluginHostError("DependencyUnavailable", id, "Part of a required-dependency cycle"),
      );
    }
  }
  // A plugin whose required dependency is blocked is blocked too, transitively.
  let changed = true;
  while (changed) {
    changed = false;
    for (const manifest of manifests) {
      if (blocked.has(manifest.id)) continue;
      const blockedDependency = requiredDependencies(manifest).find((id) => blocked.has(id));
      if (blockedDependency !== undefined) {
        blocked.set(
          manifest.id,
          new PluginHostError(
            "DependencyUnavailable",
            manifest.id,
            `Required plugin "${blockedDependency}" is blocked`,
          ),
        );
        changed = true;
      }
    }
  }
  return blocked;
}

/** Ids of the required dependencies of `manifest`. */
export function requiredDependencies(manifest: PluginManifest): PluginId[] {
  return (manifest.dependencies ?? [])
    .filter((dependency) => !dependency.optional)
    .map((dependency) => dependency.id);
}

function missingDependency(
  manifest: PluginManifest,
  byId: ReadonlyMap<PluginId, PluginManifest>,
): PluginHostError | null {
  for (const dependency of manifest.dependencies ?? []) {
    if (dependency.optional) continue;
    const found = byId.get(dependency.id);
    if (!found) {
      return new PluginHostError(
        "DependencyUnavailable",
        manifest.id,
        `Required plugin "${dependency.id}" is not installed`,
      );
    }
    if (!satisfiesRange(found.version, dependency.version)) {
      return new PluginHostError(
        "DependencyUnavailable",
        manifest.id,
        `Needs "${dependency.id}" ${dependency.version}, found ${found.version}`,
      );
    }
  }
  return null;
}

/** Plugins on a cycle of required dependencies (depth-first search). */
function requiredCycleMembers(manifests: readonly PluginManifest[]): Set<PluginId> {
  const edges = new Map(manifests.map((manifest) => [manifest.id, requiredDependencies(manifest)]));
  const members = new Set<PluginId>();
  const finished = new Set<PluginId>();
  const path: PluginId[] = [];

  const visit = (id: PluginId) => {
    const onPath = path.indexOf(id);
    if (onPath >= 0) {
      for (const member of path.slice(onPath)) members.add(member);
      return;
    }
    if (finished.has(id) || !edges.has(id)) return;
    path.push(id);
    for (const next of edges.get(id) ?? []) visit(next);
    path.pop();
    finished.add(id);
  };
  for (const manifest of manifests) visit(manifest.id);
  return members;
}
