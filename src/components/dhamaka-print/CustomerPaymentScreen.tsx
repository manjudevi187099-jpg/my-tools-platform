'use client';

import React, { useEffect, useRef, useState } from 'react';
import { supabase } from '../../lib/supabase';
import {
  getAllowedMethodsForShop,
  PaymentMethod,
  PrintOrder,
  PrintShop,
} from '../../types/dhamakaPrint';

interface Props {
  shop: PrintShop;
  onOrderCreated: () => void;
}

type UploadJobType = 'standard_doc' | 'id_front_back';

interface PreviewImageItem {
  id: string;
  label: string;
  file: File;
  dataUrl: string;
  rotation: number; // 0, 90, 180, 270
}

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function drawRotatedImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  rotation: number,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  border: boolean
) {
  const isSideways = rotation === 90 || rotation === 270;
  const imgW = isSideways ? img.naturalHeight : img.naturalWidth;
  const imgH = isSideways ? img.naturalWidth : img.naturalHeight;
  const aspect = imgW / Math.max(1, imgH);

  let drawW = boxW;
  let drawH = drawW / aspect;
  if (drawH > boxH) {
    drawH = boxH;
    drawW = drawH * aspect;
  }

  const centerX = boxX + boxW / 2;
  const centerY = boxY + boxH / 2;

  ctx.save();
  ctx.translate(centerX, centerY);
  ctx.rotate((rotation * Math.PI) / 180);
  if (isSideways) {
    ctx.drawImage(img, -drawH / 2, -drawW / 2, drawH, drawW);
  } else {
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  }
  ctx.restore();

  if (border) {
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 3;
    ctx.strokeRect(centerX - drawW / 2, centerY - drawH / 2, drawW, drawH);
  }
}

/**
 * Generates an actual print-ready A4 JPEG (210x297mm @ 200 DPI -> 1654x2339px)
 * from either 1 Standard Image or 2 ID/Aadhaar Sides (Front + Back on 1 A4 Sheet).
 */
async function buildA4PrintReadyJpeg(
  mode: UploadJobType,
  items: PreviewImageItem[],
  idArrangement: 'side_by_side' | 'top_bottom',
  showBorder: boolean
): Promise<string> {
  const W = 1654; // 210mm @ 200 DPI
  const H = 2339; // 297mm @ 200 DPI
  const margin = 95; // ~12mm

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);

  if (mode === 'id_front_back') {
    const front = items[0];
    const back = items[1];

    if (idArrangement === 'side_by_side') {
      // Standard Cyber Cafe Aadhaar Layout: Top-center side by side (ISO Card size ~88mm wide each)
      const cardW = 690;
      const cardH = 440;
      const gap = 70;
      const startX = (W - (cardW * 2 + gap)) / 2;
      const startY = 180;

      if (front) {
        const img1 = await loadImg(front.dataUrl);
        drawRotatedImage(ctx, img1, front.rotation, startX, startY, cardW, cardH, showBorder);
      }
      if (back) {
        const img2 = await loadImg(back.dataUrl);
        drawRotatedImage(
          ctx,
          img2,
          back.rotation,
          startX + cardW + gap,
          startY,
          cardW,
          cardH,
          showBorder
        );
      }
    } else {
      // Top-Bottom stacked on 1 A4 page
      const cardW = 860;
      const cardH = 540;
      const gap = 90;
      const startX = (W - cardW) / 2;
      const startY = 220;

      if (front) {
        const img1 = await loadImg(front.dataUrl);
        drawRotatedImage(ctx, img1, front.rotation, startX, startY, cardW, cardH, showBorder);
      }
      if (back) {
        const img2 = await loadImg(back.dataUrl);
        drawRotatedImage(
          ctx,
          img2,
          back.rotation,
          startX,
          startY + cardH + gap,
          cardW,
          cardH,
          showBorder
        );
      }
    }
  } else if (items[0]) {
    // Standard single image auto-fitted cleanly on A4 sheet
    const img = await loadImg(items[0].dataUrl);
    drawRotatedImage(
      ctx,
      img,
      items[0].rotation,
      margin,
      margin,
      W - margin * 2,
      H - margin * 2,
      showBorder
    );
  }

  return canvas.toDataURL('image/jpeg', 0.94);
}

