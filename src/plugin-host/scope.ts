/**
 * A lifetime that owns resources and child lifetimes.
 *
 * Disposing a scope aborts its signal, disposes its child scopes (newest
 * first), then its own resources (newest first). One failing disposer does not
 * stop the others; their errors are thrown together afterwards as a
 * {@link CleanupError}. Disposing twice does nothing.
 *
 * Host-private: plugins only ever see the {@link Resources} facade.
 *
 * Pure: no DOM, no Obsidian.
 */

import { PluginHostError } from "../sdk/errors";
import type { Disposable, PluginId, Resources } from "../sdk/types";

/** Every error thrown while disposing one scope tree. */
export class CleanupError extends Error {
  readonly errors: readonly unknown[];

  constructor(errors: readonly unknown[]) {
    super(`${errors.length} cleanup step(s) failed`);
    this.name = "CleanupError";
    this.errors = errors;
  }
}

export class Scope {
  private readonly controller = new AbortController();
  /** Resource → its early-dispose handle. Map keeps insertion order. */
  private readonly owned = new Map<Disposable, Disposable>();
  private readonly children = new Set<Scope>();
  private disposed = false;

  /**
   * @param owner the plugin (or host) reported in errors about this scope.
   */
  constructor(
    readonly owner: PluginId,
    private readonly parent: Scope | null = null,
  ) {}

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  /**
   * Own `resource`. Adding the same resource twice returns the same handle.
   * Throws `StaleContext` (after disposing the resource) once this scope ended.
   */
  add(resource: Disposable): Disposable {
    if (this.disposed) {
      resource.dispose();
      throw new PluginHostError("StaleContext", this.owner, "This lifetime has already ended");
    }
    const existing = this.owned.get(resource);
    if (existing) return existing;
    const handle: Disposable = {
      dispose: () => {
        if (this.owned.delete(resource)) resource.dispose();
      },
    };
    this.owned.set(resource, handle);
    return handle;
  }

  /** A child lifetime, disposed before this scope's own resources. */
  child(owner: PluginId = this.owner): Scope {
    if (this.disposed) {
      throw new PluginHostError("StaleContext", this.owner, "This lifetime has already ended");
    }
    const child = new Scope(owner, this);
    this.children.add(child);
    return child;
  }

  /** The view a plugin gets: add resources and watch the signal, nothing more. */
  asResources(): Resources {
    return {
      signal: this.signal,
      add: (resource) => this.add(resource),
    };
  }

  /** Live resources and scopes in this tree, for leak tests and diagnostics. */
  liveCount(): number {
    let count = this.owned.size;
    for (const child of this.children) count += 1 + child.liveCount();
    return count;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.parent?.children.delete(this);
    const errors: unknown[] = [];
    try {
      this.controller.abort();
    } catch (error) {
      // An abort listener threw; keep disposing.
      errors.push(error);
    }
    for (const child of [...this.children].reverse()) {
      try {
        child.dispose();
      } catch (error) {
        errors.push(...(error instanceof CleanupError ? error.errors : [error]));
      }
    }
    const resources = [...this.owned.keys()].reverse();
    this.owned.clear();
    for (const resource of resources) {
      try {
        resource.dispose();
      } catch (error) {
        errors.push(...(error instanceof CleanupError ? error.errors : [error]));
      }
    }
    if (errors.length > 0) throw new CleanupError(errors);
  }
}
