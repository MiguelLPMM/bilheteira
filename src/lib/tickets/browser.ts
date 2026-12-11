"use client";

import type { Pdfjs } from "./types";

let pdfjsPromise: Promise<Pdfjs> | null = null;

/** Load pdf.js once in the browser, with its worker. */
export function loadPdfjs(): Promise<Pdfjs> {
  pdfjsPromise ??= import("pdfjs-dist").then((pdfjs) => {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      "pdfjs-dist/build/pdf.worker.min.mjs",
      import.meta.url,
    ).toString();
    return pdfjs;
  });
  return pdfjsPromise;
}

/** Render one PDF page to a PNG blob. */
export async function pdfToPngBlob(pdf: Uint8Array, scale?: number): Promise<Blob> {
  const { renderPdfPage } = await import("./render");
  const pdfjs = await loadPdfjs();
  const canvas = await renderPdfPage(pdfjs, pdf, (w, h) => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  }, { scale });
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("PNG falhou"))), "image/png"),
  );
}

export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: fileName });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Copy a PNG to the clipboard. Returns false if the browser does not allow it.
 *  Call it synchronously from the click handler and pass the *promise* of the PNG:
 *  Safari only allows clipboard writes that start inside the user gesture. */
export async function copyPng(blob: Blob | Promise<Blob>): Promise<boolean> {
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    return true;
  } catch {
    return false;
  }
}

/** Open the system share sheet (WhatsApp, etc.) with a file. Returns false if unsupported. */
export async function shareFile(blob: Blob, fileName: string, title?: string): Promise<boolean> {
  const file = new File([blob], fileName, { type: blob.type });
  if (!navigator.canShare?.({ files: [file] })) return false;
  try {
    await navigator.share({ files: [file], title });
    return true;
  } catch {
    return false; // user cancelled
  }
}

export type ShareStatus = "shared" | "cancelled" | "unsupported" | "blocked";

/** Share several files at once. "blocked": the browser wants a fresh tap (the files took too
 *  long to fetch after the first one) — call again from a new click. */
export async function shareFiles(files: { blob: Blob; name: string }[], title?: string): Promise<ShareStatus> {
  const list = files.map((f) => new File([f.blob], f.name, { type: f.blob.type }));
  if (!navigator.canShare?.({ files: list })) return "unsupported";
  try {
    await navigator.share({ files: list, title });
    return "shared";
  } catch (e) {
    return e instanceof DOMException && e.name === "NotAllowedError" ? "blocked" : "cancelled";
  }
}
