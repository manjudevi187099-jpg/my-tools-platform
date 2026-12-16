import { convertKrutiDevOrDevLysToUnicode, looksLikeKrutiOrDevLysText, repairExtractedHindiText } from './hindiFontEngine';
import type {
  CorrectionGuidance,
  DocumentAnalysis,
  EncodingType,
  ExtractedTextBlock,
  PageAnalysis,
} from './types';

let pdfjsCache: any = null;
const activeRenderTasks = new WeakMap<HTMLCanvasElement, any>();

export async function getPdfJs() {
  if (pdfjsCache) return pdfjsCache;
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc =
    'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  pdfjsCache = pdfjs;
  return pdfjs;
}

export async function validatePdfFile(
  file: File
): Promise<{ valid: boolean; error?: string; bytes?: Uint8Array }> {
  if (!file) return { valid: false, error: 'Koi PDF file select nahi ki gayi.' };
  if (file.size === 0) return { valid: false, error: 'Uploaded file khali (0 bytes) hai.' };
  if (file.size > 30 * 1024 * 1024) {
    return { valid: false, error: 'File 30 MB se badi hai. Kripya 30 MB se chhoti PDF upload karein.' };
  }
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const header = String.fromCharCode(...bytes.slice(0, 5));
  if (header !== '%PDF-') {
    return { valid: false, error: 'Yeh valid PDF file nahi hai (PDF header missing).' };
  }
  return { valid: true, bytes };
}

export async function loadPdfDocument(bytes: Uint8Array, password?: string) {
  const pdfjs = await getPdfJs();
  try {
    const opts: Record<string, any> = { data: bytes.slice() };
    if (password) opts.password = password;
    return await pdfjs.getDocument(opts).promise;
  } catch (err: any) {
    if (err?.name === 'PasswordException') {
      const pwErr: any = new Error(
        err?.code === 2
          ? 'Galat password hai. Sahi PDF password daal kar dobara try karein.'
          : 'Yeh PDF password-protected hai. Open karne ke liye password daalein.'
      );
      pwErr.code = err?.code === 2 ? 'INCORRECT_PASSWORD' : 'NEED_PASSWORD';
      throw pwErr;
    }
    throw new Error('PDF load nahi ho saki. File corrupt ya unsupported ho sakti hai.');
  }
}

function detectLegacyFont(fontName: string): 'krutidev' | 'devlys' | undefined {
  const lower = fontName.toLowerCase();
  if (lower.includes('kruti') || lower.includes('krdev') || lower.includes('k010')) return 'krutidev';
  if (lower.includes('devlys') || lower.includes('dlys')) return 'devlys';
  return undefined;
}

function looksLikeKrutiHeuristic(text: string): boolean {
  if (/[\u0900-\u097F]/.test(text)) return false;
  const tokens = text.match(/\b(dh|fd|esa|gS|;g|vkSj|dk|ds|ls|us|dks|iz|fu|lf|Hkkjr|fcgkj)\b/g);
  return (tokens?.length || 0) >= 3;
}

