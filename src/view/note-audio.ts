/**
 * Audio for one open note (0.5): record against the notes, replay from the
 * ink, transcribe. The ink view owns one of these and forwards its toolbar
 * taps and lifecycle to it; everything audio-shaped lives here so the view
 * stays a thin host.
 *
 * - **Record.** The mic starts and stops a recording (`AudioRecorder`). While
 *   it runs the mic is tinted, a red pill shows the time, and the strokes
 *   drawn are stamped on the recording's own clock. On stop the recording
 *   joins the note through `AddRecording` on the surface's undo stack, so it
 *   saves with the note — and Undo takes the entry away but never the file.
 * - **Stop by itself**, saying why, when Obsidian goes to the background (an
 *   iPad that locks stops recording, and a plugin cannot change that), when
 *   the note is closed or changes on disk, or when the microphone goes away.
 * - **Discard.** The bin on the recording pill stops the recording and throws
 *   the audio away: nothing joins the note, and the file goes to the trash.
 * - **Replay.** The page sidebar's Audio tab lists the note's recordings; Play
 *   opens a player bar, and while it is open a tap on ink seeks to a few
 *   seconds before that ink was written — on any page, since every page's
 *   `epoch` is wall-clock time.
 * - **Transcribe** through `plugin.transcribeAudioFile`, the one
 *   consent-gated way audio leaves the device, into a note of its own in the
 *   note's transcript folder, or beside the audio file when none is set. The
 *   notebook's markdown is never touched.
 * - **Transcribe on this device** through `plugin.speech` (device-transcriber.ts):
 *   no key, nothing sent, the same transcript note with times. The job
 *   belongs to the plugin, so it goes on when this note closes; the
 *   recording is linked to its transcript only if the note is still open.
 */

import { type App, Notice, Platform, type TFile, normalizePath } from "obsidian";
import {
  RecordingClock,
  audioMimeForExtension,
  baseNameOf,
  buildTranscriptNote,
  findRecordingAt,
  formatClock,
  nextRecordingId,
  seekTargetMs,
  strokeTime,
  transcriptPathFor,
  uploadSizeProblem,
} from "../audio/recording";
import { replayTimeline } from "../audio/replay";
import { availablePath, parentFolder } from "../canvas/image-raster";
import { resolveAttachmentFolder } from "../model/attachment-folders";
import { attachmentDefaults } from "../settings-data";
import type { InkDocument, Page, Recording, Stroke } from "../model/document";
import { stripInkSuffix } from "../model/new-notebook";
import { AddRecording, RemoveRecording, SetRecordingTranscript } from "../model/recording-commands";
import { audioAvailability } from "../recognition/ai-menu-model";
import { buildTimedTranscript } from "../audio/speech-chunks";
import { speechModelInfo } from "../audio/speech-models";
import { ConfirmModal } from "../ui/confirm-modal";
import type GoodObsidianPlugin from "../main";
import type {
  AudioCloudJob,
  AudioDeviceJob,
  AudioTranscriptionMenu,
  AudioReplayContext,
  AudioReplayHandler,
  AudioPlaybackHandler,
  AudioPlaybackJob,
  AudioTapJob,
  AudioRecordingHandler,
  AudioRecordingControls,
  AudioRecordingStart,
  AudioRecordingStop,
  AudioRecordingDiscard,
  AudioRecordingRemove,
  AudioSidebarTranscription,
  AudioTranscriptionCancel,
  AudioTranscriptOpen,
  Disposable,
  Resources,
} from "../sdk";
import { AudioRecorder, type RecorderInterruption, type RecorderResult } from "./audio-recorder";
import {
  AudioPlayerBar,
  type RecordingEntry,
  RecordingPill,
  RecordingSuggestModal,
  RecordingsPanel,
} from "./audio-ui";
import type { InkSurface } from "./ink-surface";
import type { Toolbar } from "./toolbar";
import { errorMessage } from "../util/errors";

/** What the note view lends the audio controller. */
export interface NoteAudioHost {
  readonly app: App;
  readonly plugin: GoodObsidianPlugin;
  /** The note shown, or `null`. */
  file(): TFile | null;
  surface(): InkSurface | null;
  toolbar(): Toolbar | null;
  /** Whether the note is protected (its ink failed to load). Silent. */
  isLocked(): boolean;
}

/** Why a recording stopped. */
type StopReason = "user" | "hidden" | "closed" | "file-changed" | RecorderInterruption;

/** A recording at least this long asks before the pill's bin discards it, ms. */
const DISCARD_CONFIRM_MS = 30000;

/** How often the recording pill's time is redrawn, ms. */
const PILL_TICK_MS = 500;

/**
 * The first recording in a session says, once, that recording stops when the
 * iPad locks or Obsidian is left — the one limit a plugin cannot lift.
 */
let limitExplained = false;

export class NoteAudio {
  /** Strokes and recordings share this clock (see `RecordingClock`). */
  private readonly clock = new RecordingClock(
    () => Date.now(),
    () => performance.now(),
  );
  private recorder: AudioRecorder | null = null;
  private recordingOrigin: { file: TFile; surface: InkSurface; document: InkDocument } | null =
    null;
  private recordingBinding: { current: () => boolean; handler: AudioRecordingHandler } | null =
    null;
  /** A recording being asked for (the microphone prompt may be up). */
  private starting = false;
  /** A recording being stopped and saved. */
  private finishing: Promise<void> | null = null;
  private pill: RecordingPill | null = null;
  private tick = 0;
  private player: AudioPlayerBar | null = null;
  private playbackBinding: { current: () => boolean; handler: AudioPlaybackHandler } | null = null;
  private replayBinding: {
    current: () => boolean;
    handler: AudioReplayHandler;
    context: AudioReplayContext;
  } | null = null;
  private readonly onPageTouch = (): void => {
    this.replayBinding?.handler.touch();
  };
  private panel: RecordingsPanel | null = null;
  private panelObserver: MutationObserver | null = null;
  private sidebarTranscriptionRequest = 0;
  private transcribing = false;
  private deviceTranscriber: {
    current: () => boolean;
    run: (job: AudioDeviceJob) => Promise<void>;
  } | null = null;
  private cloudTranscriber: {
    current: () => boolean;
    run: (job: AudioCloudJob) => Promise<void>;
  } | null = null;
  private alive = true;
  private readonly unsubscribeSpeech: () => void;

