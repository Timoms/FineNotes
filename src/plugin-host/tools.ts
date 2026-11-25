/**
 * The `tools` capability: drawing tools contributed by plugins.
 *
 * A drawing tool is a pen recipe — pen type, colour, width. Picking it hands
 * the recipe to the notebook view, which writes with the host's own stroke
 * pipeline (pressure, smoothing, the stylus): plugins never see raw input or
 * touch the ink. The view decides whether the tool is still in hand, so a
 * second tap on its toolbar item can open its options instead.
 *
 * Pure: no DOM, no Obsidian.
 */

import { PluginHostError } from "../sdk/errors";
import { checkContributionId } from "../sdk/ids";
import type {
  Control,
  ContributionId,
  Disposable,
  DrawingSettings,
  DrawingToolSpec,
  PenKind,
  ToolService,
  ViewHandle,
} from "../sdk/types";
import type { PluginSession } from "./host";
import { checkControls, type GuardedCall } from "./ui";

/** What the notebook views do with a picked tool. */
export interface ToolPorts {
  /** Write with these settings in `view`, as picking a saved pen does. */
  applyPen(view: ViewHandle, settings: DrawingSettings): void;
  /** Whether `view` still writes with exactly these settings. */
  holds(view: ViewHandle, settings: DrawingSettings): boolean;
  /**
   * Show the tool's options under its toolbar item. The handle closes them;
   * `closed` is called however they close.
   */
  openOptions(options: {
    view: ViewHandle;
    anchor: ContributionId;
    /** A sidebar or other host control invoking the contribution. Never exposed to plugins. */
    invoker?: HTMLElement;
    title: string;
    controls: readonly Control[];
    guard: GuardedCall;
    closed: () => void;
  }): Disposable;
}

const PEN_KINDS: readonly PenKind[] = ["fountain", "ball", "brush", "calligraphy", "highlighter"];
const MAX_WIDTH_MM = 5;

interface ToolEntry {
  spec: DrawingToolSpec;
  session: PluginSession;
  /** What was last applied in each view, to tell whether it is still in hand. */
  applied: Map<ViewHandle, DrawingSettings>;
}

/** Every registered drawing tool. One per FineNotes instance. */
export class ToolRegistry {
  private readonly entries = new Map<ContributionId, ToolEntry>();

  constructor(private readonly ports: ToolPorts) {}

  has(id: ContributionId): boolean {
    return this.entries.has(id);
  }

  /** The `tools` capability provider, for the plugin host. */
  readonly provider = (session: PluginSession): ToolService => ({
    registerDrawing: (spec) => this.register(session, spec),
    select: (view, id) => {
      if (!session.isCurrent(view)) {
        throw new PluginHostError("StaleContext", session.pluginId, "The view has moved on");
      }
      this.apply(this.owned(session, id), view.id);
    },
    refresh: (id) => {
      const entry = this.owned(session, id);
      for (const [view, last] of [...entry.applied]) {
        if (this.ports.holds(view, last)) this.apply(entry, view);
        else entry.applied.delete(view);
      }
    },
  });

  /**
   * A tap on the tool's toolbar item in `view`: pick it, or open its options
   * when it is already in hand. Errors stop the tool's plugin.
   */
  tap(id: ContributionId, view: ViewHandle | null, anchor: ContributionId): void {
    const entry = this.entries.get(id);
    if (!entry || view === null) return;
    entry.session.guard(() => {
      if (!entry.session.viewContext(view)) return;
      const options = entry.spec.options;
      if (options && this.inHand(entry, view)) {
        const controls = options();
        checkControls(entry.session, controls);
        const context = entry.session.viewContext(view);
        if (!context) return;
        let handle: Disposable | null = null;
        let closed = false;
        const popover = this.ports.openOptions({
          view,
          anchor,
          title: entry.spec.label,
          controls,
          guard: entry.session.guard,
          // Closed by the user: stop owning it.
          closed: () => {
            closed = true;
            handle?.dispose();
          },
        });
        if (closed) popover.dispose();
        else handle = context.resources.add(popover);
        return;
      }
      this.apply(entry, view);
    })();
  }

  /** Whether the tool `id` is in hand in `view`. */
  isInHand(id: ContributionId, view: ViewHandle | null): boolean {
    const entry = this.entries.get(id);
    return entry !== undefined && view !== null && this.inHand(entry, view);
  }

  private inHand(entry: ToolEntry, view: ViewHandle): boolean {
    const last = entry.applied.get(view);
    return last !== undefined && this.ports.holds(view, last);
  }

  private register(session: PluginSession, spec: DrawingToolSpec): Disposable {
    checkContributionId(session.pluginId, spec.id);
    if (!spec.label.trim()) {
      throw new PluginHostError("InvalidInput", session.pluginId, `"${spec.id}" has no label`);
    }
    const taken = () => {
      if (this.entries.has(spec.id)) {
        throw new PluginHostError(
          "DuplicateContribution",
          session.pluginId,
          `Tool "${spec.id}" is already registered`,
        );
      }
    };
    taken();
    return session.contribute(() => {
      taken();
      const entry: ToolEntry = { spec, session, applied: new Map() };
      this.entries.set(spec.id, entry);
      return {
        dispose: () => {
          if (this.entries.get(spec.id) === entry) this.entries.delete(spec.id);
        },
      };
    });
  }

  private owned(session: PluginSession, id: ContributionId): ToolEntry {
    const entry = this.entries.get(id);
    if (!entry || entry.session !== session) {
      throw new PluginHostError("InvalidInput", session.pluginId, `No tool "${id}" of this plugin`);
    }
    return entry;
  }

  private apply(entry: ToolEntry, view: ViewHandle): void {
    const settings = checkSettings(entry.session.pluginId, entry.spec.settings());
    // Recorded first: the view asks whether the tool is in hand while it applies it.
    entry.applied.set(view, settings);
    this.ports.applyPen(view, settings);
  }
}

/** A copy of `settings`, or `InvalidInput` when the host cannot write with them. */
export function checkSettings(pluginId: string, settings: DrawingSettings): DrawingSettings {
  const { pen, color, widthMm } = settings;
  if (!PEN_KINDS.includes(pen)) {
    throw new PluginHostError("InvalidInput", pluginId, `Unknown pen type "${String(pen)}"`);
  }
  if (typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color)) {
    throw new PluginHostError("InvalidInput", pluginId, `Colour "${String(color)}" is not #rrggbb`);
  }
  if (!Number.isFinite(widthMm) || widthMm <= 0 || widthMm > MAX_WIDTH_MM) {
    throw new PluginHostError(
      "InvalidInput",
      pluginId,
      `Width ${String(widthMm)} mm is outside 0 to ${MAX_WIDTH_MM} mm`,
    );
  }
  return { pen, color: color.toLowerCase(), widthMm };
}
