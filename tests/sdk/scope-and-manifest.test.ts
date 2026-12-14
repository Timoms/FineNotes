import { describe, expect, it } from "vitest";
import { CleanupError, Scope } from "../../src/plugin-host/scope";
import { blockedPlugins, type CatalogueRules } from "../../src/plugin-host/manifest";
import { isPluginHostError, satisfiesRange, SDK_VERSION, type PluginManifest } from "../../src/sdk";

function recorder() {
  const log: string[] = [];
  const resource = (name: string, fail = false) => ({
    dispose: () => {
      log.push(name);
      if (fail) throw new Error(`${name} failed`);
    },
  });
  return { log, resource };
}

describe("scope", () => {
  it("disposes child scopes first, then its own resources newest first", () => {
    const { log, resource } = recorder();
    const scope = new Scope("test");
    scope.add(resource("first"));
    const child = scope.child();
    child.add(resource("child"));
    scope.add(resource("second"));
    scope.dispose();
    expect(log).toEqual(["child", "second", "first"]);
    expect(scope.signal.aborted).toBe(true);
    expect(child.signal.aborted).toBe(true);
  });

  it("keeps disposing after a disposer throws and reports every error", () => {
    const { log, resource } = recorder();
    const scope = new Scope("test");
    scope.add(resource("a", true));
    scope.child().add(resource("child", true));
    scope.add(resource("b"));
    let thrown: unknown;
    try {
      scope.dispose();
    } catch (error) {
      thrown = error;
    }
    expect(log).toEqual(["child", "b", "a"]);
    expect(thrown).toBeInstanceOf(CleanupError);
    expect((thrown as CleanupError).errors).toHaveLength(2);
  });

  it("is idempotent, identity-safe and forgets resources disposed early", () => {
    const { log, resource } = recorder();
    const scope = new Scope("test");
    const shared = resource("shared");
    const handle = scope.add(shared);
    expect(scope.add(shared)).toBe(handle);
    expect(scope.liveCount()).toBe(1);
    handle.dispose();
    handle.dispose();
    expect(scope.liveCount()).toBe(0);
    scope.dispose();
    scope.dispose();
    expect(log).toEqual(["shared"]);
  });

  it("disposes a resource added too late and throws StaleContext", () => {
    const { log, resource } = recorder();
    const scope = new Scope("late");
    scope.dispose();
    let thrown: unknown;
    try {
      scope.add(resource("late"));
    } catch (error) {
      thrown = error;
    }
    expect(log).toEqual(["late"]);
    expect(isPluginHostError(thrown, "StaleContext")).toBe(true);
    expect(() => scope.child()).toThrow();
  });

  it("counts nested scopes and returns to zero", () => {
    const scope = new Scope("test");
    const child = scope.child();
    child.add({ dispose: () => undefined });
    expect(scope.liveCount()).toBe(2);
    child.dispose();
    expect(scope.liveCount()).toBe(0);
  });
});

describe("version ranges", () => {
  it.each([
    ["0.1.0", "0.1.0", true],
    ["0.1.1", "0.1.0", false],
    ["0.1.4", "^0.1.0", true],
    ["0.2.0", "^0.1.0", false],
    ["0.0.3", "^0.0.3", true],
    ["0.0.4", "^0.0.3", false],
    ["1.9.0", "^1.2.0", true],
    ["1.1.0", "^1.2.0", false],
    ["2.0.0", "^1.2.0", false],
    ["3.0.0", ">=0.1.0", true],
    ["0.0.9", ">=0.1.0", false],
    ["0.1", "^0.1.0", false],
    ["0.1.0", "~0.1.0", false],
    ["9007199254740992.0.0", "9007199254740992.0.0", false],
    ["1.0.0", ">=999999999999999999999999999999999999.0.0", false],
  ])("%s in %s: %s", (version, range, expected) => {
    expect(satisfiesRange(version, range)).toBe(expected);
  });
});