  constructor(private readonly host: NoteAudioHost) {
    this.unsubscribeSpeech = host.plugin.speech.subscribe(() => this.syncChrome());
  }

  /** Now, in wall-clock ms, on the clock strokes are stamped with. */
  now(): number {
    return this.clock.now();
  }

  private doc(): InkDocument | null {
    return this.host.surface()?.document ?? null;
  }

  /** Where this note saves `kind`: its own folder, else FineNotes' setting. */
  private folderFor(kind: "audio" | "transcripts"): string | undefined {
    return resolveAttachmentFolder(this.doc(), kind, attachmentDefaults(this.host.plugin.settings));
  }

  private recordings(): Recording[] {
    return this.doc()?.recordings ?? [];
  }

  // --- Recording ----------------------------------------------------------------

  registerRecording(current: () => boolean, handler: AudioRecordingHandler): Disposable {
    const binding = { current, handler };
    this.recordingBinding = binding;
    this.panel?.render(this.entries());
    return {
      dispose: () => {
        if (this.recordingBinding !== binding) return;
        this.recordingBinding = null;
        this.panel?.closeMenu();
        this.panel?.render(this.entries());
        if (this.recorder) void this.stopRecording("closed");
      },
    };
  }

  /** The microphone permission request must begin in the original tap. */
  toggleRecording(): void {
    const binding = this.recordingBinding;
    if (!binding?.current()) return;
    const current = (): boolean =>
      binding.current() && this.alive && this.recordingBinding === binding;
    const recording = (): boolean => this.recorder !== null;
    const busy = (): boolean => this.starting || this.finishing !== null;
    const controls: AudioRecordingControls = {
      get current() {
        return current();
      },
      get recording() {
        return recording();
      },
      get busy() {
        return busy();
      },
      stop: () => {
        if (current()) void this.stopRecording("user");
      },
      start: () => this.prepareRecordingStart(current),
    };
    binding.handler.toggle(controls);
  }

  private prepareRecordingStart(active: () => boolean): AudioRecordingStart | null {
    const file = this.host.file();
    const surface = this.host.surface();
    const document = surface?.document;
    if (!file || !surface || !document || !active()) return null;
    if (this.host.isLocked()) {
      new Notice("FineNotes: this note is protected until its ink data loads cleanly.");
      return null;
    }
    const recorder = new AudioRecorder(this.host.app, this.clock);
    const current = (): boolean =>
      active() &&
      this.alive &&
      this.host.file() === file &&
      this.host.surface() === surface &&
      surface.document === document &&
      !this.host.isLocked();
    let begun = false;
    let accepted = false;
    let settled = false;
    let abandoned = false;
    return {
      get current() {
        return current();
      },
      begin: () => {
        if (!current() || begun || this.starting || this.finishing || this.recorder)
          throw new Error("The recording is unavailable.");
        begun = true;
        this.starting = true;
        const started = recorder.start(file.path, this.folderFor("audio"));
        this.closePlayer();
        return started.finally(() => {
          settled = true;
        });
      },
      accept: () => {
        if (!current() || !begun || !settled || accepted || abandoned) return;
        accepted = true;
        this.recorder = recorder;
        this.recordingOrigin = { file, surface, document };
        recorder.onInterrupted = (why) => void this.stopRecording(why);
        this.host.toolbar()?.setRecording(true);
        this.panel?.setRecording(true);
        this.showPill();
        this.explainLimit(recorder.keepsScreenOn);
      },
      abandon: async () => {
        if (!begun || !settled || accepted || abandoned) return;
        abandoned = true;
        await recorder.stop();
      },
      failure: (error) => {
        new Notice(`FineNotes: couldn't start recording — ${errorMessage(error)}.`, 10000);
      },
      finish: () => {
        if (begun && settled) this.starting = false;
      },
    };
  }

  /** Stop and flush a recording even if the plugin has already stopped. */
  private stopRecording(reason: StopReason): Promise<void> {
    const recorder = this.recorder;
    if (!recorder) return this.finishing ?? Promise.resolve();
    this.recorder = null;
    const origin = this.recordingOrigin;
    this.recordingOrigin = null;
    this.hidePill();
    this.host.toolbar()?.setRecording(false);
    this.panel?.setRecording(false);
    let result: RecorderResult | null = null;
    const operation: { promise: Promise<RecorderResult> | null } = { promise: null };
    let started = false;
    let committed = false;
    let failed = false;
    const job: AudioRecordingStop = {
      stop: async () => {
        if (started) throw new Error("The recording is already stopping.");
        started = true;
        operation.promise = recorder.stop();
        result = await operation.promise;
      },
      commit: () => {
        if (!result || committed) throw new Error("The recording is unavailable.");
        committed = true;
        this.finishRecording(result, reason, origin);
      },
      failure: (error) => {
        failed = true;
        new Notice(`FineNotes: the recording could not be saved — ${errorMessage(error)}.`, 0);
      },
      finish: () => {},
    };
    const binding = this.recordingBinding;
    const finishing = (async () => {
      try {
        if (binding?.current()) await binding.handler.stop(job);
      } catch (error) {
        job.failure(error);
      }
      if (!started) await this.flushRecordingStop(job);
      else if (!committed && !failed) {
        try {
          if (!result && operation.promise) result = await operation.promise;
          if (result) job.commit();
        } catch (error) {
          job.failure(error);
        } finally {
          job.finish();
        }
      }
    })().finally(() => {
      if (this.finishing === finishing) this.finishing = null;
    });
    this.finishing = finishing;
    return finishing;
  }

