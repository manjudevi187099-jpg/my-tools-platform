import type { SavedAsset } from './overlayTypes';

const DB_NAME = 'dhamaka_smart_pdf_assets_v1';
const STORE_NAME = 'assets';
const LS_FALLBACK_KEY = 'dhamaka_pdf_saved_assets_fallback_v1';

function openAssetsDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function readFallback(): SavedAsset[] {
  try {
    const raw = window.localStorage.getItem(LS_FALLBACK_KEY);
    return raw ? (JSON.parse(raw) as SavedAsset[]) : [];
  } catch {
    return [];
  }
}

function writeFallback(items: SavedAsset[]) {
  try {
    window.localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(items.slice(0, 12)));
  } catch {
    // ignore quota error
  }
}

export async function listSavedAssets(): Promise<SavedAsset[]> {
  const db = await openAssetsDb();
  if (!db) return readFallback().sort((a, b) => b.createdAt - a.createdAt);

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const rows = (req.result as SavedAsset[]) || [];
        rows.sort((a, b) => b.createdAt - a.createdAt);
        resolve(rows);
      };
      req.onerror = () => resolve(readFallback());
    } catch {
      resolve(readFallback());
    }
  });
}

export async function saveAssetToLocal(asset: SavedAsset): Promise<SavedAsset[]> {
  const db = await openAssetsDb();
  if (!db) {
    const next = [asset, ...readFallback().filter((a) => a.id !== asset.id)];
    writeFallback(next);
    return next;
  }

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(asset);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
  return listSavedAssets();
}

export async function deleteSavedAsset(id: string): Promise<SavedAsset[]> {
  const db = await openAssetsDb();
  if (!db) {
    const next = readFallback().filter((a) => a.id !== id);
    writeFallback(next);
    return next;
  }

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
  return listSavedAssets();
}

export function buildStampDataUrl(opts: {
  text: string;
  subText?: string;
  color: string;
  style: 'box' | 'double' | 'rounded';
}): { dataUrl: string; width: number; height: number } {
  const label = (opts.text || 'DRAFT').trim().toUpperCase();
  const sub = (opts.subText || '').trim();
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return { dataUrl: '', width: 150, height: 56 };

  ctx.font = '900 44px "Noto Sans Devanagari", Arial, sans-serif';
  const textW = Math.ceil(ctx.measureText(label).width);
  ctx.font = '700 18px "Noto Sans Devanagari", Arial, sans-serif';
  const subW = sub ? Math.ceil(ctx.measureText(sub).width) : 0;
  const w = Math.max(240, Math.max(textW, subW) + 76);
  const h = sub ? 116 : 88;
  canvas.width = w;
  canvas.height = h;

  const pad = 8;
  ctx.strokeStyle = opts.color;
  ctx.fillStyle = opts.color;
  ctx.lineWidth = 6;

  const drawBorder = (inset: number, lw: number) => {
    ctx.lineWidth = lw;
    const rx = inset;
    const ry = inset;
    const rw = w - inset * 2;
    const rh = h - inset * 2;
    if (opts.style === 'rounded') {
      const r = 18;
      ctx.beginPath();
      ctx.moveTo(rx + r, ry);
      ctx.arcTo(rx + rw, ry, rx + rw, ry + rh, r);
      ctx.arcTo(rx + rw, ry + rh, rx, ry + rh, r);
      ctx.arcTo(rx, ry + rh, rx, ry, r);
      ctx.arcTo(rx, ry, rx + rw, ry, r);
      ctx.closePath();
      ctx.stroke();
    } else {
      ctx.strokeRect(rx, ry, rw, rh);
    }
  };

  drawBorder(pad, 6);
  if (opts.style === 'double') {
    drawBorder(pad + 8, 2.5);
  }

  ctx.font = '900 42px "Noto Sans Devanagari", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, w / 2, sub ? h * 0.42 : h * 0.52);

  if (sub) {
    ctx.font = '700 18px "Noto Sans Devanagari", Arial, sans-serif';
    ctx.fillText(sub, w / 2, h * 0.76);
  }

  const outW = Math.min(180, Math.max(110, Math.round(w * 0.46)));
  const outH = Math.max(36, Math.round((outW * h) / w));
  return {
    dataUrl: canvas.toDataURL('image/png'),
    width: outW,
    height: outH,
  };
}

export function removeWhiteBackgroundFromDataUrl(
  dataUrl: string,
  threshold = 232
): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth || img.width;
      c.height = img.naturalHeight || img.height;
      const ctx = c.getContext('2d');
      if (!ctx) return resolve(dataUrl);
      ctx.drawImage(img, 0, 0);
      try {
        const imgData = ctx.getImageData(0, 0, c.width, c.height);
        const d = imgData.data;
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i];
          const g = d[i + 1];
          const b = d[i + 2];
          if (r >= threshold && g >= threshold && b >= threshold) {
            d[i + 3] = 0;
          } else if (r >= threshold - 22 && g >= threshold - 22 && b >= threshold - 22) {
            const avg = (r + g + b) / 3;
            const alphaFactor = Math.max(0, Math.min(1, (threshold - avg) / 22));
            d[i + 3] = Math.round(d[i + 3] * alphaFactor);
          }
        }
        ctx.putImageData(imgData, 0, 0);
        resolve(c.toDataURL('image/png'));
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}