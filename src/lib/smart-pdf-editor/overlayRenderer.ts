import { PDFDocument, PDFName, PDFString } from 'pdf-lib';
import type { OverlayItem } from './overlayTypes';

function loadHtmlImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export async function drawOverlaysOnCanvas(
  ctx: CanvasRenderingContext2D,
  overlays: OverlayItem[],
  scale: number
) {
  for (const item of overlays) {
    const x = item.x * scale;
    const y = item.y * scale;
    const w = Math.max(4, item.width * scale);
    const h = Math.max(4, item.height * scale);
    const sw = Math.max(1.2, (item.strokeWidth || 2) * scale);

    ctx.save();
    if (item.kind === 'whiteout') {
      ctx.fillStyle = item.fillColor || '#ffffff';
      ctx.fillRect(x, y, w, h);
    } else if (item.kind === 'highlight') {
      ctx.globalAlpha = item.opacity ?? 0.35;
      ctx.fillStyle = item.fillColor || '#fde047';
      ctx.fillRect(x, y, w, h);
    } else if ((item.kind === 'image' || item.kind === 'signature') && item.imageDataUrl) {
      const img = await loadHtmlImage(item.imageDataUrl);
      if (img) {
        const cx = x + w / 2;
        const cy = y + h / 2;
        ctx.globalAlpha = item.opacity ?? 1;
        ctx.translate(cx, cy);
        if (item.rotation) ctx.rotate((item.rotation * Math.PI) / 180);
        if (item.flipX || item.flipY) ctx.scale(item.flipX ? -1 : 1, item.flipY ? -1 : 1);
        const rad = Math.min(w / 2, h / 2, (item.borderRadius || 0) * scale);
        if (rad > 0) {
          ctx.beginPath();
          ctx.moveTo(-w / 2 + rad, -h / 2);
          ctx.arcTo(w / 2, -h / 2, w / 2, h / 2, rad);
          ctx.arcTo(w / 2, h / 2, -w / 2, h / 2, rad);
          ctx.arcTo(-w / 2, h / 2, -w / 2, -h / 2, rad);
          ctx.arcTo(-w / 2, -h / 2, w / 2, -h / 2, rad);
          ctx.closePath();
          ctx.clip();
        }
        ctx.drawImage(img, -w / 2, -h / 2, w, h);
      }
    } else if (item.kind === 'shape') {
      ctx.strokeStyle = item.color || '#1d4ed8';
      ctx.lineWidth = sw;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (item.shapeType === 'circle') {
        ctx.beginPath();
        ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
        if (item.fillColor && item.fillColor !== 'transparent') {
          ctx.fillStyle = item.fillColor;
          ctx.fill();
        }
        ctx.stroke();
      } else if (item.shapeType === 'line' || item.shapeType === 'arrow') {
        const yMid = y + h / 2;
        ctx.beginPath();
        ctx.moveTo(x, yMid);
        ctx.lineTo(x + w, yMid);
        ctx.stroke();
        if (item.shapeType === 'arrow') {
          const head = Math.max(8 * scale, sw * 3.2);
          ctx.fillStyle = item.color || '#1d4ed8';
          ctx.beginPath();
          ctx.moveTo(x + w, yMid);
          ctx.lineTo(x + w - head, yMid - head * 0.55);
          ctx.lineTo(x + w - head, yMid + head * 0.55);
          ctx.closePath();
          ctx.fill();
        }
      } else {
        if (item.fillColor && item.fillColor !== 'transparent') {
          ctx.fillStyle = item.fillColor;
          ctx.fillRect(x, y, w, h);
        }
        ctx.strokeRect(x, y, w, h);
      }
    } else if (item.kind === 'draw' && item.points && item.points.length > 1) {
      ctx.strokeStyle = item.color || '#dc2626';
      ctx.lineWidth = sw;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(item.points[0].x * scale, item.points[0].y * scale);
      for (let i = 1; i < item.points.length; i++) {
        ctx.lineTo(item.points[i].x * scale, item.points[i].y * scale);
      }
      ctx.stroke();
    } else if (item.kind === 'form') {
      ctx.strokeStyle = item.color || '#111827';
      ctx.fillStyle = item.color || '#111827';
      ctx.lineWidth = Math.max(2 * scale, sw);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (item.formType === 'check') {
        ctx.beginPath();
        ctx.moveTo(x + w * 0.18, y + h * 0.55);
        ctx.lineTo(x + w * 0.42, y + h * 0.8);
        ctx.lineTo(x + w * 0.85, y + h * 0.22);
        ctx.stroke();
      } else if (item.formType === 'cross') {
        ctx.beginPath();
        ctx.moveTo(x + w * 0.2, y + h * 0.2);
        ctx.lineTo(x + w * 0.8, y + h * 0.8);
        ctx.moveTo(x + w * 0.8, y + h * 0.2);
        ctx.lineTo(x + w * 0.2, y + h * 0.8);
        ctx.stroke();
      } else if (item.formType === 'dot') {
        ctx.beginPath();
        ctx.arc(x + w / 2, y + h / 2, Math.min(w, h) * 0.34, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = item.fillColor || '#ffffff';
        ctx.fillRect(x, y, w, h);
        ctx.lineWidth = Math.max(1 * scale, 1.2);
        ctx.strokeRect(x, y, w, h);
        if (item.label) {
          const fs = Math.max(9 * scale, Math.min(14 * scale, h * 0.58));
          ctx.fillStyle = item.color || '#111827';
          ctx.font = `500 ${fs}px "Noto Sans Devanagari", Arial, sans-serif`;
          ctx.textBaseline = 'middle';
          ctx.fillText(item.label, x + 5 * scale, y + h / 2, Math.max(10, w - 10 * scale));
        }
      }
    } else if (item.kind === 'link') {
      const txt = item.label || item.url || '';
      if (txt) {
        const fs = Math.max(9 * scale, Math.min(14 * scale, h * 0.62));
        ctx.fillStyle = item.color || '#1d4ed8';
        ctx.font = `600 ${fs}px "Noto Sans Devanagari", Arial, sans-serif`;
        ctx.textBaseline = 'middle';
        ctx.fillText(txt, x + 2 * scale, y + h / 2, Math.max(10, w - 4 * scale));
        const tw = Math.min(w - 4 * scale, ctx.measureText(txt).width);
        ctx.fillRect(x + 2 * scale, y + h / 2 + fs * 0.45, tw, Math.max(1, scale * 0.7));
      }
    }
    ctx.restore();
  }
}

export function attachPdfLinkAnnotations(
  outDoc: PDFDocument,
  page: any,
  overlays: OverlayItem[],
  pageHeightPt: number
) {
  const links = overlays.filter((o) => o.kind === 'link' && o.url && o.url.trim());
  if (links.length === 0) return;
  const ctx = outDoc.context;
  const annotRefs = links.map((lnk) => {
    const rawUrl = lnk.url!.trim();
    const safeUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
    const yBottom = Math.max(0, pageHeightPt - (lnk.y + lnk.height));
    const yTop = Math.min(pageHeightPt, pageHeightPt - lnk.y);
    const annot = ctx.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [lnk.x, yBottom, lnk.x + lnk.width, yTop],
      Border: [0, 0, 0],
      A: {
        Type: 'Action',
        S: 'URI',
        URI: PDFString.of(safeUrl),
      },
    });
    return ctx.register(annot);
  });

  const existing = page.node.lookup(PDFName.of('Annots'));
  if (existing && typeof existing.push === 'function') {
    annotRefs.forEach((r) => existing.push(r));
  } else {
    page.node.set(PDFName.of('Annots'), ctx.obj(annotRefs));
  }
}