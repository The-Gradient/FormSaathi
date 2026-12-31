"use client";

import { useState } from "react";
import { type Criteria, type FileFormat, type FileRequirement, readNotification, type Rules } from "@/models/agentApi";
import { type AgentOutcome, isPdf, type PreparedFile, runAgent, zipFiles } from "@/models/agentTools";
import { UserError } from "@/models/errors";
import { readSize, unreadableImageMessage } from "@/models/imageInput";
import { pdfPreview } from "@/models/pdfTools";
import { callWorker } from "@/models/workerClient";
import { useBlobUrls, useTask } from "./hooks";

export interface ChosenFile {
  key: number;
  file: File;
  previewUrl: string;
  details: string;
}

/** Rules as typed in the form, so a half-typed number is kept. */
export interface RuleInputs {
  formats: FileFormat[];
  width: string;
  height: string;
  unit: NonNullable<Rules["unit"]>;
  dpi: string;
  min_kb: string;
  max_kb: string;
}

export interface FileSlot {
  requirement: FileRequirement;
  rules: RuleInputs;
  chosen: ChosenFile[];
  error: string | null;
  busy: boolean;
}

export interface ResultFile extends PreparedFile {
  beforeUrl: string;
  afterUrl: string;
  downloadUrl: string;
  ready: boolean;
}

type Result = Omit<AgentOutcome, "files"> & { files: ResultFile[]; zipUrl: string | null };

const MAX_PICTURES = 20;
const text = (value: number | null) => (value === null ? "" : String(value));

function toInputs(rules: Rules): RuleInputs {
  return {
    formats: rules.formats, unit: rules.unit ?? "px", width: text(rules.width), height: text(rules.height),
    dpi: text(rules.dpi), min_kb: text(rules.min_kb), max_kb: text(rules.max_kb),
  };
}

function toRules(name: string, inputs: RuleInputs): Rules {
  const number = (value: string, label: string, min: number, max: number) => {
    if (!value.trim()) return null;
    const parsed = Number(value);
    if (!(parsed >= min && parsed <= max)) throw new UserError(`${name}: enter a ${label} between ${min} and ${max}.`);
    return parsed;
  };
  const rules: Rules = {
    formats: inputs.formats,
    unit: inputs.width || inputs.height ? inputs.unit : null,
    width: number(inputs.width, "width", 0.1, 10_000),
    height: number(inputs.height, "height", 0.1, 10_000),
    dpi: number(inputs.dpi, "DPI", 30, 1200),
    min_kb: number(inputs.min_kb, "minimum size", 0, 51_200),
    max_kb: number(inputs.max_kb, "maximum size", 1, 51_200),
  };
  if (rules.min_kb && rules.max_kb && rules.min_kb >= rules.max_kb) {
    throw new UserError(`${name}: the minimum size must be smaller than the maximum size.`);
  }
  if (rules.dpi) rules.dpi = Math.round(rules.dpi);
  return rules;
}

let nextKey = 1;

