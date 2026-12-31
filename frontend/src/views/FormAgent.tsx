"use client";

import { useEffect, useRef, useState } from "react";
import { type ChosenFile, type FileSlot, type ResultFile, type RuleInputs, useFormAgent } from "@/controllers/useFormAgent";
import type { Check, FileFormat, RuleField } from "@/models/agentApi";
import { formatSize } from "@/models/units";
import { FilePreview } from "./FilePreview";
import { Button, Card, FilePicker, Notice, NumberField, SelectField } from "./ui";

type Agent = ReturnType<typeof useFormAgent>;

const FORMATS: FileFormat[] = ["jpg", "png", "pdf"];
const UNITS = [
  { value: "px", label: "Pixels (px)" },
  { value: "cm", label: "Centimetres (cm)" },
  { value: "mm", label: "Millimetres (mm)" },
  { value: "inch", label: "Inches" },
];
const FIELD_NAMES: Record<RuleField, string> = {
  width: "width", height: "height", dpi: "DPI", min_kb: "minimum size", max_kb: "maximum size", formats: "file type",
};
const CHECK_NAMES: Record<Check["name"], string> = {
  format: "File type", dimensions: "Dimensions", max_size: "Maximum size", min_size: "Minimum size",
};

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

function describeRules(rules: RuleInputs): string {
  const parts: string[] = [];
  if (rules.formats.length) parts.push(rules.formats.map((format) => format.toUpperCase()).join(" or "));
  if (rules.width || rules.height) parts.push(`${rules.width || "any"} × ${rules.height || "any"} ${rules.unit}`);
  if (rules.dpi) parts.push(`${rules.dpi} DPI`);
  if (rules.min_kb && rules.max_kb) parts.push(`${rules.min_kb} to ${rules.max_kb} KB`);
  else if (rules.max_kb) parts.push(`up to ${rules.max_kb} KB`);
  else if (rules.min_kb) parts.push(`at least ${rules.min_kb} KB`);
  return parts.join(", ") || "The notification gives no size or format for this file.";
}

export function FormAgent() {
  const agent = useFormAgent();
  if (!agent.criteria) return <NotificationStep agent={agent} />;
  if (agent.runState.status === "done") return <ResultStep agent={agent} result={agent.runState.result} />;
  return <FilesStep agent={agent} criteria={agent.criteria} />;
}

function NotificationStep({ agent }: { agent: Agent }) {
  const { readingState } = agent;
  return (
    <div className="space-y-4">
      {readingState.status === "working" ? (
        <Card>
          <div className="flex items-center gap-4">
            <div className="flex-1">
              <p role="status" className="font-medium">Reading the notification. This can take a minute, or longer for a scan.</p>
              <progress aria-label="Reading the notification" className="mt-2 h-3 w-full accent-brand" />
            </div>
            <Button secondary onClick={agent.cancelReading}>Cancel</Button>
          </div>
        </Card>
      ) : (
        <FilePicker accept="application/pdf,.pdf" label="Choose notification PDF" hint="or drop the official PDF here, up to 25 MB" onFiles={([file]) => agent.chooseNotification(file!)} />
      )}
      {readingState.status === "error" && <Notice tone="danger">{readingState.message}</Notice>}
      <Notice>
        This PDF is sent to our server and an AI provider to read the rules. Upload only public notifications, not personal
        documents. Your photos and documents, which you add next, stay on this device.
      </Notice>
    </div>
  );
}

