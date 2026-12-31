/** Every job that can run in a Web Worker, grouped by the bundle it needs. */
import type * as imageOps from "@/models/imageOps";
import type * as pdfJobs from "@/models/workers/pdfJobs";

export interface Registry {
  image: Pick<typeof imageOps, "compressImage" | "resizeImage">;
  pdf: typeof pdfJobs;
}

export type WorkerRequest = { id: number; job: string; args: unknown[] };
export type WorkerReply =
  | { id: number; type: "progress"; done: number; total: number }
  | { id: number; type: "result"; value: unknown }
  | { id: number; type: "error"; message: string | null };
