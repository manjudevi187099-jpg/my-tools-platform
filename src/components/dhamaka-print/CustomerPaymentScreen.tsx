'use client';
import { getPdfPageCount, parsePageRange, extractSelectedPdfPages } from '../../utils/pdfPageTrimmer';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../lib/supabase';
import {
  getAllowedMethodsForShop,
  PaymentMethod,
  PrintOrder,
  PrintShop,
} from '../../types/dhamakaPrint';
import {
  DocumentMode,
  EnhancementSettings,
  FourCorners,
  Point,
} from '../../types/documentScanner';
import {
  detectDocumentCorners,
  getDefaultCorners,
  getDefaultSettingsForMode,
  loadOpenCV,
  processDocumentImage,
} from '../../utils/cvProcessor';

interface Props {
  shop: PrintShop;
  onOrderCreated: () => void;
}

type UploadJobType = 'standard_doc' | 'id_front_back';
type CornerKey = keyof FourCorners;

const A4_W_MM = 210;
const A4_H_MM = 297;

interface EditableImageSlot {
  id: string;
  label: string;
  file: File;
  originalDataUrl: string;
  corners: FourCorners;
  settings: EnhancementSettings;
  correctedDataUrl: string;
  correctedWidth: number;
  correctedHeight: number;
}

interface A4PreviewBox {
  uid: 'front' | 'back';
  label: string;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  aspectRatio: number;
}

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function getSafePrintSettings(mode: DocumentMode): EnhancementSettings {
  const base = getDefaultSettingsForMode(mode);
  return {
    ...base,
    rotation: 0,
    fineAngle: 0,
    // Balanced print-safe defaults so stamps, watermarks & light Hindi text never fade out
    shadowRemoval: 25,
    brightness: 2,
    contrast: 12,
    sharpness: 30,
    cleanWhiteBg: false,
    preserveAspectRatio: false,
  };
}

/**
 * Generates exact 210x297mm print-ready A4 JPEG (1654x2339px @ 200 DPI)
 * matching the customer's exact dragged/resized box positions on the A4 preview.
 */
async function renderFinalA4JpegFromBoxes(
  boxes: A4PreviewBox[],
  front: EditableImageSlot | null,
  back: EditableImageSlot | null,
  showBorder: boolean,
  isBw: boolean
): Promise<string> {
  const W = 1654; // 210mm @ 200 DPI
  const H = 2339; // 297mm @ 200 DPI
  const pxPerMm = W / A4_W_MM;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);

  for (const box of boxes) {
    const slot = box.uid === 'front' ? front : back;
    if (!slot) continue;

    const img = await loadImg(slot.correctedDataUrl);
    const x = Math.round(box.xMm * pxPerMm);
    const y = Math.round(box.yMm * pxPerMm);
    const w = Math.round(box.widthMm * pxPerMm);
    const h = Math.round(box.heightMm * pxPerMm);

    ctx.save();
    if (isBw) {
      ctx.filter = 'grayscale(100%)';
    }
    ctx.drawImage(img, x, y, w, h);
    ctx.restore();

    if (showBorder) {
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 3;
      ctx.strokeRect(x, y, w, h);
    }
  }

  return canvas.toDataURL('image/jpeg', 0.94);
}