  /** The host must retain a flush path when no plugin callback is available. */
  private async flushRecordingStop(job: AudioRecordingStop): Promise<void> {
    try {
      await job.stop();
      job.commit();
    } catch (error) {
      job.failure(error);
    } finally {
      job.finish();
    }
  }

  /** The bin requests an explicitly confirmed discard through the audio plugin. */
  private async discardRecording(): Promise<void> {
    const binding = this.recordingBinding;
    const recorder = this.recorder;
    if (!binding?.current() || !recorder) return;
    const current = (): boolean =>
      binding.current() &&
      this.alive &&
      this.recordingBinding === binding &&
      this.recorder === recorder;
    let complete!: () => void;
    const finishing = new Promise<void>((resolve) => {
      complete = resolve;
    });
    let result: RecorderResult | null = null;
    const operation: { promise: Promise<RecorderResult> | null } = { promise: null };
    let begun = false;
    let stopped = false;
    let discarded = false;
    let failed = false;
    const job: AudioRecordingDiscard = {
      get current() {
        return current();
      },
      confirm: async () => {
        if (!current()) return false;
        if (this.clock.elapsed() < DISCARD_CONFIRM_MS) return true;
        const sure = await ConfirmModal.confirm(this.host.app, {
          title: "Discard this recording?",
          message: `${formatClock(this.clock.elapsed())} of audio will be deleted and not added to the note.`,
          cta: "Discard",
        });
        return sure && current();
      },
      begin: () => {
        if (!current() || begun) return false;
        begun = true;
        this.recorder = null;
        this.recordingOrigin = null;
        this.hidePill();
        this.host.toolbar()?.setRecording(false);
        this.panel?.setRecording(false);
        this.finishing = finishing;
        return true;
      },
      stop: async () => {
        if (!begun || stopped) throw new Error("The recording is unavailable.");
        stopped = true;
        operation.promise = recorder.stop();
        result = await operation.promise;
      },
      discard: async () => {
        if (!stopped || !result || discarded) throw new Error("The recording is unavailable.");
        discarded = true;
        if (!binding.current() || !this.alive || this.recordingBinding !== binding) {
          if (result.saved)
            new Notice(
              `FineNotes: recording saved to ${result.saved.path}; discard was interrupted.`,
              8000,
            );
          return;
        }
        const file = result.saved ? this.host.app.vault.getFileByPath(result.saved.path) : null;
        if (file) await this.host.app.fileManager.trashFile(file);
        new Notice("FineNotes: recording discarded.");
      },
      failure: (error) => {
        failed = true;
        new Notice(`FineNotes: the recording could not be discarded — ${errorMessage(error)}.`, 0);
      },
      finish: () => {
        if (!begun) return;
        if (this.finishing === finishing) this.finishing = null;
        complete();
      },
    };
    try {
      await binding.handler.discard(job);
    } catch (error) {
      job.failure(error);
    }
    if (begun && this.finishing === finishing) {
      try {
        if (!stopped) await job.stop();
        else if (!result && operation.promise && !failed) result = await operation.promise;
        if (result?.saved && !discarded)
          new Notice(
            `FineNotes: recording saved to ${result.saved.path}; discard was interrupted.`,
            8000,
          );
      } catch (error) {
        job.failure(error);
      } finally {
        job.finish();
      }
    }
  }

  private finishRecording(
    result: RecorderResult,
    reason: StopReason,
    origin: { file: TFile; surface: InkSurface; document: InkDocument } | null,
  ): void {
    const { saved, problem } = result;
    if (!saved) {
      new Notice(
        problem
          ? `FineNotes: the recording could not be saved — ${problem}.`
          : "FineNotes: nothing was recorded.",
        10000,
      );
      return;
    }
    const length = formatClock(saved.duration);
    const surface = this.alive ? this.host.surface() : null;
    let linked = false;
    if (
      surface &&
      origin &&
      surface === origin.surface &&
      surface.document === origin.document &&
      this.host.file() === origin.file &&
      !this.host.isLocked()
    ) {
      surface.applyCommand(
        new AddRecording({
          id: nextRecordingId(surface.document.recordings),
          path: saved.path,
          start: saved.start,
          duration: saved.duration,
        }),
      );
      linked = true;
    }
    const why: Record<StopReason, string> = {
      user: "",
      hidden:
        "Recording stopped: Obsidian went to the background (the screen locked, or you " +
        "switched apps). ",
      closed: "Recording stopped because the note was closed. ",
      "file-changed": "Recording stopped because this note changed on disk (a sync?). ",
      error: "Recording stopped: the recorder reported an error. ",
      "track-ended": "Recording stopped: the microphone stopped sending sound. ",
      "write-failed": `Recording stopped: the audio could not be written (${problem ?? "unknown"}). `,
    };
    const where = linked
      ? `${length} saved to ${saved.path}. ` +
        (reason === "user"
          ? "Play it from the Audio tab in the page sidebar; Undo takes it off this note " +
            "(the file stays)."
          : "It is in this note's recordings (the Audio tab in the page sidebar).")
      : `${length} saved to ${saved.path}, but it could not be added to the note.`;
    const trouble =
      problem && reason !== "write-failed" ? ` Part of it may be missing: ${problem}.` : "";
    new Notice(
      `FineNotes: ${why[reason]}${where}${trouble}`,
      reason === "user" && !trouble ? 8000 : 0,
    );
  }

