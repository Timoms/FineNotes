import { describe, expect, it, vi } from "vitest";
import { runInNewContext } from "node:vm";
import {
  PluginHost,
  type PluginHostOptions,
  type PluginProblem,
  type PluginSession,
  type ServiceProviders,
} from "../../src/plugin-host/host";
import {
  PluginHostError,
  checkContributionId,
  isPluginHostError,
  type CommandSpec,
  type FineNotesPlugin,
  type PluginContext,
  type PluginDefinition,
  type PluginManifest,
  type ViewContext,
} from "../../src/sdk";

/** A command registry like the real adapter: rejects duplicates, guards callbacks. */
function commandRegistry() {
  const installed = new Map<string, CommandSpec>();
  const provider: ServiceProviders["commands"] = (session) => ({
    register: (spec) => {
      checkContributionId(session.pluginId, spec.id);
      return session.contribute(() => {
        if (installed.has(spec.id)) {
          throw new PluginHostError("DuplicateContribution", session.pluginId, spec.id);
        }
        installed.set(spec.id, { ...spec, run: session.guard(spec.run) as CommandSpec["run"] });
        return { dispose: () => installed.delete(spec.id) };
      });
    },
  });
  return { installed, provider };
}

function definition(
  manifest: Partial<PluginManifest> & { id: string },
  create: () => FineNotesPlugin,
): PluginDefinition {
  return {
    manifest: {
      name: manifest.id,
      version: "1.0.0",
      api: "^0.2.0",
      capabilities: ["commands"],
      ...manifest,
    },
    create,
  };
}

function command(id: string, run: () => void | Promise<void> = () => undefined): CommandSpec {
  return { id, label: id, run };
}

function setUp(
  definitions: PluginDefinition[],
  options: Partial<PluginHostOptions> = {},
): {
  host: PluginHost;
  problems: PluginProblem[];
  commands: Map<string, CommandSpec>;
} {
  const { installed, provider } = commandRegistry();
  const problems: PluginProblem[] = [];
  const host = new PluginHost({
    definitions,
    services: { commands: provider },
    report: (problem) => problems.push(problem),
    ...options,
  });
  return { host, problems, commands: installed };
}

const state = (host: PluginHost, id: string) => host.status(id)?.state;

describe("diagnostics", () => {
  it("reports catalogue and lifecycle status without raw failure data", async () => {
    const secret = "private-notebook.md token=private-test-key";
    const { host } = setUp([
      definition({ id: "working" }, () => ({
        activate: (context) => void context.service("commands").register(command("working/run")),
      })),
      definition({ id: "incompatible", api: "^5.0.0" }, () => ({ activate: () => {} })),
      definition({ id: "missing", dependencies: [{ id: "absent", version: "1.0.0" }] }, () => ({
        activate: () => {},
      })),
      definition({ id: "broken" }, () => ({
        activate() {
          throw new Error(secret);
        },
      })),
      definition({ id: "denied" }, () => ({
        activate() {
          throw new PluginHostError("PermissionDenied", "denied", secret);
        },
      })),
    ]);
    await host.start();
    const snapshot = host.diagnostics();
    expect(snapshot.sdkVersion).toBe("0.2.0");
    expect(snapshot.liveResourceCount).toBeGreaterThan(0);
    expect(snapshot.plugins).toMatchObject([
      {
        id: "working",
        state: "active",
        version: "1.0.0",
        api: "^0.2.0",
        capabilities: ["commands"],
      },
      { id: "incompatible", state: "blocked", errorCode: "IncompatibleApi" },
      { id: "missing", state: "blocked", errorCode: "DependencyUnavailable" },
      { id: "broken", state: "failed", errorCode: "UnexpectedError" },
      { id: "denied", state: "failed", errorCode: "PermissionDenied" },
    ]);
    expect(JSON.stringify(snapshot)).not.toMatch(/private-notebook|private-test-key|stack/);
    await host.disable("working");
    expect(host.diagnostics().liveResourceCount).toBe(0);
    expect(host.diagnostics().plugins[0].state).toBe("disabled");
  });
});

