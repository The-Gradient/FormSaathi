/** Runs the agent's tool calls in the browser, using the same code as the FormSaathi file tools. */
import type { Check, FileFacts, FileFormat, FileRequirement, Rules, ToolCall, ToolResult, Turn } from "./agentApi";
import { sendResults, startRun } from "./agentApi";
import { toUserMessage, UserError } from "./errors";
import { readDpi } from "./imageMetadata";
import type { ResizeOptions } from "./imageOps";
import { openPdf } from "./pdfRender";
import { compressPdfToTarget, pdfToImages } from "./pdfTools";
import { callWorker } from "./workerClient";

export const isPdf = (file: File) => file.type === "application/pdf" || /\.pdf$/i.test(file.name);

const MIME = { jpg: "image/jpeg", png: "image/png" } as const;

function sniffFormat(head: Uint8Array): FileFormat | "other" {
  if (head[0] === 0xff && head[1] === 0xd8) return "jpg";
  if (head[0] === 0x89 && head[1] === 0x50) return "png";
  return "other";
}

/** Everything the agent is told about a file. File names are left out because they can hold personal details. */
export async function measure(files: File[], signal: AbortSignal): Promise<FileFacts> {
  const [first] = files;
  if (!first) throw new UserError("Choose a file first.");
  const size_bytes = files.reduce((sum, file) => sum + file.size, 0);
  if (isPdf(first)) {
    const pdf = await openPdf(first);
    const pages = pdf.numPages;
    await pdf.loadingTask.destroy();
    return { media: "pdf", format: "pdf", count: 1, size_bytes, pages };
  }
  const { width, height, tiltDegrees, blankMarginPercent } = await callWorker("image", "measureAlignment", [first], { signal });
  const head = new Uint8Array(await first.slice(0, 64).arrayBuffer());
  return {
    media: "image", format: sniffFormat(head), count: files.length, size_bytes, width, height,
    dpi: readDpi(head), tilt_degrees: tiltDegrees, blank_margin_percent: blankMarginPercent,
  };
}

interface ResizeArgs {
  width_px: number;
  height_px: number;
  dpi: number;
  fit: ResizeOptions["fit"];
  format: "jpg" | "png";
  max_kb: number | null;
  min_kb: number | null;
}

/** The API has already checked every argument against the rules the user confirmed. */
async function runTool({ name, args }: ToolCall, files: File[], signal: AbortSignal): Promise<Blob> {
  const file = files[0]!;
  switch (name) {
    case "straighten_image":
      return callWorker("image", "straightenImage", [file], { signal });
    case "trim_margins":
      return callWorker("image", "trimMargins", [file], { signal });
    case "resize_image": {
      const a = args as unknown as ResizeArgs;
      const options: ResizeOptions = {
        width: a.width_px, height: a.height_px, dpi: a.dpi, fit: a.fit, format: MIME[a.format],
        maxKb: a.max_kb ?? undefined, minKb: a.min_kb ?? undefined,
      };
      return (await callWorker("image", "resizeImage", [file, options], { signal })).blob;
    }
    case "compress_image": {
      const a = args as { max_kb: number; min_kb: number | null };
      return (await callWorker("image", "compressImage", [file, { maxKb: a.max_kb, minKb: a.min_kb ?? undefined }], { signal })).blob;
    }
    case "images_to_pdf": {
      const { page_size: pageSize } = args as { page_size: "a4" | "fit" };
      const pictures = files.map((picture) => ({ file: picture, rotation: 0 }));
      return callWorker("pdf", "imagesToPdf", [pictures, { pageSize, marginMm: 5, quality: "standard" }], { signal });
    }
    case "pdf_to_image": {
      const a = args as { page: number; format: "jpg" | "png" };
      const { download } = await pdfToImages(file, { format: MIME[a.format], dpi: 300, pages: String(a.page) }, () => {}, signal);
      return download.blob;
    }
    case "compress_pdf":
      return (await compressPdfToTarget(file, (args as { max_kb: number }).max_kb, () => {}, signal)).blob;
    default:
      throw new UserError(`This page has no tool named ${name}. Reload the page.`);
  }
}

const STEP_TEXT: Record<string, string> = {
  straighten_image: "Straightening",
  trim_margins: "Trimming blank margins from",
  resize_image: "Resizing",
  compress_image: "Compressing",
  images_to_pdf: "Making a PDF from",
  pdf_to_image: "Turning a PDF page into a picture for",
  compress_pdf: "Compressing",
};

export const describeStep = (tool: string, fileName: string) => `${STEP_TEXT[tool] ?? "Working on"} ${fileName}`;

function outputName(requirement: FileRequirement, type: string): string {
  const extension = { "application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg" }[type] ?? "file";
  const base = requirement.name.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || requirement.id;
  return `${base}.${extension}`;
}

export interface AgentInput {
  requirement: FileRequirement;
  rules: Rules;
  files: File[];
}

export interface PreparedFile {
  requirement: FileRequirement;
  original: File[];
  /** Several pictures remain only when the agent could not join them. */
  output: File[];
  checks: Check[];
  changed: boolean;
}

export interface AgentOutcome {
  message: string;
  files: PreparedFile[];
}

/** Lets the agent plan, runs each tool it asks for here, and reports the new measurements back. */
export async function runAgent(
  sessionId: string, inputs: AgentInput[], onStep: (text: string) => void, signal: AbortSignal,
): Promise<AgentOutcome> {
  onStep("Measuring your files");
  const byId = new Map(inputs.map((input) => [input.requirement.id, input]));
  const current = new Map(inputs.map((input) => [input.requirement.id, input.files]));
  const request: Parameters<typeof startRun>[1] = {};
  for (const { requirement, rules, files } of inputs) {
    request[requirement.id] = { target: rules, facts: await measure(files, signal) };
  }
  onStep("Planning the changes");
  let turn: Turn = await startRun(sessionId, request, signal);
  while (turn.status === "tool_calls") {
    const results: ToolResult[] = [];
    // One at a time, because two large pictures at once can exhaust a low-end phone.
    for (const call of turn.calls) {
      const { requirement } = byId.get(call.file_id)!;
      onStep(describeStep(call.name, requirement.name));
      try {
        const blob = await runTool(call, current.get(call.file_id)!, signal);
        const next = [new File([blob], outputName(requirement, blob.type), { type: blob.type })];
        const facts = await measure(next, signal);
        current.set(call.file_id, next);
        results.push({ call_id: call.id, facts });
      } catch (error) {
        signal.throwIfAborted();
        results.push({ call_id: call.id, error: toUserMessage(error) });
      }
    }
    onStep("Checking the results");
    turn = await sendResults(sessionId, results, signal);
  }
  return {
    message: turn.message ?? "",
    files: inputs.map(({ requirement, files }) => {
      const output = current.get(requirement.id)!;
      const changed = output !== files;
      const named = changed || files.length > 1 ? output : [new File([files[0]!], outputName(requirement, files[0]!.type), { type: files[0]!.type })];
      return { requirement, original: files, output: named, checks: turn.checks[requirement.id] ?? [], changed };
    }),
  };
}

export async function zipFiles(files: File[]): Promise<Blob> {
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  const used = new Set<string>();
  for (const file of files) {
    let name = file.name;
    for (let n = 2; used.has(name); n++) name = file.name.replace(/(\.[^.]+)$/, `-${n}$1`);
    used.add(name);
    zip.file(name, file);
  }
  return zip.generateAsync({ type: "blob", compression: "STORE" });
}
