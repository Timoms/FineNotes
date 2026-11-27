/** A rendered page, base64 without a data-URL prefix. */
export interface ChatImage {
  base64: string;
  mimeType: "image/png" | "image/jpeg";
}

/**
 * A file the user attached: a PDF or a picture as base64, or a text file
 * (markdown, code, …) as its text. Exactly one of `base64` and `text` is set.
 */
export interface ChatFile {
  name: string;
  /** `application/pdf`, `image/png|jpeg|gif|webp`, or `text/plain` for text. */
  mimeType: string;
  base64?: string;
  text?: string;
  /** Its vault path, when it came from the vault, so a saved chat can read it again. Never sent. */
  path?: string;
}

export interface ChatTurn {
  role: "user" | "assistant";
  text: string;
  /** Only meaningful on user turns; the model's turns are text. */
  images?: readonly ChatImage[];
  /** Files attached to a question; sent before its page images. */
  files?: readonly ChatFile[];
  /**
   * The question as the user typed it, where `text` adds to it (the first
   * question's line naming its pages). Shown and saved; never sent.
   */
  shown?: string;
  /** 1-based: the pages `images` show, on a question that sent some. Never sent. */
  pages?: readonly number[];
  /** On an answer: what Claude did in the notebook to give it. Shown; never sent. */
  actions?: readonly string[];
}

export interface SavedTurn {
  role: "user" | "assistant";
  text: string;
  /** 1-based: the pages whose images went with this question. */
  pages?: number[];
  /** Files attached to this question. */
  files?: SavedFile[];
}

/** An attached file, as a saved chat remembers it: by vault path when it has one. */
export interface SavedFile {
  name: string;
  path?: string;
}

export interface SavedChat {
  /** The notebook's vault path, `.md` included. */
  notebook: string;
  /** The notebook's page count when the chat was saved. */
  totalPages: number;
  /** ISO time of the first question. */
  created: string;
  turns: SavedTurn[];
}

export const ASK_MAX_PAGES = 10;
export const ASK_MAX_TOOL_ROUNDS = 8;
export const ATTACH_MAX_BYTES = 20 * 1024 * 1024;

/**
 * The first question of a conversation: the page images, then a line naming
 * each image's page number, then the question. `pageNumbers` are 1-based and
 * in the same order as `images`.
 */
export function buildAskFirstTurn(
  question: string,
  images: readonly ChatImage[],
  pageNumbers: readonly number[],
  totalPages: number,
): ChatTurn {
  const lines: string[] = [];
  if (pageNumbers.length === 1) {
    lines.push(`The image is page ${pageNumbers[0]} of ${totalPages}.`);
  } else if (pageNumbers.length > 1) {
    lines.push(`The images are pages ${pageNumbers.join(", ")} of ${totalPages}, in that order.`);
    if (pageNumbers.length < totalPages) {
      lines.push("The other pages of the notebook were not sent.");
    }
  }
  lines.push("", question.trim());
  return { role: "user", text: lines.join("\n").trim(), images };
}

/** About how many bytes a file adds to every request it is in. */
export function attachmentBytes(file: ChatFile): number {
  if (file.text !== undefined) return new TextEncoder().encode(file.text).length;
  return Math.floor(((file.base64?.length ?? 0) * 3) / 4);
}

/** "2.4 MB", "830 KB". */
export function sizeLabel(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Whether two attachments are the same file (by vault path, else name and size). */
export function sameAttachment(a: ChatFile, b: ChatFile): boolean {
  if (a.path || b.path) return a.path === b.path;
  return a.name === b.name && attachmentBytes(a) === attachmentBytes(b);
}

/**
 * Why `file` cannot join a conversation that already holds `held` (attached
 * and sent), or null when it can.
 */
export function attachRefusal(file: ChatFile, held: readonly ChatFile[]): string | null {
  if (held.some((other) => sameAttachment(other, file))) return `${file.name} is already attached.`;
  const total = held.reduce((sum, f) => sum + attachmentBytes(f), attachmentBytes(file));
  if (total > ATTACH_MAX_BYTES) {
    return (
      `${file.name} is too big: a chat's files can add up to ${sizeLabel(ATTACH_MAX_BYTES)}, ` +
      "since every question sends them again."
    );
  }
  return null;
}

export interface AskPagesResult {
  images: ChatImage[];
  pageNumbers: number[];
  totalPages: number;
}

export interface AskSessionDeps {
  notebookPath(): string;
  confirm(): Promise<boolean>;
  preparePages(pageNumbers: readonly number[]): Promise<AskPagesResult>;
  ask(
    turns: readonly ChatTurn[],
    onStatus: (status: string) => void,
  ): Promise<{
    text: string;
    actions?: readonly string[];
  }>;
  save(chat: SavedChat, path: string | null): Promise<string>;
  unsave(path: string): Promise<void>;
  readFile(path: string): Promise<ChatFile | null>;
  now(): Date;
}

export interface AskOutstanding {
  question: string;
  status: string;
  error?: string;
}

/** Conversation state shared by the host's window and sidebar. */
export interface AskConversation {
  turns: ChatTurn[];
  draft: string;
  outstanding: AskOutstanding | null;
  save: boolean;
  savedPath: string | null;
  selected: number[];
  totalPages: number;
  attachments: ChatFile[];
  pdfListClosed: boolean;
  readonly busy: boolean;
  readonly empty: boolean;
  readonly sentPages: Set<number>;
  readonly sentFiles: ChatFile[];
  attach(file: ChatFile): string | null;
  detach(file: ChatFile): void;
  onChange(listener: () => void): () => void;
  dispose(): void;
  setSelection(pages: readonly number[]): void;
  togglePage(page: number): void;
  setTotalPages(total: number): void;
  newChat(page: number): void;
  load(chat: SavedChat, path: string): void;
  send(question: string): Promise<void>;
  dismissError(): void;
  setSave(save: boolean): Promise<void>;
  snapshot(): SavedChat | null;
}

export type AskConversationFactory = (
  deps: AskSessionPorts,
  options: { page: number; totalPages: number; save: boolean },
) => AskConversation;

export interface AskToolJob {
  readonly current: boolean;
  round(
    final: boolean,
  ): Promise<{ kind: "answer"; text: string } | { kind: "tools"; count: number }>;
  run(index: number): Promise<string | undefined>;
  finishRound(): void;
  emptyError(): Error;
  fallback(error: unknown): Promise<{ text: string; actions?: readonly string[] }>;
}

export interface AskSessionPorts extends Omit<AskSessionDeps, "ask"> {
  startAsk(turns: readonly ChatTurn[], onStatus: (status: string) => void): AskToolJob;
}

export function shownText(turn: ChatTurn): string {
  return turn.shown ?? turn.text;
}

export function pagesPhrase(pages: readonly number[]): string {
  if (pages.length === 1) return `page ${pages[0]}`;
  return `pages ${pages.slice(0, -1).join(", ")} and ${pages[pages.length - 1]}`;
}
