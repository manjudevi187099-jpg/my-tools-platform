import { jsPDF } from 'jspdf';
import { A4PlacedItem, OutputSizePreset } from '../types/documentScanner';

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
 * Renders high-resolution (250 DPI print quality) A4 sheet canvas from placed items.
 */
export async function renderA4SheetToDataUrl(
  items: A4PlacedItem[],
  orientation: 'portrait' | 'landscape',
  format: 'image/jpeg' | 'image/png' = 'image/jpeg'
): Promise<string> {
  const pageMm = orientation === 'portrait' ? A4_PORTRAIT_MM : A4_LANDSCAPE_MM;
  // 250 DPI -> ~9.84 pixels per mm (2067 x 2923 px — crisp print quality without crashing mobile RAM)
  const pxPerMm = 9.84;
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
    } catch {
      // Skip broken image gracefully
    }
  }

  return format === 'image/png'
    ? canvas.toDataURL('image/png')
    : canvas.toDataURL('image/jpeg', 0.95);
}

/**
 * Generates an exact physical-dimension PDF (A4 or Custom mm) using jsPDF.
 */
export async function downloadExactPdf(params: {
  preset: OutputSizePreset;
  items: A4PlacedItem[];
  singleDataUrl: string;
  singleAspectRatio: number;
  customWidthMm: number;
  customHeightMm: number;
  filename: string;
}) {
  const {
    preset,
    items,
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