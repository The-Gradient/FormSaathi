"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toUserMessage } from "@/models/errors";
import type { Progress } from "@/models/pdfOps";

/** Creates blob: URLs and frees them when they are replaced or the page is left. */
export function useBlobUrls() {
  const urls = useRef(new Set<string>());
  useEffect(() => {
    const live = urls.current;
    return () => {
      live.forEach((url) => URL.revokeObjectURL(url));
      live.clear();
    };
  }, []);
  const create = useCallback((blob: Blob) => {
    const url = URL.createObjectURL(blob);
    urls.current.add(url);
    return url;
  }, []);
  const revoke = useCallback((url: string | undefined) => {
    if (url && urls.current.delete(url)) URL.revokeObjectURL(url);
  }, []);
  return { create, revoke };
}

export type TaskState<T> =
  | { status: "idle" }
  | { status: "working"; progress: number | null }
  | { status: "done"; result: T }
  | { status: "error"; message: string };

/** Runs one job at a time. Starting, resetting or leaving the page cancels the previous job. */
export function useTask<T>() {
  const [state, setState] = useState<TaskState<T>>({ status: "idle" });
  const controller = useRef<AbortController | null>(null);

  const reset = useCallback(() => {
    controller.current?.abort();
    controller.current = null;
    setState({ status: "idle" });
  }, []);

  const run = useCallback(async (job: (onProgress: Progress, signal: AbortSignal) => Promise<T>) => {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setState({ status: "working", progress: null });
    const onProgress: Progress = (done, total) => {
      if (!current.signal.aborted) setState({ status: "working", progress: total ? done / total : null });
    };
    try {
      const result = await job(onProgress, current.signal);
      if (!current.signal.aborted) setState({ status: "done", result });
    } catch (error) {
      if (!current.signal.aborted) setState({ status: "error", message: toUserMessage(error) });
    }
  }, []);

  useEffect(() => () => controller.current?.abort(), []);
  return { state, run, reset };
}

/** Wraps a setter so that changing an option also clears the previous result. */
export function settingWithReset(reset: () => void) {
  return <V>(set: (value: V) => void) => (value: V) => {
    set(value);
    reset();
  };
}
