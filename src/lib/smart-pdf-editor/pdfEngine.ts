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

export async function loadPdfDocument(bytes: Uint8Array) {
  const pdfjs = await getPdfJs();
  try {
    return await pdfjs.getDocument({ data: bytes.slice() }).promise;
  } catch (err: any) {
    if (err?.name === 'PasswordException') {
      throw new Error('Yeh PDF password-protected (encrypted) hai. Pehle password hata kar upload karein.');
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
      const fontSize = Math.max(6, Math.round(Math.hypot(tx[0], tx[1]) || Math.abs(item.height) || 12));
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
      const sameLine =
        prev &&
        Math.abs(prev.y - item.y) <= Math.max(prev.fontSize, item.fontSize) * 0.45 &&
        item.x >= prev.x &&
        item.x - (prev.x + prev.width) <= Math.max(prev.fontSize, item.fontSize) * 1.6 &&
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