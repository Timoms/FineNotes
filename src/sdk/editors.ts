import type { ContributionId } from "./types";

/** Detached state for content menus; never a mutable notebook element. */
export type EditingState =
  | {
      kind: "image";
      front: boolean;
      opacity: number;
      canFront: boolean;
      canBack: boolean;
      canPaste: boolean;
    }
  | {
      kind: "selection";
      hasInk: boolean;
      inkLocked: boolean;
      canPaste: boolean;
      showShrink: boolean;
      canShrink: boolean;
    }
  | {
      kind: "shape-style";
      fillable: boolean;
      fill: "none" | "soft" | "solid" | null;
      dash: "dash" | "dot" | null | undefined;
      roundable: boolean;
      rounded: boolean;
      headed: boolean;
      headStart: boolean;
      headEnd: boolean;
      headFilled: boolean;
    }
  | { kind: "graph"; canEdit: boolean }
  | { kind: "table" }
  | { kind: "comment"; location: "selection" | "page" | "marker"; enabled: boolean }
  | { kind: "task"; hasTasks: boolean }
  | { kind: "link"; hasLinks: boolean; singleLink: boolean; canOpen: boolean };

/** A host operation available only on the target from which the menu was built. */
export type EditingOperation =
  | "crop"
  | "cut"
  | "copy"
  | "duplicate"
  | "paste"
  | "front"
  | "back"
  | "lock"
  | "shrink-selection"
  | "flip-x"
  | "flip-y"
  | "in-front"
  | "opacity-1"
  | "opacity-0.75"
  | "opacity-0.5"
  | "opacity-0.25"
  | "delete"
  | "row-above"
  | "row-below"
  | "col-left"
  | "col-right"
  | "delete-row"
  | "delete-col"
  | "header"
  | "explore-graph"
  | "edit-graph"
  | "comment"
  | "comment-here"
  | "open-comment"
  | "task"
  | "untask"
  | "link"
  | "open-link"
  | "unlink"
  | ShapeStyleOperation;

export type ShapeStyleOperation =
  | "fill-none"
  | "fill-soft"
  | "fill-solid"
  | "line-solid"
  | "line-dash"
  | "line-dot"
  | "corners-square"
  | "corners"
  | "head-start"
  | "head-end"
  | "head-filled";

/** Placement uses the notebook's existing selection bar and menu. */
export interface EditingAction {
  id: string;
  operation: EditingOperation;
  icon: string;
  label: string;
  shortLabel?: string;
  group: string;
  menuGroup?: string;
  enabled?: boolean;
  destructive?: boolean;
  bar?: boolean;
  showLabel?: boolean;
  menu?: "row" | "tile" | "none";
  checked?: boolean;
  segment?: string;
  submenu?: { label: string; icon: string };
}

export interface EditingActionsContribution {
  id: ContributionId;
  kind: EditingState["kind"];
  actions(state: EditingState): readonly EditingAction[];
}