function detectRestrictedCredential(fullText: string): CorrectionGuidance | undefined {
  const t = fullText.toLowerCase();
  if (
    t.includes('unique identification authority') ||
    t.includes('uidai') ||
    t.includes('मेरा आधार') ||
    (t.includes('aadhaar') && t.includes('government of india'))
  ) {
    return {
      category: 'Aadhaar Card (UIDAI)',
      portalName: 'myAadhaar Official Portal',
      portalUrl: 'https://myaadhaar.uidai.gov.in/',
      note: 'Authenticated government ID alteration allowed nahi hai. Official naam/address update ke liye UIDAI myAadhaar portal use karein.',
    };
  }
  if (
    (t.includes('income tax department') && t.includes('permanent account number')) ||
    t.includes('स्थायी लेखा संख्या')
  ) {
    return {
      category: 'PAN Card (Income Tax Dept)',
      portalName: 'Protean NSDL / UTIITSL PAN Correction',
      portalUrl: 'https://www.onlineservices.nsdl.com/paam/endUserRegisterContact.html',
      note: 'PAN card mein kisi bhi correction ke liye official NSDL/UTIITSL portal par apply karein. Yahan sirf safe annotation/view allowed hai.',
    };
  }
  if (
    t.includes('election commission of india') ||
    t.includes('republic of india') && t.includes('passport') ||
    (t.includes('driving licence') && t.includes('transport department'))
  ) {
    return {
      category: 'Government Identity Credential',
      portalName: 'DigiLocker / Official Govt Portal',
      portalUrl: 'https://www.digilocker.gov.in/',
      note: 'Official government identity document ko direct edit karna allowed nahi hai. Official correction portal use karein.',
    };
  }
  if (
    (t.includes('caste certificate') ||
      t.includes('income certificate') ||
      t.includes('residence certificate') ||
      t.includes('जाति प्रमाण-पत्र') ||
      t.includes('आय प्रमाण-पत्र') ||
      t.includes('निवास प्रमाण-पत्र')) &&
    (t.includes('certificate no') || t.includes('प्रमाण-पत्र संख्या') || t.includes('digitally signed'))
  ) {
    return {
      category: 'Digitally Signed Government Certificate',
      portalName: 'ServicePlus / RTPS Portal',
      portalUrl: 'https://serviceonline.bihar.gov.in/',
      note: 'Digitally signed certificate mein edit karne se QR verification invalid ho jata hai. Sahi certificate ke liye RTPS/ServicePlus par apply karein.',
    };
  }
  return undefined;
}

