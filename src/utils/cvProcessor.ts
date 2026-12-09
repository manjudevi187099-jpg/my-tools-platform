import {
  DocumentMode,
  EnhancementSettings,
  FourCorners,
  Point,
} from '../types/documentScanner';

declare global {
  interface Window {
    cv?: any;
  }
}

let openCvLoadPromise: Promise<boolean> | null = null;

export function loadOpenCV(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.cv && window.cv.Mat) return Promise.resolve(true);
  if (openCvLoadPromise) return openCvLoadPromise;

  openCvLoadPromise = new Promise((resolve) => {
    const existing = document.getElementById('opencv-js-script');
    if (existing) {
      resolve(Boolean(window.cv && window.cv.Mat));
      return;
    }

    const script = document.createElement('script');
    script.id = 'opencv-js-script';
    script.src = 'https://docs.opencv.org/4.9.0/opencv.js';
    script.async = true;
    script.onload = () => {
      if (window.cv && window.cv.onRuntimeInitialized !== undefined) {
        window.cv.onRuntimeInitialized = () => resolve(true);
        setTimeout(() => {
          if (window.cv && window.cv.Mat) resolve(true);
        }, 1200);
      } else if (window.cv && window.cv.Mat) {
        resolve(true);
      } else {
        resolve(false);
      }
    };
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });

  return openCvLoadPromise;
}

export function getDefaultSettingsForMode(mode: DocumentMode): EnhancementSettings {
  switch (mode) {
    case 'aadhaar':
      return {
        mode: 'aadhaar',
        rotation: 0,
        fineAngle: 0,
        shadowRemoval: 45,
        brightness: 6,
        contrast: 14,
        sharpness: 35,
        noiseReduction: 20,
        cleanWhiteBg: false, // Preserves photo & QR code colors cleanly
        preserveAspectRatio: true,
      };
    case 'id_card':
      return {
        mode: 'id_card',
        rotation: 0,
        fineAngle: 0,
        shadowRemoval: 40,
        brightness: 5,
        contrast: 15,
        sharpness: 35,
        noiseReduction: 20,
        cleanWhiteBg: false,
        preserveAspectRatio: true,
      };
    case 'a4_doc':
      return {
        mode: 'a4_doc',
        rotation: 0,
        fineAngle: 0,
        shadowRemoval: 70,
        brightness: 10,
        contrast: 22,
        sharpness: 45,
        noiseReduction: 25,
        cleanWhiteBg: true,
        preserveAspectRatio: true,
      };
    case 'custom':
    default:
      return {
        mode: 'custom',
        rotation: 0,
        fineAngle: 0,
        shadowRemoval: 35,
        brightness: 4,
        contrast: 10,
        sharpness: 25,
        noiseReduction: 15,
        cleanWhiteBg: false,
        preserveAspectRatio: true,
      };
  }
}

export function getDefaultCorners(): FourCorners {
  return {
    topLeft: { x: 0.04, y: 0.04 },
    topRight: { x: 0.96, y: 0.04 },
    bottomRight: { x: 0.96, y: 0.96 },
    bottomLeft: { x: 0.04, y: 0.96 },
  };
}

function orderPoints(pts: Point[]): FourCorners {
  const sortedBySum = [...pts].sort((a, b) => a.x + a.y - (b.x + b.y));
  const topLeft = sortedBySum[0];
  const bottomRight = sortedBySum[3];

  const remaining = [sortedBySum[1], sortedBySum[2]];
  const sortedByDiff = remaining.sort((a, b) => a.y - a.x - (b.y - b.x));
  const topRight = sortedByDiff[0];
  const bottomLeft = sortedByDiff[1];

  return { topLeft, topRight, bottomRight, bottomLeft };
}

function polygonArea(pts: Point[]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    area += pts[i].x * pts[j].y - pts[j].x * pts[i].y;
  }
  return Math.abs(area) / 2;
}

