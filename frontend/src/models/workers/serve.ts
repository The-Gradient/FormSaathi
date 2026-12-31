import { UserError } from "@/models/errors";
import type { WorkerReply, WorkerRequest } from "./registry";

type Job = (...args: never[]) => Promise<unknown>;

export function serveJobs(jobs: Record<string, Job>): void {
  const scope = self as unknown as DedicatedWorkerGlobalScope;
  const reply = (message: WorkerReply) => scope.postMessage(message);
  scope.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
    const { id, job, args } = data;
    try {
      const run = jobs[job] as (...args: unknown[]) => Promise<unknown>;
      const value = await run(...args, (done: number, total: number) => reply({ id, type: "progress", done, total }));
      reply({ id, type: "result", value });
    } catch (error) {
      reply({ id, type: "error", message: error instanceof UserError ? error.message : null });
    }
  };
}