describe("activation", () => {
  it("commits contributions together only after activate resolves", async () => {
    let seenDuringActivation = -1;
    const plugin = definition({ id: "pen" }, () => ({
      activate: async (context) => {
        context.service("commands").register(command("pen/one"));
        context.service("commands").register(command("pen/two"));
        await Promise.resolve();
        seenDuringActivation = setup.commands.size;
      },
    }));
    const setup = setUp([plugin]);
    await setup.host.start();
    expect(seenDuringActivation).toBe(0);
    expect([...setup.commands.keys()]).toEqual(["pen/one", "pen/two"]);
    expect(state(setup.host, "pen")).toBe("active");
  });

  it.each([
    ["before staging", true],
    ["after staging", false],
  ])("leaves nothing behind when activate fails %s", async (_when, early) => {
    const plugin = definition({ id: "broken" }, () => ({
      activate: (context) => {
        if (early) throw new Error("boom");
        context.service("commands").register(command("broken/run"));
        context.resources.add({ dispose: () => undefined });
        context.onView(() => undefined);
        throw new Error("boom");
      },
    }));
    const { host, problems, commands } = setUp([plugin]);
    await host.start();
    expect(commands.size).toBe(0);
    expect(state(host, "broken")).toBe("failed");
    expect(problems.map((p) => p.phase)).toEqual(["activate"]);
    expect(host.liveResourceCount()).toBe(0);
  });

  it("fails atomically when committing one contribution is rejected", async () => {
    const plugin = definition({ id: "twice" }, () => ({
      activate: (context) => {
        context.service("commands").register(command("twice/run"));
        context.service("commands").register(command("twice/run"));
      },
    }));
    const { host, problems, commands } = setUp([plugin]);
    await host.start();
    expect(commands.size).toBe(0);
    expect(isPluginHostError(problems[0]?.error, "DuplicateContribution")).toBe(true);
    expect(host.liveResourceCount()).toBe(0);
  });

  it("drops a staged contribution disposed before activation finishes", async () => {
    const plugin = definition({ id: "pen" }, () => ({
      activate: (context) => {
        context.service("commands").register(command("pen/temporary")).dispose();
        context.service("commands").register(command("pen/kept"));
      },
    }));
    const { host, commands } = setUp([plugin]);
    await host.start();
    expect([...commands.keys()]).toEqual(["pen/kept"]);
  });

  it("rejects contribution ids outside the plugin's namespace", async () => {
    const plugin = definition({ id: "pen" }, () => ({
      activate: (context) => {
        context.service("commands").register(command("ruler/steal"));
      },
    }));
    const { host, problems } = setUp([plugin]);
    await host.start();
    expect(isPluginHostError(problems[0]?.error, "InvalidInput")).toBe(true);
    expect(state(host, "pen")).toBe("failed");
  });

  it("starts only enabled plugins and keeps blocked ones off", async () => {
    const activate = vi.fn();
    const { host, problems } = setUp(
      [
        definition({ id: "on" }, () => ({ activate })),
        definition({ id: "off" }, () => ({ activate })),
        definition({ id: "future", api: "^9.0.0" }, () => ({ activate })),
      ],
      { isEnabled: (id) => id !== "off" },
    );
    await host.start();
    expect(activate).toHaveBeenCalledTimes(1);
    expect(host.statuses().map((s) => [s.id, s.state])).toEqual([
      ["on", "active"],
      ["off", "disabled"],
      ["future", "blocked"],
    ]);
    expect(problems.map((p) => [p.pluginId, p.phase])).toEqual([["future", "catalogue"]]);
    await host.enable("future");
    expect(state(host, "future")).toBe("blocked");
  });

  it("reports malformed manifests without preventing healthy plugins from starting", async () => {
    const activate = vi.fn();
    const invalidId = {
      manifest: null,
      create: () => ({ activate }),
    } as unknown as PluginDefinition;
    const invalidName = definition({ id: "bad-name" }, () => ({ activate }));
    (invalidName.manifest as unknown as { name: unknown }).name = null;
    const invalidCapabilities = definition({ id: "bad-capabilities" }, () => ({ activate }));
    (invalidCapabilities.manifest as unknown as { capabilities: unknown }).capabilities = null;
    const { host, problems } = setUp([
      invalidId,
      invalidName,
      invalidCapabilities,
      definition({ id: "healthy" }, () => ({ activate })),
    ]);
    await host.start();
    expect(state(host, "healthy")).toBe("active");
    expect(state(host, "bad-name")).toBe("blocked");
    expect(host.status("bad-name")?.name).toBe("bad-name");
    expect(host.status("bad-capabilities")?.capabilities).toEqual([]);
    expect(host.statuses()).toHaveLength(3);
    expect(activate).toHaveBeenCalledOnce();
    expect(problems.map((problem) => [problem.pluginId, problem.phase])).toEqual([
      ["<invalid>", "catalogue"],
      ["bad-name", "catalogue"],
      ["bad-capabilities", "catalogue"],
    ]);
  });

  it("ignores a second catalogue entry with the same id", async () => {
    const second = vi.fn();
    const { host, problems } = setUp([
      definition({ id: "pen" }, () => ({ activate: () => undefined })),
      definition({ id: "pen" }, () => ({ activate: second })),
    ]);
    await host.start();
    expect(second).not.toHaveBeenCalled();
    expect(isPluginHostError(problems[0]?.error, "DuplicateContribution")).toBe(true);
    expect(host.statuses()).toHaveLength(1);
  });
});