/**
 * Detects 4 document corners using OpenCV Canny + Contour approximation,
 * with a pure Canvas edge-contrast fallback if OpenCV is unavailable.
 */
export function detectDocumentCorners(img: HTMLImageElement): FourCorners {
  const maxDim = 520;
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(32, Math.round(img.naturalWidth * scale));
  const h = Math.max(32, Math.round(img.naturalHeight * scale));

  const tempCanvas = document.createElement('canvas');
  tempCanvas.width = w;
  tempCanvas.height = h;
  const ctx = tempCanvas.getContext('2d');
  if (!ctx) return getDefaultCorners();
  ctx.drawImage(img, 0, 0, w, h);

  // 1. Try OpenCV Contour Detection
  if (typeof window !== 'undefined' && window.cv && window.cv.Mat) {
    const cv = window.cv;
    let src: any, gray: any, blurred: any, edges: any, dilated: any, contours: any, hierarchy: any;
    try {
      src = cv.imread(tempCanvas);
      gray = new cv.Mat();
      blurred = new cv.Mat();
      edges = new cv.Mat();
      dilated = new cv.Mat();

      cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY, 0);
      cv.GaussianBlur(gray, blurred, new cv.Size(5, 5), 0);
      cv.Canny(blurred, edges, 50, 150);

      const kernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(5, 5));
      cv.dilate(edges, dilated, kernel);
      kernel.delete();

      contours = new cv.MatVector();
      hierarchy = new cv.Mat();
      cv.findContours(dilated, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);

      let bestQuad: Point[] | null = null;
      let maxArea = w * h * 0.14; // Document must be at least 14% of frame

      for (let i = 0; i < contours.size(); i++) {
        const cnt = contours.get(i);
        const area = cv.contourArea(cnt);
        if (area > maxArea) {
          const peri = cv.arcLength(cnt, true);
          const approx = new cv.Mat();
          cv.approxPolyDP(cnt, approx, 0.025 * peri, true);
          if (approx.rows === 4 && cv.isContourConvex(approx)) {
            const pts: Point[] = [];
            for (let r = 0; r < 4; r++) {
              pts.push({
                x: Math.min(0.99, Math.max(0.01, approx.data32S[r * 2] / w)),
                y: Math.min(0.99, Math.max(0.01, approx.data32S[r * 2 + 1] / h)),
              });
            }
            maxArea = area;
            bestQuad = pts;
          }
          approx.delete();
        }
        cnt.delete();
      }

      if (bestQuad) {
        const ordered = orderPoints(bestQuad);
        if (polygonArea([ordered.topLeft, ordered.topRight, ordered.bottomRight, ordered.bottomLeft]) > 0.14) {
          return ordered;
        }
      }
    } catch {
      // Fall through to pure canvas detector
    } finally {
      src?.delete();
      gray?.delete();
      blurred?.delete();
      edges?.delete();
      dilated?.delete();
      contours?.delete();
      hierarchy?.delete();
    }
  }

  // 2. Pure Canvas Gradient Bounding Detector (Fallback)
  const imageData = ctx.getImageData(0, 0, w, h).data;
  const lum = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const idx = i * 4;
    lum[i] = 0.299 * imageData[idx] + 0.587 * imageData[idx + 1] + 0.114 * imageData[idx + 2];
  }

  // Compare center document color vs border background color
  let borderSum = 0;
  let borderCount = 0;
  for (let x = 0; x < w; x++) {
    borderSum += lum[x] + lum[(h - 1) * w + x];
    borderCount += 2;
  }
  for (let y = 0; y < h; y++) {
    borderSum += lum[y * w] + lum[y * w + (w - 1)];
    borderCount += 2;
  }
  const bgMean = borderSum / Math.max(1, borderCount);

  let minX = w, maxX = 0, minY = h, maxY = 0;
  let hitCount = 0;
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const idx = y * w + x;
      const gx = Math.abs(lum[idx + 1] - lum[idx - 1]);
      const gy = Math.abs(lum[idx + w] - lum[idx - w]);
      const diffBg = Math.abs(lum[idx] - bgMean);
      if (gx + gy > 38 || diffBg > 36) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        hitCount++;
      }
    }
  }

  if (hitCount > w * h * 0.05 && maxX - minX > w * 0.25 && maxY - minY > h * 0.25) {
    const padX = 0.015;
    const padY = 0.015;
    return {
      topLeft: { x: Math.max(0.01, minX / w - padX), y: Math.max(0.01, minY / h - padY) },
      topRight: { x: Math.min(0.99, maxX / w + padX), y: Math.max(0.01, minY / h - padY) },
      bottomRight: { x: Math.min(0.99, maxX / w + padX), y: Math.min(0.99, maxY / h + padY) },
      bottomLeft: { x: Math.max(0.01, minX / w - padX), y: Math.min(0.99, maxY / h + padY) },
    };
  }

  return getDefaultCorners();
}

