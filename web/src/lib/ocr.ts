// Reading a screenshot, in the browser. Nothing is uploaded and the picture is never stored: it is
// shrunk in memory, read by Tesseract.js (English and Hindi, language data served from /tessdata),
// and dropped. The pure helpers come first; the engine that needs a browser comes last.

export interface OcrWord {
  text: string;
  /** 0 to 100, as Tesseract reports it. */
  confidence: number;
}

export interface OcrResult {
  text: string;
  words: OcrWord[];
}

/** Words below this are marked for the passenger to check. */
export const LOW_CONFIDENCE = 70;
/** The book's limit: the picture is shrunk to this width before it is read. */
export const MAX_WIDTH = 1600;

/** The size to draw an image at, never larger than it started. */
export function scaleToMax(width: number, height: number, maxWidth = MAX_WIDTH): { width: number; height: number } {
  if (width <= maxWidth) return { width, height };
  const k = maxWidth / width;
  return { width: maxWidth, height: Math.round(height * k) };
}

const edge = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;
/** A word as it is compared: lower case, without punctuation around it. */
export const normalWord = (w: string): string => w.replace(edge, "").toLowerCase();

/** The words Tesseract was not sure of, as a set of normalised words. One-character scraps are noise from icons and borders, so they are skipped. */
export function lowConfidenceWords(words: OcrWord[], threshold = LOW_CONFIDENCE): string[] {
  const out = new Set<string>();
  for (const w of words) {
    const n = normalWord(w.text);
    if ([...n].length >= 2 && w.confidence < threshold) out.add(n);
  }
  return [...out];
}

/**
 * OCR breaks a message at every line wrap. A single line break inside a sentence becomes a space so
 * the sentence reads whole; a blank line (a paragraph) is kept.
 */
export function tidyOcrText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{2,}/g, "\n\n")
    .replace(/(?<!\n)\n(?!\n)/g, " ")
    .trim();
}

export interface Piece {
  text: string;
  low: boolean;
}

/** The text split into pieces, with the words Tesseract was unsure of flagged. Editing a word away clears its mark. */
export function markWords(text: string, low: string[]): Piece[] {
  const set = new Set(low);
  return text
    .split(/(\s+)/)
    .filter((p) => p !== "")
    .map((p) => ({ text: p, low: !/^\s+$/.test(p) && set.has(normalWord(p)) }));
}

// ---- the engine: browser only -------------------------------------------------

export class OcrError extends Error {
  constructor(public readonly kind: "not_image" | "no_text" | "failed", message?: string) {
    super(message ?? kind);
  }
}

async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const { width, height } = scaleToMax(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new OcrError("failed", "no canvas");
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new OcrError("failed", "no image data"))), "image/png"));
}

interface Block {
  paragraphs?: { lines?: { words?: { text: string; confidence: number }[] }[] }[];
}

export async function readScreenshot(file: File, onProgress: (fraction: number) => void): Promise<OcrResult> {
  if (!file.type.startsWith("image/")) throw new OcrError("not_image");
  let image: Blob;
  try {
    image = await shrink(file);
  } catch (e) {
    throw e instanceof OcrError ? e : new OcrError("not_image");
  }
  // Vite fills import.meta.env; the root typecheck (which also covers the tests) does not know its type.
  const base = ((import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? "/").replace(/\/$/, "");
  try {
    const { createWorker, OEM } = await import("tesseract.js");
    const worker = await createWorker(["eng", "hin"], OEM.LSTM_ONLY, {
      workerPath: `${base}/tesseract/worker.min.js`,
      corePath: `${base}/tesseract/core`,
      langPath: `${base}/tessdata`,
      gzip: false,
      logger: (m: { status: string; progress: number }) => {
        if (m.status === "recognizing text") onProgress(m.progress);
      },
    });
    try {
      const { data } = await worker.recognize(image, {}, { text: true, blocks: true });
      const blocks = (data.blocks ?? []) as Block[];
      const words = blocks.flatMap((b) => (b.paragraphs ?? []).flatMap((p) => (p.lines ?? []).flatMap((l) => l.words ?? []))).map((w) => ({ text: w.text, confidence: w.confidence }));
      const text = tidyOcrText(data.text ?? "");
      if (!text) throw new OcrError("no_text");
      return { text, words };
    } finally {
      await worker.terminate();
    }
  } catch (e) {
    throw e instanceof OcrError ? e : new OcrError("failed", e instanceof Error ? e.message : String(e));
  }
}
