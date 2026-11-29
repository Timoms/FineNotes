/**
 * SDK version and the small version-range check manifests use.
 *
 * Supported ranges: an exact version (`0.1.0`), a caret range (`^0.1.0`) and
 * a lower bound (`>=0.1.0`). Caret follows npm: `^1.2.0` accepts 1.x from
 * 1.2.0, `^0.1.0` accepts 0.1.x only, `^0.0.3` accepts 0.0.3 only.
 *
 * Pure: no DOM, no Obsidian.
 */

/** The SDK version this build of FineNotes provides. Draft until 1.0. */
export const SDK_VERSION = "0.2.0";

type Version = readonly [major: number, minor: number, patch: number];

/** `major.minor.patch` as numbers, or `null` when `text` is not one. */
export function parseVersion(text: string): Version | null {
  if (typeof text !== "string") return null;
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (!match) return null;
  const version: Version = [Number(match[1]), Number(match[2]), Number(match[3])];
  return version.every(Number.isSafeInteger) ? version : null;
}

function compare(a: Version, b: Version): number {
  for (let index = 0; index < 3; index++) {
    if (a[index] !== b[index]) return a[index] - b[index];
  }
  return 0;
}

/** Whether `range` is written in one of the supported forms. */
export function isVersionRange(range: string): boolean {
  return typeof range === "string" && parseVersion(range.replace(/^(\^|>=)/, "")) !== null;
}

/** Whether `version` lies in `range`. Malformed input never satisfies. */
export function satisfiesRange(version: string, range: string): boolean {
  if (typeof range !== "string") return false;
  const actual = parseVersion(version);
  if (!actual) return false;
  if (range.startsWith(">=")) {
    const lower = parseVersion(range.slice(2));
    return lower !== null && compare(actual, lower) >= 0;
  }
  if (range.startsWith("^")) {
    const lower = parseVersion(range.slice(1));
    if (!lower || compare(actual, lower) < 0) return false;
    const [major, minor] = lower;
    if (major > 0) return actual[0] === major;
    if (minor > 0) return actual[0] === 0 && actual[1] === minor;
    return compare(actual, lower) === 0;
  }
  const exact = parseVersion(range);
  return exact !== null && compare(actual, exact) === 0;
}