  private showPill(): void {
    const container = this.host.surface()?.surfaceEl;
    if (!container) return;
    this.pill?.destroy();
    this.pill = new RecordingPill(
      container,
      () => void this.stopRecording("user"),
      () => void this.discardRecording(),
    );
    window.clearInterval(this.tick);
    this.tick = window.setInterval(() => this.pill?.update(this.clock.elapsed()), PILL_TICK_MS);
  }

  private hidePill(): void {
    window.clearInterval(this.tick);
    this.tick = 0;
    this.pill?.destroy();
    this.pill = null;
  }

  private explainLimit(screenOn: boolean): void {
    if (limitExplained) return;
    limitExplained = true;
    const device = Platform.isTablet ? "iPad" : Platform.isPhone ? "phone" : "";
    const message = Platform.isMobile
      ? `FineNotes is recording. Recording stops if the ${device || "device"} locks or you ` +
        "leave Obsidian — " +
        (screenOn
          ? "the screen is kept on while it records."
          : "keep the screen on (Settings → Display & Brightness → Auto-Lock → Never).")
      : "FineNotes is recording. It stops when you tap the mic again or close this note.";
    new Notice(message, 12000);
  }

  // --- Lifecycle, forwarded by the view ------------------------------------------

  /**
   * The document went hidden. On a phone or an iPad that means Obsidian went
   * to the background, where WKWebView mutes the microphone within moments:
   * stop and save now, cleanly, rather than keep a recording of silence. On
   * the desktop a hidden document is only a minimised or covered window,
   * the microphone keeps working, and a lecture recorded while reading the
   * slides in another window is exactly the point — so it carries on there.
   */
  onHidden(): void {
    if (!Platform.isMobile) return;
    if (this.recorder) void this.stopRecording("hidden");
    this.player?.pause();
  }

  /**
   * The note is about to be unloaded (closed, or the tab moves to another
   * file). Finish a running recording first, so its entry lands in *this*
   * note. Resolves true when the document changed and needs saving.
   */
  async finishForUnload(): Promise<boolean> {
    if (!this.recorder && !this.finishing) return false;
    if (this.recorder) await this.stopRecording("closed");
    else await this.finishing;
    return true;
  }

  /**
   * The view's document was replaced — loaded, reloaded because the file
   * changed on disk, or cleared. A running recording stops (its entry goes
   * into the document now shown), and the player lets go of a recording
   * that belonged to the old one.
   */
  documentReplaced(): void {
    this.sidebarTranscriptionRequest++;
    this.panel?.closeMenu();
    if (this.recorder) void this.stopRecording("file-changed");
    this.closePlayer();
    this.syncChrome();
  }

  /** The document changed (an edit, undo, redo): keep the chrome in step. */
  syncChrome(): void {
    const recordings = this.recordings();
    // Its recording was undone off the note, or removed: nothing to play.
    const playing = this.player?.recording;
    if (playing && !recordings.some((r) => sameRecording(r, playing))) this.closePlayer();
    this.panel?.render(this.entries());
  }

  /** The view is closing. A recording still running is saved but can no longer join the note. */
  destroy(): void {
    this.alive = false;
    this.unsubscribeSpeech();
    this.panelObserver?.disconnect();
    this.panelObserver = null;
    this.panel?.dispose();
    this.panel = null;
    if (this.recorder) void this.stopRecording("closed");
    this.hidePill();
    this.closePlayer();
  }

  // --- Recordings panel -------------------------------------------------------------

  /** Build the recordings list into `container` (the page sidebar's Audio tab). */
  attachPanel(container: HTMLElement): void {
    this.panelObserver?.disconnect();
    this.panel?.dispose();
    const panel = new RecordingsPanel(container, {
      play: (recording) => this.play(recording),
      transcribe: (recording, choose) => this.transcribeFromSidebar(recording, choose),
      stopDevice: (recording) => {
        if (this.host.plugin.speech.running?.path === recording.path)
          this.cancelDeviceTranscription();
      },
      openTranscript: (recording) => this.openTranscript(recording),
      remove: (recording) => this.remove(recording),
      record: () => this.toggleRecording(),
    });
    this.panel = panel;
    panel.setRecording(this.recorder !== null);
    panel.render(this.entries());
    // Refresh file availability when the sidebar or its Audio tab comes into view.
    const refresh = (): void => {
      if (this.panel === panel && !container.hasClass("is-hidden")) panel.render(this.entries());
    };
    const watch = new MutationObserver(refresh);
    this.panelObserver = watch;
    watch.observe(container, { attributes: true, attributeFilter: ["class"] });
    if (container.parentElement) {
      watch.observe(container.parentElement, { attributes: true, attributeFilter: ["class"] });
    }
  }

  private transcribeFromSidebar(
    recording: Recording,
    choose: AudioSidebarTranscription["choose"],
  ): void {
    const binding = this.recordingBinding;
    const panel = this.panel;
    const document = this.doc();
    const file = this.host.file();
    if (!panel || !binding?.current() || !document?.recordings?.includes(recording) || !file)
      return;
    const request = ++this.sidebarTranscriptionRequest;
    let selected = false;
    let offered = false;
    const current = (): boolean =>
      !selected &&
      this.alive &&
      request === this.sidebarTranscriptionRequest &&
      this.panel === panel &&
      this.recordingBinding === binding &&
      binding.current() &&
      this.doc() === document &&
      this.host.file() === file &&
      document.recordings?.includes(recording) === true;
    const cloudAvailable = audioAvailability(this.host.plugin.aiSetup()).enabled;
    binding.handler.transcribeFromSidebar({
      get current() {
        return current();
      },
      cloudAvailable,
      choose: (select) => {
        if (!current() || offered || !cloudAvailable) return;
        offered = true;
        choose(select);
      },
      start: (destination) => {
        if (!current()) return;
        if (destination === "device") {
          selected = true;
          void this.transcribeOnDevice(recording);
        } else if (destination === "cloud" && offered) {
          selected = true;
          void this.transcribe(recording);
        }
      },
    });
  }

