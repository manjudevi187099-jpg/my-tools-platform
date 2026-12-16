import { attachPdfLinkAnnotations, drawOverlaysOnCanvas } from './overlayRenderer';
import type { OverlayItem, PageSlot } from './overlayTypes';
import { PDFDocument } from 'pdf-lib';
import { saveAs } from 'file-saver';
import JSZip from 'jszip';
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  UnderlineType,
  WidthType,
} from 'docx';
import type { EditorMode, ExtractedTextBlock } from './types';

function cleanBaseName(fileName: string): string {
  return (fileName || 'document')
    .replace(/\.pdf$/i, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 60);
}

export function parsePageRange(rangeText: string, totalPages: number): number[] {
  const trimmed = (rangeText || '').trim().toLowerCase();
  if (!trimmed || trimmed === 'all') {
    return Array.from({ length: totalPages }, (_, i) => i);
  }
  const set = new Set<number>();
  for (const part of trimmed.split(',')) {
    const seg = part.trim();
    if (!seg) continue;
    if (seg.includes('-')) {
      const [aStr, bStr] = seg.split('-');
      const start = Math.max(1, Math.min(totalPages, Number(aStr) || 1));
      const end = Math.max(1, Math.min(totalPages, Number(bStr) || start));
      const lo = Math.min(start, end);
      const hi = Math.max(start, end);
      for (let p = lo; p <= hi; p++) set.add(p - 1);
    } else {
      const n = Number(seg);
      if (n >= 1 && n <= totalPages) set.add(n - 1);
    }
  }
  return Array.from(set).sort((a, b) => a - b);
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const result: string[] = [];
  for (const rawLine of text.split('\n')) {
    if (!rawLine) {
      result.push('');
      continue;
    }
    const words = rawLine.split(' ');
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth || !current) {
        current = candidate;
      } else {
        result.push(current);
        current = word;
      }
    }
    if (current) result.push(current);
  }
  return result;
}

function hexToRgb(hex: string): [number, number, number] {
  const c = (hex || '#ffffff').replace('#', '');
  if (c.length !== 6) return [255, 255, 255];
  return [
    parseInt(c.slice(0, 2), 16) || 255,
    parseInt(c.slice(2, 4), 16) || 255,
    parseInt(c.slice(4, 6), 16) || 255,
  ];
}

function findSafeRightEdge(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number,
  x: number,
  y: number,
  w: number,
  h: number,
  bgColor: string,
  pageBlocks: ExtractedTextBlock[],
  current: ExtractedTextBlock,
  scale: number
): number {
  let limit = canvasW - 10 * scale;

  // 1. Stop before any next text block on the same horizontal row
  for (const other of pageBlocks) {
    if (other.id === current.id) continue;
    const sameRow = Math.abs(other.y - current.y) <= Math.max(current.height, other.height) * 0.75;
    if (sameRow && other.x > current.x + 8) {
      limit = Math.min(limit, (other.x - 4) * scale);
    }
  }

  // 2. Stop before any vertical table border line to the right on the canvas
  const scanStart = Math.min(canvasW - 1, Math.max(0, Math.floor(x + w + 2)));
  const scanEnd = Math.min(canvasW - 1, Math.floor(limit));
  const yTop = Math.max(0, Math.floor(y + h * 0.15));
  const yBot = Math.min(canvasH - 1, Math.ceil(y + h * 0.85));

  if (scanEnd > scanStart + 4 && yBot > yTop + 3) {
    try {
      const [bgR, bgG, bgB] = hexToRgb(bgColor);
      const sw = scanEnd - scanStart;
      const sh = yBot - yTop;
      const data = ctx.getImageData(scanStart, yTop, sw, sh).data;
      for (let cx = 0; cx < sw; cx++) {
        let diffCount = 0;
        for (let cy = 0; cy < sh; cy++) {
          const i = (cy * sw + cx) * 4;
          const dist = Math.abs(data[i] - bgR) + Math.abs(data[i + 1] - bgG) + Math.abs(data[i + 2] - bgB);
          if (dist >= 70) diffCount++;
        }
        if (diffCount / sh >= 0.72) {
          limit = Math.min(limit, scanStart + cx - 3 * scale);
          break;
        }
      }
    } catch {
      // ignore canvas read errors
    }
  }

  return Math.max(x + w, limit);
}

