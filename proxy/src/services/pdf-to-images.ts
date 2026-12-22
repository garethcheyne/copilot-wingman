import { execFile } from 'child_process';
import { promisify } from 'util';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';

const execFileAsync = promisify(execFile);

const MAX_PAGES = 5;
const DPI = 150;
/** PDFs per request; the model takes at most 8 images anyway. */
const MAX_PDFS = 3;
const MAX_PDF_BYTES = 10 * 1024 * 1024;
/** pdftoppm runs at most this many at once, so one caller can't starve the rest. */
const MAX_CONCURRENT = 2;

let running = 0;
const queue: (() => void)[] = [];

async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= MAX_CONCURRENT) await new Promise<void>((resolve) => queue.push(resolve));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    queue.shift()?.();
  }
}

/**
 * Checks whether a data URL contains a PDF.
 */
function isPdfDataUrl(dataUrl: string): boolean {
  return dataUrl.startsWith('data:application/pdf');
}

/**
 * Converts a base64 PDF data URL into an array of base64 PNG data URLs (one per page).
 * Uses pdftoppm (poppler-utils), run asynchronously so the server keeps serving.
 */
async function pdfToImages(
  pdfDataUrl: string,
  options?: { maxPages?: number; dpi?: number }
): Promise<string[]> {
  const maxPages = options?.maxPages ?? MAX_PAGES;
  const dpi = options?.dpi ?? DPI;

  // Extract the raw base64 from the data URL
  const base64Match = pdfDataUrl.match(/^data:[^;]+;base64,(.+)$/);
  if (!base64Match) {
    throw new Error('Invalid PDF data URL format');
  }
  const pdf = Buffer.from(base64Match[1], 'base64');
  if (pdf.length > MAX_PDF_BYTES) {
    throw Object.assign(new Error(`PDF larger than ${MAX_PDF_BYTES / 1024 / 1024} MB`), { status: 413 });
  }

  return withSlot(async () => {
    const tmpDir = await mkdtemp(join(tmpdir(), 'pdf-'));
    const pdfPath = join(tmpDir, 'input.pdf');
    const outPrefix = join(tmpDir, 'page');

    try {
      await writeFile(pdfPath, pdf);

      await execFileAsync('pdftoppm', [
        '-png',
        '-r', String(dpi),
        '-f', '1',
        '-l', String(maxPages),
        pdfPath,
        outPrefix,
      ], { timeout: 30_000, maxBuffer: 1024 * 1024 });

      // Read generated PNGs in order
      const files = (await readdir(tmpDir))
        .filter(f => f.startsWith('page-') && f.endsWith('.png'))
        .sort();

      const images: string[] = [];
      for (const file of files) {
        const png = await readFile(join(tmpDir, file));
        images.push(`data:image/png;base64,${png.toString('base64')}`);
      }

      return images;
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });
}

/**
 * Processes an images array — any PDF data URLs are expanded into per-page PNGs.
 * Non-PDF entries pass through unchanged.
 */
export async function expandPdfsInImages(images: string[]): Promise<string[]> {
  const result: string[] = [];
  let pdfs = 0;

  for (const item of images) {
    if (typeof item !== 'string') continue;
    if (isPdfDataUrl(item)) {
      if (++pdfs > MAX_PDFS) {
        throw Object.assign(new Error(`At most ${MAX_PDFS} PDFs per request`), { status: 400 });
      }
      const pages = await pdfToImages(item);
      result.push(...pages);
    } else {
      result.push(item);
    }
    // Cap at 8 total images (model limit) — no need to convert more.
    if (result.length >= 8) break;
  }

  return result.slice(0, 8);
}
