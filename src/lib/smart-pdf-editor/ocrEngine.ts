import { EDITOR_FONT_FAMILIES } from './hindiFontEngine';
import type { ExtractedTextBlock } from './types';

export type OcrLang = 'hin+eng' | 'hin' | 'eng';

export interface OcrProgressInfo {
  pageNumber: number;
  totalPages: number;
  status: string;
  progress: number;
}

export interface OcrRunResult {
  blocks: ExtractedTextBlock[];
  avgConfidence: number;
  lineCount: number;
  lowConfidenceCount: number;
}

function preprocessCanvasForOcr(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    const gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    // Mild contrast boost keeps Hindi matras intact without breaking thin strokes
    const boosted = Math.max(0, Math.min(255, (gray - 128) * 1.25 + 128));
    d[i] = boosted;
    d[i + 1] = boosted;
    d[i + 2] = boosted;
  }
  ctx.putImageData(imgData, 0, 0);
}

function extractLinesFromTesseractData(data: any): Array<{
  text: string;
  confidence: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}> {
  const lines: Array<{
    text: string;
    confidence: number;
    bbox: { x0: number; y0: number; x1: number; y1: number };
  }> = [];

  if (Array.isArray(data?.blocks)) {
    for (const blk of data.blocks) {
      if (!Array.isArray(blk?.paragraphs)) continue;
      for (const para of blk.paragraphs) {
        if (!Array.isArray(para?.lines)) continue;
        for (const ln of para.lines) {
          const text = String(ln?.text || '').replace(/\s+/g, ' ').trim();
          if (!text || !ln?.bbox) continue;
          lines.push({
            text,
            confidence: Number(ln.confidence ?? data.confidence ?? 0),
            bbox: ln.bbox,
          });
        }
      }
    }
  }

  if (lines.length === 0 && Array.isArray(data?.lines)) {
    for (const ln of data.lines) {
      const text = String(ln?.text || '').replace(/\s+/g, ' ').trim();
      if (!text || !ln?.bbox) continue;
      lines.push({
        text,
        confidence: Number(ln.confidence ?? data.confidence ?? 0),
        bbox: ln.bbox,
      });
    }
  }

  return lines;
}