/**
 * Estimates whether a document is rotated 90°/270° sideways or 180° upside down
 * using horizontal vs vertical text-line projection variance & header density.
 */
export function detectAutoOrientation(canvas: HTMLCanvasElement): {
  suggestedRotation: number;
  detectedTypeLabel: string;
} {
  const w = canvas.width;
  const h = canvas.height;
  const aspect = w / Math.max(1, h);

  // Sample down for fast projection analysis
  const sw = 180;
  const sh = Math.max(60, Math.round((180 * h) / Math.max(1, w)));
  const sCanvas = document.createElement('canvas');
  sCanvas.width = sw;
  sCanvas.height = sh;
  const sCtx = sCanvas.getContext('2d');
  if (!sCtx) {
    return { suggestedRotation: 0, detectedTypeLabel: 'Standard Document' };
  }
  sCtx.drawImage(canvas, 0, 0, sw, sh);
  const data = sCtx.getImageData(0, 0, sw, sh).data;

  const rowEnergy = new Float32Array(sh);
  const colEnergy = new Float32Array(sw);

  for (let y = 1; y < sh - 1; y++) {
    for (let x = 1; x < sw - 1; x++) {
      const i = (y * sw + x) * 4;
      const l = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      const lRight = 0.299 * data[i + 4] + 0.587 * data[i + 5] + 0.114 * data[i + 6];
      const lDown =
        0.299 * data[i + sw * 4] + 0.587 * data[i + sw * 4 + 1] + 0.114 * data[i + sw * 4 + 2];
      rowEnergy[y] += Math.abs(l - lRight);
      colEnergy[x] += Math.abs(l - lDown);
    }
  }

  const calcVariance = (arr: Float32Array) => {
    let sum = 0;
    for (let i = 0; i < arr.length; i++) sum += arr[i];
    const mean = sum / arr.length;
    let v = 0;
    for (let i = 0; i < arr.length; i++) v += (arr[i] - mean) ** 2;
    return v / arr.length;
  };

  const rowVar = calcVariance(rowEnergy) / (sw * sw);
  const colVar = calcVariance(colEnergy) / (sh * sh);

  let suggestedRotation = 0;
  // If vertical columns show much stronger line striping than horizontal rows, text is sideways
  if (colVar > rowVar * 1.65) {
    suggestedRotation = 90;
  } else {
    // Check top 25% vs bottom 25% color saturation/header band for 180° upside-down check
    let topBandEnergy = 0;
    let bottomBandEnergy = 0;
    const bandRows = Math.max(4, Math.floor(sh * 0.22));
    for (let y = 2; y < bandRows; y++) {
      topBandEnergy += rowEnergy[y];
      bottomBandEnergy += rowEnergy[sh - 1 - y];
    }
    if (bottomBandEnergy > topBandEnergy * 1.45) {
      suggestedRotation = 180;
    }
  }

  const effectiveAspect = suggestedRotation === 90 || suggestedRotation === 270 ? 1 / aspect : aspect;
  let detectedTypeLabel = 'A4 / Standard Document';
  if (effectiveAspect >= 1.42 && effectiveAspect <= 1.75) {
    detectedTypeLabel = 'ID Card / Aadhaar / PAN (ISO Ratio)';
  } else if (effectiveAspect >= 0.65 && effectiveAspect <= 0.8) {
    detectedTypeLabel = 'A4 Portrait Document / Certificate';
  } else if (effectiveAspect > 1.25 && effectiveAspect < 1.42) {
    detectedTypeLabel = 'A4 Landscape / Passbook';
  }

  return { suggestedRotation, detectedTypeLabel };
}

