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
        progress: Math.round(Number(m?.progress || 0) * 100),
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

      lines.forEach((ln, idx) => {
        const cleanText = cleanSingleLineOcrOutput(ln.text);
        if (!cleanText) return;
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
          rawText: cleanText,
          text: cleanText,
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

let cachedLineWorker: any = null;
let cachedLineLang = '';

function eraseEdgeBleed(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width: w, height: h } = canvas;
  if (w < 8 || h < 10) return;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;

  const isDark = (i: number) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2] < 200;
  const clearCol = (x: number) => {
    for (let y = 0; y < h; y++) {
      const i = (y * w + x) * 4;
      d[i] = 255; d[i + 1] = 255; d[i + 2] = 255; d[i + 3] = 255;
    }
  };
  const colDarkRatio = (x: number) => {
    let dark = 0;
    for (let y = 0; y < h; y++) {
      if (isDark((y * w + x) * 4)) dark++;
    }
    return dark / h;
  };

  // Wipe vertical table border lines on outer left/right edges
  const sideLimit = Math.min(20, Math.floor(w * 0.1));
  for (let x = 0; x < sideLimit; x++) {
    if (colDarkRatio(x) >= 0.6) {
      clearCol(x);
      if (x + 1 < w && colDarkRatio(x + 1) >= 0.45) clearCol(x + 1);
    }
  }
  for (let x = w - 1; x >= w - sideLimit; x--) {
    if (colDarkRatio(x) >= 0.6) {
      clearCol(x);
      if (x - 1 >= 0 && colDarkRatio(x - 1) >= 0.45) clearCol(x - 1);
    }
  }

  // Wipe top/bottom adjacent-line bleed
  const rowInk = new Int32Array(h);
  for (let y = 0; y < h; y++) {
    let dark = 0;
    const rowOff = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (isDark(rowOff + x * 4)) dark++;
    }
    rowInk[y] = dark;
  }
  const maxTrim = Math.floor(h * 0.26);
  const clearRow = (y: number) => {
    const rowOff = y * w * 4;
    for (let x = 0; x < w; x++) {
      const i = rowOff + x * 4;
      d[i] = 255; d[i + 1] = 255; d[i + 2] = 255; d[i + 3] = 255;
    }
  };
  if (rowInk[0] > 0 || rowInk[1] > 0) {
    let y = 0;
    while (y < maxTrim && rowInk[y] > 0) { clearRow(y); y++; }
  }
  if (rowInk[h - 1] > 0 || rowInk[h - 2] > 0) {
    let y = h - 1;
    while (y > h - 1 - maxTrim && rowInk[y] > 0) { clearRow(y); y--; }
  }
  ctx.putImageData(img, 0, 0);
}

function normalizeToken(tok: string): string {
  return tok.toLowerCase().replace(/[^a-z0-9\u0900-\u097f]/g, '');
}

function cleanSingleLineOcrOutput(raw: string): string {
  let s = raw.replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim();
  s = s
    .replace(/^[|\u00a6\u2502\u0964\[\]]+\s*/, '')
    .replace(/\s*[|\u00a6\u2502\[\]]+$/, '')
    .trim();

  const words = s.split(' ').filter(Boolean);
  if (words.length >= 6) {
    const norm = words.map(normalizeToken);
    const tailLen = words.length >= 8 ? 2 : 2;
    const endKey = norm.slice(-tailLen).join(' ');

    if (endKey.length >= 4) {
      let firstEndIdx = -1;
      for (let i = 0; i <= norm.length - tailLen * 2; i++) {
        if (norm.slice(i, i + tailLen).join(' ') === endKey) {
          firstEndIdx = i + tailLen;
          break;
        }
      }

      if (firstEndIdx >= 3 && words.length - firstEndIdx >= 3) {
        const half1 = words.slice(0, firstEndIdx).join(' ').trim();
        const half2 = words
          .slice(firstEndIdx)
          .join(' ')
          .replace(/^[.,;:/\-|\u0964]+\s*/, '')
          .trim();

        const pfx = half1.match(/^(\d+[.)])\s+/);
        const h1Body = pfx ? half1.slice(pfx[0].length) : half1;
        const dev1 = (h1Body.match(/[\u0900-\u097f]/g) || []).length;
        const dev2 = (half2.match(/[\u0900-\u097f]/g) || []).length;

        if (dev2 > dev1 || (dev2 === dev1 && half2.length > h1Body.length + 1)) {
          return pfx && !half2.startsWith(pfx[1]) ? `${pfx[1]} ${half2}` : half2;
        }
        return half1;
      }
    }
  }
  return s;
}

