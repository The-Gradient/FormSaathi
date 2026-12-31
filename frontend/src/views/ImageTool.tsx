"use client";

import { type ImageOutput as Output, useCompressImage, useResizeImage } from "@/controllers/imageControllers";
import type { Fit } from "@/models/canvas";
import type { ImageSource as Source } from "@/models/imageInput";
import { formatSize, type Unit } from "@/models/units";
import { Button, Card, Choices, FilePicker, Notice, NumberField, Result, SelectField, TaskStatus } from "./ui";

function ImagePicker({ onFile, error }: { onFile: (file: File) => void; error: string | null }) {
  return (
    <div className="space-y-4">
      <FilePicker accept="image/*" label="Choose photo" hint="or drop a JPG, PNG or WebP here" onFiles={([file]) => onFile(file!)} />
      {error && <Notice tone="danger">{error}</Notice>}
    </div>
  );
}

function SourcePreview({ source, onChange }: { source: Source; onChange: () => void }) {
  return (
    <div className="flex items-center gap-4">
      {/* eslint-disable-next-line @next/next/no-img-element -- a local blob URL cannot be optimised */}
      <img src={source.url} alt="Your chosen file" className="size-24 shrink-0 rounded-lg bg-sunken object-contain" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{source.file.name}</p>
        <p className="text-sm text-muted">{source.width} × {source.height} px, {formatSize(source.file.size)}</p>
        <button type="button" onClick={onChange} className="min-h-12 text-brand underline underline-offset-4">Change file</button>
      </div>
    </div>
  );
}

function ImageOutput({ source, output, minKb, onRestart }: { source: Source; output: Output; minKb?: number; onRestart: () => void }) {
  return (
    <Result
      title={`Ready: ${formatSize(output.blob.size)}`}
      details={`${output.width} × ${output.height} px. The original was ${formatSize(source.file.size)}.`}
      url={output.url} fileName={output.name} onRestart={onRestart}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- a local blob URL cannot be optimised */}
      <img src={output.url} alt="Result preview" className="max-h-80 max-w-full rounded-lg border border-line bg-white" />
      {output.shrunk && (
        <p className="text-muted">
          The width and height were reduced to reach this size. If your form needs exact dimensions, use Resize image instead.
        </p>
      )}
      {output.belowMinimum && (
        <Notice>
          This is smaller than the {minKb} KB minimum, even at the best quality. Use a larger or clearer original, or
          increase the dimensions with Resize image.
        </Notice>
      )}
    </Result>
  );
}

const COMMON_LIMITS = ["20", "50", "100", "200"];

export function CompressImageTool() {
  const { source, error, choose, clear, state, start, cancel, maxKb, changeMaxKb, minKb, changeMinKb } = useCompressImage();

  if (!source) return <ImagePicker onFile={choose} error={error} />;

  return (
    <div className="space-y-5">
      <Card>
        <SourcePreview source={source} onChange={clear} />
        <div className="grid gap-4 sm:grid-cols-2">
          <NumberField label="Maximum size" suffix="KB" value={maxKb} onChange={changeMaxKb} />
          <NumberField label="Minimum size (optional)" suffix="KB" value={minKb} onChange={changeMinKb} />
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Common size limits">
          {COMMON_LIMITS.map((limit) => (
            <Button key={limit} secondary aria-pressed={maxKb === limit} onClick={() => changeMaxKb(limit)} className="aria-pressed:border-brand aria-pressed:bg-sunken">
              {limit} KB
            </Button>
          ))}
        </div>
        <Button onClick={start} disabled={state.status === "working"} className="w-full sm:w-auto">Compress</Button>
        <TaskStatus state={state} onCancel={cancel} />
      </Card>
      {state.status === "done" && (
        <ImageOutput key={state.result.url} source={source} output={state.result} minKb={Number(minKb)} onRestart={clear} />
      )}
    </div>
  );
}

const UNITS: { value: Unit; label: string }[] = [
  { value: "px", label: "Pixels (px)" },
  { value: "cm", label: "Centimetres (cm)" },
  { value: "mm", label: "Millimetres (mm)" },
  { value: "inch", label: "Inches" },
];

const FITS: { value: Fit; label: string; hint: string }[] = [
  { value: "cover", label: "Fill", hint: "Trims the edges" },
  { value: "contain", label: "Fit", hint: "Adds white space" },
  { value: "stretch", label: "Stretch", hint: "Changes proportions" },
];

export function ResizeImageTool() {
  const {
    source, error, choose, clear, state, start, cancel, outWidth, outHeight, validSize, shapeDiffers,
    unit, changeUnit, width, changeWidth, height, changeHeight, keepShape, setKeepShape, dpi, changeDpi,
    fit, changeFit, format, changeFormat, maxKb, changeMaxKb, minKb, changeMinKb,
  } = useResizeImage();

  if (!source) return <ImagePicker onFile={choose} error={error} />;

  return (
    <div className="space-y-5">
      <Card>
        <SourcePreview source={source} onChange={clear} />
        <SelectField label="Unit" options={UNITS} value={unit} onChange={(value) => changeUnit(value as Unit)} />
        <div className="grid grid-cols-2 gap-4">
          <NumberField label="Width" suffix={unit} value={width} onChange={changeWidth} />
          <NumberField label="Height" suffix={unit} value={height} onChange={changeHeight} />
        </div>
        <label className="flex min-h-12 cursor-pointer items-center gap-3">
          <input type="checkbox" checked={keepShape} onChange={(event) => setKeepShape(event.target.checked)} className="size-5 accent-brand" />
          Keep the original proportions
        </label>
        {shapeDiffers && (
          <Choices legend="Your photo has a different shape. How should it fit?" options={FITS} value={fit} onChange={changeFit} />
        )}
        <NumberField
          label="DPI" value={dpi} onChange={changeDpi}
          hint={validSize ? `The file will be ${outWidth} × ${outHeight} px.` : undefined}
        />
        <Choices
          legend="File type" value={format} onChange={changeFormat}
          options={[{ value: "image/jpeg", label: "JPG" }, { value: "image/png", label: "PNG" }]}
        />
        {format === "image/jpeg" && (
          <div className="grid gap-4 sm:grid-cols-2">
            <NumberField label="Maximum size (optional)" suffix="KB" value={maxKb} onChange={changeMaxKb} />
            <NumberField label="Minimum size (optional)" suffix="KB" value={minKb} onChange={changeMinKb} />
          </div>
        )}
        <Button onClick={start} disabled={state.status === "working"} className="w-full sm:w-auto">Resize</Button>
        <TaskStatus state={state} onCancel={cancel} />
      </Card>
      {state.status === "done" && (
        <ImageOutput key={state.result.url} source={source} output={state.result} minKb={Number(minKb)} onRestart={clear} />
      )}
    </div>
  );
}
