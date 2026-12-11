import { jsPDF } from 'jspdf';
import {
  A4LayoutPreset,
  A4PlacedItem,
  OutputSizePreset,
  ScannedDocument,
} from '../types/documentScanner';

export const A4_PORTRAIT_MM = { width: 210, height: 297 };
export const A4_LANDSCAPE_MM = { width: 297, height: 210 };
export const ID_CARD_MM = { width: 85.6, height: 54 };

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

export function triggerDownload(dataUrl: string, filename: string) {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Renders ONE single A4 sheet (e.g., Aadhaar Front+Back, Single, 4-Grid, or Custom)
 * at crisp 250 DPI print quality.
 */
export async function renderA4SheetToDataUrl(
  items: A4PlacedItem[],
  orientation: 'portrait' | 'landscape',
  format: 'image/jpeg' | 'image/png' = 'image/jpeg',
  showBorder: boolean = false
): Promise<string> {
  const pageMm = orientation === 'portrait' ? A4_PORTRAIT_MM : A4_LANDSCAPE_MM;
  const pxPerMm = 9.84; // ~250 DPI
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(pageMm.width * pxPerMm);
  canvas.height = Math.round(pageMm.height * pxPerMm);

  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (const item of items) {
    try {
      const img = await loadImage(item.dataUrl);
      const x = Math.round(item.xMm * pxPerMm);
      const y = Math.round(item.yMm * pxPerMm);
      const w = Math.round(item.widthMm * pxPerMm);
      const h = Math.round(item.heightMm * pxPerMm);
      ctx.drawImage(img, x, y, w, h);

      if (showBorder) {
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 3;
        ctx.strokeRect(x, y, w, h);
      }
    } catch {
      // Skip broken image gracefully
    }
  }

  return format === 'image/png'
    ? canvas.toDataURL('image/png')
    : canvas.toDataURL('image/jpeg', 0.85);
}

/**
 * Renders EACH uploaded document onto its OWN separate A4 sheet (Multi-Page Mode).
 */
export async function renderSeparateA4PagesToDataUrls(
  docs: ScannedDocument[],
  orientation: 'portrait' | 'landscape',
  marginMm: number,
  showBorder: boolean = false
): Promise<string[]> {
  const pageMm = orientation === 'portrait' ? A4_PORTRAIT_MM : A4_LANDSCAPE_MM;
  const availW = Math.max(40, pageMm.width - marginMm * 2);
  const availH = Math.max(40, pageMm.height - marginMm * 2);
  const pages: string[] = [];

  for (const doc of docs) {
    const aspect = doc.correctedWidth / Math.max(1, doc.correctedHeight);
    let w = availW;
    let h = w / aspect;
    if (h > availH) {
      h = availH;
      w = h * aspect;
    }
    const item: A4PlacedItem = {
      uid: doc.id,
      docId: doc.id,
      label: doc.name,
      dataUrl: doc.correctedDataUrl,
      xMm: (pageMm.width - w) / 2,
      yMm: (pageMm.height - h) / 2,
      widthMm: w,
      heightMm: h,
      aspectRatio: aspect,
    };
    const sheetUrl = await renderA4SheetToDataUrl([item], orientation, 'image/jpeg', showBorder);
    pages.push(sheetUrl);
  }

  return pages;
}

/**
 * Dedicated Hidden-Iframe Print Engine:
 * Guarantees strictly 1 page when printing Aadhaar Front+Back on 1 A4,
 * and strictly N pages when printing Separate A4 Pages (Zero extra blank pages).
 */
export function printCleanA4Pages(
  pageDataUrls: string[],
  orientation: 'portrait' | 'landscape'
) {
  if (pageDataUrls.length === 0) return;

  const existingFrame = document.getElementById('dhamaka-hidden-print-frame');
  if (existingFrame) existingFrame.remove();

  const iframe = document.createElement('iframe');
  iframe.id = 'dhamaka-hidden-print-frame';
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const pageW = orientation === 'landscape' ? '297mm' : '210mm';
  // 0.6mm safety margin stops Chrome/Edge from pushing a phantom 2nd blank page
  const pageH = orientation === 'landscape' ? '209.4mm' : '296.4mm';

  const pagesHtml = pageDataUrls
    .map(
      (url, idx) => `
      <div class="print-page">
        <img src="${url}" alt="Page ${idx + 1}" />
      </div>`
    )
    .join('');

  const html = `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>DhamakaTools A4 Print</title>
    <style>
      @page {
        size: A4 ${orientation};
        margin: 0mm;
      }
      * {
        box-sizing: border-box;
        margin: 0;
        padding: 0;
      }
      html, body {
        width: ${pageW};
        background: #ffffff;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      .print-page {
        width: ${pageW};
        height: ${pageH};
        overflow: hidden;
        display: flex;
        align-items: center;
        justify-content: center;
        page-break-after: always;
        break-after: page;
        background: #ffffff;
      }
      .print-page:last-child {
        page-break-after: auto;
        break-after: auto;
      }
      .print-page img {
        width: 100%;
        height: 100%;
        object-fit: contain;
        display: block;
      }
    </style>
  </head>
  <body>
    ${pagesHtml}
  </body>
</html>`;

  const doc = iframe.contentWindow?.document;
  if (!doc) return;
  doc.open();
  doc.write(html);
  doc.close();

  const imgs = Array.from(doc.querySelectorAll('img'));
  let loadedCount = 0;

  const triggerPrint = () => {
    setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => {
        iframe.remove();
      }, 2000);
    }, 150);
  };

  if (imgs.length === 0) {
    triggerPrint();
    return;
  }

  imgs.forEach((img) => {
    if (img.complete) {
      loadedCount++;
      if (loadedCount === imgs.length) triggerPrint();
    } else {
      img.onload = img.onerror = () => {
        loadedCount++;
        if (loadedCount === imgs.length) triggerPrint();
      };
    }
  });
}