export async function analyzeAndExtractPdf(
  pdfDoc: any,
  fileName: string,
  fileSizeBytes: number
): Promise<{ analysis: DocumentAnalysis; blocks: ExtractedTextBlock[] }> {
  const pdfjs = await getPdfJs();
  const pages: PageAnalysis[] = [];
  const allBlocks: ExtractedTextBlock[] = [];
  const allFonts = new Set<string>();
  const scannedPages: number[] = [];
  let combinedText = '';
  let hasKruti = false;
  let hasDevLys = false;

  for (let p = 1; p <= pdfDoc.numPages; p++) {
    const page = await pdfDoc.getPage(p);
    const viewport = page.getViewport({ scale: 1 });
    const textContent = await page.getTextContent();
    const styles = (textContent.styles || {}) as Record<string, { fontFamily?: string }>;
    const pageFonts = new Set<string>();
    let pageChars = 0;

    const rawItems: ExtractedTextBlock[] = [];
    let idx = 0;

    for (const item of textContent.items as any[]) {
      if (!('str' in item) || !item.str || !item.str.trim()) continue;
      const str = String(item.str);
      pageChars += str.trim().length;
      combinedText += ' ' + str;

      const styleFont = styles[item.fontName]?.fontFamily || item.fontName || 'sans-serif';
      const fontLabel = `${item.fontName || ''} ${styleFont}`.trim();
      pageFonts.add(styleFont);
      allFonts.add(styleFont);

      const legacy = detectLegacyFont(fontLabel);
      if (legacy === 'krutidev') hasKruti = true;
      if (legacy === 'devlys') hasDevLys = true;

      const tx = pdfjs.Util.transform(viewport.transform, item.transform);
      const rawFontSize = Math.hypot(tx[0], tx[1]) || Math.abs(item.height) || 12;
      const fontSize = Math.max(6, Math.round(rawFontSize * 10) / 10);
      const x = Math.max(0, tx[4]);
      const y = Math.max(0, tx[5] - fontSize * 0.96);
      const width = Math.max(item.width || fontSize * str.length * 0.5, 10);
      const height = Math.max(fontSize * 1.28, 12);

      rawItems.push({
        id: `p${p}-b${idx++}`,
        pageIndex: p - 1,
        rawText: str,
        text: str,
        x,
        y,
        baselineY: tx[5],
        width,
        height,
        fontSize,
        fontName: item.fontName || '',
        fontFamily: styleFont,
        color: '#111827',
        bgColor: '#ffffff',
        bold: /bold|black|heavy/i.test(fontLabel),
        italic: /italic|oblique/i.test(fontLabel),
        underline: false,
        align: 'left',
        isLegacyHindi: Boolean(legacy),
        legacyEncoding: legacy,
        edited: false,
        isUserAdded: false,
        source: 'pdf',
      });
    }

    // Merge spans on the same baseline for clean line-level editing
    const merged: ExtractedTextBlock[] = [];
    for (const item of rawItems) {
      const prev = merged[merged.length - 1];
      if (
        prev &&
        Math.abs(prev.y - item.y) <= 2 &&
        item.x <= prev.x + prev.width - 2 &&
        prev.rawText.trim().endsWith(item.rawText.trim())
      ) {
        continue;
      }
      const prevTrim = prev ? prev.rawText.trim() : '';
      const isLabelBoundary = /[:\-]\s*$/.test(prevTrim) && prevTrim.endsWith(':-');
      const sameLine =
        prev &&
        !isLabelBoundary &&
        prev.fontName === item.fontName &&
        prev.bold === item.bold &&
        Math.abs(prev.fontSize - item.fontSize) <= 1.2 &&
        Math.abs((prev.baselineY ?? prev.y) - (item.baselineY ?? item.y)) <= Math.max(prev.fontSize, item.fontSize) * 0.4 &&
        item.x >= prev.x &&
        item.x - (prev.x + prev.width) <= Math.max(prev.fontSize, item.fontSize) * 1.25 &&
        prev.legacyEncoding === item.legacyEncoding;

      if (sameLine) {
        const gap = item.x - (prev.x + prev.width);
        const spacer = gap > prev.fontSize * 0.18 ? ' ' : '';
        prev.rawText += spacer + item.rawText;
        prev.text += spacer + item.text;
        prev.width = Math.max(prev.width, item.x + item.width - prev.x);
        prev.height = Math.max(prev.height, item.height);
      } else {
        merged.push(item);
      }
    }

    const isScanned = pageChars < 25;
    if (isScanned) scannedPages.push(p);

    for (const blk of merged) {
      blk.text = repairExtractedHindiText(blk.text);
      if (/[\u0900-\u097F]/.test(blk.text)) {
        blk.fontFamily = '"Nirmala UI", "Mangal", "Noto Sans Devanagari", sans-serif';
      }
      if (blk.isLegacyHindi || looksLikeKrutiOrDevLysText(blk.rawText)) {
        blk.isLegacyHindi = true;
        if (!blk.legacyEncoding) blk.legacyEncoding = 'krutidev';
        blk.text = convertKrutiDevOrDevLysToUnicode(blk.rawText);
        blk.fontFamily = '"Noto Sans Devanagari", "Mangal", sans-serif';
      }
    }
    allBlocks.push(...merged);
    pages.push({
      pageIndex: p - 1,
      width: Math.round(viewport.width),
      height: Math.round(viewport.height),
      charCount: pageChars,
      blockCount: merged.length,
      isScanned,
      fonts: Array.from(pageFonts),
    });
  }

  const hasUnicodeHindi = /[\u0900-\u097F]/.test(combinedText);
  const heuristicKruti = !hasUnicodeHindi && !hasKruti && !hasDevLys && looksLikeKrutiHeuristic(combinedText);
  if (heuristicKruti) hasKruti = true;

  const hasEnglish = /[A-Za-z]{3,}/.test(combinedText) && !hasKruti && !hasDevLys;
  const isScannedPdf = scannedPages.length === pdfDoc.numPages;

  let detectedEncoding: EncodingType = 'english';
  if (isScannedPdf) detectedEncoding = 'scanned-image';
  else if (hasKruti) detectedEncoding = 'krutidev';
  else if (hasDevLys) detectedEncoding = 'devlys';
  else if (hasUnicodeHindi && hasEnglish) detectedEncoding = 'mixed-hindi-english';
  else if (hasUnicodeHindi) detectedEncoding = 'unicode-hindi';

  const guidance = detectRestrictedCredential(combinedText);
  const warnings: string[] = [];
  if (isScannedPdf) {
    warnings.push('Yeh Scanned / Image-based PDF hai. Direct text layer nahi mili — Phase 5 mein Hindi+English OCR isse editable banayega.');
  } else if (scannedPages.length > 0) {
    warnings.push(`Page ${scannedPages.join(', ')} scanned image hain; baaki pages mein editable text mila hai.`);
  }
  if (hasKruti || hasDevLys) {
    warnings.push(`Legacy Hindi font (${hasKruti ? 'Kruti Dev' : 'DevLys'}) detect hua hai — Unicode conversion engine isse readable Hindi mein badlega.`);
  }

  return {
    analysis: {
      fileName,
      fileSizeBytes,
      pageCount: pdfDoc.numPages,
      isScannedPdf,
      scannedPages,
      detectedEncoding,
      detectedFonts: Array.from(allFonts).slice(0, 12),
      hasHindi: hasUnicodeHindi || hasKruti || hasDevLys,
      hasEnglish: hasEnglish || /[A-Za-z]{3,}/.test(combinedText),
      isRestrictedCredential: Boolean(guidance),
      correctionGuidance: guidance,
      warnings,
      pages,
    },
    blocks: allBlocks,
  };
}