function findTableBorderBounds(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number,
  x: number,
  w: number,
  baselineY: number,
  fontPx: number,
  bgColor: string,
  pageBlocks: ExtractedTextBlock[],
  current: ExtractedTextBlock,
  scale: number
): { safeLeft: number; safeTop: number; safeBottom: number; hasBottomBorder: boolean } {
  const [bgR, bgG, bgB] = hexToRgb(bgColor);
  const isBorderPx = (r: number, g: number, b: number) =>
    Math.abs(r - bgR) + Math.abs(g - bgG) + Math.abs(b - bgB) >= 75;

  // 1. Protect left vertical table border
  let safeLeft = Math.max(0, x - 0.8 * scale);
  const vTop = Math.max(0, Math.floor(baselineY - fontPx * 1.7));
  const vBot = Math.min(canvasH - 1, Math.ceil(baselineY + fontPx * 0.9));
  const vH = vBot - vTop;
  const vScanL = Math.max(0, Math.floor(x - 4 * scale));
  const vScanR = Math.min(canvasW - 1, Math.ceil(x + 2 * scale));
  if (vH > 6 && vScanR > vScanL) {
    try {
      const vw = vScanR - vScanL;
      const d = ctx.getImageData(vScanL, vTop, vw, vH).data;
      for (let cx = vw - 1; cx >= 0; cx--) {
        let dark = 0;
        for (let cy = 0; cy < vH; cy++) {
          const i = (cy * vw + cx) * 4;
          if (isBorderPx(d[i], d[i + 1], d[i + 2])) dark++;
        }
        if (dark / vH >= 0.78) {
          safeLeft = Math.max(safeLeft, vScanL + cx + 1.5);
          break;
        }
      }
    } catch {}
  }

  // 2. Full Hindi top-matra cleanup zone (never mistakes Devanagari shirorekha for a border)
  const desiredTop = Math.max(0, baselineY - fontPx * 1.32);
  const desiredBottom = Math.min(canvasH - 1, baselineY + fontPx * 0.36);
  let safeTop = desiredTop;
  let safeBottom = desiredBottom;
  let hasBottomBorder = false;

  // Never clip descenders of a real text line directly above
  for (const other of pageBlocks) {
    if (other.id === current.id) continue;
    const otherBase = (other.baselineY ?? other.y + other.fontSize * 0.92) * scale;
    const overlapsX = other.x < current.x + current.width + 20 && other.x + other.width > current.x - 20;
    if (overlapsX && otherBase < baselineY - fontPx * 0.6 && otherBase > baselineY - fontPx * 2.5) {
      safeTop = Math.max(safeTop, otherBase + other.fontSize * scale * 0.22);
    }
  }

  // Detect ONLY solid unbroken horizontal table gridlines (>= 86% dark + no word-space gaps)
  const hScanL = Math.max(0, Math.floor(x - 26 * scale));
  const hScanR = Math.min(canvasW - 1, Math.ceil(x + Math.max(w, fontPx * 4) + 26 * scale));
  const hW = hScanR - hScanL;
  const bandTop = Math.max(0, Math.floor(baselineY - fontPx * 1.55));
  const bandBot = Math.min(canvasH - 1, Math.ceil(baselineY + fontPx * 0.7));
  const bandH = bandBot - bandTop;

  if (hW > 24 && bandH > 6) {
    try {
      const d = ctx.getImageData(hScanL, bandTop, hW, bandH).data;
      const maxAllowedGap = Math.max(3, Math.ceil(scale * 1.4));
      const isSolidHorizBorder = (cy: number) => {
        let dark = 0;
        let gap = 0;
        let maxGap = 0;
        const off = cy * hW * 4;
        for (let cx = 0; cx < hW; cx++) {
          const i = off + cx * 4;
          if (isBorderPx(d[i], d[i + 1], d[i + 2])) {
            dark++;
            gap = 0;
          } else {
            gap++;
            if (gap > maxGap) maxGap = gap;
          }
        }
        return dark / hW >= 0.86 && maxGap <= maxAllowedGap;
      };

      // Scan above the shirorekha zone only
      const midUp = Math.min(bandH - 1, Math.floor(baselineY - fontPx * 0.9) - bandTop);
      for (let cy = midUp; cy >= 0; cy--) {
        if (isSolidHorizBorder(cy)) {
          safeTop = Math.max(safeTop, bandTop + cy + 1.5);
          break;
        }
      }
      const midDown = Math.max(0, Math.ceil(baselineY + fontPx * 0.14) - bandTop);
      for (let cy = midDown; cy < bandH; cy++) {
        if (isSolidHorizBorder(cy)) {
          safeBottom = Math.min(safeBottom, bandTop + cy - 1.5);
          hasBottomBorder = true;
          break;
        }
      }
    } catch {}
  }

  if (safeBottom <= safeTop + 4) {
    safeTop = desiredTop;
    safeBottom = desiredBottom;
  }
  return { safeLeft, safeTop, safeBottom, hasBottomBorder };
}