  private entries(): RecordingEntry[] {
    const vault = this.host.app.vault;
    const job = this.host.plugin.speech.running;
    const recordings = [...this.recordings()];
    const binding = this.recordingBinding;
    const proposed: unknown = binding?.current()
      ? binding.handler.order(
          recordings.map((recording, index) => ({ index, start: recording.start })),
        )
      : null;
    const indices: readonly unknown[] = Array.isArray(proposed)
      ? Array.from(proposed as unknown[])
      : [];
    const valid =
      Array.isArray(proposed) &&
      indices.length === recordings.length &&
      new Set(indices).size === recordings.length &&
      indices.every(
        (index) =>
          typeof index === "number" &&
          Number.isInteger(index) &&
          index >= 0 &&
          index < recordings.length,
      );
    const ordered = valid ? indices.map((index) => recordings[index as number]) : recordings;
    return ordered.map((recording) => ({
      recording,
      available: vault.getFileByPath(recording.path) !== null,
      hasTranscript:
        recording.transcript !== undefined && vault.getFileByPath(recording.transcript) !== null,
      deviceStatus: job && job.path === recording.path ? job.status : undefined,
    }));
  }

  private remove(recording: Recording): void {
    const binding = this.recordingBinding;
    const surface = this.host.surface();
    const document = surface?.document;
    if (!binding?.current() || !surface || !document) return;
    let active = true;
    let allowed = false;
    let closed = false;
    let removed = false;
    let notified = false;
    const current = () =>
      active &&
      this.alive &&
      this.recordingBinding === binding &&
      binding.current() &&
      this.host.surface() === surface &&
      surface.document === document;
    const present = () =>
      (document.recordings ?? []).some((entry) => sameRecording(entry, recording));
    const job: AudioRecordingRemove = {
      get current() {
        return current();
      },
      allow: () => {
        if (!current() || !present()) return false;
        if (this.host.isLocked()) {
          new Notice("FineNotes: this note is protected until its ink data loads cleanly.");
          return false;
        }
        allowed = true;
        return true;
      },
      closePlayback: () => {
        if (!current() || !allowed || closed || !present()) return;
        closed = true;
        const playing = this.player?.recording;
        if (playing && sameRecording(playing, recording)) this.closePlayer();
      },
      remove: () => {
        if (!current() || !allowed || !closed || removed || !present() || this.host.isLocked())
          return false;
        removed = true;
        surface.applyCommand(new RemoveRecording(recording));
        return true;
      },
      notice: () => {
        if (!current() || !removed || notified) return;
        notified = true;
        new Notice(
          `FineNotes: removed from this note — the audio stays in ${recording.path}. ` +
            "Undo brings it back.",
        );
      },
    };
    try {
      binding.handler.remove(job);
    } finally {
      active = false;
    }
  }

  cancelDeviceTranscription(): void {
    const binding = this.recordingBinding;
    if (!binding?.current()) return;
    let active = true;
    let cancelled = false;
    const current = () =>
      active && this.alive && this.recordingBinding === binding && binding.current();
    const job: AudioTranscriptionCancel = {
      get current() {
        return current();
      },
      cancel: () => {
        if (!current() || cancelled) return;
        cancelled = true;
        this.host.plugin.speech.cancel();
      },
    };
    try {
      binding.handler.cancelTranscription(job);
    } finally {
      active = false;
    }
  }

  private openTranscript(recording: Recording): void {
    const binding = this.recordingBinding;
    const surface = this.host.surface();
    const document = surface?.document;
    const file = this.host.file();
    const path = recording.transcript;
    if (!binding?.current() || !surface || !document) return;
    let active = true;
    let opened = false;
    const current = () =>
      active &&
      this.alive &&
      this.recordingBinding === binding &&
      binding.current() &&
      this.host.surface() === surface &&
      surface.document === document &&
      this.host.file() === file;
    const available = () =>
      Boolean(path) &&
      (document.recordings ?? []).some(
        (entry) => sameRecording(entry, recording) && entry.transcript === path,
      );
    const job: AudioTranscriptOpen = {
      get current() {
        return current();
      },
      get available() {
        return available();
      },
      open: () => {
        if (!current() || !available() || !path || opened) return;
        opened = true;
        void this.host.app.workspace.openLinkText(path, file?.path ?? "", true);
      },
    };
    try {
      binding.handler.openTranscript(job);
    } finally {
      active = false;
    }
  }

  // --- Player and tap-to-seek -------------------------------------------------------

  registerPlayback(current: () => boolean, handler: AudioPlaybackHandler): Disposable {
    const binding = { current, handler };
    this.playbackBinding = binding;
    return {
      dispose: () => {
        if (this.playbackBinding !== binding) return;
        if (this.player) this.closePlayer();
        this.playbackBinding = null;
      },
    };
  }

  /** Play a recording through the plugin's view-scoped workflow. */
  private play(recording: Recording, fromMs = 0): void {
    const binding = this.playbackBinding;
    const surface = this.host.surface();
    const document = surface?.document;
    const note = this.host.file();
    const current = (): boolean =>
      !!binding &&
      binding.current() &&
      this.alive &&
      !!surface &&
      !!note &&
      this.host.surface() === surface &&
      surface.document === document &&
      this.host.file() === note;
    if (!binding || !current()) return;
    let loaded: AudioPlayerBar | null = null;
    const blocked = (): boolean => !!this.recorder || this.starting;
    const job: AudioPlaybackJob = {
      get current() {
        return current();
      },
      get blocked() {
        return blocked();
      },
      blockedNotice: () => new Notice("FineNotes: stop recording before playing one back."),
      load: () => {
        if (!current()) return false;
        loaded = this.load(recording);
        return loaded !== null;
      },
      seek: (ms) => {
        if (current()) loaded?.seek(ms);
      },
      play: () => {
        if (current()) loaded?.play();
      },
    };
    binding.handler.play(job, fromMs);
  }