describe("capabilities", () => {
  it("hands out only declared services, and nothing after the plugin stopped", async () => {
    let saved!: PluginContext;
    const outcomes: string[] = [];
    const plugin = definition({ id: "quiet", capabilities: [] }, () => ({
      activate: (context) => {
        saved = context;
        try {
          context.service("commands");
        } catch (error) {
          outcomes.push((error as PluginHostError).code);
        }
      },
    }));
    const { host } = setUp([plugin]);
    await host.start();
    await host.disable("quiet");
    expect(() => saved.service("commands")).toThrow(PluginHostError);
    expect(outcomes).toEqual(["PermissionDenied"]);
  });

  it("reports Unsupported for a declared service the host does not provide", async () => {
    const plugin = definition({ id: "early" }, () => ({
      activate: (context) => void context.service("commands"),
    }));
    const { host, problems } = setUp([plugin], { services: {} });
    await host.start();
    expect(isPluginHostError(problems[0]?.error, "Unsupported")).toBe(true);
  });
});

describe("deactivation", () => {
  it("releases view bindings, then calls deactivate, then disposes the rest", async () => {
    const log: string[] = [];
    const plugin = definition({ id: "pen" }, () => ({
      activate: (context) => {
        context.resources.add({ dispose: () => log.push("plugin resource") });
        context.resources.signal.addEventListener("abort", () => log.push("aborted"));
        context.onView((view) => {
          view.resources.add({ dispose: () => log.push(`view ${view.id}`) });
        });
        context.service("commands").register(command("pen/run"));
      },
      deactivate: () => void log.push("deactivate"),
    }));
    const { host, commands } = setUp([plugin]);
    host.openView("v1", "doc");
    await host.start();
    await host.disable("pen");
    expect(log).toEqual(["view v1", "deactivate", "aborted", "plugin resource"]);
    expect(commands.size).toBe(0);
    expect(state(host, "pen")).toBe("disabled");
    expect(host.liveResourceCount()).toBe(0);
  });

  it("finishes cleanup when deactivate and a disposer throw", async () => {
    const disposed: string[] = [];
    const plugin = definition({ id: "messy" }, () => ({
      activate: (context) => {
        context.resources.add({ dispose: () => disposed.push("first") });
        context.resources.add({
          dispose: () => {
            throw new Error("disposer");
          },
        });
        context.service("commands").register(command("messy/run"));
      },
      deactivate: () => {
        throw new Error("deactivate");
      },
    }));
    const { host, problems, commands } = setUp([plugin]);
    await host.start();
    await host.disable("messy");
    expect(disposed).toEqual(["first"]);
    expect(commands.size).toBe(0);
    expect(problems.map((p) => p.phase)).toEqual(["deactivate", "cleanup"]);
    expect(state(host, "messy")).toBe("disabled");
  });

  it("returns to the baseline resource count over enable/disable/reload cycles", async () => {
    const plugin = definition({ id: "pen" }, () => ({
      activate: (context) => {
        context.service("commands").register(command("pen/run"));
        context.onView((view) => void view.resources.add({ dispose: () => undefined }));
      },
    }));
    const { host, commands } = setUp([plugin], { isEnabled: () => false });
    host.openView("v1", "doc");
    host.openView("v2", "doc");
    const baseline = host.liveResourceCount();
    for (let round = 0; round < 3; round++) {
      await host.enable("pen");
      expect(host.liveResourceCount()).toBeGreaterThan(baseline);
      await host.reload("pen");
      await host.disable("pen");
      expect(host.liveResourceCount()).toBe(baseline);
      expect(commands.size).toBe(0);
    }
  });

  it("stops every plugin, newest first, when the host is disposed", async () => {
    const log: string[] = [];
    const plugin = (id: string) =>
      definition({ id }, () => ({
        activate: () => undefined,
        deactivate: () => void log.push(id),
      }));
    const { host } = setUp([plugin("first"), plugin("second")]);
    await host.start();
    await host.dispose();
    expect(log).toEqual(["second", "first"]);
    expect(host.liveResourceCount()).toBe(0);
    await host.enable("first");
    expect(state(host, "first")).toBe("disabled");
  });
});