export async function renderEditedPageToCanvas(
  pdfDoc: any,
  pageIndex: number,
  blocks: ExtractedTextBlock[],
  rotation: number,
  scale = 3.5
): Promise<{ canvas: HTMLCanvasElement; widthPt: number; heightPt: number }> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }
  const page = await pdfDoc.getPage(pageIndex + 1);
  const baseViewport = page.getViewport({ scale: 1, rotation });
  const viewport = page.getViewport({ scale, rotation });

  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context unavailable.');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;

  if (rotation === 0) {
    const pageBlocks = blocks.filter((b) => b.pageIndex === pageIndex);
    const editedBlocks = pageBlocks.filter((b) => b.edited || b.isUserAdded);

    for (const b of editedBlocks) {
      const x = b.x * scale;
      const y = b.y * scale;
      const w = Math.max(b.width * scale, 12 * scale);
      const h = Math.max(b.height * scale, b.fontSize * 1.2 * scale);
      const isSingleLineEdit = !b.isUserAdded && !b.text.includes('\n');
      let fontPx = b.fontSize * scale;
      const exactBaselineY = (b.baselineY ?? b.y + b.fontSize * 0.92) * scale;

      const safeRight = findSafeRightEdge(
        ctx,
        canvas.width,
        canvas.height,
        x,
        y,
        w,
        h,
        b.bgColor || '#ffffff',
        pageBlocks,
        b,
        scale
      );
      const availableW = Math.max(w, safeRight - x);

      ctx.save();
      const buildFont = (px: number) =>
        `${b.italic ? 'italic ' : ''}${b.bold ? '700 ' : '400 '}${px}px ${b.fontFamily}`;
      ctx.font = buildFont(fontPx);

      if (isSingleLineEdit) {
        const { safeLeft, safeTop, safeBottom, hasBottomBorder } = findTableBorderBounds(
          ctx,
          canvas.width,
          canvas.height,
          x,
          w,
          exactBaselineY,
          b.fontSize * scale,
          b.bgColor || '#ffffff',
          pageBlocks,
          b,
          scale
        );

        const hasBlockBelow = pageBlocks.some((other) => {
          if (other.id === b.id) return false;
          const oBase = (other.baselineY ?? other.y + other.fontSize * 0.92) * scale;
          const overlapsX = other.x < b.x + Math.max(b.width, availableW / scale) && other.x + other.width > b.x - 10;
          return overlapsX && oBase > exactBaselineY + fontPx * 0.45 && oBase < exactBaselineY + fontPx * 2.4;
        });

        let measuredW = ctx.measureText(b.text).width;
        const shouldAutoWrap =
          !hasBottomBorder &&
          !hasBlockBelow &&
          b.text.trim().length > 0 &&
          measuredW > availableW * 1.12;

        if (shouldAutoWrap) {
          const wrapped = wrapTextLines(ctx, b.text, Math.max(availableW - 2 * scale, fontPx * 4));
          const lineStep = fontPx * 1.38;
          const totalBottom = Math.min(
            canvas.height - 2,
            exactBaselineY + (wrapped.length - 1) * lineStep + fontPx * 0.36
          );
          const maskW = Math.max(4, safeRight - safeLeft);
          ctx.fillStyle = b.bgColor || '#ffffff';
          ctx.fillRect(safeLeft, safeTop, maskW, Math.max(4, totalBottom - safeTop));

          ctx.fillStyle = b.color || '#000000';
          ctx.textAlign = b.align || 'left';
          ctx.textBaseline = 'alphabetic';
          const drawBoxW = Math.max(w, safeRight - x - 2 * scale);
          const drawX =
            b.align === 'center'
              ? x + drawBoxW / 2
              : b.align === 'right'
                ? x + drawBoxW
                : Math.max(x, safeLeft + 1);

          wrapped.forEach((ln, idx) => {
            const lineBaseY = exactBaselineY + idx * lineStep;
            ctx.fillText(ln, drawX, lineBaseY);
            if (b.underline && ln.trim()) {
              const ulW = ctx.measureText(ln).width;
              const ulX =
                b.align === 'center' ? drawX - ulW / 2 : b.align === 'right' ? drawX - ulW : drawX;
              ctx.fillRect(ulX, lineBaseY + fontPx * 0.12, ulW, Math.max(1, scale * 0.7));
            }
          });
        } else {
          if (b.text.trim() && measuredW > availableW) {
            fontPx = Math.max(5.5 * scale, fontPx * (availableW / measuredW));
            ctx.font = buildFont(fontPx);
            measuredW = ctx.measureText(b.text).width;
          }

          const maskEndX = Math.min(safeRight, Math.max(x + w + 2 * scale, x + measuredW + 3 * scale));
          const maskW = Math.max(4, maskEndX - safeLeft);
          const maskH = Math.max(4, safeBottom - safeTop);

          ctx.fillStyle = b.bgColor || '#ffffff';
          ctx.fillRect(safeLeft, safeTop, maskW, maskH);

          if (b.text.trim()) {
            ctx.fillStyle = b.color || '#000000';
            ctx.textAlign = b.align || 'left';
            ctx.textBaseline = 'alphabetic';
            const drawBoxW = Math.max(w, maskEndX - x - 2 * scale);
            const drawX =
              b.align === 'center'
                ? x + drawBoxW / 2
                : b.align === 'right'
                  ? x + drawBoxW
                  : Math.max(x, safeLeft + 1);
            ctx.fillText(b.text, drawX, exactBaselineY);
            if (b.underline) {
              const ulW = ctx.measureText(b.text).width;
              const ulX =
                b.align === 'center' ? drawX - ulW / 2 : b.align === 'right' ? drawX - ulW : drawX;
              ctx.fillRect(ulX, exactBaselineY + fontPx * 0.12, ulW, Math.max(1, scale * 0.7));
            }
          }
        }
      } else {
        ctx.textBaseline = 'top';
        const lines = wrapTextLines(ctx, b.text, Math.max(w, fontPx * 2));
        const lineHeight = fontPx * 1.25;
        const neededH = Math.max(h, lines.length * lineHeight + 1 * scale);
        const maxLineW = lines.reduce((m, l) => Math.max(m, ctx.measureText(l).width), 0);
        const maskW = Math.min(availableW, Math.max(w + 2, maxLineW + 4));

        ctx.fillStyle = b.bgColor || '#ffffff';
        ctx.fillRect(x, y, maskW, neededH);

        if (b.text.trim()) {
          ctx.fillStyle = b.color || '#000000';
          ctx.textAlign = b.align || 'left';
          const drawBoxW = Math.max(w, maskW - 4);
          const drawX =
            b.align === 'center' ? x + drawBoxW / 2 : b.align === 'right' ? x + drawBoxW : x;
          lines.forEach((line, idx) => {
            const drawY = y + idx * lineHeight;
            ctx.fillText(line, drawX, drawY);
            if (b.underline && line.trim()) {
              const ulW = ctx.measureText(line).width;
              const ulX =
                b.align === 'center' ? drawX - ulW / 2 : b.align === 'right' ? drawX - ulW : drawX;
              ctx.fillRect(ulX, drawY + fontPx * 1.05, ulW, Math.max(1, scale * 0.7));
            }
          });
        }
      }
      ctx.restore();
    }
  }

  return {
    canvas,
    widthPt: baseViewport.width,
    heightPt: baseViewport.height,
  };
}

