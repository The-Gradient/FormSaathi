import type { Registry, WorkerReply, WorkerRequest } from "@/models/workers/registry";
import { UserError } from "./errors";
import type { Progress } from "./pdfOps";

type Kind = keyof Registry;
type JobOf<K extends Kind, J extends keyof Registry[K]> = Registry[K][J] extends (...args: infer A) => Promise<infer R>
  ? { args: A; result: R }
  : never;

const spawn: Record<Kind, () => Worker> = {
  image: () => new Worker(new URL("./workers/image.worker.ts", import.meta.url), { type: "module" }),
  pdf: () => new Worker(new URL("./workers/pdf.worker.ts", import.meta.url), { type: "module" }),
};

const inline: Record<Kind, () => Promise<object>> = {
  image: () => import("./workers/imageJobs"),
  pdf: () => import("./workers/pdfJobs"),
};

/** Older Safari and Android browsers have no canvas inside workers, so jobs run on the page instead. */
function workersCanDraw(): boolean {
  try {
    return typeof Worker !== "undefined" && new OffscreenCanvas(1, 1).getContext("2d") !== null;
  } catch {
    return false;
  }
}

let nextId = 1;

/** Runs one job in its own worker. The worker is closed afterwards, which returns its memory to the phone. */
export async function callWorker<K extends Kind, J extends keyof Registry[K] & string>(
  kind: K, job: J, args: JobOf<K, J>["args"],
  { onProgress, signal }: { onProgress?: Progress; signal?: AbortSignal } = {},
): Promise<JobOf<K, J>["result"]> {
  signal?.throwIfAborted();
  const padded: unknown[] = [...(args as unknown[])];
  if (!workersCanDraw()) {
    const jobs = (await inline[kind]()) as Record<string, (...args: unknown[]) => Promise<unknown>>;
    return (await jobs[job]!(...padded, onProgress)) as JobOf<K, J>["result"];
  }
  const worker = spawn[kind]();
  const id = nextId++;
  try {
    return await new Promise<JobOf<K, J>["result"]>((resolve, reject) => {
      signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
      worker.onerror = () => reject(new Error("worker failed"));
      worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
        if (data.id !== id) return;
        if (data.type === "progress") onProgress?.(data.done, data.total);
        else if (data.type === "result") resolve(data.value as JobOf<K, J>["result"]);
        else reject(data.message ? new UserError(data.message) : new Error("job failed"));
      };
      worker.postMessage({ id, job, args: padded } satisfies WorkerRequest);
    });
  } finally {
    worker.terminate();
  }
}