describe("reload", () => {
  it("creates a fresh instance without duplicating its contributions", async () => {
    const create = vi.fn((): FineNotesPlugin => ({
      activate: (context) => void context.service("commands").register(command("pen/run")),
    }));
    const { host, problems, commands } = setUp([definition({ id: "pen" }, create)]);
    await host.start();
    await host.reload("pen");
    expect(create).toHaveBeenCalledTimes(2);
    expect([...commands.keys()]).toEqual(["pen/run"]);
    expect(problems).toEqual([]);
    expect(state(host, "pen")).toBe("active");
  });

  it("revokes late work of the old instance", async () => {
    let old!: PluginContext;
    const { host } = setUp([
      definition({ id: "pen" }, () => ({
        activate: (context) => {
          old ??= context;
        },
      })),
    ]);
    await host.start();
    await host.reload("pen");
    expect(old.resources.signal.aborted).toBe(true);
    const late = vi.fn();
    expect(() => old.resources.add({ dispose: late })).toThrow(PluginHostError);
    expect(late).toHaveBeenCalledTimes(1);
    expect(() => old.onView(() => undefined)).toThrow(PluginHostError);
  });
});

describe("error isolation", () => {
  it("stops only the plugin whose callback threw and never calls it again", async () => {
    const failing = vi.fn(() => {
      throw new Error("callback");
    });
    const { host, problems, commands } = setUp([
      definition({ id: "bad" }, () => ({
        activate: (context) =>
          void context.service("commands").register(command("bad/run", failing)),
      })),
      definition({ id: "good" }, () => ({
        activate: (context) => void context.service("commands").register(command("good/run")),
      })),
    ]);
    await host.start();
    const run = commands.get("bad/run")!.run;
    expect(run(null)).toBeUndefined();
    expect(run(null)).toBeUndefined();
    await host.disable("nobody");
    expect(failing).toHaveBeenCalledTimes(1);
    expect(problems.map((p) => [p.pluginId, p.phase])).toEqual([["bad", "callback"]]);
    expect(state(host, "bad")).toBe("failed");
    expect(state(host, "good")).toBe("active");
    expect([...commands.keys()]).toEqual(["good/run"]);
  });

  it("treats a rejected async callback like a throw", async () => {
    const { host, problems, commands } = setUp([
      definition({ id: "bad" }, () => ({
        activate: (context) =>
          void context
            .service("commands")
            .register(command("bad/run", () => Promise.reject(new Error("async")))),
      })),
    ]);
    await host.start();
    await commands.get("bad/run")!.run(null);
    await host.disable("nobody");
    expect(problems.map((p) => p.phase)).toEqual(["callback"]);
    expect(state(host, "bad")).toBe("failed");
    await host.enable("bad");
    expect(state(host, "bad")).toBe("active");
  });

  it("isolates rejected promises from another JavaScript realm", async () => {
    const { host, problems, commands } = setUp([
      definition({ id: "bad" }, () => ({
        activate: (context) =>
          void context
            .service("commands")
            .register(
              command(
                "bad/run",
                () => runInNewContext('Promise.reject(new Error("cross-realm"))') as Promise<void>,
              ),
            ),
      })),
      definition({ id: "good" }, () => ({ activate: () => {} })),
    ]);
    await host.start();
    await commands.get("bad/run")!.run(null);
    await host.disable("nobody");
    expect(problems.map((problem) => [problem.pluginId, problem.phase])).toEqual([
      ["bad", "callback"],
    ]);
    expect(state(host, "bad")).toBe("failed");
    expect(state(host, "good")).toBe("active");
  });

  it("starts healthy plugins when catalogue reporting throws", async () => {
    const activate = vi.fn();
    const healthy = definition({ id: "healthy" }, () => ({ activate }));
    const malformed = {
      manifest: null,
      create: () => ({ activate }),
    } as unknown as PluginDefinition;
    const { host } = setUp(
      [
        malformed,
        healthy,
        healthy,
        definition({ id: "future", api: "^9.0.0" }, () => ({ activate })),
      ],
      {
        report: () => {
          throw new Error("reporter");
        },
      },
    );
    await host.start();
    expect(state(host, "healthy")).toBe("active");
    expect(state(host, "future")).toBe("blocked");
    expect(activate).toHaveBeenCalledOnce();
  });

  it("survives a throwing reporter", async () => {
    const { host } = setUp(
      [definition({ id: "bad" }, () => ({ activate: () => Promise.reject(new Error("x")) }))],
      {
        report: () => {
          throw new Error("reporter");
        },
      },
    );
    await host.start();
    expect(state(host, "bad")).toBe("failed");
  });
});