async function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/png')
  );
  if (!blob) throw new Error('PNG encoding failed.');
  return new Uint8Array(await blob.arrayBuffer());
}

async function canvasToJpegBytes(canvas: HTMLCanvasElement, quality = 0.94): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', quality)
  );
  if (!blob) throw new Error('JPEG encoding failed.');
  return new Uint8Array(await blob.arrayBuffer());
}

async function renderModeBHtmlToA4Canvases(htmlContent: string): Promise<HTMLCanvasElement[]> {
  const html2canvas = (await import('html2canvas-pro')).default;
  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-10000px';
  host.style.top = '0';
  host.style.width = '794px';
  host.style.background = '#ffffff';
  host.style.color = '#111827';
  host.style.padding = '48px';
  host.style.fontFamily = '"Noto Sans Devanagari", "Mangal", Arial, sans-serif';
  host.style.fontSize = '14px';
  host.style.lineHeight = '1.65';
  host.innerHTML = `<style>
    h1{font-size:24px;font-weight:800;margin:0 0 12px;}
    h2{font-size:19px;font-weight:700;margin:14px 0 8px;}
    h3{font-size:15px;font-weight:700;margin:12px 0 6px;color:#475569;}
    p{margin:0 0 8px;}
    ul,ol{margin:0 0 10px 22px;}
    table{border-collapse:collapse;width:100%;margin:12px 0;}
    td,th{border:1px solid #cbd5e1;padding:6px 8px;text-align:left;}
    th{background:#f1f5f9;font-weight:700;}
  </style>${htmlContent}`;

  document.body.appendChild(host);
  try {
    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready;
    }
    const fullCanvas = await html2canvas(host, {
      scale: 2,
      useCORS: true,
      backgroundColor: '#ffffff',
    });

    const pageW = fullCanvas.width;
    const pageH = Math.round(pageW * (841.89 / 595.28)); // A4 ratio
    const pages: HTMLCanvasElement[] = [];

    for (let offsetY = 0; offsetY < fullCanvas.height; offsetY += pageH) {
      const sliceH = Math.min(pageH, fullCanvas.height - offsetY);
      const pageCanvas = document.createElement('canvas');
      pageCanvas.width = pageW;
      pageCanvas.height = pageH;
      const pCtx = pageCanvas.getContext('2d');
      if (!pCtx) continue;
      pCtx.fillStyle = '#ffffff';
      pCtx.fillRect(0, 0, pageW, pageH);
      pCtx.drawImage(fullCanvas, 0, offsetY, pageW, sliceH, 0, 0, pageW, sliceH);
      pages.push(pageCanvas);
    }
    return pages;
  } finally {
    document.body.removeChild(host);
  }
}