describe("catalogue checks", () => {
  const rules: CatalogueRules = {
    sdkVersion: SDK_VERSION,
    knownCapabilities: new Set(["commands"]),
    grant: () => true,
  };
  const manifest = (overrides: Partial<PluginManifest> & { id: string }): PluginManifest => ({
    name: overrides.id,
    version: "1.0.0",
    api: "^0.2.0",
    capabilities: [],
    ...overrides,
  });
  const codes = (manifests: PluginManifest[], custom = rules) =>
    Object.fromEntries([...blockedPlugins(manifests, custom)].map(([id, e]) => [id, e.code]));

  it("accepts a well-formed catalogue", () => {
    expect(codes([manifest({ id: "pen" }), manifest({ id: "ruler-tool" })])).toEqual({});
  });

  it("validates optional plugin presentation metadata", () => {
    expect(
      codes([
        manifest({
          id: "pen",
          description: "Draw",
          icon: "pen",
          author: "FolioWorks",
          category: "Drawing",
        }),
        manifest({ id: "bad-icon", icon: "  " }),
        manifest({ id: "bad-author", author: 42 as unknown as string }),
      ]),
    ).toEqual({ "bad-icon": "InvalidInput", "bad-author": "InvalidInput" });
  });

  it("rejects a plugin targeting the previous draft before activation", () => {
    expect(codes([manifest({ id: "previous-sdk", api: "^0.1.0" })])).toEqual({
      "previous-sdk": "IncompatibleApi",
    });
  });

  it("blocks malformed manifests", () => {
    expect(
      codes([
        manifest({ id: "Pen" }),
        manifest({ id: "noname", name: " " }),
        manifest({ id: "badversion", version: "1.0" }),
        manifest({ id: "badrange", api: "latest" }),
        manifest({ id: "hugeversion", version: "9007199254740992.0.0" }),
        manifest({ id: "hugerange", api: ">=0.9007199254740992.0" }),
      ]),
    ).toEqual({
      Pen: "InvalidInput",
      noname: "InvalidInput",
      badversion: "InvalidInput",
      badrange: "InvalidInput",
      hugeversion: "InvalidInput",
      hugerange: "InvalidInput",
    });
  });

  it("isolates malformed runtime fields and their dependents", () => {
    const malformed = [
      { id: "bad-name", name: null },
      { id: "bad-version-type", version: null },
      { id: "bad-api-type", api: null },
      { id: "bad-capabilities", capabilities: null },
      { id: "bad-dependencies", dependencies: [null] },
      { id: "bad-optional", dependencies: [{ id: "base", version: "1.0.0", optional: "yes" }] },
    ].map((value) => manifest(value as unknown as Partial<PluginManifest> & { id: string }));
    const dependent = manifest({
      id: "dependent",
      dependencies: [{ id: "bad-version-type", version: "^1.0.0" }],
    });
    expect(codes([...malformed, dependent, manifest({ id: "base" })])).toEqual({
      "bad-name": "InvalidInput",
      "bad-version-type": "InvalidInput",
      "bad-api-type": "InvalidInput",
      "bad-capabilities": "InvalidInput",
      "bad-dependencies": "InvalidInput",
      "bad-optional": "InvalidInput",
      dependent: "DependencyUnavailable",
    });
  });

  it("blocks an incompatible API and unknown or withheld capabilities", () => {
    const unknown = manifest({ id: "unknown" });
    (unknown.capabilities as string[]).push("vault");
    expect(
      codes(
        [
          manifest({ id: "future", api: "^0.3.0" }),
          unknown,
          manifest({ id: "commands-user", capabilities: ["commands"] }),
        ],
        { ...rules, grant: (m) => m.id !== "commands-user" },
      ),
    ).toEqual({
      future: "IncompatibleApi",
      unknown: "InvalidInput",
      "commands-user": "PermissionDenied",
    });
  });

  it("blocks missing, mismatched, cyclic and transitively blocked dependencies", () => {
    expect(
      codes([
        manifest({ id: "lonely", dependencies: [{ id: "absent", version: "^1.0.0" }] }),
        manifest({ id: "old", dependencies: [{ id: "base", version: "^2.0.0" }] }),
        manifest({ id: "base" }),
        manifest({ id: "a", dependencies: [{ id: "b", version: "^1.0.0" }] }),
        manifest({ id: "b", dependencies: [{ id: "a", version: "^1.0.0" }] }),
        manifest({ id: "c", dependencies: [{ id: "a", version: "^1.0.0" }] }),
        manifest({
          id: "relaxed",
          dependencies: [{ id: "absent", version: "^1.0.0", optional: true }],
        }),
      ]),
    ).toEqual({
      lonely: "DependencyUnavailable",
      old: "DependencyUnavailable",
      a: "DependencyUnavailable",
      b: "DependencyUnavailable",
      c: "DependencyUnavailable",
    });
  });
});