describe("dependencies", () => {
  const base = definition({ id: "base" }, () => ({ activate: () => undefined }));
  const addon = (optional = false) =>
    definition(
      { id: "addon", dependencies: [{ id: "base", version: "^1.0.0", optional }] },
      () => ({ activate: () => undefined }),
    );

  it("restores enabled dependents when their dependency is re-enabled", async () => {
    const leaf = definition(
      { id: "leaf", dependencies: [{ id: "addon", version: "^1.0.0" }] },
      () => ({ activate: () => undefined }),
    );
    const { host } = setUp([leaf, addon(), base]);
    await host.start();
    await host.disable("base");
    expect(state(host, "addon")).toBe("failed");
    expect(state(host, "leaf")).toBe("failed");
    await host.enable("base");
    expect(state(host, "addon")).toBe("active");
    expect(state(host, "leaf")).toBe("active");
    await host.disable("leaf");
    await host.disable("base");
    await host.enable("base");
    expect(state(host, "addon")).toBe("active");
    expect(state(host, "leaf")).toBe("disabled");
  });

  it("activates required dependencies first, even when listed later", async () => {
    const order: string[] = [];
    const track = (id: string, deps: PluginManifest["dependencies"] = []) =>
      definition({ id, dependencies: deps }, () => ({ activate: () => void order.push(id) }));
    const { host } = setUp([track("addon", [{ id: "base", version: "^1.0.0" }]), track("base")]);
    await host.start();
    expect(order).toEqual(["base", "addon"]);
  });

  it("does not start a plugin whose required dependency is disabled", async () => {
    const { host } = setUp([base, addon()], { isEnabled: (id) => id !== "base" });
    await host.start();
    expect(state(host, "addon")).toBe("failed");
    expect(isPluginHostError(host.status("addon")?.error, "DependencyUnavailable")).toBe(true);
    await host.enable("base");
    expect(state(host, "addon")).toBe("active");
  });

  it("starts with an optional dependency missing", async () => {
    const { host } = setUp([base, addon(true)], { isEnabled: (id) => id !== "base" });
    await host.start();
    expect(state(host, "addon")).toBe("active");
  });

  it("stops dependents first and restarts them when the dependency reloads", async () => {
    const { host } = setUp([base, addon()]);
    await host.start();
    await host.reload("base");
    expect(state(host, "addon")).toBe("active");
    await host.disable("base");
    expect(state(host, "addon")).toBe("failed");
    expect(isPluginHostError(host.status("addon")?.error, "DependencyUnavailable")).toBe(true);
  });
});

