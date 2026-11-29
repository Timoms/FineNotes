import type { Disposable, ViewContext } from "./types";
import type { ReplayStroke } from "./audio-replay";

/** A cloud transcription bound to its originating recording and notebook. */
export interface AudioCloudJob {
  readonly current: boolean;
  confirmRepeat(): Promise<boolean>;
  begin(): boolean;
  read(): Promise<void>;
  send(): Promise<boolean>;
  save(): Promise<void>;
  failure(error: unknown): void;
  finish(): void;
}

export interface AudioService {
  registerCloudTranscriber(
    view: ViewContext,
    run: (job: AudioCloudJob) => Promise<void>,
  ): Disposable;
  registerDeviceTranscriber(
    view: ViewContext,
    run: (job: AudioDeviceJob) => Promise<void>,
  ): Disposable;
  transcriptionMenu(view: ViewContext, device: boolean): AudioTranscriptionMenu | null;
  registerReplay(view: ViewContext, replay: AudioReplayHandler): Disposable;
  registerPlayback(view: ViewContext, playback: AudioPlaybackHandler): Disposable;
  registerRecording(view: ViewContext, recording: AudioRecordingHandler): Disposable;
}

export interface AudioRecordingControls {
  readonly current: boolean;
  readonly recording: boolean;
  readonly busy: boolean;
  stop(): void;
  start(): AudioRecordingStart | null;
}

export interface AudioRecordingStart {
  readonly current: boolean;
  begin(): Promise<void>;
  accept(): void;
  abandon(): Promise<void>;
  failure(error: unknown): void;
  finish(): void;
}

export interface AudioRecordingHandler {
  toggle(controls: AudioRecordingControls): void;
  stop(job: AudioRecordingStop): Promise<void>;
  discard(job: AudioRecordingDiscard): Promise<void>;
  remove(job: AudioRecordingRemove): void;
  cancelTranscription(job: AudioTranscriptionCancel): void;
  transcribeFromSidebar(job: AudioSidebarTranscription): void;
  openTranscript(job: AudioTranscriptOpen): void;
  order(items: readonly AudioRecordingListItem[]): readonly number[];
}

export type AudioTranscriptionDestination = "device" | "cloud";

/** Choose what to do with a recording selected in the notebook's Audio sidebar. */
export interface AudioSidebarTranscription {
  readonly current: boolean;
  readonly cloudAvailable: boolean;
  choose(select: (destination: AudioTranscriptionDestination) => void): void;
  start(destination: AudioTranscriptionDestination): void;
}

/** Metadata needed to order the current notebook's recordings. */
export interface AudioRecordingListItem {
  readonly index: number;
  readonly start: number;
}

export interface AudioTranscriptOpen {
  readonly current: boolean;
  readonly available: boolean;
  open(): void;
}

export interface AudioTranscriptionCancel {
  readonly current: boolean;
  cancel(): void;
}

/** Remove a recording from this notebook without deleting its audio file. */
export interface AudioRecordingRemove {
  readonly current: boolean;
  allow(): boolean;
  closePlayback(): void;
  remove(): boolean;
  notice(): void;
}

/** Host-owned stop work may complete after the plugin is disabled. */
export interface AudioRecordingStop {
  stop(): Promise<void>;
  commit(): void;
  failure(error: unknown): void;
  finish(): void;
}

export interface AudioRecordingDiscard {
  readonly current: boolean;
  confirm(): Promise<boolean>;
  begin(): boolean;
  stop(): Promise<void>;
  discard(): Promise<void>;
  failure(error: unknown): void;
  finish(): void;
}

export interface AudioPlaybackJob {
  readonly current: boolean;
  readonly blocked: boolean;
  blockedNotice(): void;
  load(): boolean;
  seek(ms: number): void;
  play(): void;
}

export interface AudioTapJob {
  readonly current: boolean;
  readonly timestamp: number | null;
  readonly many: boolean;
  find(): { index: number; offset: number; duration: number } | null;
  load(index: number): boolean;
  target(offset: number, duration: number): number;
  seek(ms: number): void;
  play(): void;
  hint(kind: "untimed" | "outside" | "outside-many" | "playing", ms?: number): void;
}

export interface AudioPlaybackHandler {
  play(job: AudioPlaybackJob, fromMs: number): void;
  tap(job: AudioTapJob): boolean;
}

export interface AudioReplayContext {
  readonly current: boolean;
  readonly enabled: boolean;
  key(): string | null;
  timeline(): readonly ReplayStroke[];
  fade(strokes: ReadonlySet<string>): void;
  follow(page: string): void;
}

export interface AudioReplayHandler {
  time(ms: number, context: AudioReplayContext): void;
  touch(): void;
  reset(closed: boolean): void;
}

export interface AudioTranscriptionMenu {
  readonly current: boolean;
  readonly count: number;
  empty(): void;
  choose(picked: (index: number) => void): void;
  transcribe(index: number): void;
}

/** Host-owned speech work may finish saving after the view closes. */
export interface AudioDeviceJob {
  readonly current: boolean;
  confirmRepeat(): Promise<boolean>;
  start(): Promise<void>;
  failure(error: unknown): void;
}
