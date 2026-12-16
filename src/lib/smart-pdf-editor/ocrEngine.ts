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

const FAST_TESSDATA_URL = 'https://tessdata.projectnaptha.com/4.0.0_fast';

let cachedPoolLang = '';
let cachedPoolWorkers: any[] = [];
let cachedLineWorker: any = null;
let cachedLineLang = '';

function enhanceTextForOcr(canvas: HTMLCanvasElement, cleanLightBg = true) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width: w, height: h } = canvas;
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  const bins = new Int32Array(16);
  for (let y = 2; y < h - 2; y += 2) {
    for (let x = 2; x < w - 2; x += 2) {
      const i = (y * w + x) * 4;
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      bins[Math.min(15, lum >> 4)]++;
    }
  }
  let topBin = 15;
  for (let b = 0; b < 16; b++) {
    if (bins[b] > bins[topBin]) topBin = b;
  }
  const invert = topBin * 16 + 8 < 130;

  for (let i = 0; i < d.length; i += 4) {
    let gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    if (invert) gray = 255 - gray;
    let out: number;
    if (cleanLightBg && gray >= 218) {
      out = 255;
    } else if (gray < 190) {
      out = Math.max(0, Math.round(gray * 0.72));
    } else {
      out = Math.round(gray);
    }
    d[i] = out;
    d[i + 1] = out;
    d[i + 2] = out;
    d[i + 3] = 255;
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

async function createFastWorker(lang: OcrLang): Promise<any> {
  const { createWorker } = await import('tesseract.js');
  try {
    const w: any = await createWorker(lang, 1, {
      langPath: FAST_TESSDATA_URL,
    });
    await w.setParameters({
      preserve_interword_spaces: '1',
    });
    return w;
  } catch {
    const w: any = await createWorker(lang, 1);
    await w.setParameters({
      preserve_interword_spaces: '1',
    });
    return w;
  }
}

async function getParallelWorkerPool(lang: OcrLang, desiredCount: number): Promise<any[]> {
  if (cachedPoolLang !== lang && cachedPoolWorkers.length > 0) {
    await Promise.all(cachedPoolWorkers.map((w) => w.terminate().catch(() => {})));
    cachedPoolWorkers = [];
  }
  cachedPoolLang = lang;

  const missing = desiredCount - cachedPoolWorkers.length;
  if (missing > 0) {
    const created = await Promise.all(
      Array.from({ length: missing }, () => createFastWorker(lang))
    );
    cachedPoolWorkers = [...cachedPoolWorkers, ...created];
  }
  return cachedPoolWorkers.slice(0, desiredCount);
}

export async function runOcrOnPdfPages(
  pdfDoc: any,
  pageIndices: number[],
  lang: OcrLang,
  onProgress?: (info: OcrProgressInfo) => void,
  onPageDone?: (pageIndex: number, pageBlocks: ExtractedTextBlock[]) => void,
  shouldCancel?: () => boolean
): Promise<OcrRunResult> {
  const total = pageIndices.length;
  if (total === 0) {
    return { blocks: [], avgConfidence: 0, lineCount: 0, lowConfidenceCount: 0 };
  }

  const hwCores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
  const maxWorkers = Math.max(2, Math.min(4, Math.floor(hwCores / 2) || 2));
  const poolSize = Math.min(total, maxWorkers);
  const ocrScale = 1.85;

  onProgress?.({
    pageNumber: 1,
    totalPages: total,
    status: `Fast OCR (${poolSize}x parallel) load ho raha hai...`,
    progress: 8,
  });

  const workers = await getParallelWorkerPool(lang, poolSize);
  const extractedBlocks: ExtractedTextBlock[] = [];
  let confSum = 0;
  let lowConfCount = 0;
  let nextQueueIdx = 0;
  let completedCount = 0;

  // Serialize PDF.js canvas rendering while running Tesseract recognition 100% in parallel
  let renderChain: Promise<void> = Promise.resolve();
  const renderPageForOcr = (pageIndex: number): Promise<HTMLCanvasElement | null> => {
    const task = renderChain.then(async () => {
      if (shouldCancel?.()) return null;
      const page = await pdfDoc.getPage(pageIndex + 1);
      const viewport = page.getViewport({ scale: ocrScale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      enhanceTextForOcr(canvas, false);
      return canvas;
    });
    renderChain = task.then(
      () => undefined,
      () => undefined
    );
    return task;
  };

  const runWorkerLoop = async (worker: any) => {
    while (true) {
      if (shouldCancel?.()) break;
      const qIdx = nextQueueIdx++;
      if (qIdx >= total) break;
      const pageIndex = pageIndices[qIdx];

      onProgress?.({
        pageNumber: Math.min(total, completedCount + 1),
        totalPages: total,
        status: `Parallel OCR (${poolSize}x): Page ${pageIndex + 1} scan ho raha hai (${completedCount}/${total} ready)`,
        progress: Math.max(12, Math.min(96, Math.round(((completedCount + 0.3) / total) * 100))),
      });

      const canvas = await renderPageForOcr(pageIndex);
      if (!canvas || shouldCancel?.()) {
        if (canvas) {
          canvas.width = 0;
          canvas.height = 0;
        }
        break;
      }

      try {
        const res = await worker.recognize(canvas, {}, { text: true, blocks: true });
        const lines = extractLinesFromTesseractData(res?.data || {});
        const pageBlocks: ExtractedTextBlock[] = [];
        const stamp = Date.now();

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

          pageBlocks.push({
            id: `ocr-p${pageIndex + 1}-${idx}-${stamp}`,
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

        extractedBlocks.push(...pageBlocks);
        completedCount++;

        if (!shouldCancel?.()) {
          onPageDone?.(pageIndex, pageBlocks);
          onProgress?.({
            pageNumber: completedCount,
            totalPages: total,
            status:
              completedCount >= total
                ? `All ${total} pages ready!`
                : `Parallel OCR (${poolSize}x): ${completedCount}/${total} pages ready`,
            progress: Math.round((completedCount / total) * 100),
          });
        }
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }
    }
  };

  await Promise.all(workers.map((w) => runWorkerLoop(w)));

  const lineCount = extractedBlocks.length;
  return {
    blocks: extractedBlocks,
    avgConfidence: lineCount > 0 ? Math.round(confSum / lineCount) : 0,
    lineCount,
    lowConfidenceCount: lowConfCount,
  };
}

function eraseTableBordersAndBleed(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width: w, height: h } = canvas;
  if (w < 12 || h < 14) return;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;

  const isDark = (i: number) => d[i] < 190;
  const clearCol = (x: number) => {
    for (let y = 0; y < h; y++) {
      const i = (y * w + x) * 4;
      d[i] = 255; d[i + 1] = 255; d[i + 2] = 255; d[i + 3] = 255;
    }
  };
  const clearRow = (y: number) => {
    const off = y * w * 4;
    for (let x = 0; x < w; x++) {
      const i = off + x * 4;
      d[i] = 255; d[i + 1] = 255; d[i + 2] = 255; d[i + 3] = 255;
    }
  };

  const sideLimit = Math.min(14, Math.floor(w * 0.06));
  const checkAndClearVertBorder = (x: number) => {
    let dark = 0;
    for (let y = 0; y < h; y++) {
      if (isDark((y * w + x) * 4)) dark++;
    }
    if (dark / h >= 0.88) clearCol(x);
  };
  for (let x = 0; x < sideLimit; x++) checkAndClearVertBorder(x);
  for (let x = w - 1; x >= w - sideLimit; x--) checkAndClearVertBorder(x);

  const band = Math.floor(h * 0.25);
  const rowInk = new Int32Array(h);
  for (let y = 0; y < h; y++) {
    let dark = 0;
    const off = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (isDark(off + x * 4)) dark++;
    }
    rowInk[y] = dark;
    if ((y < band || y >= h - band) && dark >= w * 0.65) {
      clearRow(y);
      rowInk[y] = 0;
    }
  }

  const maxBleed = Math.floor(h * 0.22);
  if (rowInk[0] > 0) {
    let gapAt = -1;
    for (let y = 1; y <= maxBleed; y++) {
      if (rowInk[y] === 0) { gapAt = y; break; }
    }
    if (gapAt > 0) {
      for (let y = 0; y < gapAt; y++) clearRow(y);
    }
  }
  if (rowInk[h - 1] > 0) {
    let gapAt = -1;
    for (let y = h - 2; y >= h - 1 - maxBleed; y--) {
      if (rowInk[y] === 0) { gapAt = y; break; }
    }
    if (gapAt > 0) {
      for (let y = h - 1; y > gapAt; y--) clearRow(y);
    }
  }

  ctx.putImageData(img, 0, 0);
}

function normalizeToken(tok: string): string {
  return tok.toLowerCase().replace(/[^a-z0-9\u0900-\u097f]/g, '');
}

function cleanSingleLineOcrOutput(raw: string): string {
  let s = raw.replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim();
  s = s
    .replace(/^[|\u00a6\u2502\[\]]+\s*/, '')
    .replace(/\s*[|\u00a6\u2502\[\]]+$/, '')
    .trim();

  const words = s.split(' ').filter(Boolean);
  if (words.length >= 6) {
    const norm = words.map(normalizeToken);
    const endKey = norm.slice(-2).join(' ');
    if (endKey.length >= 4) {
      let firstEndIdx = -1;
      for (let i = 0; i <= norm.length - 4; i++) {
        if (norm.slice(i, i + 2).join(' ') === endKey) {
          firstEndIdx = i + 2;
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

function preserveCleanAsciiTail(rawPdfText: string, ocrText: string): string {
  if (!rawPdfText || !ocrText) return ocrText;
  const sepRegex = /\s+([-\u2013\u2014\/:])\s+/g;
  let match: RegExpExecArray | null;
  while ((match = sepRegex.exec(rawPdfText)) !== null) {
    const leftRaw = rawPdfText.slice(0, match.index);
    if (!/[\u0900-\u097f\u0000-\u001f\ue000-\uf8ff\ufffd]/.test(leftRaw)) continue;
    const tail = rawPdfText.slice(match.index + match[0].length).trim();
    if (
      tail.length >= 4 &&
      /[A-Za-z0-9]{2,}/.test(tail) &&
      !/[\u0900-\u097f]/.test(tail) &&
      !/[\u0000-\u001f\u007f-\u009f\ue000-\uf8ff\ufffd\u25a0-\u25ff]/.test(tail)
    ) {
      const firstWord = tail.split(/\s+/)[0];
      const fwIdx =
        firstWord.length >= 3
          ? ocrText.toLowerCase().indexOf(firstWord.toLowerCase())
          : -1;
      if (fwIdx > 1) {
        const leftPart = ocrText.slice(0, fwIdx).replace(/[\s\-\u2013\u2014\/:]+$/, '').trim();
        if (leftPart) return `${leftPart}${match[0]}${tail}`;
      }
      break;
    }
  }
  return ocrText;
}

export async function ocrSingleBlockFromPdf(
  pdfDoc: any,
  block: ExtractedTextBlock,
  lang: OcrLang = 'hin+eng'
): Promise<string> {
  const renderScale = 4.0;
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

  const padLeft = 1.8 * renderScale;
  const padRight = 3.0 * renderScale;
  const padTop = 2.6 * renderScale;
  const padBottom = 2.8 * renderScale;
  const sx = Math.max(0, Math.floor(block.x * renderScale - padLeft));
  const sy = Math.max(0, Math.floor(block.y * renderScale - padTop));
  const sw = Math.min(fullCanvas.width - sx, Math.ceil(block.width * renderScale + padLeft + padRight));
  const sh = Math.min(fullCanvas.height - sy, Math.ceil(block.height * renderScale + padTop + padBottom));

  const rawCrop = document.createElement('canvas');
  rawCrop.width = Math.max(32, sw);
  rawCrop.height = Math.max(20, sh);
  const rCtx = rawCrop.getContext('2d');
  if (!rCtx) {
    fullCanvas.width = 0; fullCanvas.height = 0;
    return block.text;
  }
  rCtx.fillStyle = '#ffffff';
  rCtx.fillRect(0, 0, rawCrop.width, rawCrop.height);
  rCtx.drawImage(fullCanvas, sx, sy, sw, sh, 0, 0, sw, sh);

  enhanceTextForOcr(rawCrop, true);
  eraseTableBordersAndBleed(rawCrop);

  const margin = 40;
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
        tessedit_pageseg_mode: '7' as any,
        user_defined_dpi: '300',
        preserve_interword_spaces: '1',
      });
      cachedLineLang = lang;
    }

    const res = await cachedLineWorker.recognize(cropCanvas, {}, { text: true, blocks: true });
    const lines = extractLinesFromTesseractData(res?.data || {});
    let bestRaw = String(res?.data?.text || '');
    if (lines.length > 0) {
      lines.sort((a, b) => b.text.length * (b.confidence || 50) - a.text.length * (a.confidence || 50));
      bestRaw = lines[0].text;
    }
    let cleaned = preserveCleanAsciiTail(block.rawText || '', cleanSingleLineOcrOutput(bestRaw));

    const rawPfx = (block.rawText || '').trim().match(/^(\d+[.)])\s+/);
    if (rawPfx && cleaned && !/^\d+[.)]\s*/.test(cleaned)) {
      cleaned = `${rawPfx[1]} ${cleaned}`;
    }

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