export default function CustomerPaymentScreen({ shop, onOrderCreated }: Props) {
  const allowed = getAllowedMethodsForShop(shop);

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');

  // Upload & Auto-A4 Preview State
  const [jobType, setJobType] = useState<UploadJobType>('standard_doc');
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState<string | null>(null);
  const [frontItem, setFrontItem] = useState<PreviewImageItem | null>(null);
  const [backItem, setBackItem] = useState<PreviewImageItem | null>(null);
  const [idArrangement, setIdArrangement] = useState<'side_by_side' | 'top_bottom'>('side_by_side');
  const [showBorder, setShowBorder] = useState<boolean>(true);
  const [autoA4PreviewUrl, setAutoA4PreviewUrl] = useState<string | null>(null);

  // Camera Modal State (Works on Desktop + Mobile)
  const [cameraTarget, setCameraTarget] = useState<'standard' | 'front' | 'back' | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Print Settings & Payment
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

  // Rebuild Live Auto A4 Sheet Preview whenever image/rotation/layout changes
  useEffect(() => {
    const activeItems: PreviewImageItem[] = [];
    if (frontItem) activeItems.push(frontItem);
    if (jobType === 'id_front_back' && backItem) activeItems.push(backItem);

    if (activeItems.length === 0) {
      setAutoA4PreviewUrl(null);
      return;
    }

    let cancelled = false;
    buildA4PrintReadyJpeg(jobType, activeItems, idArrangement, showBorder).then((url) => {
      if (!cancelled) setAutoA4PreviewUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [jobType, frontItem, backItem, idArrangement, showBorder]);

  // Live poll order status
  useEffect(() => {
    if (!activeOrder) return;
    const interval = setInterval(async () => {
      const { data } = await supabase
        .from('print_orders')
        .select('*')
        .eq('id', activeOrder.id)
        .single();
      if (data) setActiveOrder(data as PrintOrder);
    }, 3000);
    return () => clearInterval(interval);
  }, [activeOrder?.id]);

  // Helper to convert File to PreviewImageItem
  const loadImageFile = (file: File, label: string, slot: 'standard' | 'front' | 'back') => {
    if (file.type === 'application/pdf') {
      setJobType('standard_doc');
      setFrontItem(null);
      setBackItem(null);
      setPdfFile(file);
      setPdfPreviewUrl(URL.createObjectURL(file));
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const item: PreviewImageItem = {
        id: `${slot}_${Date.now()}`,
        label,
        file,
        dataUrl: reader.result as string,
        rotation: 0,
      };
      setPdfFile(null);
      setPdfPreviewUrl(null);

      if (slot === 'back') {
        setBackItem(item);
      } else {
        setFrontItem(item);
      }
      setTotalPages(1); // Auto A4 sheet is 1 page
    };
    reader.readAsDataURL(file);
  };

  // Handle Multi-File Select in ID Card Mode (Customer can pick Front & Back together in 1 click!)
  const handleMultiIdSelect = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const arr = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (arr[0]) loadImageFile(arr[0], 'Front Side', 'front');
    if (arr[1]) loadImageFile(arr[1], 'Back Side', 'back');
  };

  // Live Camera Access (Back Camera default on Mobile)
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
        'Camera permission block hai ya device par camera nahi mila. Mobile par "Camera Photo" file button use karein.'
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
          loadImageFile(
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

  const handleCreateOrder = async () => {
    if (!customerName.trim()) {
      setErrorMsg('Kripya apna naam likhein.');
      return;
    }
    if (!pdfFile && !autoA4PreviewUrl) {
      setErrorMsg('Kripya koi document upload karein ya camera se photo khinchein.');
      return;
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
        uploadBlob = pdfFile;
        uploadFileName = pdfFile.name;
      } else {
        // Upload the exact auto-generated Print-Ready A4 JPEG!
        const res = await fetch(autoA4PreviewUrl!);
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

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-5 md:p-6 shadow-sm space-y-6">
      {/* Live Camera Capture Modal */}
      {cameraTarget && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full overflow-hidden shadow-2xl">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
              <h3 className="font-black text-sm">
                📷 Capture {cameraTarget === 'back' ? 'Back Side' : cameraTarget === 'front' ? 'Front Side' : 'Document'}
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
                Click Photo &amp; Auto-Fit on A4
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Shop Header */}
      <div className="border-b border-slate-100 pb-4 flex flex-wrap justify-between items-center gap-3">
        <div>
          <span className="text-[11px] font-black uppercase tracking-wider text-purple-600">
            Shop ID: {shop.shop_code}
          </span>
          <h2 className="text-xl md:text-2xl font-black text-slate-900">
            {shop.shop_name} — Upload &amp; Print
          </h2>
          <p className="text-xs text-slate-500">
            Document ya Aadhaar Front-Back upload karein, live A4 preview check karein aur UPI QR ya Cash se pay karein.
          </p>
        </div>
        <span className="text-xs font-black px-3.5 py-2 rounded-xl bg-slate-100 text-slate-800 border border-slate-200">
          B&amp;W: ₹{shop.bw_rate_per_page}/pg • Color: ₹{shop.color_rate_per_page}/pg
        </span>
      </div>

      {!activeOrder ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT COLUMN: Customer Details + Upload/Camera + Print & Payment Settings */}
          <div className="lg:col-span-7 space-y-5">
            {/* Customer Name & Mobile */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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

            {/* Document Type Selector: Normal Doc vs Aadhaar/ID Front+Back */}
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
                    Marksheet, Form, Resume, Photo on A4
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setJobType('id_front_back');
                    setPdfFile(null);
                    setPdfPreviewUrl(null);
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
                    Dono side 1 hi A4 page par auto-set honge
                  </p>
                </button>
              </div>
            </div>

            {/* UPLOAD & CAMERA SECTION */}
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
                          if (f) loadImageFile(f, 'Document', 'standard');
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
                          if (f) loadImageFile(f, 'Camera Photo', 'standard');
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                </div>
                {frontItem && (
                  <div className="flex items-center justify-between bg-white px-3 py-2 rounded-xl border border-slate-200 text-xs">
                    <span className="font-bold text-emerald-700 truncate">
                      ✓ {frontItem.file.name} (Auto-fitted on A4)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setFrontItem({ ...frontItem, rotation: (frontItem.rotation + 90) % 360 })
                      }
                      className="px-2.5 py-1 bg-slate-100 rounded-lg font-bold hover:bg-slate-200 shrink-0"
                    >
                      ↻ Rotate 90°
                    </button>
                  </div>
                )}
                {pdfFile && (
                  <p className="text-xs font-bold text-emerald-700 bg-white px-3 py-2 rounded-xl border border-slate-200">
                    ✓ PDF Ready: {pdfFile.name}
                  </p>
                )}
              </div>
            ) : (
              /* AADHAAR / ID CARD FRONT + BACK (EK SAATH 2 PHOTO UPLOAD OR CAMERA) */
              <div className="p-4 rounded-2xl border-2 border-dashed border-purple-300 bg-purple-50/40 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-black text-slate-800">
                    2. Upload Aadhaar / ID Card Front &amp; Back (1 A4 Sheet)
                  </span>
                  <label className="cursor-pointer px-3.5 py-1.5 bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold rounded-xl">
                    ⚡ Select Both Photos Together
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
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* FRONT SLOT */}
                  <div className="bg-white p-3 rounded-xl border border-slate-200 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black text-slate-900">FRONT SIDE *</span>
                      {frontItem && (
                        <button
                          type="button"
                          onClick={() =>
                            setFrontItem({
                              ...frontItem,
                              rotation: (frontItem.rotation + 90) % 360,
                            })
                          }
                          className="text-[11px] font-bold text-purple-600 hover:underline"
                        >
                          ↻ Rotate
                        </button>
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
                            if (f) loadImageFile(f, 'Front Side', 'front');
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
                  <div className="bg-white p-3 rounded-xl border border-slate-200 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black text-slate-900">BACK SIDE *</span>
                      {backItem && (
                        <button
                          type="button"
                          onClick={() =>
                            setBackItem({
                              ...backItem,
                              rotation: (backItem.rotation + 90) % 360,
                            })
                          }
                          className="text-[11px] font-bold text-purple-600 hover:underline"
                        >
                          ↻ Rotate
                        </button>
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
                            if (f) loadImageFile(f, 'Back Side', 'back');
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

                {/* Front/Back Layout Toggle */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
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

            {/* Print Options */}
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Total Pages</label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={totalPages}
                  disabled={jobType === 'id_front_back'}
                  onChange={(e) => setTotalPages(Math.max(1, Number(e.target.value)))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-bold disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Color / B&amp;W</label>
                <select
                  value={colorMode}
                  onChange={(e) => setColorMode(e.target.value as 'bw' | 'color')}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-bold bg-white"
                >
                  <option value="bw">Black &amp; White</option>
                  <option value="color">Color Print</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Copies</label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={copies}
                  onChange={(e) => setCopies(Math.max(1, Number(e.target.value)))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-bold"
                />
              </div>
            </div>

            {/* Payment Option Picker */}
            <div>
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

          {/* RIGHT COLUMN: LIVE AUTO A4 SHEET PREVIEW + CHARGE SUMMARY */}
          <div className="lg:col-span-5 space-y-4">
            {/* LIVE AUTO A4 PREVIEW BOX */}
            <div className="bg-slate-100 border border-slate-200 rounded-2xl p-4 flex flex-col items-center">
              <div className="w-full flex items-center justify-between mb-2">
                <span className="text-xs font-black text-slate-800 uppercase">
                  Live A4 Print Preview
                </span>
                {autoA4PreviewUrl && (
                  <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                    Auto A4 Ready (210×297mm)
                  </span>
                )}
              </div>

              {autoA4PreviewUrl ? (
                <div className="w-full max-w-[260px] aspect-[210/297] bg-white shadow-xl border border-slate-300 overflow-hidden rounded">
                  <img
                    src={autoA4PreviewUrl}
                    alt="Auto A4 Sheet Preview"
                    className={`w-full h-full object-contain ${
                      colorMode === 'bw' ? 'grayscale contrast-125' : ''
                    }`}
                  />
                </div>
              ) : pdfPreviewUrl ? (
                <div className="w-full h-[300px] bg-white rounded-xl border border-slate-300 overflow-hidden">
                  <iframe
                    src={pdfPreviewUrl}
                    title="PDF Preview"
                    className="w-full h-full border-0"
                  />
                </div>
              ) : (
                <div className="w-full max-w-[240px] aspect-[210/297] bg-white border-2 border-dashed border-slate-300 rounded-lg flex flex-col items-center justify-center p-4 text-center text-xs text-slate-400">
                  <span className="text-3xl mb-2">📄</span>
                  <p className="font-bold text-slate-500">A4 Sheet Live Preview</p>
                  <p className="mt-1">
                    Photo ya Aadhaar Front-Back upload karte hi yahan exact A4 print preview dikhega.
                  </p>
                </div>
              )}
            </div>

            {/* PRINT CHARGE SUMMARY & SUBMIT */}
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 space-y-4">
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
                {submitting ? 'Uploading A4 Sheet...' : `Proceed to Pay ₹${totalAmount.toFixed(2)}`}
              </button>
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
              'Payment Verified! Aapka document Print Agent ko bhej diya gaya hai.'}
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
              setFrontItem(null);
              setBackItem(null);
              setPdfFile(null);
              setPdfPreviewUrl(null);
              setAutoA4PreviewUrl(null);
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