export async function ocrSingleBlockFromPdf(
  pdfDoc: any,
  block: ExtractedTextBlock,
  lang: OcrLang = 'hin+eng'
): Promise<string> {
  const renderScale = 2.6;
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

  // Tight left/right crop avoids table borders; clean white padding added after bleed trim
  const padLeft = 0.4 * renderScale;
  const padRight = 2.0 * renderScale;
  const padTop = 1.4 * renderScale;
  const padBottom = 1.0 * renderScale;
  const sx = Math.max(0, Math.floor(block.x * renderScale - padLeft));
  const sy = Math.max(0, Math.floor(block.y * renderScale - padTop));
  const sw = Math.min(fullCanvas.width - sx, Math.ceil(block.width * renderScale + padLeft + padRight));
  const sh = Math.min(fullCanvas.height - sy, Math.ceil(block.height * renderScale + padTop + padBottom));

  const rawCrop = document.createElement('canvas');
  rawCrop.width = Math.max(32, sw);
  rawCrop.height = Math.max(16, sh);
  const rCtx = rawCrop.getContext('2d');
  if (!rCtx) {
    fullCanvas.width = 0; fullCanvas.height = 0;
    return block.text;
  }
  rCtx.fillStyle = '#ffffff';
  rCtx.fillRect(0, 0, rawCrop.width, rawCrop.height);
  rCtx.drawImage(fullCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
  eraseEdgeBleed(rawCrop);

  const margin = 32;
  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = rawCrop.width + margin * 2;
  cropCanvas.height = rawCrop.height + margin * 2;
  const cCtx = cropCanvas.getContext('2d');
  if (!cCtx) {
    fullCanvas.width = 0; rawCrop.width = 0;
    return block.text;
  }
  cCtx.fillStyle = '#ffffff';
  cCtx.fillRect(0, 0, cropCanvas.width, cropCanvas.height);
  cCtx.drawImage(rawCrop, margin, margin);
  preprocessCanvasForOcr(cropCanvas);

  fullCanvas.width = 0; fullCanvas.height = 0;
  rawCrop.width = 0; rawCrop.height = 0;

  try {
    if (!cachedLineWorker || cachedLineLang !== lang) {
      if (cachedLineWorker) {
        await cachedLineWorker.terminate().catch(() => {});
        cachedLineWorker = null;
      }
      const { createWorker } = await import('tesseract.js');
      cachedLineWorker = await createWorker(lang, 1);
      await cachedLineWorker.setParameters({
        tessedit_pageseg_mode: '13' as any,
        user_defined_dpi: '300',
      });
      cachedLineLang = lang;
    }

    const res = await cachedLineWorker.recognize(cropCanvas, {}, { text: true, blocks: true });
    const lines = extractLinesFromTesseractData(res?.data || {});
    let bestRaw = String(res?.data?.text || '');
    if (lines.length > 0) {
      // Pick ONLY the single best line so duplicate OCR lines are never merged
      lines.sort((a, b) => b.text.length * (b.confidence || 50) - a.text.length * (a.confidence || 50));
      bestRaw = lines[0].text;
    }
    const cleaned = cleanSingleLineOcrOutput(bestRaw);
    return cleaned || block.text;
  } catch (err) {
    if (cachedLineWorker) {
      await cachedLineWorker.terminate().catch(() => {});
      cachedLineWorker = null;
    }
    throw err;
  } finally {
    cropCanvas.width = 0;
    cropCanvas.height = 0;
  }
}