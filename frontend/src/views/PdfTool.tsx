"use client";

import { type PdfSource as Source, useCompressPdf, usePdfToImages } from "@/controllers/pdfControllers";
import type { TaskState } from "@/controllers/hooks";
import type { CompressLevel } from "@/models/pdfOps";
import type { CompressPdfResult } from "@/models/pdfTools";
import { baseName, formatSize } from "@/models/units";
import { Button, Card, Choices, FilePicker, Notice, NumberField, Result, SelectField, TaskStatus } from "./ui";

function PdfPicker({ onFile, state, onCancel }: { onFile: (file: File) => void; state: TaskState<Source>; onCancel: () => void }) {
  return (
    <div className="space-y-4">
      <FilePicker accept="application/pdf,.pdf" label="Choose PDF" hint="or drop a PDF here" onFiles={([file]) => onFile(file!)} />
      <TaskStatus state={state} onCancel={onCancel} />
    </div>
  );
}

function PdfSummary({ source, onChange }: { source: Source; onChange: () => void }) {
  return (
    <div className="flex items-center gap-4">
      {/* eslint-disable-next-line @next/next/no-img-element -- a local blob URL cannot be optimised */}
      <img src={source.thumbnailUrl} alt="First page" className="h-32 w-24 shrink-0 rounded-lg border border-line bg-sunken object-contain" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{source.file.name}</p>
        <p className="text-sm text-muted">
          {source.pageCount} {source.pageCount === 1 ? "page" : "pages"}, {formatSize(source.file.size)}
        </p>
        <button type="button" onClick={onChange} className="min-h-12 text-brand underline underline-offset-4">Change file</button>
      </div>
    </div>
  );
}

const RESOLUTIONS = [
  { value: "96", label: "Screen (96 DPI)" },
  { value: "150", label: "Good (150 DPI)" },
  { value: "300", label: "Print (300 DPI)" },
];

export function PdfToImagesTool() {
  const {
    source, openingState, cancelOpening, choose, clear, state, start, cancel,
    format, changeFormat, dpi, changeDpi, pages, changePages,
  } = usePdfToImages();

  if (!source) return <PdfPicker onFile={choose} state={openingState} onCancel={cancelOpening} />;

  return (
    <div className="space-y-5">
      <Card>
        <PdfSummary source={source} onChange={clear} />
        <Choices
          legend="File type" value={format} onChange={changeFormat}
          options={[{ value: "image/jpeg", label: "JPG", hint: "Smaller" }, { value: "image/png", label: "PNG", hint: "Sharper text" }]}
        />
        <SelectField label="Resolution" options={RESOLUTIONS} value={dpi} onChange={changeDpi} />
        <NumberField
          type="text" inputMode="text" label="Pages (optional)" placeholder="1-3, 5" value={pages}
          hint="Leave empty to convert every page." onChange={changePages}
        />
        <Button onClick={start} disabled={state.status === "working"} className="w-full sm:w-auto">Convert</Button>
        <TaskStatus state={state} onCancel={cancel} />
      </Card>
      {state.status === "done" && (
        <Result
          key={state.result.url} title={`Ready: ${formatSize(state.result.size)}`}
          details={state.result.count === 1 ? "1 picture." : `${state.result.count} pictures in one ZIP file.`}
          url={state.result.url} fileName={state.result.name} onRestart={clear}
        />
      )}
    </div>
  );
}

const LEVELS: { value: CompressLevel; label: string; hint: string }[] = [
  { value: "light", label: "Light", hint: "Best quality" },
  { value: "balanced", label: "Balanced", hint: "Good for most forms" },
  { value: "strong", label: "Strong", hint: "Smallest pictures" },
];

const OUTCOME_TEXT: Record<CompressPdfResult["outcome"], string> = {
  "text-kept": "Text can still be selected.",
  "images-only": "Pages are now images, so text cannot be selected or searched.",
  unchanged: "",
};

export function CompressPdfTool() {
  const {
    source, openingState, cancelOpening, choose, clear, state, start, cancel,
    mode, changeMode, level, changeLevel, maxKb, changeMaxKb,
  } = useCompressPdf();

  if (!source) return <PdfPicker onFile={choose} state={openingState} onCancel={cancelOpening} />;

  return (
    <div className="space-y-5">
      <Card>
        <PdfSummary source={source} onChange={clear} />
        <Choices
          legend="What do you need?" value={mode} onChange={changeMode}
          options={[
            { value: "level", label: "A smaller PDF", hint: "Text stays selectable" },
            { value: "target", label: "A PDF under a KB limit", hint: "For forms with a maximum size" },
          ]}
        />
        {mode === "level" ? (
          <Choices legend="Compression" options={LEVELS} value={level} onChange={changeLevel} />
        ) : (
          <>
            <NumberField label="Maximum size" suffix="KB" value={maxKb} onChange={changeMaxKb} />
            <Notice>
              If shrinking the pictures is not enough, pages will be turned into images. Text in the new PDF will then
              not be selectable or searchable. Keep your original file.
            </Notice>
          </>
        )}
        <Button onClick={start} disabled={state.status === "working"} className="w-full sm:w-auto">Compress</Button>
        <TaskStatus state={state} onCancel={cancel} />
      </Card>
      {state.status === "done" && (
        <Result
          key={state.result.url}
          title={state.result.outcome === "unchanged" ? "No change needed" : `Ready: ${formatSize(state.result.blob.size)}`}
          details={
            state.result.outcome === "unchanged"
              ? mode === "target"
                ? `Your PDF is ${formatSize(source.file.size)}, which is already within the limit.`
                : `Your PDF is ${formatSize(source.file.size)} and this setting could not make it smaller. For a smaller file, set a KB limit.`
              : `The original was ${formatSize(source.file.size)}. ${OUTCOME_TEXT[state.result.outcome]}`
          }
          url={state.result.url} fileName={`${baseName(source.file.name)}-compressed.pdf`} onRestart={clear}
        >
          {state.result.hardToRead && (
            <Notice>Pages had to be made much smaller to fit this limit. Open the file and check that small print is readable.</Notice>
          )}
        </Result>
      )}
    </div>
  );
}
