/** Talks to the Form Agent API. Only the notification PDF and measurements of files are ever sent. */
import { UserError } from "./errors";

export type FileFormat = "jpg" | "png" | "pdf";
export type RuleField = "width" | "height" | "dpi" | "min_kb" | "max_kb" | "formats";

export interface Rules {
  formats: FileFormat[];
  width: number | null;
  height: number | null;
  unit: "px" | "cm" | "mm" | "inch" | null;
  dpi: number | null;
  min_kb: number | null;
  max_kb: number | null;
}

export interface FileRequirement extends Rules {
  id: string;
  name: string;
  kind: "photo" | "signature" | "thumb_impression" | "declaration" | "document";
  necessity: "mandatory" | "conditional" | "optional";
  condition: string | null;
  instructions: string | null;
  conflict: string | null;
  evidence: { page: number; quote: string }[];
  unverified: RuleField[];
  /** Read from a scanned page, where a digit can be misread. */
  scanned: boolean;
}

export interface Criteria {
  title: string | null;
  files: FileRequirement[];
  page_count: number;
  pages_read: number[];
}

export interface FileFacts {
  media: "image" | "pdf";
  format: FileFormat | "other";
  count: number;
  size_bytes: number;
  width?: number;
  height?: number;
  dpi?: number;
  pages?: number;
  tilt_degrees?: number;
  blank_margin_percent?: number;
}

export interface Check {
  name: "format" | "dimensions" | "max_size" | "min_size";
  passed: boolean;
  required: string;
  actual: string;
}

export interface ToolCall {
  id: string;
  name: string;
  file_id: string;
  args: Record<string, unknown>;
}

export interface Turn {
  status: "tool_calls" | "finished";
  calls: ToolCall[];
  message: string | null;
  checks: Record<string, Check[]>;
}

export type ToolResult = { call_id: string; facts: FileFacts } | { call_id: string; error: string };

const BASE = `${process.env.NEXT_PUBLIC_API_URL ?? ""}/api/v1/agent/sessions`;
const UNREACHABLE = "The Form Agent could not be reached. Check your connection and try again.";

async function request<T>(path: string, signal: AbortSignal, body?: FormData | object): Promise<T> {
  let response: Response;
  try {
    response = await fetch(BASE + path, {
      signal,
      method: body ? "POST" : "GET",
      body: body instanceof FormData ? body : body && JSON.stringify(body),
      headers: body && !(body instanceof FormData) ? { "Content-Type": "application/json" } : undefined,
    });
  } catch {
    signal.throwIfAborted();
    throw new UserError(UNREACHABLE);
  }
  if (response.ok) return (await response.json()) as T;
  if (response.status === 413) throw new UserError("This PDF is too large. The limit is 25 MB.");
  const detail: unknown = await response.json().then((data) => data.detail, () => null);
  throw new UserError(typeof detail === "string" ? detail : UNREACHABLE);
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Uploads a notification and waits until its rules have been read. */
export async function readNotification(file: File, signal: AbortSignal): Promise<{ sessionId: string; criteria: Criteria }> {
  const form = new FormData();
  form.append("notification", file, "notification.pdf");
  const { session_id: sessionId } = await request<{ session_id: string }>("", signal, form);
  for (;;) {
    const view = await request<{ status: string; error: string | null; criteria: Criteria | null }>(`/${sessionId}`, signal);
    if (view.status === "failed") throw new UserError(view.error ?? UNREACHABLE);
    if (view.criteria) return { sessionId, criteria: view.criteria };
    await pause(1500);
    signal.throwIfAborted();
  }
}

export function startRun(sessionId: string, files: Record<string, { target: Rules; facts: FileFacts }>, signal: AbortSignal) {
  return request<Turn>(`/${sessionId}/run`, signal, { files });
}

export function sendResults(sessionId: string, results: ToolResult[], signal: AbortSignal) {
  return request<Turn>(`/${sessionId}/results`, signal, { results });
}