export default function CustomerPaymentScreen({ shop, onOrderCreated }: Props) {
  const allowed = getAllowedMethodsForShop(shop);

  const [cvReady, setCvReady] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');

  // Upload & Auto-A4 Editor State
  const [jobType, setJobType] = useState<UploadJobType>('standard_doc');
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState<string | null>(null);
  const [pdfTotalDetectedPages, setPdfTotalDetectedPages] = useState<number>(0);
  const [pdfPageMode, setPdfPageMode] = useState<'all' | 'first' | 'custom'>('all');
  const [pdfCustomRange, setPdfCustomRange] = useState<string>('1');

  useEffect(() => {
    if (!pdfFile || pdfTotalDetectedPages <= 0) return;
    if (pdfPageMode === 'all') setTotalPages(pdfTotalDetectedPages);
    else if (pdfPageMode === 'first') setTotalPages(1);
    else {
      const parsed = parsePageRange(pdfCustomRange, pdfTotalDetectedPages);
      setTotalPages(Math.max(1, parsed.length));
    }
  }, [pdfFile, pdfTotalDetectedPages, pdfPageMode, pdfCustomRange]);
  const [frontItem, setFrontItem] = useState<EditableImageSlot | null>(null);
  const [backItem, setBackItem] = useState<EditableImageSlot | null>(null);
  const [editingSide, setEditingSide] = useState<'front' | 'back'>('front');
  const [showEditorPanel, setShowEditorPanel] = useState<boolean>(false);
  const [showA4Preview, setShowA4Preview] = useState<boolean>(false);
  const [mobileStep, setMobileStep] = useState<1 | 2 | 3>(1);

  useEffect(() => {
    try {
      const n = localStorage.getItem('dp_cust_name');
      const p = localStorage.getItem('dp_cust_phone');
      if (n) setCustomerName(n);
      if (p) setCustomerPhone(p);
    } catch {}
  }, []);

  useEffect(() => {
    try {
      if (customerName.trim()) localStorage.setItem('dp_cust_name', customerName);
      if (customerPhone.trim()) localStorage.setItem('dp_cust_phone', customerPhone);
    } catch {}
  }, [customerName, customerPhone]);

  // Interactive 4-Corner Manual Crop State
  const [draggingCorner, setDraggingCorner] = useState<CornerKey | null>(null);
  const cornerBoxRef = useRef<HTMLDivElement | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Interactive A4 Sheet Drag & Resize State
  const [a4Boxes, setA4Boxes] = useState<A4PreviewBox[]>([]);
  const [selectedBoxUid, setSelectedBoxUid] = useState<'front' | 'back' | null>(null);
  const [freeStretch, setFreeStretch] = useState<boolean>(false);
  const [draggingA4, setDraggingA4] = useState<{
    uid: 'front' | 'back';
    mode: 'move' | 'resize';
    startX: number;
    startY: number;
    origXMm: number;
    origYMm: number;
    origWMm: number;
    origHMm: number;
  } | null>(null);
  const a4PreviewRef = useRef<HTMLDivElement | null>(null);

  // A4 Layout & Print Settings
  const [idArrangement, setIdArrangement] = useState<'side_by_side' | 'top_bottom'>('side_by_side');
  const [showBorder, setShowBorder] = useState<boolean>(true);
  const [isProcessingImg, setIsProcessingImg] = useState<boolean>(false);

  // Live Camera Modal State
  const [cameraTarget, setCameraTarget] = useState<'standard' | 'front' | 'back' | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Pricing & Payment
  const [totalPages, setTotalPages] = useState<number>(1);
  const [colorMode, setColorMode] = useState<'bw' | 'color'>('bw');
  const [copies, setCopies] = useState<number>(1);
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethod>(
    allowed.allowUpiQr
      ? 'upi_qr'
      : allowed.allowCash
      ? 'pay_at_counter'
      : (shop.gateway_provider as PaymentMethod)
  );

  const [submitting, setSubmitting] = useState(false);
  const [activeOrder, setActiveOrder] = useState<PrintOrder | null>(null);
  const [utrInput, setUtrInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const rate = colorMode === 'color' ? shop.color_rate_per_page : shop.bw_rate_per_page;
  const totalAmount = +(totalPages * copies * rate).toFixed(2);

  const activeEditItem = editingSide === 'back' && jobType === 'id_front_back' ? backItem : frontItem;

  useEffect(() => {
    loadOpenCV().then((ready) => setCvReady(ready));
  }, []);

  // Build clean default A4 boxes whenever layout preset or uploaded slots change
  const buildDefaultA4Boxes = useCallback(
    (
      mode: UploadJobType,
      arrangement: 'side_by_side' | 'top_bottom',
      front: EditableImageSlot | null,
      back: EditableImageSlot | null
    ): A4PreviewBox[] => {
      const result: A4PreviewBox[] = [];

      if (mode === 'standard_doc' && front) {
        const margin = 10;
        const maxW = A4_W_MM - margin * 2;
        const maxH = A4_H_MM - margin * 2;
        const aspect = front.correctedWidth / Math.max(1, front.correctedHeight);
        let w = maxW;
        let h = w / aspect;
        if (h > maxH) {
          h = maxH;
          w = h * aspect;
        }
        result.push({
          uid: 'front',
          label: 'Document',
          xMm: Math.round(((A4_W_MM - w) / 2) * 10) / 10,
          yMm: Math.round(((A4_H_MM - h) / 2) * 10) / 10,
          widthMm: Math.round(w * 10) / 10,
          heightMm: Math.round(h * 10) / 10,
          aspectRatio: aspect,
        });
        return result;
      }

      if (mode === 'id_front_back') {
        if (arrangement === 'side_by_side') {
          const cardW = 88;
          const gap = 10;
          const startX = (A4_W_MM - (cardW * 2 + gap)) / 2;
          const startY = 22;

          if (front) {
            const a1 = front.correctedWidth / Math.max(1, front.correctedHeight);
            const h1 = Math.min(110, cardW / a1);
            result.push({
              uid: 'front',
              label: 'Front',
              xMm: Math.round(startX * 10) / 10,
              yMm: startY,
              widthMm: cardW,
              heightMm: Math.round(h1 * 10) / 10,
              aspectRatio: a1,
            });
          }
          if (back) {
            const a2 = back.correctedWidth / Math.max(1, back.correctedHeight);
            const h2 = Math.min(110, cardW / a2);
            result.push({
              uid: 'back',
              label: 'Back',
              xMm: Math.round((startX + cardW + gap) * 10) / 10,
              yMm: startY,
              widthMm: cardW,
              heightMm: Math.round(h2 * 10) / 10,
              aspectRatio: a2,
            });
          }
        } else {
          const cardW = 108;
          const gap = 14;
          const startX = (A4_W_MM - cardW) / 2;
          let currentY = 24;

          if (front) {
            const a1 = front.correctedWidth / Math.max(1, front.correctedHeight);
            const h1 = Math.min(115, cardW / a1);
            result.push({
              uid: 'front',
              label: 'Front',
              xMm: Math.round(startX * 10) / 10,
              yMm: currentY,
              widthMm: cardW,
              heightMm: Math.round(h1 * 10) / 10,
              aspectRatio: a1,
            });
            currentY += h1 + gap;
          }
          if (back) {
            const a2 = back.correctedWidth / Math.max(1, back.correctedHeight);
            const h2 = Math.min(115, cardW / a2);
            result.push({
              uid: 'back',
              label: 'Back',
              xMm: Math.round(startX * 10) / 10,
              yMm: Math.round(currentY * 10) / 10,
              widthMm: cardW,
              heightMm: Math.round(h2 * 10) / 10,
              aspectRatio: a2,
            });
          }
        }
      }

      return result;
    },
    []
  );

  // Sync box dimensions when a new file is added/removed or arrangement changes
  useEffect(() => {
    setA4Boxes(buildDefaultA4Boxes(jobType, idArrangement, frontItem, backItem));
  }, [jobType, idArrangement, frontItem?.id, backItem?.id, buildDefaultA4Boxes]);

  // Keep existing box positions when user rotates or crops an existing image, just update aspect ratio
  useEffect(() => {
    setA4Boxes((prev) =>
      prev.map((box) => {
        const slot = box.uid === 'front' ? frontItem : backItem;
        if (!slot) return box;
        const newAspect = slot.correctedWidth / Math.max(1, slot.correctedHeight);
        if (Math.abs(newAspect - box.aspectRatio) < 0.02) return box;
        let newW = box.widthMm;
        let newH = newW / newAspect;
        if (box.yMm + newH > A4_H_MM - 4) {
          newH = Math.max(25, A4_H_MM - 4 - box.yMm);
          newW = Math.min(A4_W_MM - 4 - box.xMm, newH * newAspect);
        }
        return {
          ...box,
          widthMm: Math.round(newW * 10) / 10,
          heightMm: Math.round(newH * 10) / 10,
          aspectRatio: newAspect,
        };
      })
    );
  }, [
    frontItem?.correctedWidth,
    frontItem?.correctedHeight,
    backItem?.correctedWidth,
    backItem?.correctedHeight,
  ]);

  // Re-run CV processing pipeline on a slot
  const reprocessSlot = useCallback(
    (
      side: 'front' | 'back',
      slot: EditableImageSlot,
      newCorners: FourCorners,
      newSettings: EnhancementSettings,
      immediate = false
    ) => {
      const optimistic: EditableImageSlot = {
        ...slot,
        corners: newCorners,
        settings: newSettings,
      };
      if (side === 'back') setBackItem(optimistic);
      else setFrontItem(optimistic);

      const runProcess = () => {
        const img = new Image();
        img.onload = () => {
          const result = processDocumentImage(img, newCorners, newSettings);
          const updated: EditableImageSlot = {
            ...optimistic,
            correctedDataUrl: result.dataUrl,
            correctedWidth: result.width,
            correctedHeight: result.height,
          };
          if (side === 'back') setBackItem(updated);
          else setFrontItem(updated);
        };
        img.src = slot.originalDataUrl;
      };

      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      if (immediate) {
        runProcess();
      } else {
        debounceTimerRef.current = setTimeout(runProcess, 90);
      }
    },
    []
  );

  // Live poll order status (auto-stops once printed/deleted/rejected)
  useEffect(() => {
    if (!activeOrder) return;
    if (
      activeOrder.print_status === 'completed' ||
      Boolean(activeOrder.document_deleted_at) ||
      activeOrder.payment_status === 'rejected'
    ) {
      return;
    }
    const interval = setInterval(async () => {
      const { data } = await supabase
        .from('print_orders')
        .select('*')
        .eq('id', activeOrder.id)
        .single();
      if (data) {
        setActiveOrder(data as PrintOrder);
        if (
          data.print_status === 'completed' ||
          data.document_deleted_at ||
          data.payment_status === 'rejected'
        ) {
          clearInterval(interval);
        }
      }
    }, 3000);
    return () => clearInterval(interval);
  }, [activeOrder?.id, activeOrder?.print_status, activeOrder?.document_deleted_at, activeOrder?.payment_status]);

  // Delete / Clear Handlers (No browser refresh needed!)
  const handleDeletePdf = () => {
    if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl);
    setPdfFile(null); setPdfTotalDetectedPages(0); setPdfPageMode('all'); setPdfCustomRange('1');
    setPdfPreviewUrl(null);
    setTotalPages(1);
    setErrorMsg(null);
  };

  const handleDeleteSlot = (side: 'front' | 'back') => {
    if (side === 'front') {
      setFrontItem(null);
      if (backItem) setEditingSide('back');
    } else {
      setBackItem(null);
      if (frontItem) setEditingSide('front');
    }
    setSelectedBoxUid(null);
    setErrorMsg(null);
  };

  const handleClearAllUploads = () => {
    if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl);
    setPdfFile(null); setPdfTotalDetectedPages(0); setPdfPageMode('all'); setPdfCustomRange('1');
    setPdfPreviewUrl(null);
    setFrontItem(null);
    setBackItem(null);
    setA4Boxes([]);
    setSelectedBoxUid(null);
    setTotalPages(1);
    setErrorMsg(null);
  };

  // Load uploaded or camera-captured image (NO false 180° auto-flip!)
  const processAndLoadFile = async (
    file: File,
    label: string,
    slotType: 'standard' | 'front' | 'back'
  ) => {
    setErrorMsg(null);

    if (file.type === 'application/pdf') {
      if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl);
      setJobType('standard_doc');
      setFrontItem(null);
      setBackItem(null);
      setA4Boxes([]);
      setPdfFile(file);
      setPdfTotalDetectedPages(0);
      setPdfPageMode('all');
      setPdfCustomRange('1');
      getPdfPageCount(file).then((cnt) => {
        setPdfTotalDetectedPages(cnt);
        if (cnt > 0) setTotalPages(cnt);
      });
      setPdfPreviewUrl(URL.createObjectURL(file));
      return;
    }

    setIsProcessingImg(true);
    try {
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.readAsDataURL(file);
      });

      const img = await loadImg(dataUrl);

      // 1. Auto-detect 4 corners of document
      const detectedCorners = detectDocumentCorners(img);
      const docMode: DocumentMode = slotType === 'standard' ? 'a4_doc' : 'aadhaar';

      // 2. Keep natural 0° orientation (never auto-flip 180° because QR codes at bottom fool orientation heuristics)
      const safeSettings = getSafePrintSettings(docMode);
      const finalResult = processDocumentImage(img, detectedCorners, safeSettings);

      const newSlot: EditableImageSlot = {
        id: `${slotType}_${Date.now()}`,
        label,
        file,
        originalDataUrl: dataUrl,
        corners: detectedCorners,
        settings: safeSettings,
        correctedDataUrl: finalResult.dataUrl,
        correctedWidth: finalResult.width,
        correctedHeight: finalResult.height,
      };

      if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl);
      setPdfFile(null); setPdfTotalDetectedPages(0); setPdfPageMode('all'); setPdfCustomRange('1');
      setPdfPreviewUrl(null);
      setTotalPages(1);
      setShowEditorPanel(false);

      if (slotType === 'back') {
        setBackItem(newSlot);
        setEditingSide('back');
        setSelectedBoxUid('back');
      } else {
        setFrontItem(newSlot);
        setEditingSide('front');
        setSelectedBoxUid('front');
      }
    } finally {
      setIsProcessingImg(false);
    }
  };

  const handleMultiIdSelect = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const arr = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (arr[0]) await processAndLoadFile(arr[0], 'Front Side', 'front');
    if (arr[1]) await processAndLoadFile(arr[1], 'Back Side', 'back');
  };

  // Interactive 4-Corner Manual Crop Pointer Handlers
  const handleCornerPointerMove = (e: React.PointerEvent) => {
    if (!draggingCorner || !cornerBoxRef.current || !activeEditItem) return;
    const rect = cornerBoxRef.current.getBoundingClientRect();
    const nx = Math.min(0.995, Math.max(0.005, (e.clientX - rect.left) / rect.width));
    const ny = Math.min(0.995, Math.max(0.005, (e.clientY - rect.top) / rect.height));

    const updatedCorners: FourCorners = {
      ...activeEditItem.corners,
      [draggingCorner]: { x: nx, y: ny },
    };

    if (editingSide === 'back' && jobType === 'id_front_back') {
      setBackItem((prev) => (prev ? { ...prev, corners: updatedCorners } : prev));
    } else {
      setFrontItem((prev) => (prev ? { ...prev, corners: updatedCorners } : prev));
    }
  };

  const handleCornerPointerUp = () => {
    if (draggingCorner && activeEditItem) {
      const side = editingSide === 'back' && jobType === 'id_front_back' ? 'back' : 'front';
      reprocessSlot(side, activeEditItem, activeEditItem.corners, activeEditItem.settings, true);
    }
    setDraggingCorner(null);
  };

  // Interactive A4 Preview Drag & Resize Handlers ("Page me ghich kar size fit")
  const handleA4PointerMove = (e: React.PointerEvent) => {
    if (!draggingA4 || !a4PreviewRef.current) return;
    const rect = a4PreviewRef.current.getBoundingClientRect();
    const dxMm = ((e.clientX - draggingA4.startX) / rect.width) * A4_W_MM;
    const dyMm = ((e.clientY - draggingA4.startY) / rect.height) * A4_H_MM;

    setA4Boxes((prev) =>
      prev.map((box) => {
        if (box.uid !== draggingA4.uid) return box;

        if (draggingA4.mode === 'move') {
          const nx = Math.min(A4_W_MM - box.widthMm, Math.max(0, draggingA4.origXMm + dxMm));
          const ny = Math.min(A4_H_MM - box.heightMm, Math.max(0, draggingA4.origYMm + dyMm));
          return {
            ...box,
            xMm: Math.round(nx * 10) / 10,
            yMm: Math.round(ny * 10) / 10,
          };
        } else {
          // Resize by dragging bottom-right corner
          let newW = Math.min(A4_W_MM - box.xMm, Math.max(25, draggingA4.origWMm + dxMm));
          let newH: number;

          if (freeStretch) {
            newH = Math.min(A4_H_MM - box.yMm, Math.max(20, draggingA4.origHMm + dyMm));
          } else {
            newH = newW / box.aspectRatio;
            if (box.yMm + newH > A4_H_MM) {
              newH = A4_H_MM - box.yMm;
              newW = newH * box.aspectRatio;
            }
          }

          return {
            ...box,
            widthMm: Math.round(newW * 10) / 10,
            heightMm: Math.round(newH * 10) / 10,
          };
        }
      })
    );
  };

  // Quick A4 Preview Fit / Center / Scale Helpers
  const fitSelectedFullA4 = () => {
    const targetUid = selectedBoxUid || a4Boxes[0]?.uid;
    if (!targetUid) return;
    setA4Boxes((prev) =>
      prev.map((box) => {
        if (box.uid !== targetUid) return box;
        const margin = 8;
        const maxW = A4_W_MM - margin * 2;
        const maxH = A4_H_MM - margin * 2;
        let w = maxW;
        let h = w / box.aspectRatio;
        if (h > maxH) {
          h = maxH;
          w = h * box.aspectRatio;
        }
        return {
          ...box,
          xMm: Math.round(((A4_W_MM - w) / 2) * 10) / 10,
          yMm: Math.round(((A4_H_MM - h) / 2) * 10) / 10,
          widthMm: Math.round(w * 10) / 10,
          heightMm: Math.round(h * 10) / 10,
        };
      })
    );
  };

  const centerSelectedOnA4 = () => {
    const targetUid = selectedBoxUid || a4Boxes[0]?.uid;
    if (!targetUid) return;
    setA4Boxes((prev) =>
      prev.map((box) =>
        box.uid !== targetUid
          ? box
          : {
              ...box,
              xMm: Math.round(((A4_W_MM - box.widthMm) / 2) * 10) / 10,
              yMm: Math.round(((A4_H_MM - box.heightMm) / 2) * 10) / 10,
            }
      )
    );
  };

  const scaleSelectedOnA4 = (deltaMm: number) => {
    const targetUid = selectedBoxUid || a4Boxes[0]?.uid;
    if (!targetUid) return;
    setA4Boxes((prev) =>
      prev.map((box) => {
        if (box.uid !== targetUid) return box;
        let newW = Math.min(A4_W_MM - 4, Math.max(30, box.widthMm + deltaMm));
        let newH = newW / box.aspectRatio;
        if (newH > A4_H_MM - 4) {
          newH = A4_H_MM - 4;
          newW = newH * box.aspectRatio;
        }
        const nx = Math.min(A4_W_MM - newW, Math.max(0, box.xMm - (newW - box.widthMm) / 2));
        const ny = Math.min(A4_H_MM - newH, Math.max(0, box.yMm - (newH - box.heightMm) / 2));
        return {
          ...box,
          xMm: Math.round(nx * 10) / 10,
          yMm: Math.round(ny * 10) / 10,
          widthMm: Math.round(newW * 10) / 10,
          heightMm: Math.round(newH * 10) / 10,
        };
      })
    );
  };

  // 1-Click Auto Crop + Balanced Auto Contrast
  const handleOneClickAutoFix = async () => {
    if (!activeEditItem) return;
    const side = editingSide === 'back' && jobType === 'id_front_back' ? 'back' : 'front';
    const img = await loadImg(activeEditItem.originalDataUrl);
    const autoCorners = detectDocumentCorners(img);
    const autoSettings: EnhancementSettings = {
      ...activeEditItem.settings,
      shadowRemoval: 45,
      brightness: 6,
      contrast: 18,
      sharpness: 40,
      cleanWhiteBg: false,
    };
    reprocessSlot(side, activeEditItem, autoCorners, autoSettings, true);
  };

  const handleResetFullFrame = () => {
    if (!activeEditItem) return;
    const side = editingSide === 'back' && jobType === 'id_front_back' ? 'back' : 'front';
    const fullCorners = getDefaultCorners();
    const resetSettings = getSafePrintSettings(jobType === 'id_front_back' ? 'aadhaar' : 'a4_doc');
    reprocessSlot(side, activeEditItem, fullCorners, resetSettings, true);
  };

  // Live Camera Access
  const openCamera = async (target: 'standard' | 'front' | 'back') => {
    setErrorMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
      streamRef.current = stream;
      setCameraTarget(target);
      setTimeout(() => {
        if (videoRef.current) videoRef.current.srcObject = stream;
      }, 120);
    } catch {
      setErrorMsg(
        'Camera access nahi mila. Mobile browser mein camera permission allow karein ya "Phone Cam" button use karein.'
      );
    }
  };

  const closeCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraTarget(null);
  };

  const capturePhoto = () => {
    const video = videoRef.current;
    if (!video || !cameraTarget) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        if (blob) {
          const captured = new File([blob], `Camera_${cameraTarget}_${Date.now()}.jpg`, {
            type: 'image/jpeg',
          });
          processAndLoadFile(
            captured,
            cameraTarget === 'back' ? 'Back Side' : 'Front Side',
            cameraTarget
          );
        }
        closeCamera();
      },
      'image/jpeg',
      0.94
    );
  };

  // Submit Print-Ready Final A4 Order using exact dragged/resized box layout
  const handleCreateOrder = async () => {
    if (!customerName.trim()) {
      setErrorMsg('Kripya apna naam likhein.');
      return;
    }
    if (!pdfFile && a4Boxes.length === 0) {
      setErrorMsg('Kripya koi document upload karein ya camera se photo khinchein.');
      return;
    }
    if (pdfFile && pdfTotalDetectedPages > 1 && pdfPageMode === 'custom') {
      const validPages = parsePageRange(pdfCustomRange, pdfTotalDetectedPages);
      if (validPages.length === 0) {
        setErrorMsg(`Kripya sahi page number daalein (1 se ${pdfTotalDetectedPages} ke beech, jaise: 1 ya 1-2).`);
        return;
      }
    }
    if (jobType === 'id_front_back' && (!frontItem || !backItem)) {
      setErrorMsg('Aadhaar / ID Mode mein Front aur Back dono photos upload karein.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    try {
      const orderCode = `DP-${Math.floor(100000 + Math.random() * 900000)}`;
      let uploadBlob: Blob | File;
      let uploadFileName: string;

      if (pdfFile) {
        if (pdfTotalDetectedPages > 1 && pdfPageMode !== 'all') {
          const pagesToKeep =
            pdfPageMode === 'first'
              ? [1]
              : parsePageRange(pdfCustomRange, pdfTotalDetectedPages);
          uploadBlob = await extractSelectedPdfPages(pdfFile, pagesToKeep);
          uploadFileName = `${pdfFile.name.replace(/\.pdf$/i, '')}_p${pagesToKeep.join('-')}.pdf`;
        } else {
          uploadBlob = pdfFile;
          uploadFileName = pdfFile.name;
        }
      } else {
        // Render final A4 JPEG matching exact dragged/resized preview positions!
        const finalA4Url = await renderFinalA4JpegFromBoxes(
          a4Boxes,
          frontItem,
          jobType === 'id_front_back' ? backItem : null,
          showBorder,
          colorMode === 'bw'
        );
        const res = await fetch(finalA4Url);
        uploadBlob = await res.blob();
        uploadFileName =
          jobType === 'id_front_back'
            ? `${customerName.trim().replace(/\s+/g, '_')}_ID_FrontBack_A4.jpg`
            : `${customerName.trim().replace(/\s+/g, '_')}_A4_PrintReady.jpg`;
      }

      const storagePath = `${shop.shop_code}/${orderCode}-${uploadFileName.replace(/\s+/g, '_')}`;
      let documentUrl: string | null = null;

      const { error: uploadErr } = await supabase.storage
        .from('print-documents')
        .upload(storagePath, uploadBlob, {
          contentType: pdfFile ? 'application/pdf' : 'image/jpeg',
        });

      if (!uploadErr) {
        const { data: pub } = supabase.storage.from('print-documents').getPublicUrl(storagePath);
        documentUrl = pub.publicUrl;
      }

      const { data: order, error: insertErr } = await supabase
        .from('print_orders')
        .insert({
          order_code: orderCode,
          shop_id: shop.id,
          customer_name: customerName.trim(),
          customer_phone: customerPhone.trim() || null,
          document_name: uploadFileName,
          document_storage_path: uploadErr ? null : storagePath,
          document_url: documentUrl,
          total_pages: totalPages,
          color_mode: colorMode,
          copies,
          total_amount: totalAmount,
          payment_method: selectedMethod,
          payment_status: 'pending_payment',
          print_status: 'waiting_payment',
        })
        .select()
        .single();

      if (insertErr || !order) {
        setErrorMsg(insertErr?.message || 'Order create nahi ho saka.');
        return;
      }

      setActiveOrder(order as PrintOrder);
      onOrderCreated();
    } finally {
      setSubmitting(false);
    }
  };

  const handleNotifyShopPaid = async () => {
    if (!activeOrder) return;
    const { data, error } = await supabase
      .from('print_orders')
      .update({
        payment_status: 'customer_claimed_paid',
        transaction_ref: utrInput.trim() || null,
      })
      .eq('id', activeOrder.id)
      .eq('payment_status', 'pending_payment')
      .select()
      .single();

    if (!error && data) {
      setActiveOrder(data as PrintOrder);
      onOrderCreated();
    }
  };

  const wipedOrderIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!activeOrder) return;
    const isDone =
      activeOrder.print_status === 'completed' ||
      Boolean(activeOrder.document_deleted_at) ||
      activeOrder.payment_status === 'rejected';
    if (isDone && wipedOrderIdRef.current !== activeOrder.id) {
      wipedOrderIdRef.current = activeOrder.id;
      handleClearAllUploads();
    }
  }, [activeOrder?.id, activeOrder?.print_status, activeOrder?.document_deleted_at, activeOrder?.payment_status]);

  const activeSideKey: 'front' | 'back' =
    editingSide === 'back' && jobType === 'id_front_back' ? 'back' : 'front';

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-5 md:p-6 shadow-sm space-y-6">
      {/* Live Camera Capture Modal */}
      {cameraTarget && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full overflow-hidden shadow-2xl">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
              <h3 className="font-black text-sm">
                📷 Capture{' '}
                {cameraTarget === 'back'
                  ? 'Back Side'
                  : cameraTarget === 'front'
                  ? 'Front Side'
                  : 'Document'}
              </h3>
              <button onClick={closeCamera} className="text-xs px-3 py-1 bg-slate-700 rounded-lg">
                Close ✕
              </button>
            </div>
            <div className="bg-black relative aspect-[4/3] flex items-center justify-center">
              <video ref={videoRef} autoPlay playsInline className="w-full h-full object-contain" />
              <div className="absolute inset-6 border-2 border-dashed border-emerald-400/80 rounded-xl pointer-events-none" />
            </div>
            <div className="p-4 flex justify-center bg-slate-50">
              <button
                type="button"
                onClick={capturePhoto}
                className="px-8 py-3 bg-purple-600 hover:bg-purple-700 text-white font-black rounded-xl shadow-lg text-sm"
              >
                Click Photo &amp; Auto-Crop for A4
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Shop Header */}
      <div className="border-b border-slate-100 pb-4 flex flex-wrap justify-between items-center gap-3">
        <div>
          <div className="flex items-center gap-2 mb-0.5">
            <span className="text-[11px] font-black uppercase tracking-wider text-purple-600">
              Shop ID: {shop.shop_code}
            </span>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
              {cvReady ? 'AI Auto-Crop Active' : 'Smart Auto-Crop Ready'}
            </span>
          </div>
          <h2 className="text-xl md:text-2xl font-black text-slate-900">
            {shop.shop_name} — Upload &amp; Print
          </h2>
          <p className="text-xs text-slate-500">
            Document upload karein, crop/brightness sahi karein, A4 page mein ghich kar size fit karein aur print bhejein.
          </p>
        </div>
        <span className="text-xs font-black px-3.5 py-2 rounded-xl bg-slate-100 text-slate-800 border border-slate-200">
          B&amp;W: ₹{shop.bw_rate_per_page}/pg • Color: ₹{shop.color_rate_per_page}/pg
        </span>
      </div>

      {!activeOrder ? (
        <div className="max-w-xl mx-auto space-y-4 pb-24">
          <div className="grid grid-cols-3 gap-2 p-1.5 bg-slate-100 rounded-2xl">
            {([
              { s: 1 as const, label: '1. File' },
              { s: 2 as const, label: '2. Print' },
              { s: 3 as const, label: '3. Send' },
            ]).map((item) => {
              const active = mobileStep === item.s;
              const done = mobileStep > item.s;
              return (
                <button
                  key={item.s}
                  type="button"
                  onClick={() => {
                    if (item.s > 1 && !pdfFile && a4Boxes.length === 0) {
                      setErrorMsg('Pehle apna PDF ya Photo upload karein.');
                      return;
                    }
                    setErrorMsg(null);
                    setMobileStep(item.s);
                  }}
                  className={`py-2 px-2 rounded-xl text-xs font-black transition-all ${
                    active ? 'bg-purple-600 text-white shadow-sm' : done ? 'bg-emerald-100 text-emerald-800' : 'text-slate-500'
                  }`}
                >
                  {done ? '✓ ' : ''}{item.label}
                </button>
              );
            })}
          </div>
          {errorMsg && mobileStep !== 3 && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-red-700">{errorMsg}</div>
          )}
          <div className="space-y-4">
            {/* Customer Name & Mobile */}
            <div className={`${mobileStep === 3 ? 'grid' : 'hidden'} grid-cols-1 sm:grid-cols-2 gap-3`}>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Customer Name *
                </label>
                <input
                  type="text"
                  placeholder="Apna naam likhein"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Mobile Number (Optional)
                </label>
                <input
                  type="tel"
                  placeholder="10-digit mobile"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm"
                />
              </div>
            </div>

            <div className={mobileStep === 1 ? 'space-y-4' : 'hidden'}>
            {/* 1. Document Type Selector */}
            <div>
              <label className="block text-xs font-black text-slate-800 mb-2">
                1. Select Document Type
              </label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setJobType('standard_doc');
                    setBackItem(null);
                    setEditingSide('front');
                  }}
                  className={`p-3 rounded-xl border-2 text-left transition-all ${
                    jobType === 'standard_doc'
                      ? 'border-purple-600 bg-purple-50'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <p className="font-black text-xs sm:text-sm text-slate-900">
                    📄 Normal PDF / Photo
                  </p>
                  <p className="text-[11px] text-slate-600">
                    Marksheet, Certificate, Form on A4
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setJobType('id_front_back');
                    handleDeletePdf();
                    setTotalPages(1);
                  }}
                  className={`p-3 rounded-xl border-2 text-left transition-all ${
                    jobType === 'id_front_back'
                      ? 'border-purple-600 bg-purple-50'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <p className="font-black text-xs sm:text-sm text-slate-900">
                    🪪 Aadhaar / ID (Front + Back)
                  </p>
                  <p className="text-[11px] text-slate-600">
                    Dono side 1 A4 page par fit karein
                  </p>
                </button>
              </div>
            </div>

            {/* 2. Upload & Camera Box WITH DELETE BUTTONS */}
            {jobType === 'standard_doc' ? (
              <div className="p-4 rounded-2xl border-2 border-dashed border-purple-300 bg-purple-50/40 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-black text-slate-800">
                    2. Upload PDF / JPEG / PNG or Click Photo
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <label className="cursor-pointer px-3.5 py-2 bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold rounded-xl">
                      📁 Choose File
                      <input
                        type="file"
                        accept=".pdf,image/jpeg,image/png,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) processAndLoadFile(f, 'Document', 'standard');
                          e.target.value = '';
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => openCamera('standard')}
                      className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl"
                    >
                      📷 Live Camera
                    </button>
                    <label className="cursor-pointer px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 text-xs font-bold rounded-xl sm:hidden">
                      📱 Phone Cam
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) processAndLoadFile(f, 'Camera Photo', 'standard');
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                </div>

                {isProcessingImg && (
                  <p className="text-xs font-bold text-purple-700 animate-pulse">
                    Detecting corners &amp; preparing clean A4 preview...
                  </p>
                )}

                {/* Uploaded Image Chip with DELETE button */}
                {frontItem && (
                  <div className="flex items-center justify-between gap-2 bg-white px-3 py-2 rounded-xl border border-slate-200 text-xs">
                    <span className="font-bold text-emerald-700 truncate">
                      ✓ Image: {frontItem.file.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDeleteSlot('front')}
                      className="px-2.5 py-1 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 rounded-lg font-bold shrink-0"
                    >
                      🗑 Delete
                    </button>
                  </div>
                )}

                {/* Uploaded PDF Chip with DELETE button */}
                {pdfFile && (
                  <div className="flex items-center justify-between gap-2 bg-white px-3 py-2 rounded-xl border border-slate-200 text-xs">
                    <span className="font-bold text-emerald-700 truncate">
                      ✓ PDF: {pdfFile.name}
                    </span>
                    <button
                      type="button"
                      onClick={handleDeletePdf}
                      className="px-2.5 py-1 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 rounded-lg font-bold shrink-0"
                    >
                      🗑 Delete PDF
                    </button>
                  </div>
                )}
                {pdfFile && pdfTotalDetectedPages > 1 && (
                  <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 space-y-2 text-xs">
                    <div className="font-black text-indigo-900">
                      Is PDF mein {pdfTotalDetectedPages} Pages hain — Kaunse print karne hain?
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPdfPageMode('all')}
                        className={`px-3 py-1.5 rounded-lg font-bold border ${pdfPageMode === 'all' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-700 border-slate-300'}`}
                      >
                        All ({pdfTotalDetectedPages} Pages)
                      </button>
                      <button
                        type="button"
                        onClick={() => setPdfPageMode('first')}
                        className={`px-3 py-1.5 rounded-lg font-bold border ${pdfPageMode === 'first' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-700 border-slate-300'}`}
                      >
                        Sirf Page 1 (Admit Card)
                      </button>
                      <button
                        type="button"
                        onClick={() => setPdfPageMode('custom')}
                        className={`px-3 py-1.5 rounded-lg font-bold border ${pdfPageMode === 'custom' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-700 border-slate-300'}`}
                      >
                        Custom Pages
                      </button>
                    </div>
                    {pdfPageMode === 'custom' && (
                      <div className="space-y-1">
                        <input
                          type="text"
                          value={pdfCustomRange}
                          onChange={(e) => setPdfCustomRange(e.target.value)}
                          placeholder="Jaise: 1, 3 ya 1-2"
                          className="w-full px-3 py-1.5 bg-white border border-indigo-300 rounded-lg font-bold text-slate-800"
                        />
                        <div className="text-[11px] font-bold text-indigo-800">
                          {parsePageRange(pdfCustomRange, pdfTotalDetectedPages).length > 0
                            ? `Print honge: Page ${parsePageRange(pdfCustomRange, pdfTotalDetectedPages).join(', ')} (${parsePageRange(pdfCustomRange, pdfTotalDetectedPages).length} page)`
                            : `Sahi page number likhein (1 se ${pdfTotalDetectedPages} ke beech)`}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="p-4 rounded-2xl border-2 border-dashed border-purple-300 bg-purple-50/40 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-black text-slate-800">
                    2. Upload Aadhaar / ID Front &amp; Back (1 A4 Sheet)
                  </span>
                  <div className="flex items-center gap-2">
                    <label className="cursor-pointer px-3.5 py-1.5 bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold rounded-xl">
                      ⚡ Select Both Photos
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          handleMultiIdSelect(e.target.files);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    {(frontItem || backItem) && (
                      <button
                        type="button"
                        onClick={handleClearAllUploads}
                        className="px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 rounded-xl text-xs font-bold"
                      >
                        🗑 Clear All
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* FRONT SLOT */}
                  <div
                    className={`bg-white p-3 rounded-xl border-2 space-y-2 ${
                      editingSide === 'front' ? 'border-purple-500' : 'border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black text-slate-900">FRONT SIDE *</span>
                      {frontItem && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingSide('front');
                              setShowEditorPanel(true); setMobileStep(2);
                            }}
                            className="text-[11px] font-bold text-purple-600 hover:underline"
                          >
                            ✂ Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteSlot('front')}
                            className="text-[11px] font-bold text-red-600 hover:underline"
                          >
                            🗑 Delete
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <label className="flex-1 text-center cursor-pointer py-2 bg-slate-100 hover:bg-slate-200 rounded-lg text-xs font-bold">
                        📁 Upload
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) processAndLoadFile(f, 'Front Side', 'front');
                            e.target.value = '';
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => openCamera('front')}
                        className="flex-1 py-2 bg-slate-900 text-white rounded-lg text-xs font-bold"
                      >
                        📷 Camera
                      </button>
                    </div>
                    {frontItem && (
                      <p className="text-[11px] font-bold text-emerald-700 truncate">
                        ✓ {frontItem.file.name}
                      </p>
                    )}
                  </div>

                  {/* BACK SLOT */}
                  <div
                    className={`bg-white p-3 rounded-xl border-2 space-y-2 ${
                      editingSide === 'back' ? 'border-purple-500' : 'border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black text-slate-900">BACK SIDE *</span>
                      {backItem && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingSide('back');
                              setShowEditorPanel(true); setMobileStep(2);
                            }}
                            className="text-[11px] font-bold text-purple-600 hover:underline"
                          >
                            ✂ Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteSlot('back')}
                            className="text-[11px] font-bold text-red-600 hover:underline"
                          >
                            🗑 Delete
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <label className="flex-1 text-center cursor-pointer py-2 bg-slate-100 hover:bg-slate-200 rounded-lg text-xs font-bold">
                        📁 Upload
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) processAndLoadFile(f, 'Back Side', 'back');
                            e.target.value = '';
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => openCamera('back')}
                        className="flex-1 py-2 bg-slate-900 text-white rounded-lg text-xs font-bold"
                      >
                        📷 Camera
                      </button>
                    </div>
                    {backItem && (
                      <p className="text-[11px] font-bold text-emerald-700 truncate">
                        ✓ {backItem.file.name}
                      </p>
                    )}
                  </div>
                </div>

                {isProcessingImg && (
                  <p className="text-xs font-bold text-purple-700 animate-pulse">
                    Auto-detecting ID corners...
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setIdArrangement('side_by_side')}
                      className={`px-3 py-1.5 rounded-lg font-bold border ${
                        idArrangement === 'side_by_side'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      Aamne-Saamne (1 A4)
                    </button>
                    <button
                      type="button"
                      onClick={() => setIdArrangement('top_bottom')}
                      className={`px-3 py-1.5 rounded-lg font-bold border ${
                        idArrangement === 'top_bottom'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      Upar-Neeche (1 A4)
                    </button>
                  </div>
                  <label className="inline-flex items-center gap-1.5 font-bold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showBorder}
                      onChange={(e) => setShowBorder(e.target.checked)}
                      className="accent-purple-600"
                    />
                    Cutting Border
                  </label>
                </div>
              </div>
            )}

            </div>
            <div className={mobileStep === 2 ? 'space-y-3' : 'hidden'}>
            {/* INLINE CUSTOMER AUTO/MANUAL CROP + BRIGHTNESS + AUTO CONTRAST STUDIO */}
            {activeEditItem && (
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-black text-slate-900 uppercase">
                      ✂ Crop, Brightness &amp; Auto Contrast Studio
                    </span>
                    {jobType === 'id_front_back' && (
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => setEditingSide('front')}
                          disabled={!frontItem}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                            editingSide === 'front'
                              ? 'bg-purple-600 text-white'
                              : 'bg-white border border-slate-300 text-slate-700'
                          }`}
                        >
                          Front
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingSide('back')}
                          disabled={!backItem}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold disabled:opacity-40 ${
                            editingSide === 'back'
                              ? 'bg-purple-600 text-white'
                              : 'bg-white border border-slate-300 text-slate-700'
                          }`}
                        >
                          Back
                        </button>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowEditorPanel((v) => !v)}
                    className="text-xs font-bold text-purple-700 hover:underline"
                  >
                    {showEditorPanel ? 'Hide Editor ▲' : 'Open Crop & Brightness ▼'}
                  </button>
                </div>

                {showEditorPanel && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={handleOneClickAutoFix}
                        className="px-3 py-1.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-black shadow-sm"
                      >
                        ✨ Auto Crop + Auto Contrast
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const img = await loadImg(activeEditItem.originalDataUrl);
                          const c = detectDocumentCorners(img);
                          reprocessSlot(activeSideKey, activeEditItem, c, activeEditItem.settings, true);
                        }}
                        className="px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 rounded-xl text-xs font-bold"
                      >
                        🎯 Re-Detect Corners
                      </button>
                      <button
                        type="button"
                        onClick={handleResetFullFrame}
                        className="px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 rounded-xl text-xs font-bold"
                      >
                        ⬜ Full Image / Reset
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          reprocessSlot(
                            activeSideKey,
                            activeEditItem,
                            activeEditItem.corners,
                            {
                              ...activeEditItem.settings,
                              rotation: (activeEditItem.settings.rotation + 270) % 360,
                            },
                            true
                          )
                        }
                        className="px-2.5 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 rounded-xl text-xs font-bold"
                      >
                        ↺ 90°
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          reprocessSlot(
                            activeSideKey,
                            activeEditItem,
                            activeEditItem.corners,
                            {
                              ...activeEditItem.settings,
                              rotation: (activeEditItem.settings.rotation + 90) % 360,
                            },
                            true
                          )
                        }
                        className="px-2.5 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 rounded-xl text-xs font-bold"
                      >
                        ↻ 90°
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          reprocessSlot(
                            activeSideKey,
                            activeEditItem,
                            activeEditItem.corners,
                            {
                              ...activeEditItem.settings,
                              rotation: (activeEditItem.settings.rotation + 180) % 360,
                            },
                            true
                          )
                        }
                        className="px-2.5 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 rounded-xl text-xs font-bold"
                      >
                        ⇅ 180°
                      </button>
                    </div>

                    {/* Interactive Manual 4-Corner Crop Canvas */}
                    <div className="bg-slate-200/70 rounded-xl p-3 flex flex-col items-center">
                      <p className="text-[11px] font-bold text-slate-600 mb-2">
                        Manual Crop: 4 purple dots pakad kar document ke kono par fit karein
                      </p>
                      <div
                        ref={cornerBoxRef}
                        onPointerMove={handleCornerPointerMove}
                        onPointerUp={handleCornerPointerUp}
                        onPointerLeave={handleCornerPointerUp}
                        className="relative inline-block select-none touch-none shadow-md bg-white rounded"
                      >
                        <img
                          src={activeEditItem.originalDataUrl}
                          alt="Manual Crop Area"
                          draggable={false}
                          className="max-h-[280px] w-auto block rounded"
                        />
                        <svg
                          viewBox="0 0 100 100"
                          preserveAspectRatio="none"
                          className="absolute inset-0 w-full h-full pointer-events-none"
                        >
                          <polygon
                            points={`${activeEditItem.corners.topLeft.x * 100},${activeEditItem.corners.topLeft.y * 100} ${
                              activeEditItem.corners.topRight.x * 100
                            },${activeEditItem.corners.topRight.y * 100} ${
                              activeEditItem.corners.bottomRight.x * 100
                            },${activeEditItem.corners.bottomRight.y * 100} ${
                              activeEditItem.corners.bottomLeft.x * 100
                            },${activeEditItem.corners.bottomLeft.y * 100}`}
                            fill="rgba(124, 58, 237, 0.16)"
                            stroke="#7c3aed"
                            strokeWidth="0.9"
                          />
                        </svg>

                        {(
                          ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'] as CornerKey[]
                        ).map((key) => {
                          const pt: Point = activeEditItem.corners[key];
                          return (
                            <div
                              key={key}
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                setDraggingCorner(key);
                              }}
                              style={{ left: `${pt.x * 100}%`, top: `${pt.y * 100}%` }}
                              className="absolute -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-purple-600 border-2 border-white shadow-lg cursor-grab active:cursor-grabbing"
                              title={`Drag ${key}`}
                            />
                          );
                        })}
                      </div>
                    </div>

                    {/* Brightness, Contrast, Shadow Removal, Sharpness & Fine Tilt Sliders */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 bg-white p-3.5 rounded-xl border border-slate-200">
                      <div>
                        <div className="flex justify-between text-[11px] font-bold mb-1">
                          <span>Brightness</span>
                          <span>{activeEditItem.settings.brightness}</span>
                        </div>
                        <input
                          type="range"
                          min={-40}
                          max={40}
                          value={activeEditItem.settings.brightness}
                          onChange={(e) =>
                            reprocessSlot(activeSideKey, activeEditItem, activeEditItem.corners, {
                              ...activeEditItem.settings,
                              brightness: parseInt(e.target.value, 10),
                            })
                          }
                          className="w-full accent-purple-600"
                        />
                      </div>

                      <div>
                        <div className="flex justify-between text-[11px] font-bold mb-1">
                          <span>Contrast</span>
                          <span>{activeEditItem.settings.contrast}</span>
                        </div>
                        <input
                          type="range"
                          min={-40}
                          max={50}
                          value={activeEditItem.settings.contrast}
                          onChange={(e) =>
                            reprocessSlot(activeSideKey, activeEditItem, activeEditItem.corners, {
                              ...activeEditItem.settings,
                              contrast: parseInt(e.target.value, 10),
                            })
                          }
                          className="w-full accent-purple-600"
                        />
                      </div>

                      <div>
                        <div className="flex justify-between text-[11px] font-bold mb-1">
                          <span>Shadow Removal</span>
                          <span>{activeEditItem.settings.shadowRemoval}%</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={activeEditItem.settings.shadowRemoval}
                          onChange={(e) =>
                            reprocessSlot(activeSideKey, activeEditItem, activeEditItem.corners, {
                              ...activeEditItem.settings,
                              shadowRemoval: parseInt(e.target.value, 10),
                            })
                          }
                          className="w-full accent-purple-600"
                        />
                      </div>

                      <div>
                        <div className="flex justify-between text-[11px] font-bold mb-1">
                          <span>Text / QR Sharpness</span>
                          <span>{activeEditItem.settings.sharpness}%</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={activeEditItem.settings.sharpness}
                          onChange={(e) =>
                            reprocessSlot(activeSideKey, activeEditItem, activeEditItem.corners, {
                              ...activeEditItem.settings,
                              sharpness: parseInt(e.target.value, 10),
                            })
                          }
                          className="w-full accent-purple-600"
                        />
                      </div>

                      <div>
                        <div className="flex justify-between text-[11px] font-bold mb-1">
                          <span>Fine Tilt / Skew</span>
                          <span>{activeEditItem.settings.fineAngle}°</span>
                        </div>
                        <input
                          type="range"
                          min={-15}
                          max={15}
                          step={0.5}
                          value={activeEditItem.settings.fineAngle}
                          onChange={(e) =>
                            reprocessSlot(activeSideKey, activeEditItem, activeEditItem.corners, {
                              ...activeEditItem.settings,
                              fineAngle: parseFloat(e.target.value),
                            })
                          }
                          className="w-full accent-purple-600"
                        />
                      </div>

                      <div className="flex flex-col justify-center gap-1.5 text-[11px] font-bold">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={activeEditItem.settings.cleanWhiteBg}
                            onChange={(e) =>
                              reprocessSlot(
                                activeSideKey,
                                activeEditItem,
                                activeEditItem.corners,
                                {
                                  ...activeEditItem.settings,
                                  cleanWhiteBg: e.target.checked,
                                },
                                true
                              )
                            }
                            className="accent-purple-600"
                          />
                          Clean White Paper BG
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={showBorder}
                            onChange={(e) => setShowBorder(e.target.checked)}
                            className="accent-purple-600"
                          />
                          Show Cutting Border
                        </label>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            </div>
            <div className={mobileStep === 2 ? 'space-y-4' : 'hidden'}>
              <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs">
                <span className="font-bold text-emerald-800 truncate">
                  &#10003; {pdfFile ? pdfFile.name : jobType === 'id_front_back' ? 'ID Front & Back Ready' : 'Photo Ready'} ({totalPages} Pg)
                </span>
                <button type="button" onClick={() => setMobileStep(1)} className="shrink-0 px-2.5 py-1 rounded-lg bg-white border border-emerald-300 text-emerald-800 font-black">
                  Change
                </button>
              </div>
              <div>
                <label className="block text-xs font-black text-slate-800 mb-2">Print Type Chunein</label>
                <div className="grid grid-cols-2 gap-3">
                  <button type="button" onClick={() => setColorMode('bw')} className={`p-3.5 rounded-2xl border-2 text-left transition-all ${colorMode === 'bw' ? 'border-purple-600 bg-purple-50' : 'border-slate-200 bg-white'}`}>
                    <p className="font-black text-sm text-slate-900">Black &amp; White</p>
                    <p className="text-xs font-bold text-purple-700 mt-0.5">&#8377;{shop.bw_rate_per_page} / page</p>
                  </button>
                  <button type="button" onClick={() => setColorMode('color')} className={`p-3.5 rounded-2xl border-2 text-left transition-all ${colorMode === 'color' ? 'border-purple-600 bg-purple-50' : 'border-slate-200 bg-white'}`}>
                    <p className="font-black text-sm text-slate-900">Color Print</p>
                    <p className="text-xs font-bold text-purple-700 mt-0.5">&#8377;{shop.color_rate_per_page} / page</p>
                  </button>
                </div>
              </div>
              <div className="flex items-center justify-between p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
                <div>
                  <p className="text-sm font-black text-slate-900">Kitni Copies Chahiye?</p>
                  <p className="text-[11px] font-semibold text-slate-500">{totalPages} Page &times; {copies} Copy = &#8377;{totalAmount.toFixed(2)}</p>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => setCopies((n) => Math.max(1, n - 1))} className="w-10 h-10 rounded-xl bg-white border border-slate-300 text-lg font-black text-slate-800">-</button>
                  <span className="w-8 text-center text-base font-black text-slate-900">{copies}</span>
                  <button type="button" onClick={() => setCopies((n) => Math.min(100, n + 1))} className="w-10 h-10 rounded-xl bg-purple-600 text-lg font-black text-white">+</button>
                </div>
              </div>
              {a4Boxes.length > 0 && (
                <button type="button" onClick={() => setShowA4Preview((v) => !v)} className="w-full py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-black border border-slate-200">
                  {showA4Preview ? 'Hide A4 Preview' : 'Preview / Adjust A4 Size (Optional)'}
                </button>
              )}
            </div>

            {/* 3. Payment Option Picker */}
            <div className={mobileStep === 3 ? 'space-y-2' : 'hidden'}>
              <label className="block text-xs font-black text-slate-800 mb-2">
                3. Choose Payment Option
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {allowed.allowUpiQr && (
                  <button
                    type="button"
                    onClick={() => setSelectedMethod('upi_qr')}
                    className={`p-3.5 rounded-xl border-2 text-left transition-all ${
                      selectedMethod === 'upi_qr'
                        ? 'border-purple-600 bg-purple-50'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <p className="font-black text-sm text-slate-900">Scan Shop UPI QR</p>
                    <p className="text-[11px] text-slate-600">PhonePe / Google Pay / Paytm / BHIM</p>
                  </button>
                )}

                {allowed.allowCash && (
                  <button
                    type="button"
                    onClick={() => setSelectedMethod('pay_at_counter')}
                    className={`p-3.5 rounded-xl border-2 text-left transition-all ${
                      selectedMethod === 'pay_at_counter'
                        ? 'border-purple-600 bg-purple-50'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <p className="font-black text-sm text-slate-900">Pay at Counter</p>
                    <p className="text-[11px] text-slate-600">Dukaan par Cash ya UPI se payment karein</p>
                  </button>
                )}

                {allowed.allowGateway && shop.gateway_provider !== 'none' && (
                  <button
                    type="button"
                    onClick={() => setSelectedMethod(shop.gateway_provider as PaymentMethod)}
                    className={`p-3.5 rounded-xl border-2 text-left transition-all ${
                      selectedMethod === shop.gateway_provider
                        ? 'border-purple-600 bg-purple-50'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <p className="font-black text-sm text-slate-900 uppercase">
                      Online Pay ({shop.gateway_provider})
                    </p>
                    <p className="text-[11px] text-slate-600">Instant verified online payment</p>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: INTERACTIVE DRAG & RESIZE A4 PREVIEW + CHARGE SUMMARY */}
          <div className="space-y-4">
            <div className={`${mobileStep === 2 && showA4Preview ? 'flex' : 'hidden'} bg-slate-100 border border-slate-200 rounded-2xl p-4 flex-col items-center`}>
              <div className="w-full flex items-center justify-between gap-2 mb-2">
                <span className="text-xs font-black text-slate-800 uppercase">
                  Live Interactive A4 Preview
                </span>
                {(a4Boxes.length > 0 || pdfFile) && (
                  <button
                    type="button"
                    onClick={handleClearAllUploads}
                    className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-red-50 text-red-700 border border-red-200 hover:bg-red-100"
                  >
                    🗑 Delete File
                  </button>
                )}
              </div>

              {a4Boxes.length > 0 ? (
                <>
                  {/* Quick Resize & Fit Toolbar */}
                  <div className="w-full flex flex-wrap items-center justify-center gap-1.5 mb-2.5 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={fitSelectedFullA4}
                      className="px-2.5 py-1 bg-white border border-slate-300 hover:border-purple-500 rounded-lg"
                    >
                      ⤢ Fit Full A4
                    </button>
                    <button
                      type="button"
                      onClick={centerSelectedOnA4}
                      className="px-2.5 py-1 bg-white border border-slate-300 hover:border-purple-500 rounded-lg"
                    >
                      ⊞ Center
                    </button>
                    <button
                      type="button"
                      onClick={() => scaleSelectedOnA4(12)}
                      className="px-2.5 py-1 bg-white border border-slate-300 hover:border-purple-500 rounded-lg"
                    >
                      + Bada
                    </button>
                    <button
                      type="button"
                      onClick={() => scaleSelectedOnA4(-12)}
                      className="px-2.5 py-1 bg-white border border-slate-300 hover:border-purple-500 rounded-lg"
                    >
                      − Chhota
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setA4Boxes(buildDefaultA4Boxes(jobType, idArrangement, frontItem, backItem))
                      }
                      className="px-2.5 py-1 bg-white border border-slate-300 hover:border-purple-500 rounded-lg"
                    >
                      ↺ Reset
                    </button>
                  </div>

                  {/* Interactive Drag & Corner-Resize A4 Sheet */}
                  <div
                    ref={a4PreviewRef}
                    onPointerMove={handleA4PointerMove}
                    onPointerUp={() => setDraggingA4(null)}
                    onPointerLeave={() => setDraggingA4(null)}
                    className="relative w-full max-w-[310px] aspect-[210/297] bg-white shadow-xl border border-slate-300 overflow-hidden rounded select-none touch-none"
                  >
                    {a4Boxes.map((box) => {
                      const slot = box.uid === 'front' ? frontItem : backItem;
                      if (!slot) return null;
                      const isSelected = selectedBoxUid === box.uid || a4Boxes.length === 1;

                      return (
                        <div
                          key={box.uid}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            setSelectedBoxUid(box.uid);
                            setDraggingA4({
                              uid: box.uid,
                              mode: 'move',
                              startX: e.clientX,
                              startY: e.clientY,
                              origXMm: box.xMm,
                              origYMm: box.yMm,
                              origWMm: box.widthMm,
                              origHMm: box.heightMm,
                            });
                          }}
                          style={{
                            left: `${(box.xMm / A4_W_MM) * 100}%`,
                            top: `${(box.yMm / A4_H_MM) * 100}%`,
                            width: `${(box.widthMm / A4_W_MM) * 100}%`,
                            height: `${(box.heightMm / A4_H_MM) * 100}%`,
                          }}
                          className={`absolute cursor-move group ${
                            showBorder ? 'border border-slate-400' : ''
                          } ${
                            isSelected
                              ? 'ring-2 ring-purple-600'
                              : 'hover:ring-1 hover:ring-purple-400'
                          }`}
                        >
                          <img
                            src={slot.correctedDataUrl}
                            alt={box.label}
                            draggable={false}
                            className={`w-full h-full object-fill block ${
                              colorMode === 'bw' ? 'grayscale' : ''
                            }`}
                          />

                          {/* Bottom-Right Drag-to-Resize Handle */}
                          <div
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              setSelectedBoxUid(box.uid);
                              setDraggingA4({
                                uid: box.uid,
                                mode: 'resize',
                                startX: e.clientX,
                                startY: e.clientY,
                                origXMm: box.xMm,
                                origYMm: box.yMm,
                                origWMm: box.widthMm,
                                origHMm: box.heightMm,
                              });
                            }}
                            className="absolute -right-2.5 -bottom-2.5 w-6 h-6 bg-purple-600 text-white border-2 border-white rounded-full shadow-md flex items-center justify-center text-[10px] font-black cursor-nwse-resize"
                            title="Ghich kar size bada/chhota karein"
                          >
                            ⤢
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="w-full flex flex-wrap items-center justify-between gap-2 mt-2.5 text-[11px] text-slate-600">
                    <span className="font-semibold">
                      Photo ko pakad kar hilayein • Purple <b>⤢</b> se ghich kar size fit karein
                    </span>
                    <label className="inline-flex items-center gap-1 font-bold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={freeStretch}
                        onChange={(e) => setFreeStretch(e.target.checked)}
                        className="accent-purple-600"
                      />
                      Free Stretch
                    </label>
                  </div>
                </>
              ) : pdfPreviewUrl ? (
                <div className="w-full h-[320px] bg-white rounded-xl border border-slate-300 overflow-hidden">
                  <iframe src={pdfPreviewUrl} title="PDF Preview" className="w-full h-full border-0" />
                </div>
              ) : (
                <div className="w-full max-w-[260px] aspect-[210/297] bg-white border-2 border-dashed border-slate-300 rounded-lg flex flex-col items-center justify-center p-4 text-center text-xs text-slate-400">
                  <span className="text-3xl mb-2">📄</span>
                  <p className="font-bold text-slate-500">A4 Sheet Live Preview</p>
                  <p className="mt-1">
                    Photo ya Aadhaar upload karein, phir yahin par ghich kar A4 page mein fit karein.
                  </p>
                </div>
              )}
            </div>

            {/* PRINT CHARGE SUMMARY & SUBMIT */}
            <div className={`${mobileStep === 3 ? 'block' : 'hidden'} bg-slate-50 border border-slate-200 rounded-2xl p-5 space-y-4`}>
              <h3 className="text-xs font-black text-slate-900 uppercase tracking-wide">
                Print Charge Summary
              </h3>
              <div className="space-y-1.5 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-600">Total Pages</span>
                  <span className="font-bold">{totalPages}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Print Type</span>
                  <span className="font-bold">
                    {colorMode === 'color' ? 'Color' : 'Black & White'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Copies</span>
                  <span className="font-bold">{copies}</span>
                </div>
                <div className="flex justify-between pt-3 border-t border-slate-200 text-lg font-black text-slate-900">
                  <span>Total Payable</span>
                  <span className="text-purple-700">₹{totalAmount.toFixed(2)}</span>
                </div>
              </div>

              {errorMsg && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs font-bold text-red-700">
                  {errorMsg}
                </div>
              )}

              <button
                onClick={handleCreateOrder}
                disabled={submitting}
                className="w-full py-3.5 bg-purple-600 hover:bg-purple-700 text-white font-black rounded-xl text-sm shadow-md transition-colors disabled:opacity-60"
              >
                {submitting ? 'Sending Print-Ready A4...' : `Proceed to Pay ₹${totalAmount.toFixed(2)}`}
              </button>
            </div>
          </div>

          <div className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur border-t border-slate-200 px-4 py-3 shadow-lg">
            <div className="max-w-xl mx-auto flex items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold text-slate-500">{totalPages} Pg &times; {copies} &bull; {colorMode === 'color' ? 'Color' : 'B&W'}</p>
                <p className="text-lg font-black text-purple-700 leading-tight">&#8377;{totalAmount.toFixed(2)}</p>
              </div>
              <div className="flex items-center gap-2">
                {mobileStep > 1 && (
                  <button type="button" onClick={() => { setErrorMsg(null); setMobileStep((s) => (s === 3 ? 2 : 1)); }} className="px-3.5 py-3 rounded-xl bg-slate-100 text-slate-800 text-xs font-black">
                    &larr; Back
                  </button>
                )}
                {mobileStep < 3 ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (mobileStep === 1 && !pdfFile && a4Boxes.length === 0) { setErrorMsg('Pehle apna PDF ya Photo upload karein.'); return; }
                      setErrorMsg(null);
                      setMobileStep((s) => (s === 1 ? 2 : 3));
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="px-5 py-3 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-sm font-black shadow-md"
                  >
                    Aage Badhein &rarr;
                  </button>
                ) : (
                  <button type="button" onClick={handleCreateOrder} disabled={submitting} className="px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-black shadow-md disabled:opacity-60">
                    {submitting ? 'Sending...' : 'Order Bhejein'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* ACTIVE ORDER PAYMENT & LIVE STATUS SCREEN */
        <div className="max-w-2xl mx-auto bg-slate-50 border border-slate-200 rounded-2xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-4">
            <div>
              <p className="text-xs font-bold text-slate-500">Order Code</p>
              <p className="text-xl font-black text-slate-900">{activeOrder.order_code}</p>
            </div>
            <div className="text-right">
              <p className="text-xs font-bold text-slate-500">Exact Payable Amount</p>
              <p className="text-2xl font-black text-purple-700">
                ₹{Number(activeOrder.total_amount).toFixed(2)}
              </p>
            </div>
          </div>

          <div
            className={`p-4 rounded-xl border font-bold text-sm text-center ${
              activeOrder.payment_status === 'payment_verified'
                ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                : activeOrder.payment_status === 'rejected'
                ? 'bg-red-50 border-red-300 text-red-800'
                : 'bg-amber-50 border-amber-300 text-amber-900'
            }`}
          >
            {activeOrder.payment_status === 'pending_payment' &&
              (activeOrder.payment_method === 'pay_at_counter'
                ? 'Pending Payment — Counter par paisa dein, shopkeeper confirm karte hi print start hoga.'
                : 'Pending Payment — Niche Shop UPI QR scan karke exact amount pay karein.')}
            {activeOrder.payment_status === 'customer_claimed_paid' &&
              'Waiting for Shop Verification — Shopkeeper apne UPI app mein payment check karke print start karenge.'}
            {activeOrder.payment_status === 'payment_verified' &&
              (
              <div className="space-y-3 py-2">
                <div className="text-lg font-black text-emerald-800">
                  {activeOrder.print_status === 'completed' || activeOrder.document_deleted_at
                    ? `${String.fromCodePoint(0x1F389)} Print Complete! Thank You for Visiting ${shop.shop_name}`
                    : `${String.fromCodePoint(0x1F5A8)} Payment Verified! Printer par print nikal raha hai...`}
                </div>
                {(activeOrder.print_status === 'completed' || activeOrder.document_deleted_at) && (
                  <div className="inline-block px-3 py-1 rounded-full bg-emerald-100 border border-emerald-300 text-[11px] font-black text-emerald-900">
                    100% Privacy Safe: File Shop &amp; Server dono se auto-delete ho chuki hai
                  </div>
                )}
                <div className="hidden">
                </div>
                <p className="text-sm font-semibold text-emerald-700">
                  {shop.thank_you_message || `Aapka print ready hai! Counter se collect karein. Visit Again ${String.fromCodePoint(0x1F64F)}`}
                </p>
                {(shop.shop_address || shop.shop_timings) && (
                  <p className="text-xs text-slate-600">
                    {shop.shop_address}{shop.shop_address && shop.shop_timings ? ' \u2022 ' : ''}{shop.shop_timings}
                  </p>
                )}
                {shop.whatsapp_channel_url && (
                  <div className="pt-1">
                    <a
                      href={shop.whatsapp_channel_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black shadow-sm transition-all"
                    >
                      {String.fromCodePoint(0x1F4AC)} Join Our WhatsApp Channel
                    </a>
                  </div>
                )}
              </div>
            )}
            {activeOrder.payment_status === 'rejected' &&
              'Payment Rejected — Counter par shopkeeper se sampark karein.'}
          </div>

          {activeOrder.payment_method === 'upi_qr' &&
            activeOrder.payment_status !== 'payment_verified' && (
              <div className="bg-white p-5 rounded-xl border border-slate-200 text-center space-y-3">
                <p className="text-xs font-black text-slate-700 uppercase">
                  Scan &amp; Pay Directly to {shop.shop_name}
                </p>
                {shop.upi_qr_image_url ? (
                  <img
                    src={shop.upi_qr_image_url}
                    alt="Shop UPI QR"
                    className="w-52 h-52 mx-auto object-contain rounded-xl border border-slate-200 p-2"
                  />
                ) : (
                  <p className="text-xs text-red-600 font-bold">
                    Shop owner ne abhi UPI QR upload nahi kiya hai. Kripya counter par pay karein.
                  </p>
                )}
                {shop.upi_id && (
                  <p className="text-xs font-bold text-slate-700">
                    UPI ID:{' '}
                    <span className="font-mono bg-slate-100 px-2 py-1 rounded">{shop.upi_id}</span>
                  </p>
                )}

                {activeOrder.payment_status === 'pending_payment' && (
                  <div className="pt-3 border-t border-slate-100 space-y-2">
                    <input
                      type="text"
                      placeholder="Optional: Last 4 digits of UPI Ref / UTR"
                      value={utrInput}
                      onChange={(e) => setUtrInput(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs text-center"
                    />
                    <button
                      onClick={handleNotifyShopPaid}
                      className="w-full py-2.5 bg-slate-900 hover:bg-purple-600 text-white font-bold rounded-xl text-xs"
                    >
                      I Have Paid ₹{Number(activeOrder.total_amount).toFixed(2)} (Notify Shopkeeper)
                    </button>
                  </div>
                )}
              </div>
            )}

          <button
            onClick={() => {
              setActiveOrder(null);
              handleClearAllUploads();
              setUtrInput('');
            }}
            className="w-full py-2.5 text-xs font-bold text-slate-600 bg-white border border-slate-300 rounded-xl hover:bg-slate-100"
          >
            + Place Another Print Order
          </button>
        </div>
      )}
    </div>
  );
}