async function renderSlotWithOverlaysToCanvas(
  pdfDoc: any,
  slot: PageSlot,
  blocks: ExtractedTextBlock[],
  overlays: OverlayItem[],
  scale = 3.5
): Promise<{ canvas: HTMLCanvasElement; widthPt: number; heightPt: number }> {
  const slotOverlays = overlays.filter((o) => o.pageId === slot.id);

  if (slot.sourcePageIndex === null) {
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      await document.fonts.ready;
    }
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(slot.width * scale);
    canvas.height = Math.floor(slot.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas context unavailable.');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const blankBlocks = blocks.filter(
      (b) => b.pageId === slot.id && (b.edited || b.isUserAdded)
    );
    for (const b of blankBlocks) {
      const x = b.x * scale;
      const y = b.y * scale;
      const w = Math.max(b.width * scale, 12 * scale);
      const fontPx = b.fontSize * scale;
      ctx.save();
      ctx.font = `${b.italic ? 'italic ' : ''}${b.bold ? '700 ' : '400 '}${fontPx}px ${b.fontFamily}`;
      ctx.fillStyle = b.color || '#000000';
      ctx.textAlign = b.align || 'left';
      ctx.textBaseline = 'top';
      const drawX = b.align === 'center' ? x + w / 2 : b.align === 'right' ? x + w : x;
      b.text.split('\n').forEach((ln, idx) => {
        ctx.fillText(ln, drawX, y + idx * fontPx * 1.25);
      });
      ctx.restore();
    }

    if (slotOverlays.length > 0) {
      await drawOverlaysOnCanvas(ctx, slotOverlays, scale);
    }
    return { canvas, widthPt: slot.width, heightPt: slot.height };
  }

  const slotBlocks = blocks.filter((b) =>
    b.pageId ? b.pageId === slot.id : b.pageIndex === slot.sourcePageIndex
  );
  const res = await renderEditedPageToCanvas(
    pdfDoc,
    slot.sourcePageIndex,
    slotBlocks,
    slot.rotation,
    scale
  );
  if (slotOverlays.length > 0 && slot.rotation === 0) {
    const ctx = res.canvas.getContext('2d');
    if (ctx) await drawOverlaysOnCanvas(ctx, slotOverlays, scale);
  }
  return res;
}

