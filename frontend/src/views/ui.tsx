"use client";

import { type ComponentProps, type ReactNode, useEffect, useEffectEvent, useId, useRef, useState } from "react";
import type { TaskState } from "@/controllers/hooks";

const control = "min-h-12 w-full rounded-xl border border-control bg-surface px-3 text-base";

export function Card({ children }: { children: ReactNode }) {
  return <div className="space-y-5 rounded-2xl border border-line bg-surface p-4 sm:p-6">{children}</div>;
}

export function Button({ secondary, className = "", ...props }: ComponentProps<"button"> & { secondary?: boolean }) {
  const look = secondary
    ? "border border-control bg-surface text-ink hover:bg-sunken"
    : "bg-brand text-on-brand hover:bg-brand-strong";
  return (
    <button type="button" {...props} className={`min-h-12 rounded-xl px-5 font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${look} ${className}`} />
  );
}

export function FilePicker({ accept, multiple, label, hint, onFiles }: {
  accept: string; multiple?: boolean; label: string; hint: string; onFiles: (files: File[]) => void;
}) {
  const [over, setOver] = useState(false);
  const hintId = useId();
  const input = useRef<HTMLInputElement>(null);

  function take(element: HTMLInputElement) {
    const files = [...(element.files ?? [])];
    element.value = ""; // lets the same file be chosen again
    if (files.length) onFiles(files);
  }
  // On a slow phone a file can be chosen before the page's scripts are ready. Pick it up on arrival.
  const takeEarlyFiles = useEffectEvent(() => { if (input.current?.files?.length) take(input.current); });
  useEffect(() => takeEarlyFiles(), []);

  return (
    <label
      onDragOver={(event) => { event.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        const files = [...event.dataTransfer.files];
        if (files.length) onFiles(multiple ? files : files.slice(0, 1));
      }}
      className={`flex min-h-44 cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed p-6 text-center focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-brand ${over ? "border-brand bg-sunken" : "border-control bg-surface"}`}
    >
      <input
        ref={input} type="file" accept={accept} multiple={multiple} aria-describedby={hintId} className="sr-only"
        onChange={(event) => take(event.target)}
      />
      <span className="inline-flex min-h-14 items-center rounded-xl bg-brand px-8 text-lg font-semibold text-on-brand">{label}</span>
      <span id={hintId} className="text-muted">{hint}</span>
    </label>
  );
}

export function NumberField({ label, suffix, value, onChange, hint, ...props }: Omit<ComponentProps<"input">, "onChange" | "value"> & {
  label: string; suffix?: string; value: string; onChange: (value: string) => void; hint?: string;
}) {
  const hintId = useId();
  return (
    <label className="block">
      <span className="font-medium">{label}</span>
      <span className="relative mt-1 block">
        <input
          type="number" inputMode="decimal" min="0" step="any" {...props} value={value}
          aria-describedby={hint ? hintId : undefined}
          onChange={(event) => onChange(event.target.value)} className={`${control} ${suffix ? "pr-14" : ""}`}
        />
        {suffix && <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-muted">{suffix}</span>}
      </span>
      {hint && <span id={hintId} className="mt-1 block text-sm text-muted">{hint}</span>}
    </label>
  );
}

export function SelectField({ label, options, value, onChange }: {
  label: string; options: readonly { value: string; label: string }[]; value: string; onChange: (value: string) => void;
}) {
  return (
    <label className="block">
      <span className="font-medium">{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)} className={`mt-1 ${control}`}>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>
  );
}

export function Choices<T extends string>({ legend, options, value, onChange }: {
  legend: string; options: readonly { value: T; label: string; hint?: string }[]; value: T; onChange: (value: T) => void;
}) {
  const name = useId();
  return (
    <fieldset>
      <legend className="font-medium">{legend}</legend>
      <div className="mt-1 grid gap-2 sm:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]">
        {options.map((option) => (
          <label key={option.value} className="flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border border-control p-3 has-checked:border-brand has-checked:bg-sunken">
            <input type="radio" name={name} checked={value === option.value} onChange={() => onChange(option.value)} className="mt-0.5 size-5 shrink-0 accent-brand" />
            <span>
              <span className="block">{option.label}</span>
              {option.hint && <span className="mt-0.5 block text-sm text-muted">{option.hint}</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Notice({ children, tone = "notice" }: { children: ReactNode; tone?: "notice" | "danger" }) {
  return (
    <div role={tone === "danger" ? "alert" : undefined} className={`rounded-xl p-4 ${tone === "danger" ? "bg-danger text-danger-ink" : "bg-notice text-notice-ink"}`}>
      {children}
    </div>
  );
}

/** Shows progress or an error for a job. The result itself is drawn by each tool. */
export function TaskStatus({ state, onCancel }: { state: TaskState<unknown>; onCancel: () => void }) {
  if (state.status === "error") return <Notice tone="danger">{state.message}</Notice>;
  if (state.status !== "working") return null;
  const percent = state.progress === null ? undefined : Math.round(state.progress * 100);
  return (
    <div className="flex items-center gap-4">
      <div className="flex-1">
        <p role="status" className="font-medium">Working on your file…</p>
        <progress aria-label="Progress" max={100} value={percent} className="mt-2 h-3 w-full accent-brand" />
      </div>
      <Button secondary onClick={onCancel}>Cancel</Button>
    </div>
  );
}

export function Result({ title, details, url, fileName, onRestart, children }: {
  title: string; details: string; url: string; fileName: string; onRestart: () => void; children?: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
    heading.current?.scrollIntoView({ block: "nearest" });
  }, []);
  return (
    <section aria-label="Result" className="space-y-4 rounded-2xl border-2 border-brand bg-surface p-4 sm:p-6">
      <div>
        <h2 ref={heading} tabIndex={-1} className="text-xl font-bold outline-none">{title}</h2>
        <p className="mt-1 text-muted">{details}</p>
      </div>
      {children}
      <div className="flex flex-col gap-3 sm:flex-row">
        <a href={url} download={fileName} className="inline-flex min-h-14 items-center justify-center rounded-xl bg-brand px-8 text-lg font-semibold text-on-brand hover:bg-brand-strong">
          Download
        </a>
        <Button secondary onClick={onRestart} className="min-h-14">Use another file</Button>
      </div>
    </section>
  );
}