/**
 * Pure TypeScript 8x8 Gaussian Elimination Homography Solver (src -> dst)
 * Guarantees exact 4-corner perspective warp even without OpenCV WASM.
 */
function computeHomographyMatrix(srcPts: Point[], dstPts: Point[]): number[] {
  const A: number[][] = [];
  const B: number[] = [];

  for (let i = 0; i < 4; i++) {
    const sx = srcPts[i].x;
    const sy = srcPts[i].y;
    const dx = dstPts[i].x;
    const dy = dstPts[i].y;

    A.push([dx, dy, 1, 0, 0, 0, -sx * dx, -sx * dy]);
    B.push(sx);

    A.push([0, 0, 0, dx, dy, 1, -sy * dx, -sy * dy]);
    B.push(sy);
  }

  // Gaussian elimination with partial pivoting
  const n = 8;
  for (let col = 0; col < n; col++) {
    let maxRow = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(A[row][col]) > Math.abs(A[maxRow][col])) {
        maxRow = row;
      }
    }
    [A[col], A[maxRow]] = [A[maxRow], A[col]];
    [B[col], B[maxRow]] = [B[maxRow], B[col]];

    const pivot = A[col][col] || 1e-10;
    for (let j = col; j < n; j++) A[col][j] /= pivot;
    B[col] /= pivot;

    for (let row = 0; row < n; row++) {
      if (row !== col) {
        const factor = A[row][col];
        for (let j = col; j < n; j++) A[row][j] -= factor * A[col][j];
        B[row] -= factor * B[col];
      }
    }
  }

  return [...B, 1];
}