export async function exportDocumentAsPdf(params: {
  mode: EditorMode;
  originalBytes: Uint8Array | null;
  pdfDoc: any;
  blocks: ExtractedTextBlock[];
  rotations: Record<number, number>;
  pageIndices: number[];
  richHtml: string;
  fileName: string;
  overlays?: OverlayItem[];
  pageSlots?: PageSlot[];
}) {
  const {
    mode,
    originalBytes,
    pdfDoc,
    blocks,
    rotations,
    pageIndices,
    richHtml,
    fileName,
    overlays = [],
    pageSlots,
  } = params;
  const outDoc = await PDFDocument.create();
  const base = cleanBaseName(fileName);

  if (mode === 'full-text') {
    const a4Canvases = await renderModeBHtmlToA4Canvases(richHtml);
    for (const c of a4Canvases) {
      const jpgBytes = await canvasToJpegBytes(c, 0.94);
      const img = await outDoc.embedJpg(jpgBytes);
      const page = outDoc.addPage([595.28, 841.89]);
      page.drawImage(img, { x: 0, y: 0, width: 595.28, height: 841.89 });
      c.width = 0;
      c.height = 0;
    }
  } else {
    const srcDoc = originalBytes
      ? await PDFDocument.load(originalBytes, { ignoreEncryption: true })
          .then((d) => (d.isEncrypted ? null : d))
          .catch(() => null)
      : null;

    const slotsToExport: PageSlot[] = pageIndices
      .map((idx) => {
        if (pageSlots && pageSlots[idx]) return pageSlots[idx];
        return {
          id: `orig-${idx}`,
          sourcePageIndex: idx,
          width: 595.28,
          height: 841.89,
          rotation: rotations[idx] || 0,
        };
      })
      .filter(Boolean);

    for (const slot of slotsToExport) {
      const slotOverlays = overlays.filter((o) => o.pageId === slot.id);
      const isBlank = slot.sourcePageIndex === null;
      const hasBlockEdits = blocks.some(
        (b) =>
          (b.pageId ? b.pageId === slot.id : b.pageIndex === slot.sourcePageIndex) &&
          (b.edited || b.isUserAdded)
      );
      const hasEdits = isBlank || hasBlockEdits || slotOverlays.length > 0;

      if (
        !hasEdits &&
        slot.rotation === 0 &&
        srcDoc &&
        slot.sourcePageIndex !== null &&
        slot.sourcePageIndex < srcDoc.getPageCount()
      ) {
        const [copied] = await outDoc.copyPages(srcDoc, [slot.sourcePageIndex]);
        outDoc.addPage(copied);
      } else {
        const { canvas, widthPt, heightPt } = await renderSlotWithOverlaysToCanvas(
          pdfDoc,
          slot,
          blocks,
          overlays,
          3.5
        );
        const pngBytes = await canvasToPngBytes(canvas);
        const img =
          pngBytes.byteLength <= 4_500_000
            ? await outDoc.embedPng(pngBytes)
            : await outDoc.embedJpg(await canvasToJpegBytes(canvas, 0.97));
        const page = outDoc.addPage([widthPt, heightPt]);
        page.drawImage(img, { x: 0, y: 0, width: widthPt, height: heightPt });
        attachPdfLinkAnnotations(outDoc, page, slotOverlays, heightPt);
        canvas.width = 0;
        canvas.height = 0;
      }
    }
  }

  const pdfBytes = await outDoc.save();
  saveAs(new Blob([pdfBytes as any], { type: 'application/pdf' }), `${base}_edited.pdf`);
}