function FilesStep({ agent, criteria }: { agent: Agent; criteria: NonNullable<Agent["criteria"]> }) {
  const heading = useFocusOnShow();
  const { runState, slots, missing } = agent;
  const working = runState.status === "working";
  if (!slots.length) {
    return (
      <Card>
        <h2 ref={heading} tabIndex={-1} className="text-xl font-bold outline-none">No upload rules found</h2>
        <p>
          We read {plural(criteria.pages_read.length, "page")} of {criteria.page_count} and found nothing about uploading a photo,
          signature or document. The rules may be in a separate information bulletin or on the application website.
        </p>
        <Button onClick={agent.startAgain}>Try another PDF</Button>
      </Card>
    );
  }
  return (
    <div className="space-y-5">
      <div>
        <h2 ref={heading} tabIndex={-1} className="text-xl font-bold outline-none">
          {criteria.title ? `Files for ${criteria.title}` : "Files you need"}
        </h2>
        <p className="mt-1 text-muted">
          Check each rule against the notification, then add your files. We read {plural(criteria.pages_read.length, "page")} of {criteria.page_count}.
        </p>
      </div>
      <Disclaimer />
      <fieldset disabled={working} className="space-y-5">
        <legend className="sr-only">Your files</legend>
        {slots.map((slot) => <SlotCard key={slot.requirement.id} slot={slot} agent={agent} />)}
      </fieldset>
      {missing.length > 0 && <Notice>Still needed: {missing.join(", ")}. You can prepare the other files now and add these later.</Notice>}
      {working ? (
        <Card>
          <div className="flex items-start gap-4">
            <div className="flex-1">
              <p role="status" className="font-medium">{agent.steps.at(-1) ?? "Starting"}…</p>
              <progress aria-label="Agent progress" className="mt-2 h-3 w-full accent-brand" />
              <ol className="mt-3 list-decimal pl-6 text-sm text-muted">
                {agent.steps.slice(0, -1).map((step, index) => <li key={index}>{step}</li>)}
              </ol>
            </div>
            <Button secondary onClick={agent.cancelRun}>Cancel</Button>
          </div>
        </Card>
      ) : (
        <div className="flex flex-col gap-3 sm:flex-row">
          <Button onClick={agent.run} disabled={!agent.canRun} className="min-h-14 text-lg">Prepare my files</Button>
          <Button secondary onClick={agent.startAgain} className="min-h-14">Use another notification</Button>
        </div>
      )}
      {runState.status === "error" && <Notice tone="danger">{runState.message}</Notice>}
    </div>
  );
}

function Disclaimer() {
  return <Notice>AI-generated summary. Verify with the official notification before applying. A corrigendum may change the rules.</Notice>;
}

const NECESSITY = { mandatory: "Required", conditional: "Only for some applicants", optional: "Optional" };

function SlotCard({ slot, agent }: { slot: FileSlot; agent: Agent }) {
  const { requirement, rules, chosen } = slot;
  const { id, name } = requirement;
  const manyAllowed = !rules.formats.length || rules.formats.includes("pdf");
  return (
    <section aria-label={name} className="space-y-4 rounded-2xl border border-line bg-surface p-4 sm:p-6">
      <div>
        <h3 className="text-lg font-semibold">{name}</h3>
        <p className="text-sm font-medium text-brand">
          {NECESSITY[requirement.necessity]}{requirement.condition && `: ${requirement.condition}`}
        </p>
        <p className="mt-2">{describeRules(rules)}</p>
        {requirement.instructions && <p className="mt-1 text-muted">{requirement.instructions}</p>}
      </div>
      {requirement.unverified.length > 0 && (
        <Notice>
          Please verify: {requirement.unverified.map((field) => FIELD_NAMES[field]).join(", ")}. We could not confirm this in the
          notification text.
        </Notice>
      )}
      {requirement.scanned && (
        <Notice>
          These rules were read from a scanned page, so a digit may be wrong. Compare them with page{" "}
          {[...new Set(requirement.evidence.map(({ page }) => page))].join(", ")} of the notification.
        </Notice>
      )}
      {requirement.conflict && <Notice>The notification gives different values: {requirement.conflict}</Notice>}
      <details>
        <summary className="flex min-h-12 items-center font-medium text-brand">See the source or change these rules</summary>
        <div className="space-y-4 pb-2">
          {requirement.evidence.map(({ page, quote }) => (
            <blockquote key={`${page}-${quote}`} className="border-l-4 border-line pl-3">
              “{quote}” <span className="text-muted">Page {page}</span>
            </blockquote>
          ))}
          <RuleEditor rules={rules} onChange={(change) => agent.changeRules(id, change)} />
        </div>
      </details>
      {chosen.length > 0 && (
        <ul className="space-y-3">
          {chosen.map((item) => <ChosenRow key={item.key} item={item} slot={slot} agent={agent} />)}
        </ul>
      )}
      {slot.busy && <p role="status">Opening your file…</p>}
      {(chosen.length === 0 || (manyAllowed && chosen[0]!.file.type !== "application/pdf")) && !slot.busy && (
        <SmallPicker
          label={chosen.length ? `Add another page to ${name}` : `Add ${name}`}
          multiple={manyAllowed} onFiles={(files) => agent.chooseFiles(id, files)}
        />
      )}
      {slot.error && <Notice tone="danger">{slot.error}</Notice>}
    </section>
  );
}