  /** Put `recording` in the player (opening it), or say why not. */
  private load(recording: Recording): AudioPlayerBar | null {
    const file = this.host.app.vault.getFileByPath(recording.path);
    if (!file) {
      new Notice(`FineNotes: the audio file is missing — ${recording.path}.`);
      return null;
    }
    const player = this.openPlayer();
    if (!player) return null;
    const current = player.recording;
    if (!current || !sameRecording(current, recording)) {
      player.load(recording, this.host.app.vault.getResourcePath(file));
    }
    return player;
  }

  private openPlayer(): AudioPlayerBar | null {
    if (this.player) return this.player;
    const surface = this.host.surface();
    if (!surface) return null;
    const settings = this.host.plugin.settings;
    const player = new AudioPlayerBar(surface.surfaceEl, () => this.closePlayer(), {
      replay: settings.replayInk !== false,
      onTime: (ms) => this.replayAt(ms),
      onReplay: (on) => {
        settings.replayInk = on;
        void this.host.plugin.saveSettings();
        this.replayBinding?.handler.reset(false);
        if (on) this.replayAt(player.positionMs);
        else this.host.surface()?.setFadedStrokes(null);
      },
    });
    this.player = player;
    surface.setStrokeTapHandler((page, stroke) => this.onStrokeTap(page, stroke));
    surface.surfaceEl.addEventListener("pointerdown", this.onPageTouch, { capture: true });
    return player;
  }

  private closePlayer(): void {
    const player = this.player;
    this.player = null;
    player?.destroy();
    const surface = this.host.surface();
    surface?.setStrokeTapHandler(null);
    surface?.setFadedStrokes(null);
    surface?.surfaceEl.removeEventListener("pointerdown", this.onPageTouch, { capture: true });
    this.replayBinding?.handler.reset(true);
  }

  registerReplay(active: () => boolean, handler: AudioReplayHandler): Disposable {
    const current = (): boolean => active() && this.alive;
    const hostSettings = () => this.host.plugin.settings;
    const context: AudioReplayContext = {
      get current() {
        return current();
      },
      get enabled() {
        return current() && hostSettings().replayInk !== false;
      },
      key: () => {
        const surface = this.host.surface();
        const recording = this.player?.recording;
        if (!current() || !surface || !recording) return null;
        const doc = surface.document;
        const count = doc.pages.reduce((n, page) => n + page.strokes.length, 0);
        return `${recording.id}|${doc.pages.length}|${count}`;
      },
      timeline: () => {
        const surface = this.host.surface();
        const recording = this.player?.recording;
        return current() && surface && recording
          ? replayTimeline(surface.document.pages, recording)
          : [];
      },
      fade: (strokes) => {
        if (current()) this.host.surface()?.setFadedStrokes(strokes);
      },
      follow: (page) => {
        if (!current()) return;
        const surface = this.host.surface();
        if (!surface) return;
        const index = surface.document.pages.findIndex((candidate) => candidate.id === page);
        if (index >= 0 && index !== surface.currentPage) surface.goToPage(index, true);
      },
    };
    const binding = { current, handler, context };
    this.replayBinding = binding;
    return {
      dispose: () => {
        if (this.replayBinding !== binding) return;
        if (this.player) this.closePlayer();
        this.replayBinding = null;
      },
    };
  }

  private replayAt(ms: number): void {
    const binding = this.replayBinding;
    if (binding?.current()) binding.handler.time(ms, binding.context);
  }

  /**
   * A tap on ink while the player is open: play from a few seconds before
   * that ink was written — in whichever of the note's recordings it falls,
   * the one in the player first. Returns false (the tap then does what it
   * would have done) for ink written outside every recording, with a hint.
   */
  private onStrokeTap(page: Page, stroke: Stroke): boolean {
    const binding = this.playbackBinding;
    const player = this.player;
    const surface = this.host.surface();
    const document = surface?.document;
    const note = this.host.file();
    const current = (): boolean =>
      !!binding &&
      binding.current() &&
      this.alive &&
      !!player &&
      !!surface &&
      !!note &&
      this.player === player &&
      this.host.surface() === surface &&
      surface.document === document &&
      this.host.file() === note;
    if (!binding || !player || !current()) return false;
    const at = strokeTime(page, stroke);
    const recordings = [...this.recordings()];
    let loaded: AudioPlayerBar | null = null;
    const job: AudioTapJob = {
      get current() {
        return current();
      },
      timestamp: at,
      many: recordings.length > 1,
      find: () => {
        if (!current() || at === null) return null;
        const hit = findRecordingAt(recordings, at, player.recording?.id);
        return hit
          ? {
              index: recordings.indexOf(hit.recording),
              offset: hit.offsetMs,
              duration: hit.recording.duration,
            }
          : null;
      },
      load: (index) => {
        if (!current() || !Number.isInteger(index)) return false;
        const selected = recordings[index];
        const held =
          selected && this.recordings().find((recording) => sameRecording(recording, selected));
        loaded = held ? this.load(held) : null;
        return loaded !== null;
      },
      target: (offset, duration) => seekTargetMs(offset, duration),
      seek: (ms) => {
        if (current()) loaded?.seek(ms);
      },
      play: () => {
        if (current()) loaded?.play();
      },
      hint: (kind, ms) => {
        if (!current()) return;
        if (kind === "untimed")
          player.hint("That ink has no time stamp — it was written before version 0.5.");
        else if (kind === "outside-many")
          player.hint("That was written outside every recording in this note.");
        else if (kind === "outside")
          player.hint("That was written outside this recording — there is nothing to play there.");
        else loaded?.hint(`Playing from ${formatClock(ms ?? 0)}, just before that was written.`);
      },
    };
    return binding.handler.tap(job);
  }

