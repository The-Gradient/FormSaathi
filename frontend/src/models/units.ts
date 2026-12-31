export type Unit = "px" | "cm" | "mm" | "inch";

const UNITS_PER_INCH: Record<Exclude<Unit, "px">, number> = { inch: 1, cm: 2.54, mm: 25.4 };

export function toPixels(value: number, unit: Unit, dpi: number): number {
  return Math.round(unit === "px" ? value : (value / UNITS_PER_INCH[unit]) * dpi);
}

export function fromPixels(px: number, unit: Unit, dpi: number): number {
  if (unit === "px") return Math.round(px);
  return Math.round((px / dpi) * UNITS_PER_INCH[unit] * 100) / 100;
}

export function formatSize(bytes: number): string {
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb * 10) / 10} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

/**
 * Some portals count 1 KB as 1000 bytes and others as 1024. The range returned here satisfies both
 * whenever it can, so a "20 to 50 KB" file is accepted either way.
 */
export function kbRange(maxKb: number, minKb = 0): { minBytes: number; maxBytes: number } {
  const minBytes = minKb * 1024;
  const strictMax = maxKb * 1000;
  return { minBytes, maxBytes: strictMax > minBytes ? strictMax : maxKb * 1024 };
}

export function baseName(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, "").replace(/[\\/:*?"<>|]+/g, "-").trim() || "file";
}