function SmallPicker({ label, multiple, onFiles }: { label: string; multiple: boolean; onFiles: (files: File[]) => void }) {
  return (
    <label className="inline-flex min-h-12 max-w-full cursor-pointer items-center rounded-xl border border-control px-5 font-semibold hover:bg-sunken focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-brand">
      <input
        type="file" accept="image/*,application/pdf,.pdf" multiple={multiple} className="sr-only"
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          if (files.length) onFiles(files);
        }}
      />
      {label}
    </label>
  );
}

function ChosenRow({ item, slot, agent }: { item: ChosenFile; slot: FileSlot; agent: Agent }) {
  const { id } = slot.requirement;
  const isImage = item.file.type !== "application/pdf";
  return (
    <li className="flex items-center gap-4">
      {/* eslint-disable-next-line @next/next/no-img-element -- a local blob URL cannot be optimised */}
      <img src={item.previewUrl} alt={`Chosen file ${item.file.name}`} className="size-20 shrink-0 rounded-lg bg-sunken object-contain" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{item.file.name}</p>
        <p className="text-sm text-muted">{item.details}, {formatSize(item.file.size)}</p>
        <div className="flex flex-wrap gap-x-5">
          {isImage && (
            <button type="button" disabled={slot.busy} onClick={() => agent.rotateFile(id, item)} className="min-h-12 text-brand underline underline-offset-4" aria-label={`Rotate ${item.file.name}`}>
              Rotate
            </button>
          )}
          <button type="button" onClick={() => agent.removeFile(id, item)} className="min-h-12 text-brand underline underline-offset-4" aria-label={`Remove ${item.file.name}`}>
            Remove
          </button>
        </div>
      </div>
    </li>
  );
}

