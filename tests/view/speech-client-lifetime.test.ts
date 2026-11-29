import { afterEach, expect, it, vi } from "vitest";
import { SpeechCancelled } from "../../src/audio/speech-protocol";
import { SpeechClient } from "../../src/view/speech-client";

vi.mock("worker:../audio/speech-worker", () => ({ default: "" }));

afterEach(() => vi.unstubAllGlobals());

it.each(["model", "runtime"] as const)("cancels while the %s is being read", async (phase) => {
  vi.stubGlobal("window", globalThis);
  const spawnWorker = vi.fn();
  vi.stubGlobal("Worker", spawnWorker);
  let finishRead!: () => void;
  const reading = new Promise<void>((resolve) => {
    finishRead = resolve;
  });
  const readRuntime = vi.fn(async () => {
    if (phase === "runtime") await reading;
    return "";
  });
  const client = new SpeechClient(readRuntime);
  const pending = client.ensureModel("base", async () => {
    if (phase === "model") await reading;
    return new ArrayBuffer(1);
  });
  await Promise.resolve();
  expect(readRuntime).toHaveBeenCalledTimes(phase === "runtime" ? 1 : 0);
  client.cancel();
  finishRead();

  await expect(pending).rejects.toBeInstanceOf(SpeechCancelled);
  expect(spawnWorker).not.toHaveBeenCalled();
  expect(client.busy).toBe(false);
});
