import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { DrawingTextHint } from '../types/floorplan';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PdfUnderlayResult {
  dataUrl: string;
  width: number;
  height: number;
  pageNumber: number;
  pageCount: number;
  textHints: DrawingTextHint[];
}

export function isPdfFile(file: File): boolean {
  return (
    file.type === 'application/pdf' ||
    file.name.toLowerCase().endsWith('.pdf')
  );
}

/**
 * Renders a single page of a PDF file (bytes) into a crisp raster underlay
 * data URL and extracts embedded text labels in rendered pixel coordinates
 * so Auto-Label can reuse room names from vector PDFs.
 */
export async function renderPdfBytesToUnderlay(
  pdfBytes: ArrayBuffer,
  pageNumber = 1,
  maxDimensionPx = 2000
): Promise<PdfUnderlayResult> {
  // Pass a copy because PDF.js may transfer/detach the underlying ArrayBuffer in its worker.
  const dataCopy = new Uint8Array(pdfBytes.slice(0));
  const loadingTask = pdfjsLib.getDocument({ data: dataCopy });

  try {
    const pdfDoc = await loadingTask.promise;
    const pageCount = pdfDoc.numPages;
    const safePageNum = Math.max(1, Math.min(pageCount, Math.floor(pageNumber)));
    const page = await pdfDoc.getPage(safePageNum);

    const baseViewport = page.getViewport({ scale: 1 });
    const longestSide = Math.max(1, baseViewport.width, baseViewport.height);
    const scale = Math.min(3, Math.max(1, maxDimensionPx / longestSide));
    const clampedScale =
      longestSide * scale > maxDimensionPx ? maxDimensionPx / longestSide : scale;
    const viewport = page.getViewport({ scale: clampedScale });

    const width = Math.max(1, Math.round(viewport.width));
    const height = Math.max(1, Math.round(viewport.height));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize canvas context for PDF rendering');
    }

    // Paint solid white background so transparent PDF vector pages remain crisp for tracing.
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);

    await page.render({
      canvas,
      canvasContext: ctx,
      viewport,
      background: '#FFFFFF',
    }).promise;

    let textHints: DrawingTextHint[] = [];
    try {
      const textContent = await page.getTextContent();
      textHints = extractHintsFromPdfTextItems(textContent.items, viewport.transform);
    } catch {
      textHints = [];
    }

    let dataUrl = canvas.toDataURL('image/png');
    // For heavy raster/scanned PDFs, fall back to high-quality JPEG so localStorage persists reliably.
    if (dataUrl.length > 1_800_000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    }

    return {
      dataUrl,
      width,
      height,
      pageNumber: safePageNum,
      pageCount,
      textHints,
    };
  } finally {
    await loadingTask.destroy();
  }
}

interface PdfTextItemLike {
  str?: string;
  transform?: number[];
}

function extractHintsFromPdfTextItems(
  items: unknown[],
  viewportTransform: number[]
): DrawingTextHint[] {
  const hints: DrawingTextHint[] = [];
  const [va, vb, vc, vd, ve, vf] = viewportTransform;

  for (const raw of items) {
    const item = raw as PdfTextItemLike;
    const text = (item.str ?? '').replace(/\s+/g, ' ').trim();
    if (!text || /^\d+(\.\d+)?\s*(m|cm|mm|ft|m²|sq\s*ft)?$/i.test(text)) {
      continue;
    }
    const tr = item.transform;
    if (!Array.isArray(tr) || tr.length < 6) continue;
    const tx = tr[4];
    const ty = tr[5];
    const px = va * tx + vc * ty + ve;
    const py = vb * tx + vd * ty + vf;
    if (Number.isFinite(px) && Number.isFinite(py)) {
      hints.push({ text, position: { x: px, y: py } });
    }
  }
  return hints;
}