  // --- Transcription ----------------------------------------------------------------

  transcriptionMenu(
    active: () => boolean,
    resources: Resources,
    device: boolean,
  ): AudioTranscriptionMenu | null {
    const note = this.host.file();
    const surface = this.host.surface();
    const document = surface?.document;
    const recordings = [...this.recordings()];
    const current = (): boolean =>
      active() &&
      this.alive &&
      !!note &&
      !!surface &&
      this.host.file() === note &&
      this.host.surface() === surface &&
      surface.document === document;
    if (!current()) return null;
    return {
      get current() {
        return current();
      },
      count: recordings.length,
      empty: () => {
        if (current())
          new Notice("FineNotes: this note has no recordings yet — tap the mic to record.");
      },
      choose: (picked) => {
        if (!current()) return;
        let owned: Disposable | null = null;
        let closed = false;
        const modal = new RecordingSuggestModal(
          this.host.app,
          recordings,
          (recording) => {
            if (current()) picked(recordings.indexOf(recording));
          },
          () => {
            closed = true;
            owned?.dispose();
          },
        );
        owned = resources.add({
          dispose: () => {
            if (!closed) modal.close();
          },
        });
        modal.open();
      },
      transcribe: (index) => {
        if (!current() || !Number.isInteger(index)) return;
        const selected = recordings[index];
        const held =
          selected && this.recordings().find((recording) => sameRecording(recording, selected));
        if (!held) return;
        if (device) void this.transcribeOnDevice(held);
        else void this.transcribe(held);
      },
    };
  }

  /**
   * Transcribe a recording with the speech model on this device into a note
   * of its own, with times. Where it goes is settled now, so the job can
   * finish after this note has closed.
   */
  registerDeviceTranscriber(
    current: () => boolean,
    run: (job: AudioDeviceJob) => Promise<void>,
  ): Disposable {
    const binding = { current, run };
    this.deviceTranscriber = binding;
    return {
      dispose: () => {
        if (this.deviceTranscriber === binding) this.deviceTranscriber = null;
      },
    };
  }

  async transcribeOnDevice(recording: Recording): Promise<void> {
    const binding = this.deviceTranscriber;
    if (!binding?.current()) return;
    const job = this.prepareDeviceTranscription(recording, binding.current);
    if (job) await binding.run(job);
  }

  private prepareDeviceTranscription(
    recording: Recording,
    active: () => boolean,
  ): AudioDeviceJob | null {
    const { app, plugin } = this.host;
    if (this.host.isLocked()) {
      new Notice("FineNotes: this note is protected until its ink data loads cleanly.");
      return null;
    }
    const note = this.host.file();
    const originalSurface = this.host.surface();
    const document = originalSurface?.document;
    const folder = this.folderFor("transcripts");
    const current = (): boolean =>
      active() &&
      !!note &&
      !!originalSurface &&
      this.alive &&
      this.host.file() === note &&
      this.host.surface() === originalSurface &&
      originalSurface.document === document &&
      !this.host.isLocked();
    const audio = app.vault.getFileByPath(recording.path);
    if (!audio) {
      new Notice(`FineNotes: the audio file is missing — ${recording.path}.`);
      return null;
    }
    let confirmed = false;
    let started = false;
    return {
      get current() {
        return current();
      },
      confirmRepeat: async () => {
        if (!current() || started) return false;
        if (!recording.transcript || !app.vault.getFileByPath(recording.transcript)) {
          confirmed = true;
          return true;
        }
        const again = await ConfirmModal.confirm(app, {
          title: "Transcribe again?",
          message:
            "This recording already has a transcript. A new one is written as a separate " +
            "note; the old one stays.",
          cta: "Transcribe",
        });
        confirmed = again && current();
        return confirmed;
      },
      start: async () => {
        if (!current() || !confirmed || started) return;
        started = true;
        const model = speechModelInfo(plugin.speech.modelId()).label;
        await plugin.speech.start({
          path: recording.path,
          durationMs: recording.duration,
          current,
          read: () => app.vault.readBinary(audio),
          finish: async (segments, language) => {
            const text = buildTimedTranscript(segments);
            const named = language && language !== "auto" ? ` (${language})` : "";
            const via = `Transcribed on this device with ${model}${named}.`;
            const path = await this.writeTranscript(recording, audio, text, note, folder, via);
            const held = current()
              ? originalSurface?.document.recordings?.find((r) => sameRecording(r, recording))
              : null;
            if (originalSurface && held)
              originalSurface.applyCommand(new SetRecordingTranscript(held, path));
            return path;
          },
        });
      },
      failure: (error) => {
        new Notice(
          `FineNotes: transcription on this device failed — ${errorMessage(error)}`,
          12000,
        );
      },
    };
  }

  /**
   * Transcribe a recording into a note of its own beside the audio, and
   * point the recording at it. Everything that can be refused is refused
   * before the file is read or anything is sent: no audio-capable service,
   * or a file over the service's upload limit.
   */
  registerCloudTranscriber(
    current: () => boolean,
    run: (job: AudioCloudJob) => Promise<void>,
  ): Disposable {
    const binding = { current, run };
    this.cloudTranscriber = binding;
    return {
      dispose: () => {
        if (this.cloudTranscriber === binding) this.cloudTranscriber = null;
      },
    };
  }

