import { PDFDocument } from 'pdf-lib';

export async function getPdfPageCount(file: File): Promise<number> {
  try {
    const buf = await file.arrayBuffer();
    const doc = await PDFDocument.load(buf, { ignoreEncryption: true });
    return doc.getPageCount();
  } catch {
    return 0;
  }
}

export function parsePageRange(input: string, maxPages: number): number[] {
  const result = new Set<number>();
  const parts = input.split(',');
  for (const raw of parts) {
    const part = raw.trim();
    if (!part) continue;
    if (part.includes('-')) {
      const [s, e] = part.split('-').map((n) => parseInt(n.trim(), 10));
      if (!isNaN(s) && !isNaN(e)) {
        const start = Math.max(1, Math.min(s, e));
        const end = Math.min(maxPages, Math.max(s, e));
        for (let p = start; p <= end; p++) result.add(p);
      }
    } else {
      const n = parseInt(part, 10);
      if (!isNaN(n) && n >= 1 && n <= maxPages) result.add(n);
    }
  }
  return Array.from(result).sort((a, b) => a - b);
}

export async function extractSelectedPdfPages(file: File, pages1Based: number[]): Promise<Blob> {
  const buf = await file.arrayBuffer();
  const srcDoc = await PDFDocument.load(buf, { ignoreEncryption: true });
  const outDoc = await PDFDocument.create();
  const indices = pages1Based.map((p) => p - 1).filter((i) => i >= 0 && i < srcDoc.getPageCount());
  const copied = await outDoc.copyPages(srcDoc, indices);
  copied.forEach((page) => outDoc.addPage(page));
  const bytes = await outDoc.save();
  return new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
}