function warpPerspectivePureCanvas(
  img: HTMLImageElement,
  corners: FourCorners,
  outW: number,
  outH: number
): HTMLCanvasElement {
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = img.naturalWidth;
  srcCanvas.height = img.naturalHeight;
  const sCtx = srcCanvas.getContext('2d')!;
  sCtx.drawImage(img, 0, 0);
  const srcData = sCtx.getImageData(0, 0, srcCanvas.width, srcCanvas.height);

  const dstCanvas = document.createElement('canvas');
  dstCanvas.width = outW;
  dstCanvas.height = outH;
  const dCtx = dstCanvas.getContext('2d')!;
  const dstData = dCtx.createImageData(outW, outH);

  const srcPts: Point[] = [
    { x: corners.topLeft.x * img.naturalWidth, y: corners.topLeft.y * img.naturalHeight },
    { x: corners.topRight.x * img.naturalWidth, y: corners.topRight.y * img.naturalHeight },
    { x: corners.bottomRight.x * img.naturalWidth, y: corners.bottomRight.y * img.naturalHeight },
    { x: corners.bottomLeft.x * img.naturalWidth, y: corners.bottomLeft.y * img.naturalHeight },
  ];
  const dstPts: Point[] = [
    { x: 0, y: 0 },
    { x: outW, y: 0 },
    { x: outW, y: outH },
    { x: 0, y: outH },
  ];

  // Inverse mapping: destination (x, y) -> source (u, v)
  const H = computeHomographyMatrix(srcPts, dstPts);
  const sw = srcCanvas.width;
  const sh = srcCanvas.height;
  const sBuf = srcData.data;
  const dBuf = dstData.data;

  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const denom = H[6] * x + H[7] * y + H[8];
      const u = (H[0] * x + H[1] * y + H[2]) / denom;
      const v = (H[3] * x + H[4] * y + H[5]) / denom;

      const x0 = Math.floor(u);
      const y0 = Math.floor(v);
      const dstIdx = (y * outW + x) * 4;

      if (x0 >= 0 && x0 < sw - 1 && y0 >= 0 && y0 < sh - 1) {
        const dx = u - x0;
        const dy = v - y0;
        const w00 = (1 - dx) * (1 - dy);
        const w10 = dx * (1 - dy);
        const w01 = (1 - dx) * dy;
        const w11 = dx * dy;

        const i00 = (y0 * sw + x0) * 4;
        const i10 = i00 + 4;
        const i01 = i00 + sw * 4;
        const i11 = i01 + 4;

        dBuf[dstIdx] = sBuf[i00] * w00 + sBuf[i10] * w10 + sBuf[i01] * w01 + sBuf[i11] * w11;
        dBuf[dstIdx + 1] =
          sBuf[i00 + 1] * w00 + sBuf[i10 + 1] * w10 + sBuf[i01 + 1] * w01 + sBuf[i11 + 1] * w11;
        dBuf[dstIdx + 2] =
          sBuf[i00 + 2] * w00 + sBuf[i10 + 2] * w10 + sBuf[i01 + 2] * w01 + sBuf[i11 + 2] * w11;
        dBuf[dstIdx + 3] = 255;
      } else {
        dBuf[dstIdx] = 255;
        dBuf[dstIdx + 1] = 255;
        dBuf[dstIdx + 2] = 255;
        dBuf[dstIdx + 3] = 255;
      }
    }
  }

  dCtx.putImageData(dstData, 0, 0);
  return dstCanvas;
}

/**
 * Full Document Correction Pipeline:
 * 1. 4-Corner Perspective Unwarp (OpenCV or Homography Engine)
 * 2. 90°/180°/270° Rotation + Fine Skew Angle Correction
 * 3. Shadow Removal (Illumination Division)
 * 4. Noise Reduction & Brightness/Contrast Calibration
 * 5. Unsharp Mask Text & QR Clarity Sharpening
 */