export async function renderPdfPageToCanvas(
  pdfDoc: any,
  pageIndex: number,
  canvas: HTMLCanvasElement,
  scale: number,
  rotation: number
): Promise<{ width: number; height: number }> {
  const prevTask = activeRenderTasks.get(canvas);
  if (prevTask) {
    try { prevTask.cancel(); } catch {}
  }

  const page = await pdfDoc.getPage(pageIndex + 1);
  const viewport = page.getViewport({ scale, rotation });
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  canvas.width = Math.floor(viewport.width * dpr);
  canvas.height = Math.floor(viewport.height * dpr);
  canvas.style.width = `${Math.floor(viewport.width)}px`;
  canvas.style.height = `${Math.floor(viewport.height)}px`;

  const ctx = canvas.getContext('2d');
  if (!ctx) return { width: viewport.width, height: viewport.height };
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const renderTask = page.render({ canvasContext: ctx, viewport });
  activeRenderTasks.set(canvas, renderTask);
  try {
    await renderTask.promise;
  } catch (err: any) {
    if (err?.name !== 'RenderingCancelledException') throw err;
  }
  return { width: viewport.width, height: viewport.height };
}

export function sampleBgColorFromCanvas(
  canvas: HTMLCanvasElement | null,
  x: number,
  y: number,
  zoom: number
): string {
  if (!canvas) return '#ffffff';
  const ctx = canvas.getContext('2d');
  if (!ctx) return '#ffffff';
  try {
    const dpr = canvas.width / Math.max(1, parseFloat(canvas.style.width) || canvas.width);
    const px = Math.min(canvas.width - 1, Math.max(0, Math.floor(Math.max(0, x * zoom - 2) * dpr)));
    const py = Math.min(canvas.height - 1, Math.max(0, Math.floor(Math.max(0, y * zoom - 2) * dpr)));
    const d = ctx.getImageData(px, py, 1, 1).data;
    if (d[3] < 20) return '#ffffff';
    return `#${[d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  } catch {
    return '#ffffff';
  }
}

export function sampleBlockColorsFromCanvas(
  canvas: HTMLCanvasElement | null,
  x: number,
  y: number,
  width: number,
  height: number,
  zoom: number
): { bgColor: string; textColor: string; isBold: boolean } {
  const fallback = { bgColor: '#ffffff', textColor: '#000000', isBold: false };
  if (!canvas) return fallback;
  const ctx = canvas.getContext('2d');
  if (!ctx) return fallback;
  try {
    const dpr = canvas.width / Math.max(1, parseFloat(canvas.style.width) || canvas.width);
    const x0 = Math.max(0, Math.floor(x * zoom * dpr));
    const y0 = Math.max(0, Math.floor(y * zoom * dpr));
    const rw = Math.max(4, Math.min(canvas.width - x0, Math.ceil(width * zoom * dpr)));
    const rh = Math.max(4, Math.min(canvas.height - y0, Math.ceil(height * zoom * dpr)));
    const d = ctx.getImageData(x0, y0, rw, rh).data;

    const bgBuckets = new Map<number, { r: number; g: number; b: number; n: number }>();
    const padX = rw > 8 ? 2 : 0;
    const padY = rh > 8 ? 2 : 0;
    for (let py = padY; py < rh - padY; py++) {
      for (let px = padX; px < rw - padX; px += 2) {
        const i = (py * rw + px) * 4;
        if (d[i + 3] < 20) continue;
        const key = ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4);
        const cur = bgBuckets.get(key) || { r: 0, g: 0, b: 0, n: 0 };
        cur.r += d[i]; cur.g += d[i + 1]; cur.b += d[i + 2]; cur.n++;
        bgBuckets.set(key, cur);
      }
    }

    let bestBg = { r: 255, g: 255, b: 255, n: 1 };
    bgBuckets.forEach((v) => {
      if (v.n > bestBg.n) bestBg = v;
    });
    const bgR = Math.round(bestBg.r / bestBg.n);
    const bgG = Math.round(bestBg.g / bestBg.n);
    const bgB = Math.round(bestBg.b / bestBg.n);
    const bgLum = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;

    const inks: Array<{ r: number; g: number; b: number; lum: number }> = [];
    const colHasCore = new Uint8Array(rw);
    const coreMask = new Uint8Array(rw * rh);
    let inkTop = rh;
    let inkBot = 0;
    let coreInkCount = 0;

    for (let py = padY; py < rh - padY; py++) {
      for (let px = padX; px < rw - padX; px++) {
        const i = (py * rw + px) * 4;
        if (d[i + 3] < 20) continue;
        const dist = Math.abs(d[i] - bgR) + Math.abs(d[i + 1] - bgG) + Math.abs(d[i + 2] - bgB);
        if (dist < 140) continue;
        const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        inks.push({ r: d[i], g: d[i + 1], b: d[i + 2], lum });
        if (dist >= 380) {
          coreMask[py * rw + px] = 1;
          colHasCore[px] = 1;
          coreInkCount++;
          if (py < inkTop) inkTop = py;
          if (py > inkBot) inkBot = py;
        }
      }
    }

    let txR = bgLum < 128 ? 255 : 0;
    let txG = bgLum < 128 ? 255 : 0;
    let txB = bgLum < 128 ? 255 : 0;

    if (inks.length > 0) {
      inks.sort((a, b) => (bgLum >= 128 ? a.lum - b.lum : b.lum - a.lum));
      const take = Math.max(1, Math.ceil(inks.length * 0.2));
      let sr = 0, sg = 0, sb = 0;
      for (let k = 0; k < take; k++) {
        sr += inks[k].r; sg += inks[k].g; sb += inks[k].b;
      }
      txR = Math.round(sr / take);
      txG = Math.round(sg / take);
      txB = Math.round(sb / take);

      const txLum = 0.299 * txR + 0.587 * txG + 0.114 * txB;
      const sat = Math.max(txR, txG, txB) - Math.min(txR, txG, txB);
      if (bgLum >= 128 && txLum < 72 && sat < 28) {
        txR = 0; txG = 0; txB = 0;
      } else if (bgLum < 128 && txLum > 195 && sat < 28) {
        txR = 255; txG = 255; txB = 255;
      }
    }

    // Measure vertical stem thickness below the Devanagari shirorekha
    let activeCols = 0;
    for (let px = 0; px < rw; px++) if (colHasCore[px]) activeCols++;
    const inkH = inkBot >= inkTop ? inkBot - inkTop + 1 : rh;
    const bodyStart = inkTop + Math.floor(inkH * 0.36);
    const bodyEnd = inkTop + Math.floor(inkH * 0.84);
    const maxStemRun = Math.max(4, Math.floor(inkH * 0.38));

    let runSum = 0;
    let runCount = 0;
    for (let py = bodyStart; py <= bodyEnd && py < rh; py++) {
      let run = 0;
      for (let px = padX; px < rw - padX; px++) {
        if (coreMask[py * rw + px]) {
          run++;
        } else if (run > 0) {
          if (run <= maxStemRun) { runSum += run; runCount++; }
          run = 0;
        }
      }
      if (run > 0 && run <= maxStemRun) { runSum += run; runCount++; }
    }

    const avgStem = runCount > 0 ? runSum / runCount : 0;
    const stemRatio = avgStem / Math.max(8, inkH);
    const coreDensity = coreInkCount / Math.max(1, activeCols * inkH);
    const isBold = activeCols >= 8 && runCount >= 6 && stemRatio >= 0.135 && coreDensity >= 0.27;

    const toHex = (r: number, g: number, b: number) =>
      `#${[r, g, b].map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('')}`;

    return { bgColor: toHex(bgR, bgG, bgB), textColor: toHex(txR, txG, txB), isBold };
  } catch {
    return fallback;
  }
}