  async transcribe(recording: Recording): Promise<void> {
    const binding = this.cloudTranscriber;
    if (!binding?.current()) return;
    const job = this.prepareCloudTranscription(recording, binding.current);
    if (job) await binding.run(job);
  }

  private prepareCloudTranscription(
    recording: Recording,
    active: () => boolean,
  ): AudioCloudJob | null {
    const { app, plugin } = this.host;
    if (this.transcribing) {
      new Notice("FineNotes: a recording is already being transcribed.");
      return null;
    }
    const note = this.host.file();
    const originalSurface = this.host.surface();
    const document = originalSurface?.document;
    const folder = this.folderFor("transcripts");
    const current = (): boolean =>
      active() &&
      !!note &&
      !!originalSurface &&
      this.alive &&
      this.host.file() === note &&
      this.host.surface() === originalSurface &&
      originalSurface.document === document &&
      !this.host.isLocked();
    if (this.host.isLocked()) {
      new Notice("FineNotes: this note is protected until its ink data loads cleanly.");
      return null;
    }
    const audio = app.vault.getFileByPath(recording.path);
    if (!audio) {
      new Notice(`FineNotes: the audio file is missing — ${recording.path}.`);
      return null;
    }
    const availability = audioAvailability(plugin.aiSetup());
    if (!availability.enabled) {
      new Notice(
        `FineNotes: can't transcribe audio — ${availability.reason}. Set it up in AI settings.`,
        10000,
      );
      return null;
    }
    const tooBig = uploadSizeProblem(plugin.settings.llmVendor, audio.stat.size);
    if (tooBig) {
      new Notice(`FineNotes: ${tooBig}`, 12000);
      return null;
    }
    let bytes: ArrayBuffer | null = null;
    let text: string | null = null;
    let progress: Notice | null = null;
    let confirmed = false;
    let state: "ready" | "reading" | "read" | "sending" | "sent" | "saving" | "saved" | "finished" =
      "ready";
    return {
      get current() {
        return current();
      },
      confirmRepeat: async () => {
        if (!current()) return false;
        if (!recording.transcript || !app.vault.getFileByPath(recording.transcript)) {
          confirmed = true;
          return true;
        }
        const again = await ConfirmModal.confirm(app, {
          title: "Transcribe again?",
          message:
            "This recording already has a transcript. A new one is written as a separate " +
            "note; the old one stays.",
          cta: "Transcribe",
        });
        confirmed = again && current();
        return confirmed;
      },
      begin: () => {
        if (!current() || !confirmed || state !== "ready") return false;
        if (this.transcribing) {
          new Notice("FineNotes: a recording is already being transcribed.");
          return false;
        }
        this.transcribing = true;
        state = "reading";
        progress = new Notice("FineNotes: preparing the recording…", 0);
        return true;
      },
      read: async () => {
        if (!current() || state !== "reading")
          throw new Error("Invalid audio transcription state.");
        state = "read";
        bytes = await app.vault.readBinary(audio);
      },
      send: async () => {
        if (!current()) return false;
        if (state !== "read" || !bytes) throw new Error("Invalid audio transcription state.");
        state = "sending";
        const result = await plugin.transcribeAudioFile(
          bytes,
          audioMimeForExtension(audio.extension) ?? "audio/mp4",
          (message) => progress?.setMessage(`FineNotes: ${message}`),
          current,
        );
        if (state !== "sending") return false;
        text = result;
        state = "sent";
        return text !== null;
      },
      save: async () => {
        if (state !== "sent" || text === null)
          throw new Error("Invalid audio transcription state.");
        state = "saving";
        const path = await this.writeTranscript(recording, audio, text, note, folder);
        const held = current()
          ? originalSurface?.document.recordings?.find((r) => sameRecording(r, recording))
          : null;
        if (originalSurface && held)
          originalSurface.applyCommand(new SetRecordingTranscript(held, path));
        new Notice(`FineNotes: transcript saved to ${path}.`, 8000);
        state = "saved";
      },
      failure: (error) => {
        new Notice(`FineNotes: transcription failed — ${errorMessage(error)}`, 12000);
      },
      finish: () => {
        if (state === "ready" || state === "finished") return;
        state = "finished";
        progress?.hide();
        this.transcribing = false;
      },
    };
  }

  /** Write the transcript note; returns its path. A name already taken gets ` 1`, ` 2` … */
  private async writeTranscript(
    recording: Recording,
    audio: TFile,
    text: string,
    note: TFile | null,
    transcriptFolder: string | undefined,
    via?: string,
  ): Promise<string> {
    const { app } = this.host;
    const exists = (path: string): boolean => app.vault.getAbstractFileByPath(path) !== null;
    let path = normalizePath(transcriptPathFor(audio.path, transcriptFolder));
    const folder = parentFolder(path);
    if (folder && !app.vault.getFolderByPath(folder)) await app.vault.createFolder(folder);
    if (exists(path)) {
      path = normalizePath(availablePath(parentFolder(path), baseNameOf(path), "md", exists));
    }
    const notebookLink = note
      ? app.fileManager.generateMarkdownLink(note, path, undefined, stripInkSuffix(note.basename))
      : "its notebook";
    const content = buildTranscriptNote({
      title: audio.basename,
      start: recording.start,
      duration: recording.duration,
      notebookLink,
      audioEmbed: `!${app.fileManager.generateMarkdownLink(audio, path)}`,
      text,
      via,
    });
    const created = await app.vault.create(path, content);
    return created.path;
  }
}

/** The same recording: the same object, or the same id and file (after a reload). */
function sameRecording(a: Recording, b: Recording): boolean {
  return a === b || (a.id === b.id && a.path === b.path);
}
