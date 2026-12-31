/** Writes the print resolution (DPI) into JPEG and PNG files. Canvas always writes a default value. */

export function setJpegDpi(bytes: Uint8Array, dpi: number): Uint8Array {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return bytes;
  const hi = dpi >> 8;
  const lo = dpi & 0xff;
  const hasJfif = bytes[2] === 0xff && bytes[3] === 0xe0 && String.fromCharCode(...bytes.subarray(6, 10)) === "JFIF";
  if (hasJfif) {
    const copy = bytes.slice();
    copy.set([1, hi, lo, hi, lo], 13);
    return copy;
  }
  const app0 = [0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 1, hi, lo, hi, lo, 0, 0];
  const out = new Uint8Array(bytes.length + app0.length);
  out.set(bytes.subarray(0, 2));
  out.set(app0, 2);
  out.set(bytes.subarray(2), 2 + app0.length);
  return out;
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function setPngDpi(bytes: Uint8Array, dpi: number): Uint8Array {
  const afterHeader = 33; // 8-byte signature + 25-byte IHDR chunk
  if (bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes.length < afterHeader) return bytes;
  const chunk = new Uint8Array(21);
  const view = new DataView(chunk.buffer);
  const perMetre = Math.round(dpi / 0.0254);
  view.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // "pHYs"
  view.setUint32(8, perMetre);
  view.setUint32(12, perMetre);
  chunk[16] = 1;
  view.setUint32(17, crc32(chunk.subarray(4, 17)));
  const out = new Uint8Array(bytes.length + chunk.length);
  out.set(bytes.subarray(0, afterHeader));
  out.set(chunk, afterHeader);
  out.set(bytes.subarray(afterHeader), afterHeader + chunk.length);
  return out;
}

/**
 * Removes EXIF (APP1) blocks. PDF viewers ignore EXIF rotation but browsers apply it, so images taken
 * out of a PDF must lose it before being decoded or they would come back turned.
 */
export function stripExif(bytes: Uint8Array): Uint8Array {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return bytes;
  const keep: Uint8Array[] = [bytes.subarray(0, 2)];
  let pos = 2;
  while (pos + 4 <= bytes.length && bytes[pos] === 0xff) {
    const marker = bytes[pos + 1]!;
    if (marker === 0xda) break; // image data starts here
    const end = pos + 2 + ((bytes[pos + 2]! << 8) | bytes[pos + 3]!);
    if (marker !== 0xe1) keep.push(bytes.subarray(pos, end));
    pos = end;
  }
  keep.push(bytes.subarray(pos));
  const out = new Uint8Array(keep.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of keep) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export function isHeic(bytes: Uint8Array): boolean {
  const box = String.fromCharCode(...bytes.subarray(4, 12));
  return /^ftyp(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(box);
}

/** Reads the DPI from the first bytes of a JPEG or PNG. Returns undefined when the file does not say. */
export function readDpi(head: Uint8Array): number | undefined {
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const text = (from: number) => String.fromCharCode(...head.subarray(from, from + 4));
  if (head.length >= 18 && head[0] === 0xff && head[1] === 0xd8 && head[3] === 0xe0 && text(6) === "JFIF" && head[13] === 1) {
    return view.getUint16(14) || undefined;
  }
  if (head.length >= 50 && head[0] === 0x89 && text(37) === "pHYs" && head[49] === 1) {
    return Math.round(view.getUint32(41) * 0.0254) || undefined;
  }
  return undefined;
}