export async function runOcrOnPdfPages(
  pdfDoc: any,
  pageIndices: number[],
  lang: OcrLang,
  onProgress?: (info: OcrProgressInfo) => void
): Promise<OcrRunResult> {
  const { createWorker } = await import('tesseract.js');
  const ocrScale = 2.2;
  let activePageIdx = 0;

  const worker: any = await createWorker(lang, 1, {
    logger: (m: any) => {
      if (!onProgress) return;
      onProgress({
        pageNumber: activePageIdx + 1,
        totalPages: pageIndices.length,
        status: m?.status || 'Processing OCR...',
        progress: Math.round((Number(m?.progress || 0)) * 100),
      });
    },
  });

  const extractedBlocks: ExtractedTextBlock[] = [];
  let confSum = 0;
  let lowConfCount = 0;

  try {
    for (let i = 0; i < pageIndices.length; i++) {
      activePageIdx = i;
      const pageIndex = pageIndices[i];
      onProgress?.({
        pageNumber: i + 1,
        totalPages: pageIndices.length,
        status: `Rendering Page ${pageIndex + 1} for OCR...`,
        progress: 10,
      });

      const page = await pdfDoc.getPage(pageIndex + 1);
      const viewport = page.getViewport({ scale: ocrScale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      preprocessCanvasForOcr(canvas);

      const res = await worker.recognize(canvas, {}, { text: true, blocks: true });
      const data = res?.data || {};
      const lines = extractLinesFromTesseractData(data);

      if (lines.length > 0) {
        lines.forEach((ln, idx) => {
          const x = Math.max(0, ln.bbox.x0 / ocrScale);
          const y = Math.max(0, ln.bbox.y0 / ocrScale);
          const width = Math.max(16, (ln.bbox.x1 - ln.bbox.x0) / ocrScale);
          const height = Math.max(12, (ln.bbox.y1 - ln.bbox.y0) / ocrScale);
          const fontSize = Math.max(8, Math.min(48, Math.round(height * 0.78)));
          const conf = Math.round(ln.confidence);

          confSum += conf;
          if (conf < 75) lowConfCount++;

          extractedBlocks.push({
            id: `ocr-p${pageIndex + 1}-${idx}-${Date.now()}`,
            pageIndex,
            rawText: ln.text,
            text: ln.text,
            x,
            y,
            width,
            height,
            fontSize,
            fontName: 'OCR Extracted',
            fontFamily: EDITOR_FONT_FAMILIES[0].value,
            color: '#111827',
            bgColor: '#ffffff',
            bold: false,
            italic: false,
            underline: false,
            align: 'left',
            isLegacyHindi: false,
            edited: false,
            isUserAdded: false,
            source: 'ocr',
            confidence: conf,
          });
        });
      } else if (data?.text && String(data.text).trim()) {
        const fallbackLines = String(data.text)
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean);
        const pageConf = Math.round(Number(data.confidence || 0));
        fallbackLines.forEach((lineText, idx) => {
          confSum += pageConf;
          if (pageConf < 75) lowConfCount++;
          extractedBlocks.push({
            id: `ocr-p${pageIndex + 1}-f${idx}-${Date.now()}`,
            pageIndex,
            rawText: lineText,
            text: lineText,
            x: 36,
            y: 40 + idx * 22,
            width: Math.max(180, viewport.width / ocrScale - 72),
            height: 20,
            fontSize: 13,
            fontName: 'OCR Extracted',
            fontFamily: EDITOR_FONT_FAMILIES[0].value,
            color: '#111827',
            bgColor: '#ffffff',
            bold: false,
            italic: false,
            underline: false,
            align: 'left',
            isLegacyHindi: false,
            edited: false,
            isUserAdded: false,
            source: 'ocr',
            confidence: pageConf,
          });
        });
      }

      // Free temporary canvas memory immediately
      canvas.width = 0;
      canvas.height = 0;
    }
  } finally {
    await worker.terminate().catch(() => {});
  }

  const lineCount = extractedBlocks.length;
  return {
    blocks: extractedBlocks,
    avgConfidence: lineCount > 0 ? Math.round(confSum / lineCount) : 0,
    lineCount,
    lowConfidenceCount: lowConfCount,
  };
}

export async function ocrSingleBlockFromPdf(
  pdfDoc: any,
  block: ExtractedTextBlock,
  lang: OcrLang = 'hin+eng'
): Promise<string> {
  const { createWorker } = await import('tesseract.js');
  const renderScale = 3.0;
  const page = await pdfDoc.getPage(block.pageIndex + 1);
  const viewport = page.getViewport({ scale: renderScale });

  const fullCanvas = document.createElement('canvas');
  fullCanvas.width = Math.floor(viewport.width);
  fullCanvas.height = Math.floor(viewport.height);
  const fCtx = fullCanvas.getContext('2d');
  if (!fCtx) return block.text;

  fCtx.fillStyle = '#ffffff';
  fCtx.fillRect(0, 0, fullCanvas.width, fullCanvas.height);
  await page.render({ canvasContext: fCtx, viewport }).promise;

  const padX = 10 * renderScale;
  const padY = 6 * renderScale;
  const sx = Math.max(0, Math.floor(block.x * renderScale - padX));
  const sy = Math.max(0, Math.floor(block.y * renderScale - padY));
  const sw = Math.min(fullCanvas.width - sx, Math.ceil(block.width * renderScale + padX * 2));
  const sh = Math.min(fullCanvas.height - sy, Math.ceil(block.height * renderScale + padY * 2));

  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = Math.max(32, sw);
  cropCanvas.height = Math.max(24, sh);
  const cCtx = cropCanvas.getContext('2d');
  if (!cCtx) {
    fullCanvas.width = 0;
    return block.text;
  }
  cCtx.fillStyle = '#ffffff';
  cCtx.fillRect(0, 0, cropCanvas.width, cropCanvas.height);
  cCtx.drawImage(fullCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
  preprocessCanvasForOcr(cropCanvas);

  fullCanvas.width = 0;
  fullCanvas.height = 0;

  const worker: any = await createWorker(lang, 1);
  try {
    const res = await worker.recognize(cropCanvas);
    const cleaned = String(res?.data?.text || '')
      .replace(/\r?\n+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return cleaned || block.text;
  } finally {
    cropCanvas.width = 0;
    cropCanvas.height = 0;
    await worker.terminate().catch(() => {});
  }
}