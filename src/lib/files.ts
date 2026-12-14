// Course files: checks before upload, and the demo's file store.
// Real centers keep files in Supabase Storage (see cloud.ts); the demo keeps
// them in this browser's IndexedDB, next to the rest of the demo data.

import type { FileRef } from "./types";

export const MAX_FILE_MB = 50;
export const MAX_DEMO_FILE_MB = 10;
export const MAX_FILES = 10;

// Documents, slides, sheets, images, audio, video and archives. No HTML or
// SVG: those could run code when opened.
const TYPES: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv",
  txt: "text/plain",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  mp4: "video/mp4",
  zip: "application/zip",
};
export const ALLOWED_TYPES = [...new Set(Object.values(TYPES))];
export const ACCEPT = Object.keys(TYPES).map((x) => "." + x).join(",");

const ext = (name: string) => name.split(".").pop()?.toLowerCase() ?? "";

/** The content type the file is stored with, decided by its extension. */
export function fileType(name: string): string {
  return TYPES[ext(name)] ?? "";
}

/** Why a file can't be uploaded (a key for t()), or null if it can. */
export function fileProblem(file: File, demo: boolean): string | null {
  if (!fileType(file.name)) return "This type of file can't be uploaded. Use PDF, Word, PowerPoint, Excel, images, audio, video, text or ZIP.";
  const max = demo ? MAX_DEMO_FILE_MB : MAX_FILE_MB;
  if (file.size > max * 1024 * 1024) return demo ? "Files in the demo can be up to 10 MB." : "Each file can be up to 50 MB.";
  if (file.size === 0) return "This file is empty.";
  return null;
}

/** A storage-safe version of a file name (the original name is kept for display). */
export function safeName(name: string): string {
  const e = ext(name);
  const base = name.slice(0, name.length - e.length - 1).normalize("NFKD").replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "file";
  return `${Math.random().toString(36).slice(2, 10)}-${base}.${e}`;
}

export function toRef(path: string, file: File): FileRef {
  return { path, name: file.name.slice(0, 200), size: file.size, type: fileType(file.name) };
}

// ---------------------------------------------------------------- demo store

const DB_NAME = "classcollect-files";

function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("files");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return idb().then((db) => new Promise<T>((resolve, reject) => {
    const r = fn(db.transaction("files", mode).objectStore("files"));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  }));
}

export const demoFiles = {
  put: (path: string, blob: Blob) => tx("readwrite", (s) => s.put(blob, path)).then(() => undefined),
  async get(ref: FileRef): Promise<Blob> {
    const blob = await tx<Blob | undefined>("readonly", (s) => s.get(ref.path)).catch(() => undefined);
    // The sample files that come with the demo are made on first open.
    if (blob) return blob;
    const lines = [ref.name.replace(/\.[^.]+$/, ""), "", "Sample file from the ClassCollect demo."];
    return ref.type === "application/pdf" ? samplePdf(lines) : new Blob([lines.join("\n") + "\n"], { type: "text/plain" });
  },
  remove: (paths: string[]) => Promise.all(paths.map((p) => tx("readwrite", (s) => s.delete(p)))).then(() => undefined),
  clear: () => tx("readwrite", (s) => s.clear()).then(() => undefined).catch(() => undefined),
};

/** Save a blob to the user's device under its original name. */
export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** A one-page PDF with a few lines of text, for the demo's sample files. */
function samplePdf(lines: string[]): Blob {
  const esc = (t: string) => t.replace(/[^\x20-\x7e]/g, "?").replace(/([\\()])/g, "\\$1");
  const text = lines.map((l, i) => `BT /F1 ${i === 0 ? 20 : 12} Tf 72 ${760 - i * 28} Td (${esc(l)}) Tj ET`).join("\n");
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("");
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Blob([out], { type: "application/pdf" });
}
