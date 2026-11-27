import type { Disposable, ViewContext } from "./types";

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