export async function exportDocumentAsJpeg(params: {
  mode: EditorMode;
  pdfDoc: any;
  blocks: ExtractedTextBlock[];
  rotations: Record<number, number>;
  pageIndices: number[];
  richHtml: string;
  fileName: string;
  overlays?: OverlayItem[];
  pageSlots?: PageSlot[];
}) {
  const {
    mode,
    pdfDoc,
    blocks,
    rotations,
    pageIndices,
    richHtml,
    fileName,
    overlays = [],
    pageSlots,
  } = params;
  const base = cleanBaseName(fileName);
  const canvases: Array<{ label: string; canvas: HTMLCanvasElement }> = [];

  if (mode === 'full-text') {
    const a4Canvases = await renderModeBHtmlToA4Canvases(richHtml);
    a4Canvases.forEach((c, i) => canvases.push({ label: `${base}_page_${i + 1}.jpg`, canvas: c }));
  } else {
    for (let i = 0; i < pageIndices.length; i++) {
      const idx = pageIndices[i];
      const slot: PageSlot =
        pageSlots && pageSlots[idx]
          ? pageSlots[idx]
          : {
              id: `orig-${idx}`,
              sourcePageIndex: idx,
              width: 595.28,
              height: 841.89,
              rotation: rotations[idx] || 0,
            };
      const { canvas } = await renderSlotWithOverlaysToCanvas(pdfDoc, slot, blocks, overlays, 3.5);
      canvases.push({ label: `${base}_page_${idx + 1}.jpg`, canvas });
    }
  }

  if (canvases.length === 1) {
    const bytes = await canvasToJpegBytes(canvases[0].canvas, 0.95);
    saveAs(new Blob([bytes as any], { type: 'image/jpeg' }), canvases[0].label);
    canvases[0].canvas.width = 0;
    canvases[0].canvas.height = 0;
    return;
  }

  const zip = new JSZip();
  for (const item of canvases) {
    const bytes = await canvasToJpegBytes(item.canvas, 0.94);
    zip.file(item.label, bytes);
    item.canvas.width = 0;
    item.canvas.height = 0;
  }
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  saveAs(zipBlob, `${base}_pages_jpeg.zip`);
}

function parseColorToHex(colorStr?: string): string | undefined {
  if (!colorStr) return undefined;
  const c = colorStr.trim();
  if (c.startsWith('#')) {
    const raw = c.slice(1);
    return raw.length === 6 ? raw.toUpperCase() : undefined;
  }
  const m = c.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/i);
  if (m) {
    return [m[1], m[2], m[3]]
      .map((n) => Number(n).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
  }
  return undefined;
}

function mapAlign(align?: string) {
  if (align === 'center') return AlignmentType.CENTER;
  if (align === 'right') return AlignmentType.RIGHT;
  if (align === 'justify') return AlignmentType.JUSTIFIED;
  return AlignmentType.LEFT;
}

function collectInlineRuns(
  node: Node,
  inherited: { bold?: boolean; italics?: boolean; underline?: boolean; color?: string; size?: number } = {}
): TextRun[] {
  if (node.nodeType === Node.TEXT_NODE) {
    const txt = node.textContent || '';
    if (!txt) return [];
    return [
      new TextRun({
        text: txt,
        bold: inherited.bold,
        italics: inherited.italics,
        underline: inherited.underline ? { type: UnderlineType.SINGLE } : undefined,
        color: inherited.color,
        size: inherited.size || 24,
        font: 'Noto Sans Devanagari',
      }),
    ];
  }

  if (node.nodeType !== Node.ELEMENT_NODE) return [];
  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();
  if (tag === 'br') return [new TextRun({ break: 1 })];

  const nextStyle = { ...inherited };
  if (tag === 'strong' || tag === 'b') nextStyle.bold = true;
  if (tag === 'em' || tag === 'i') nextStyle.italics = true;
  if (tag === 'u') nextStyle.underline = true;
  if (el.style?.color) {
    const hex = parseColorToHex(el.style.color);
    if (hex) nextStyle.color = hex;
  }
  if (el.style?.fontSize) {
    const px = parseFloat(el.style.fontSize);
    if (px > 0) nextStyle.size = Math.round(px * 1.5);
  }

  const runs: TextRun[] = [];
  el.childNodes.forEach((child) => {
    runs.push(...collectInlineRuns(child, nextStyle));
  });
  return runs;
}

