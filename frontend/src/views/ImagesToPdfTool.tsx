"use client";

import { useImagesToPdf } from "@/controllers/useImagesToPdf";
import { formatSize } from "@/models/units";
import { Button, Card, Choices, FilePicker, Result, SelectField, TaskStatus } from "./ui";

const MARGINS = [
  { value: "0", label: "None" },
  { value: "5", label: "Small (5 mm)" },
  { value: "15", label: "Wide (15 mm)" },
];

export function ImagesToPdfTool() {
  const {
    items, add, move, rotate, remove, clear, announcement, state, start, cancel,
    pageSize, changePageSize, margin, changeMargin, quality, changeQuality,
  } = useImagesToPdf();

  if (!items.length) {
    return <FilePicker accept="image/*" multiple label="Choose pictures" hint="or drop JPG, PNG or WebP files here" onFiles={add} />;
  }

  const small = "min-h-12 px-3 text-sm";
  return (
    <div className="space-y-5">
      <Card>
        <p role="status" className="sr-only">{announcement}</p>
        <ol className="grid gap-3 sm:grid-cols-2">
          {items.map((item, index) => (
            <li key={item.id} className="flex gap-3 rounded-xl border border-line p-3">
              <div className="grid size-28 shrink-0 place-items-center overflow-hidden rounded-lg bg-sunken">
                {/* eslint-disable-next-line @next/next/no-img-element -- a local blob URL cannot be optimised */}
                <img src={item.url} alt={`Page ${index + 1}`} style={{ rotate: `${item.rotation}deg` }} className="max-h-28 max-w-28" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate"><span className="font-semibold">{index + 1}.</span> {item.file.name}</p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <Button secondary className={small} disabled={index === 0} aria-label={`Move page ${index + 1} earlier`} onClick={() => move(index, -1)}>Earlier</Button>
                  <Button secondary className={small} disabled={index === items.length - 1} aria-label={`Move page ${index + 1} later`} onClick={() => move(index, 1)}>Later</Button>
                  <Button
                    secondary className={small} aria-label={`Rotate page ${index + 1}`}
                    onClick={() => rotate(item)}
                  >Rotate</Button>
                  <Button secondary className={small} aria-label={`Remove page ${index + 1}`} onClick={() => remove(item)}>Remove</Button>
                </div>
              </div>
            </li>
          ))}
        </ol>
        <label className="inline-flex min-h-12 cursor-pointer items-center rounded-xl border border-control px-5 font-semibold hover:bg-sunken focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-brand">
          <input
            type="file" accept="image/*" multiple className="sr-only"
            onChange={(event) => { const files = [...(event.target.files ?? [])]; event.target.value = ""; if (files.length) add(files); }}
          />
          Add more pictures
        </label>
        <Choices
          legend="Page size" value={pageSize} onChange={changePageSize}
          options={[
            { value: "a4", label: "A4", hint: "Turns sideways for wide pictures" },
            { value: "fit", label: "Fit to image", hint: "The page takes the picture's shape" },
          ]}
        />
        <Choices
          legend="Picture quality" value={quality} onChange={changeQuality}
          options={[
            { value: "standard", label: "Standard", hint: "Smaller file, clear on screen" },
            { value: "high", label: "High", hint: "Larger file, better for printing" },
          ]}
        />
        <SelectField label="Margin" options={MARGINS} value={margin} onChange={changeMargin} />
        <Button onClick={start} disabled={state.status === "working"} className="w-full sm:w-auto">Create PDF</Button>
        <TaskStatus state={state} onCancel={cancel} />
      </Card>
      {state.status === "done" && (
        <Result
          key={state.result.url} title={`PDF ready: ${formatSize(state.result.size)}`}
          details={`${state.result.count} ${state.result.count === 1 ? "page" : "pages"}.`}
          url={state.result.url} fileName="documents.pdf" onRestart={clear}
        />
      )}
    </div>
  );
}