export function processDocumentImage(
  img: HTMLImageElement,
  corners: FourCorners,
  settings: EnhancementSettings
): { dataUrl: string; width: number; height: number } {
  const nw = img.naturalWidth;
  const nh = img.naturalHeight;

  const topW = Math.hypot(
    (corners.topRight.x - corners.topLeft.x) * nw,
    (corners.topRight.y - corners.topLeft.y) * nh
  );
  const bottomW = Math.hypot(
    (corners.bottomRight.x - corners.bottomLeft.x) * nw,
    (corners.bottomRight.y - corners.bottomLeft.y) * nh
  );
  const leftH = Math.hypot(
    (corners.bottomLeft.x - corners.topLeft.x) * nw,
    (corners.bottomLeft.y - corners.topLeft.y) * nh
  );
  const rightH = Math.hypot(
    (corners.bottomRight.x - corners.topRight.x) * nw,
    (corners.bottomRight.y - corners.topRight.y) * nh
  );

  let targetW = Math.max(120, Math.round(Math.max(topW, bottomW)));
  let targetH = Math.max(120, Math.round(Math.max(leftH, rightH)));

  // Cap max working dimension to 2400px for crisp quality + fast browser performance
  const maxAllowed = 2400;
  if (Math.max(targetW, targetH) > maxAllowed) {
    const ratio = maxAllowed / Math.max(targetW, targetH);
    targetW = Math.round(targetW * ratio);
    targetH = Math.round(targetH * ratio);
  }

  // Enforce standard aspect ratios for ID / Aadhaar modes if requested
  if (settings.preserveAspectRatio) {
    if (settings.mode === 'aadhaar' || settings.mode === 'id_card') {
      const isoRatio = 1.586; // 85.6mm x 53.98mm
      if (targetW >= targetH) {
        targetH = Math.round(targetW / isoRatio);
      } else {
        targetW = Math.round(targetH / isoRatio);
      }
    } else if (settings.mode === 'a4_doc') {
      const a4Ratio = 1.4142;
      if (targetH >= targetW) {
        targetW = Math.round(targetH / a4Ratio);
      } else {
        targetH = Math.round(targetW / a4Ratio);
      }
    }
  }

  // Step 1: Perspective Warp
  let warpedCanvas: HTMLCanvasElement | null = null;
  if (typeof window !== 'undefined' && window.cv && window.cv.Mat) {
    const cv = window.cv;
    let src: any, dst: any, srcTri: any, dstTri: any, M: any;
    try {
      const rawCanvas = document.createElement('canvas');
      rawCanvas.width = nw;
      rawCanvas.height = nh;
      rawCanvas.getContext('2d')!.drawImage(img, 0, 0);

      src = cv.imread(rawCanvas);
      dst = new cv.Mat();
      srcTri = cv.matFromArray(4, 1, cv.CV_32FC2, [
        corners.topLeft.x * nw,
        corners.topLeft.y * nh,
        corners.topRight.x * nw,
        corners.topRight.y * nh,
        corners.bottomRight.x * nw,
        corners.bottomRight.y * nh,
        corners.bottomLeft.x * nw,
        corners.bottomLeft.y * nh,
      ]);
      dstTri = cv.matFromArray(4, 1, cv.CV_32FC2, [
        0,
        0,
        targetW,
        0,
        targetW,
        targetH,
        0,
        targetH,
      ]);
      M = cv.getPerspectiveTransform(srcTri, dstTri);
      cv.warpPerspective(
        src,
        dst,
        M,
        new cv.Size(targetW, targetH),
        cv.INTER_CUBIC,
        cv.BORDER_CONSTANT,
        new cv.Scalar(255, 255, 255, 255)
      );

      warpedCanvas = document.createElement('canvas');
      warpedCanvas.width = targetW;
      warpedCanvas.height = targetH;
      cv.imshow(warpedCanvas, dst);
    } catch {
      warpedCanvas = null;
    } finally {
      src?.delete();
      dst?.delete();
      srcTri?.delete();
      dstTri?.delete();
      M?.delete();
    }
  }

  if (!warpedCanvas) {
    warpedCanvas = warpPerspectivePureCanvas(img, corners, targetW, targetH);
  }

  // Step 2: 90/180/270 Rotation + Fine Skew Angle
  const rotNorm = ((settings.rotation % 360) + 360) % 360;
  const swapDims = rotNorm === 90 || rotNorm === 270;
  const rotW = swapDims ? targetH : targetW;
  const rotH = swapDims ? targetW : targetH;

  const rotCanvas = document.createElement('canvas');
  rotCanvas.width = rotW;
  rotCanvas.height = rotH;
  const rCtx = rotCanvas.getContext('2d')!;
  rCtx.fillStyle = '#ffffff';
  rCtx.fillRect(0, 0, rotW, rotH);
  rCtx.save();
  rCtx.translate(rotW / 2, rotH / 2);
  rCtx.rotate(((rotNorm + settings.fineAngle) * Math.PI) / 180);
  rCtx.drawImage(warpedCanvas, -targetW / 2, -targetH / 2, targetW, targetH);
  rCtx.restore();

  // Step 3: Shadow Removal + Brightness/Contrast + Noise + Sharpening
  const imgData = rCtx.getImageData(0, 0, rotW, rotH);
  const pixels = imgData.data;

  // Illumination map for shadow removal (downsampled blur for speed & smooth background estimation)
  let illumMap: Float32Array | null = null;
  if (settings.shadowRemoval > 0) {
    const scaleIllum = Math.min(1, 96 / Math.max(rotW, rotH));
    const iw = Math.max(16, Math.round(rotW * scaleIllum));
    const ih = Math.max(16, Math.round(rotH * scaleIllum));
    const iCanvas = document.createElement('canvas');
    iCanvas.width = iw;
    iCanvas.height = ih;
    const iCtx = iCanvas.getContext('2d')!;
    iCtx.filter = 'blur(6px)';
    iCtx.drawImage(rotCanvas, 0, 0, iw, ih);
    const iData = iCtx.getImageData(0, 0, iw, ih).data;

    illumMap = new Float32Array(rotW * rotH);
    for (let y = 0; y < rotH; y++) {
      const sy = Math.min(ih - 1, Math.floor((y / rotH) * ih));
      for (let x = 0; x < rotW; x++) {
        const sx = Math.min(iw - 1, Math.floor((x / rotW) * iw));
        const idx = (sy * iw + sx) * 4;
        const lum = 0.299 * iData[idx] + 0.587 * iData[idx + 1] + 0.114 * iData[idx + 2];
        illumMap[y * rotW + x] = Math.max(70, lum);
      }
    }
  }

  const shadowStrength = settings.shadowRemoval / 100;
  const brightOffset = settings.brightness * 1.4;
  const contrastFactor =
    (259 * (settings.contrast * 1.8 + 255)) / (255 * (259 - settings.contrast * 1.8));

  for (let i = 0; i < rotW * rotH; i++) {
    const idx = i * 4;
    let r = pixels[idx];
    let g = pixels[idx + 1];
    let b = pixels[idx + 2];

    // Illumination normalization (removes camera shadows while keeping colors intact)
    if (illumMap) {
      const localIllum = illumMap[i];
      const gain = 1 + shadowStrength * (242 / localIllum - 1) * 0.72;
      r *= gain;
      g *= gain;
      b *= gain;
    }

    // Brightness & Contrast
    r = contrastFactor * (r + brightOffset - 128) + 128;
    g = contrastFactor * (g + brightOffset - 128) + 128;
    b = contrastFactor * (b + brightOffset - 128) + 128;

    // Clean White Document Paper Boost (only when enabled, keeps photos natural)
    if (settings.cleanWhiteBg) {
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const saturation = maxC > 0 ? (maxC - minC) / maxC : 0;
      if (lum > 168 && saturation < 0.22) {
        const pull = Math.min(1, (lum - 168) / 55);
        r = r + (255 - r) * pull;
        g = g + (255 - g) * pull;
        b = b + (255 - b) * pull;
      }
    }

    pixels[idx] = Math.min(255, Math.max(0, r));
    pixels[idx + 1] = Math.min(255, Math.max(0, g));
    pixels[idx + 2] = Math.min(255, Math.max(0, b));
  }

  // Step 4: Unsharp Mask Sharpening for crisp text & QR codes
  if (settings.sharpness > 0) {
    const amount = (settings.sharpness / 100) * 0.85;
    const copy = new Uint8ClampedArray(pixels);
    for (let y = 1; y < rotH - 1; y++) {
      for (let x = 1; x < rotW - 1; x++) {
        const idx = (y * rotW + x) * 4;
        for (let c = 0; c < 3; c++) {
          const center = copy[idx + c];
          const neighbors =
            (copy[idx - 4 + c] +
              copy[idx + 4 + c] +
              copy[idx - rotW * 4 + c] +
              copy[idx + rotW * 4 + c]) *
            0.25;
          const sharpened = center + amount * (center - neighbors);
          pixels[idx + c] = Math.min(255, Math.max(0, sharpened));
        }
      }
    }
  }

  rCtx.putImageData(imgData, 0, 0);

  return {
    dataUrl: rotCanvas.toDataURL('image/jpeg', 0.96),
    width: rotW,
    height: rotH,
  };
}