function htmlToDocxChildren(html: string): Array<Paragraph | Table> {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html || '<p></p>', 'text/html');
  const out: Array<Paragraph | Table> = [];

  doc.body.childNodes.forEach((node) => {
    if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) {
      out.push(
        new Paragraph({
          children: [new TextRun({ text: node.textContent.trim(), font: 'Noto Sans Devanagari', size: 24 })],
        })
      );
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    const align = mapAlign(el.style?.textAlign);

    if (tag === 'h1' || tag === 'h2' || tag === 'h3') {
      const level =
        tag === 'h1'
          ? HeadingLevel.HEADING_1
          : tag === 'h2'
            ? HeadingLevel.HEADING_2
            : HeadingLevel.HEADING_3;
      const sz = tag === 'h1' ? 36 : tag === 'h2' ? 30 : 26;
      out.push(
        new Paragraph({
          heading: level,
          alignment: align,
          spacing: { before: 160, after: 100 },
          children: collectInlineRuns(el, { bold: true, size: sz }),
        })
      );
    } else if (tag === 'ul' || tag === 'ol') {
      const items = Array.from(el.querySelectorAll(':scope > li'));
      items.forEach((li, idx) => {
        const prefix = tag === 'ol' ? `${idx + 1}. ` : '\u2022 ';
        out.push(
          new Paragraph({
            spacing: { after: 80 },
            children: [
              new TextRun({ text: prefix, bold: true, font: 'Noto Sans Devanagari', size: 24 }),
              ...collectInlineRuns(li),
            ],
          })
        );
      });
    } else if (tag === 'table') {
      const trNodes = Array.from(el.querySelectorAll('tr'));
      if (trNodes.length === 0) return;
      const rows = trNodes.map((tr) => {
        const cells = Array.from(tr.querySelectorAll('th, td')).map((cell) => {
          const isHeader = cell.tagName.toLowerCase() === 'th';
          return new TableCell({
            shading: isHeader ? { type: ShadingType.CLEAR, fill: 'F1F5F9' } : undefined,
            children: [
              new Paragraph({
                children: collectInlineRuns(cell, { bold: isHeader, size: 22 }),
              }),
            ],
          });
        });
        return new TableRow({ children: cells });
      });
      out.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          borders: {
            top: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
            bottom: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
            left: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
            right: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
            insideHorizontal: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
            insideVertical: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
          },
          rows,
        })
      );
    } else {
      const runs = collectInlineRuns(el);
      out.push(
        new Paragraph({
          alignment: align,
          spacing: { after: 100 },
          children: runs.length ? runs : [new TextRun({ text: '' })],
        })
      );
    }
  });

  return out.length ? out : [new Paragraph({ children: [new TextRun({ text: '' })] })];
}

export async function exportDocumentAsDocx(params: {
  mode: EditorMode;
  richHtml: string;
  blocks: ExtractedTextBlock[];
  pageIndices: number[];
  fileName: string;
}) {
  const { mode, richHtml, blocks, pageIndices, fileName } = params;
  const base = cleanBaseName(fileName);
  let children: Array<Paragraph | Table> = [];

  if (mode === 'full-text') {
    children = htmlToDocxChildren(richHtml);
  } else {
    for (const p of pageIndices) {
      const pBlocks = blocks
        .filter((b) => b.pageIndex === p && b.text.trim().length > 0)
        .sort((a, b) => (Math.abs(a.y - b.y) > 6 ? a.y - b.y : a.x - b.x));
      if (pageIndices.length > 1) {
        children.push(
          new Paragraph({
            heading: HeadingLevel.HEADING_3,
            spacing: { before: 200, after: 100 },
            children: [new TextRun({ text: `Page ${p + 1}`, bold: true, font: 'Noto Sans Devanagari', size: 26 })],
          })
        );
      }
      for (const b of pBlocks) {
        children.push(
          new Paragraph({
            alignment: mapAlign(b.align),
            spacing: { after: 80 },
            children: [
              new TextRun({
                text: b.text,
                bold: b.bold,
                italics: b.italic,
                underline: b.underline ? { type: UnderlineType.SINGLE } : undefined,
                color: parseColorToHex(b.color),
                size: Math.max(16, Math.min(64, Math.round(b.fontSize * 2))),
                font: 'Noto Sans Devanagari',
              }),
            ],
          })
        );
      }
    }
    if (children.length === 0) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: 'No editable text found on selected pages.', font: 'Noto Sans Devanagari' })],
        })
      );
    }
  }

  const wordDoc = new Document({
    sections: [{ properties: {}, children }],
  });
  const blob = await Packer.toBlob(wordDoc);
  saveAs(blob, `${base}_editable.docx`);
}