export function useFormAgent() {
  const urls = useBlobUrls();
  const reading = useTask<{ sessionId: string; criteria: Criteria }>();
  const running = useTask<Result>();
  const [slots, setSlots] = useState<FileSlot[]>([]);
  const [steps, setSteps] = useState<string[]>([]);

  const patch = (id: string, change: (slot: FileSlot) => Partial<FileSlot>) =>
    setSlots((all) => all.map((slot) => (slot.requirement.id === id ? { ...slot, ...change(slot) } : slot)));

  function chooseNotification(file: File) {
    running.reset();
    void reading.run(async (_, signal) => {
      const result = await readNotification(file, signal);
      setSlots(result.criteria.files.map((requirement) => ({
        requirement, rules: toInputs(requirement), chosen: [], error: null, busy: false,
      })));
      return result;
    });
  }

  function startAgain() {
    slots.forEach((slot) => slot.chosen.forEach((item) => urls.revoke(item.previewUrl)));
    setSlots([]);
    running.reset();
    reading.reset();
  }

  async function open(file: File): Promise<ChosenFile> {
    if (isPdf(file)) {
      const { pageCount, thumbnail } = await pdfPreview(file);
      return { key: nextKey++, file, previewUrl: urls.create(thumbnail), details: `${pageCount} ${pageCount === 1 ? "page" : "pages"}` };
    }
    const previewUrl = urls.create(file);
    const size = await readSize(previewUrl);
    if (!size) {
      urls.revoke(previewUrl);
      throw new UserError(unreadableImageMessage(file));
    }
    return { key: nextKey++, file, previewUrl, details: `${size.width} × ${size.height} px` };
  }

  async function chooseFiles(id: string, files: File[]) {
    running.reset();
    patch(id, () => ({ busy: true, error: null }));
    try {
      if (files.length > 1 && files.some(isPdf)) throw new UserError("Choose one PDF, or one or more pictures.");
      const opened: ChosenFile[] = [];
      for (const file of files) opened.push(await open(file));
      patch(id, ({ chosen }) => {
        // Pictures are added to earlier pictures. A PDF replaces everything.
        const join = !isPdf(opened[0]!.file) && chosen.every((item) => !isPdf(item.file));
        if (!join) chosen.forEach((item) => urls.revoke(item.previewUrl));
        const next = join ? [...chosen, ...opened] : opened;
        return {
          chosen: next.slice(0, MAX_PICTURES), busy: false,
          error: next.length > MAX_PICTURES ? `Only the first ${MAX_PICTURES} pictures were kept.` : null,
        };
      });
    } catch (error) {
      const message = error instanceof UserError ? error.message : "This file could not be opened. It may be damaged.";
      patch(id, () => ({ busy: false, error: message }));
    }
  }

  function removeFile(id: string, item: ChosenFile) {
    running.reset();
    urls.revoke(item.previewUrl);
    patch(id, ({ chosen }) => ({ chosen: chosen.filter((other) => other.key !== item.key), error: null }));
  }

  async function rotateFile(id: string, item: ChosenFile) {
    running.reset();
    patch(id, () => ({ busy: true, error: null }));
    try {
      const blob = await callWorker("image", "rotateImage", [item.file, 90]);
      const turned = await open(new File([blob], item.file.name.replace(/\.[^.]+$/, ".jpg"), { type: blob.type }));
      urls.revoke(item.previewUrl);
      patch(id, ({ chosen }) => ({ busy: false, chosen: chosen.map((other) => (other.key === item.key ? turned : other)) }));
    } catch {
      patch(id, () => ({ busy: false, error: "This picture could not be turned." }));
    }
  }

  function changeRules(id: string, change: Partial<RuleInputs>) {
    running.reset();
    patch(id, ({ rules }) => ({ rules: { ...rules, ...change } }));
  }

  async function thumbnailUrl(files: File[]): Promise<string> {
    const [first] = files;
    return urls.create(isPdf(first!) ? (await pdfPreview(first!)).thumbnail : first!);
  }

  function run() {
    if (reading.state.status !== "done") return;
    const { sessionId } = reading.state.result;
    setSteps([]);
    void running.run(async (_, signal) => {
      const inputs = slots.filter((slot) => slot.chosen.length).map((slot) => ({
        requirement: slot.requirement,
        rules: toRules(slot.requirement.name, slot.rules),
        files: slot.chosen.map((item) => item.file),
      }));
      const outcome = await runAgent(sessionId, inputs, (step) => setSteps((all) => [...all, step]), signal);
      const files: ResultFile[] = [];
      for (const file of outcome.files) {
        files.push({
          ...file,
          beforeUrl: await thumbnailUrl(file.original),
          afterUrl: await thumbnailUrl(file.output),
          downloadUrl: urls.create(file.output[0]!),
          ready: file.checks.every((check) => check.passed),
        });
      }
      const zipUrl = files.length > 1 ? urls.create(await zipFiles(files.flatMap((file) => file.output))) : null;
      return { message: outcome.message, files, zipUrl };
    });
  }

  const missing = slots.filter((slot) => slot.requirement.necessity === "mandatory" && !slot.chosen.length);
  return {
    readingState: reading.state, runState: running.state, slots, steps,
    criteria: reading.state.status === "done" ? reading.state.result.criteria : null,
    missing: missing.map((slot) => slot.requirement.name),
    canRun: slots.some((slot) => slot.chosen.length) && !slots.some((slot) => slot.busy) && running.state.status !== "working",
    chooseNotification, startAgain, chooseFiles, removeFile, rotateFile, changeRules, run,
    cancelReading: reading.reset, cancelRun: running.reset, editAgain: running.reset,
  };
}