/**
 * Generates an exact physical-dimension PDF:
 * - Both Sides on 1 Page -> Strictly 1-page A4 PDF
 * - Separate Pages Mode -> Multi-page A4 PDF (1 page per uploaded document)
 * - ID Card / Original / Custom -> Exact physical size PDF
 */
export async function downloadExactPdf(params: {
  preset: OutputSizePreset;
  a4Layout: A4LayoutPreset;
  items: A4PlacedItem[];
  documents: ScannedDocument[];
  marginMm: number;
  showBorder: boolean;
  singleDataUrl: string;
  singleAspectRatio: number;
  customWidthMm: number;
  customHeightMm: number;
  filename: string;
}) {
  const {
    preset,
    a4Layout,
    items,
    documents,
    marginMm,
    showBorder,
    singleDataUrl,
    singleAspectRatio,
    customWidthMm,
    customHeightMm,
    filename,
  } = params;

  if (preset === 'a4_portrait' || preset === 'a4_landscape') {
    const orient = preset === 'a4_portrait' ? 'portrait' : 'landscape';
    const pageMm = orient === 'portrait' ? A4_PORTRAIT_MM : A4_LANDSCAPE_MM;
    const pdf = new jsPDF({
      orientation: orient,
      unit: 'mm',
      format: 'a4',
      compress: true,
    });

    if (a4Layout === 'separate_pages' && documents.length > 0) {
      const availW = Math.max(40, pageMm.width - marginMm * 2);
      const availH = Math.max(40, pageMm.height - marginMm * 2);

      documents.forEach((doc, index) => {
        if (index > 0) {
          pdf.addPage('a4', orient);
        }
        const aspect = doc.correctedWidth / Math.max(1, doc.correctedHeight);
        let w = availW;
        let h = w / aspect;
        if (h > availH) {
          h = availH;
          w = h * aspect;
        }
        const x = (pageMm.width - w) / 2;
        const y = (pageMm.height - h) / 2;
        pdf.addImage(doc.correctedDataUrl, 'JPEG', x, y, w, h, undefined, 'FAST');
        if (showBorder) {
          pdf.setDrawColor(160, 160, 160);
          pdf.setLineWidth(0.3);
          pdf.rect(x, y, w, h);
        }
      });
    } else {
      for (const item of items) {
        pdf.addImage(
          item.dataUrl,
          'JPEG',
          item.xMm,
          item.yMm,
          item.widthMm,
          item.heightMm,
          undefined,
          'FAST'
        );
        if (showBorder) {
          pdf.setDrawColor(160, 160, 160);
          pdf.setLineWidth(0.3);
          pdf.rect(item.xMm, item.yMm, item.widthMm, item.heightMm);
        }
      }
    }

    pdf.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
    return;
  }

  // ID Card, Original, or Custom Size PDF
  let wMm = customWidthMm;
  let hMm = customHeightMm;
  if (preset === 'id_card') {
    wMm = singleAspectRatio >= 1 ? ID_CARD_MM.width : ID_CARD_MM.height;
    hMm = singleAspectRatio >= 1 ? ID_CARD_MM.height : ID_CARD_MM.width;
  } else if (preset === 'original') {
    wMm = 210;
    hMm = Math.round(210 / Math.max(0.2, singleAspectRatio));
  }

  const pdf = new jsPDF({
    orientation: wMm >= hMm ? 'landscape' : 'portrait',
    unit: 'mm',
    format: [wMm, hMm],
    compress: true,
  });

  pdf.addImage(singleDataUrl, 'JPEG', 0, 0, wMm, hMm, undefined, 'FAST');
  pdf.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}

/**
 * Exports single corrected image as JPEG, JPG, or PNG.
 */
export async function downloadSingleFormattedImage(
  dataUrl: string,
  mimeType: 'image/jpeg' | 'image/png',
  filename: string
) {
  const img = await loadImage(dataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d')!;
  if (mimeType === 'image/jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(img, 0, 0);
  const outUrl =
    mimeType === 'image/png'
      ? canvas.toDataURL('image/png')
      : canvas.toDataURL('image/jpeg', 0.96);
  triggerDownload(outUrl, filename);
}