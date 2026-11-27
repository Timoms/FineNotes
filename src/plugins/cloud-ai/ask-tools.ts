import { ASK_MAX_TOOL_ROUNDS, type AskToolJob } from "../../sdk";

/** Sequence provider replies while the host validates and executes each tool. */
export async function runAskTools(
  job: AskToolJob,
): Promise<{ text: string; actions?: readonly string[] }> {
  const actions: string[] = [];
  try {
    for (let round = 0; ; round++) {
      if (!job.current) throw new Error("The notebook has changed.");
      const reply = await job.round(round >= ASK_MAX_TOOL_ROUNDS);
      if (!job.current) throw new Error("The notebook has changed.");
      if (reply.kind === "answer") {
        if (!reply.text && actions.length === 0) throw job.emptyError();
        return { text: reply.text, actions };
      }
      for (let index = 0; index < reply.count; index++) {
        if (!job.current) throw new Error("The notebook has changed.");
        const action = await job.run(index);
        if (action) actions.push(action);
      }
      if (!job.current) throw new Error("The notebook has changed.");
      job.finishRound();
    }
  } catch (error) {
    if (!job.current) throw error;
    return job.fallback(error);
  }
}