describe("views", () => {
  function viewRecorder() {
    const bound: ViewContext[] = [];
    const released: string[] = [];
    const plugin = definition({ id: "pen" }, () => ({
      activate: (context) =>
        void context.onView((view) => {
          bound.push(view);
          view.resources.add({ dispose: () => released.push(`${view.id}@${view.documentEpoch}`) });
        }),
    }));
    return { bound, released, plugin };
  }

  it("binds open and later views separately and releases only the closed one", async () => {
    const { bound, released, plugin } = viewRecorder();
    const { host } = setUp([plugin]);
    host.openView("v1", "a");
    await host.start();
    host.openView("v2", "b");
    expect(bound.map((v) => [v.id, v.document])).toEqual([
      ["v1", "a"],
      ["v2", "b"],
    ]);
    host.closeView("v1");
    expect(released).toEqual(["v1@0"]);
    expect(bound[0]!.resources.signal.aborted).toBe(true);
    expect(bound[1]!.resources.signal.aborted).toBe(false);
  });

  it("rebinds with a new epoch when the document changes and reports old contexts stale", async () => {
    const bound: ViewContext[] = [];
    const released: string[] = [];
    let session!: PluginSession;
    const plugin = definition({ id: "pen" }, () => ({
      activate: (context) => {
        context.service("commands");
        context.onView((view) => {
          bound.push(view);
          view.resources.add({ dispose: () => released.push(`${view.id}@${view.documentEpoch}`) });
        });
      },
    }));
    const { host } = setUp([plugin], {
      services: {
        commands: (given) => {
          session = given;
          return { register: () => ({ dispose: () => undefined }) };
        },
      },
    });
    host.openView("v1", "a");
    await host.start();
    expect(session.isCurrent(bound[0]!)).toBe(true);
    host.changeViewDocument("v1", "b");
    expect(released).toEqual(["v1@0"]);
    expect(bound.map((v) => [v.document, v.documentEpoch])).toEqual([
      ["a", 0],
      ["b", 1],
    ]);
    expect(session.isCurrent(bound[0]!)).toBe(false);
    expect(session.isCurrent(bound[1]!)).toBe(true);
    await host.disable("pen");
    expect(session.isCurrent(bound[1]!)).toBe(false);
  });

  it("stops a plugin whose view binding throws", async () => {
    const { host, problems } = setUp([
      definition({ id: "pen" }, () => ({
        activate: (context) =>
          void context.onView(() => {
            throw new Error("bind");
          }),
      })),
    ]);
    host.openView("v1", "a");
    await host.start();
    await host.disable("nobody");
    expect(problems.map((p) => p.phase)).toEqual(["view"]);
    expect(state(host, "pen")).toBe("failed");
    expect(host.liveResourceCount()).toBe(0);
  });
});