function RuleEditor({ rules, onChange }: { rules: RuleInputs; onChange: (change: Partial<RuleInputs>) => void }) {
  return (
    <div className="space-y-4">
      <fieldset>
        <legend className="font-medium">Accepted file types</legend>
        <div className="flex flex-wrap gap-5">
          {FORMATS.map((format) => (
            <label key={format} className="flex min-h-12 cursor-pointer items-center gap-2">
              <input
                type="checkbox" checked={rules.formats.includes(format)} className="size-5 accent-brand"
                onChange={(event) => onChange({
                  formats: event.target.checked ? [...rules.formats, format] : rules.formats.filter((other) => other !== format),
                })}
              />
              {format.toUpperCase()}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid grid-cols-2 gap-4">
        <NumberField label="Width" value={rules.width} onChange={(width) => onChange({ width })} />
        <NumberField label="Height" value={rules.height} onChange={(height) => onChange({ height })} />
        <SelectField label="Unit" options={UNITS} value={rules.unit} onChange={(unit) => onChange({ unit: unit as RuleInputs["unit"] })} />
        <NumberField label="DPI" value={rules.dpi} onChange={(dpi) => onChange({ dpi })} />
        <NumberField label="Minimum KB" value={rules.min_kb} onChange={(min_kb) => onChange({ min_kb })} />
        <NumberField label="Maximum KB" value={rules.max_kb} onChange={(max_kb) => onChange({ max_kb })} />
      </div>
    </div>
  );
}

function ResultStep({ agent, result }: { agent: Agent; result: Extract<Agent["runState"], { status: "done" }>["result"] }) {
  const heading = useFocusOnShow();
  const [preview, setPreview] = useState<ResultFile | null>(null);
  const ready = result.files.filter((file) => file.ready).length;
  return (
    <div className="space-y-5">
      <div>
        <h2 ref={heading} tabIndex={-1} className="text-xl font-bold outline-none">
          {ready === result.files.length ? "Your files pass every check" : `${ready} of ${plural(result.files.length, "file")} pass every check`}
        </h2>
        <p className="mt-2 whitespace-pre-line">{result.message}</p>
      </div>
      {result.files.map((file) => <ResultCard key={file.requirement.id} file={file} onView={() => setPreview(file)} />)}
      {agent.missing.length > 0 && <Notice>Still needed: {agent.missing.join(", ")}.</Notice>}
      <div className="flex flex-col gap-3 sm:flex-row">
        {result.zipUrl && (
          <a href={result.zipUrl} download="form-files.zip" className="inline-flex min-h-14 items-center justify-center rounded-xl bg-brand px-8 text-lg font-semibold text-on-brand hover:bg-brand-strong">
            Download all as ZIP
          </a>
        )}
        <Button secondary onClick={agent.editAgain} className="min-h-14">Change files or rules</Button>
        <Button secondary onClick={agent.startAgain} className="min-h-14">Use another notification</Button>
      </div>
      <Disclaimer />
      {preview && <FilePreview file={preview.output[0]!} title={preview.requirement.name} onClose={() => setPreview(null)} />}
    </div>
  );
}

const total = (files: File[]) => formatSize(files.reduce((sum, file) => sum + file.size, 0));

function ResultCard({ file, onView }: { file: ResultFile; onView: () => void }) {
  const { name } = file.requirement;
  return (
    <section aria-label={`${name} result`} className={`space-y-4 rounded-2xl border-2 bg-surface p-4 sm:p-6 ${file.ready ? "border-brand" : "border-danger-ink"}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-lg font-semibold">{name}</h3>
        <p className={`font-semibold ${file.ready ? "text-brand" : "text-danger-ink"}`}>
          {!file.checks.length ? "No rules to check" : file.ready ? "Passes every check" : "Needs attention"}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-4">
        {([["Before", file.beforeUrl, file.original], ["After", file.afterUrl, file.output]] as const).map(([label, url, files]) => (
          <figure key={label}>
            <div className="grid h-44 place-items-center rounded-lg bg-sunken p-2">
              {/* eslint-disable-next-line @next/next/no-img-element -- a local blob URL cannot be optimised */}
              <img src={url} alt={`${name}, ${label.toLowerCase()}`} className="max-h-40 max-w-full object-contain" />
            </div>
            <figcaption className="mt-1 text-sm text-muted">{label}: {total(files)}</figcaption>
          </figure>
        ))}
      </div>
      {!file.changed && <p className="text-muted">No change was made to this file.</p>}
      {file.checks.length > 0 && (
        <ul className="divide-y divide-line border-y border-line">
          {file.checks.map((check) => (
            <li key={check.name} className="flex items-start gap-3 py-2">
              <CheckIcon passed={check.passed} />
              <span>
                <span className="block font-medium">{CHECK_NAMES[check.name]}: {check.actual}</span>
                <span className="block text-sm text-muted">Rule: {check.required}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-col gap-3 sm:flex-row">
        <Button secondary onClick={onView} aria-label={`View ${name}`}>View file</Button>
        <a href={file.downloadUrl} download={file.output[0]!.name} aria-label={`Download ${name}`} className="inline-flex min-h-12 items-center justify-center rounded-xl bg-brand px-6 font-semibold text-on-brand hover:bg-brand-strong">
          Download
        </a>
      </div>
    </section>
  );
}

function CheckIcon({ passed }: { passed: boolean }) {
  return (
    <svg viewBox="0 0 24 24" role="img" aria-label={passed ? "Passed" : "Failed"} className={`mt-0.5 size-5 shrink-0 ${passed ? "text-brand" : "text-danger-ink"}`} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <path d={passed ? "m5 13 4.5 4.5L19 7" : "M6 6l12 12M18 6 6 18"} />
    </svg>
  );
}

function useFocusOnShow() {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return heading;
}
