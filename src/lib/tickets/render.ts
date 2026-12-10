import type { Pdfjs } from "./types";

/** Default render scale for ticket images: 3× (~216 dpi) keeps barcodes and QR codes sharp. */
export const TICKET_IMAGE_SCALE = 3;

/** Anything with a 2D context pdf.js can draw on (HTMLCanvasElement, OffscreenCanvas,
 *  @napi-rs/canvas in Node). */
export interface CanvasLike {
  width: number;
  height: number;
  getContext(type: "2d"): unknown;
}

/**
 * Render one page of a PDF onto a canvas made by `createCanvas`, on a white background.
 * The caller encodes it (canvas.toBlob("image/png") in the browser, canvas.encode("png") in Node).
 */
export async function renderPdfPage<C extends CanvasLike>(
  pdfjs: Pdfjs,
  data: Uint8Array,
  createCanvas: (width: number, height: number) => C,
  { pageIndex = 0, scale = TICKET_IMAGE_SCALE } = {},
): Promise<C> {
  const task = pdfjs.getDocument({ data: data.slice() });
  const doc = await task.promise;
  try {
    const page = await doc.getPage(pageIndex + 1);
    const viewport = page.getViewport({ scale });
    const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({
      canvas: canvas as unknown as HTMLCanvasElement,
      canvasContext: ctx,
      viewport,
    }).promise;
    return canvas;
  } finally {
    await task.destroy();
  }
}
