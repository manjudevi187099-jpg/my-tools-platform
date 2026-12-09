'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  A4LayoutPreset,
  A4PlacedItem,
  DocumentMode,
  EnhancementSettings,
  FourCorners,
  OutputSizePreset,
  Point,
  ScannedDocument,
} from '../../types/documentScanner';
import {
  detectAutoOrientation,
  detectDocumentCorners,
  getDefaultCorners,
  getDefaultSettingsForMode,
  loadOpenCV,
  processDocumentImage,
} from '../../utils/cvProcessor';
import {
  A4_LANDSCAPE_MM,
  A4_PORTRAIT_MM,
  ID_CARD_MM,
  downloadExactPdf,
  downloadSingleFormattedImage,
  renderA4SheetToDataUrl,
  triggerDownload,
} from '../../utils/a4ExportEngine';

type CornerKey = keyof FourCorners;

export default function DocumentScannerTool() {
  const [cvReady, setCvReady] = useState(false);
  const [documents, setDocuments] = useState<ScannedDocument[]>([]);
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [activeStep, setActiveStep] = useState<number>(1);

  // Camera state
  const [cameraOpen, setCameraOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Preview & Corner Editor state
  const [zoom, setZoom] = useState<number>(1);
  const [compareMode, setCompareMode] = useState<'side_by_side' | 'slider'>('side_by_side');
  const [sliderPos, setSliderPos] = useState<number>(50);
  const [draggingCorner, setDraggingCorner] = useState<CornerKey | null>(null);
  const cornerBoxRef = useRef<HTMLDivElement | null>(null);

  // A4 Designer & Output Settings
  const [outputPreset, setOutputPreset] = useState<OutputSizePreset>('a4_portrait');
  const [a4Layout, setA4Layout] = useState<A4LayoutPreset>('single');
  const [marginMm, setMarginMm] = useState<number>(12);
  const [customWidthMm, setCustomWidthMm] = useState<number>(150);
  const [customHeightMm, setCustomHeightMm] = useState<number>(210);
  const [a4Items, setA4Items] = useState<A4PlacedItem[]>([]);
  const [selectedA4Uid, setSelectedA4Uid] = useState<string | null>(null);
  const [draggingA4, setDraggingA4] = useState<{
    uid: string;
    mode: 'move' | 'resize';
    startX: number;
    startY: number;
    origXMm: number;
    origYMm: number;
    origWMm: number;
    origHMm: number;
  } | null>(null);
  const a4SheetRef = useRef<HTMLDivElement | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeDoc = documents.find((d) => d.id === activeDocId) || null;

  // Load OpenCV.js in background
  useEffect(() => {
    loadOpenCV().then((ready) => setCvReady(ready));
  }, []);

  // Re-run correction pipeline when corners or settings change
  const reprocessDocument = useCallback(
    (doc: ScannedDocument, newCorners: FourCorners, newSettings: EnhancementSettings) => {
      const img = new Image();
      img.onload = () => {
        const result = processDocumentImage(img, newCorners, newSettings);
        setDocuments((prev) =>
          prev.map((item) =>
            item.id === doc.id
              ? {
                  ...item,
                  corners: newCorners,
                  settings: newSettings,
                  correctedDataUrl: result.dataUrl,
                  correctedWidth: result.width,
                  correctedHeight: result.height,
                }
              : item
          )
        );
      };
      img.src = doc.originalDataUrl;
    },
    []
  );

  // Process uploaded files
  const handleFilesAdded = useCallback(async (fileList: FileList | File[]) => {
    const validFiles = Array.from(fileList).filter((f) =>
      ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(f.type)
    );
    if (validFiles.length === 0) return;

    setIsProcessing(true);
    const newlyCreated: ScannedDocument[] = [];

    for (const file of validFiles) {
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.readAsDataURL(file);
      });

      const img = await new Promise<HTMLImageElement>((resolve) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.src = dataUrl;
      });

      const detectedCorners = detectDocumentCorners(img);
      const initialSettings = getDefaultSettingsForMode('aadhaar');
      const initialWarped = processDocumentImage(img, detectedCorners, initialSettings);

      // Run 360° & upside-down orientation check on perspective-corrected canvas
      const checkCanvas = document.createElement('canvas');
      checkCanvas.width = initialWarped.width;
      checkCanvas.height = initialWarped.height;
      const cImg = await new Promise<HTMLImageElement>((resolve) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.src = initialWarped.dataUrl;
      });
      checkCanvas.getContext('2d')!.drawImage(cImg, 0, 0);

      const { suggestedRotation, detectedTypeLabel } = detectAutoOrientation(checkCanvas);
      const autoMode: DocumentMode = detectedTypeLabel.includes('ID Card')
        ? 'aadhaar'
        : detectedTypeLabel.includes('A4')
        ? 'a4_doc'
        : 'custom';

      const finalSettings: EnhancementSettings = {
        ...getDefaultSettingsForMode(autoMode),
        rotation: suggestedRotation,
      };
      const finalResult = processDocumentImage(img, detectedCorners, finalSettings);

      newlyCreated.push({
        id: `doc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: file.name.replace(/\.[^/.]+$/, '') || 'Scanned_Document',
        originalDataUrl: dataUrl,
        originalWidth: img.naturalWidth,
        originalHeight: img.naturalHeight,
        corners: detectedCorners,
        correctedDataUrl: finalResult.dataUrl,
        correctedWidth: finalResult.width,
        correctedHeight: finalResult.height,
        detectedTypeLabel,
        settings: finalSettings,
      });
    }

    setDocuments((prev) => {
      const combined = [...prev, ...newlyCreated];
      if (!activeDocId && newlyCreated.length > 0) {
        setActiveDocId(newlyCreated[0].id);
      } else if (newlyCreated.length > 0) {
        setActiveDocId(newlyCreated[newlyCreated.length - 1].id);
      }
      return combined;
    });

    setIsProcessing(false);
    setActiveStep(4);
  }, [activeDocId]);

  // Global Ctrl+V Paste Support
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const pastedFiles: File[] = [];
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.startsWith('image/')) {
          const blob = items[i].getAsFile();
          if (blob) pastedFiles.push(blob);
        }
      }
      if (pastedFiles.length > 0) {
        e.preventDefault();
        handleFilesAdded(pastedFiles);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleFilesAdded]);

  // Camera Capture handlers
  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
      streamRef.current = stream;
      setCameraOpen(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      }, 100);
    } catch {
      alert('Camera access denied ya device par camera available nahi hai. Kripya file upload use karein.');
    }
  };

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraOpen(false);
  };

  const captureFromCamera = () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (blob) {
          const file = new File([blob], `Camera_Scan_${Date.now()}.jpg`, { type: 'image/jpeg' });
          handleFilesAdded([file]);
        }
        stopCamera();
      },
      'image/jpeg',
      0.95
    );
  };

  // Interactive 4-Corner Dragging
  const handleCornerPointerMove = (e: React.PointerEvent) => {
    if (!draggingCorner || !cornerBoxRef.current || !activeDoc) return;
    const rect = cornerBoxRef.current.getBoundingClientRect();
    const nx = Math.min(0.995, Math.max(0.005, (e.clientX - rect.left) / rect.width));
    const ny = Math.min(0.995, Math.max(0.005, (e.clientY - rect.top) / rect.height));
    const updatedCorners: FourCorners = {
      ...activeDoc.corners,
      [draggingCorner]: { x: nx, y: ny },
    };
    setDocuments((prev) =>
      prev.map((d) => (d.id === activeDoc.id ? { ...d, corners: updatedCorners } : d))
    );
  };

  const handleCornerPointerUp = () => {
    if (draggingCorner && activeDoc) {
      reprocessDocument(activeDoc, activeDoc.corners, activeDoc.settings);
    }
    setDraggingCorner(null);
  };

  // Auto-generate A4 Layout Items whenever layout/preset/margin/documents change
  const rebuildA4Layout = useCallback(
    (
      layout: A4LayoutPreset,
      preset: OutputSizePreset,
      margin: number,
      docs: ScannedDocument[],
      currentActive: ScannedDocument | null
    ) => {
      if (docs.length === 0) {
        setA4Items([]);
        return;
      }
      const isLandscape = preset === 'a4_landscape';
      const pageW = isLandscape ? A4_LANDSCAPE_MM.width : A4_PORTRAIT_MM.width;
      const pageH = isLandscape ? A4_LANDSCAPE_MM.height : A4_PORTRAIT_MM.height;
      const availW = Math.max(40, pageW - margin * 2);
      const availH = Math.max(40, pageH - margin * 2);

      const primary = currentActive || docs[0];
      const secondary = docs.length > 1 ? docs[1] : primary;

      const fitBox = (
        doc: ScannedDocument,
        boxX: number,
        boxY: number,
        boxW: number,
        boxH: number,
        uid: string,
        label: string
      ): A4PlacedItem => {
        const aspect = doc.correctedWidth / Math.max(1, doc.correctedHeight);
        // If ID/Aadhaar card mode, keep realistic physical ID card size unless box is smaller
        let w = boxW;
        let h = w / aspect;
        if (h > boxH) {
          h = boxH;
          w = h * aspect;
        }
        if ((doc.settings.mode === 'aadhaar' || doc.settings.mode === 'id_card') && layout === 'front_back') {
          const cardW = Math.min(boxW, 92);
          const cardH = cardW / aspect;
          if (cardH <= boxH) {
            w = cardW;
            h = cardH;
          }
        }
        return {
          uid,
          docId: doc.id,
          label,
          dataUrl: doc.correctedDataUrl,
          xMm: Math.round((boxX + (boxW - w) / 2) * 10) / 10,
          yMm: Math.round((boxY + (boxH - h) / 2) * 10) / 10,
          widthMm: Math.round(w * 10) / 10,
          heightMm: Math.round(h * 10) / 10,
          aspectRatio: aspect,
        };
      };

      if (layout === 'single') {
        setA4Items([fitBox(primary, margin, margin, availW, availH, 'item_1', primary.name)]);
      } else if (layout === 'front_back') {
        if (isLandscape) {
          const halfW = (availW - 10) / 2;
          setA4Items([
            fitBox(primary, margin, margin, halfW, availH, 'item_front', 'Front Side'),
            fitBox(secondary, margin + halfW + 10, margin, halfW, availH, 'item_back', 'Back Side'),
          ]);
        } else {
          const halfH = (availH - 12) / 2;
          setA4Items([
            fitBox(primary, margin, margin, availW, halfH, 'item_front', 'Front Side'),
            fitBox(secondary, margin, margin + halfH + 12, availW, halfH, 'item_back', 'Back Side'),
          ]);
        }
      } else if (layout === 'grid_4') {
        const cellW = (availW - 10) / 2;
        const cellH = (availH - 10) / 2;
        const slots = [docs[0] || primary, docs[1] || primary, docs[2] || primary, docs[3] || primary];
        setA4Items([
          fitBox(slots[0], margin, margin, cellW, cellH, 'grid_1', 'Slot 1'),
          fitBox(slots[1], margin + cellW + 10, margin, cellW, cellH, 'grid_2', 'Slot 2'),
          fitBox(slots[2], margin, margin + cellH + 10, cellW, cellH, 'grid_3', 'Slot 3'),
          fitBox(slots[3], margin + cellW + 10, margin + cellH + 10, cellW, cellH, 'grid_4', 'Slot 4'),
        ]);
      }
    },
    []
  );

  useEffect(() => {
    if (a4Layout !== 'custom') {
      rebuildA4Layout(a4Layout, outputPreset, marginMm, documents, activeDoc);
    }
  }, [a4Layout, outputPreset, marginMm, documents, activeDoc, rebuildA4Layout]);

  // A4 Interactive Drag & Resize
  const handleA4PointerMove = (e: React.PointerEvent) => {
    if (!draggingA4 || !a4SheetRef.current) return;
    const rect = a4SheetRef.current.getBoundingClientRect();
    const pageW = outputPreset === 'a4_landscape' ? A4_LANDSCAPE_MM.width : A4_PORTRAIT_MM.width;
    const pageH = outputPreset === 'a4_landscape' ? A4_LANDSCAPE_MM.height : A4_PORTRAIT_MM.height;
    const dxMm = ((e.clientX - draggingA4.startX) / rect.width) * pageW;
    const dyMm = ((e.clientY - draggingA4.startY) / rect.height) * pageH;

    setA4Items((prev) =>
      prev.map((item) => {
        if (item.uid !== draggingA4.uid) return item;
        if (draggingA4.mode === 'move') {
          return {
            ...item,
            xMm: Math.min(pageW - item.widthMm, Math.max(0, Math.round((draggingA4.origXMm + dxMm) * 10) / 10)),
            yMm: Math.min(pageH - item.heightMm, Math.max(0, Math.round((draggingA4.origYMm + dyMm) * 10) / 10)),
          };
        } else {
          const newW = Math.min(pageW - item.xMm, Math.max(25, draggingA4.origWMm + dxMm));
          const newH = newW / item.aspectRatio;
          return {
            ...item,
            widthMm: Math.round(newW * 10) / 10,
            heightMm: Math.round(newH * 10) / 10,
          };
        }
      })
    );
  };

  // Export Handlers
  const handleDownloadJpeg = async (ext: 'jpeg' | 'jpg') => {
    if (!activeDoc) return;
    if (outputPreset === 'a4_portrait' || outputPreset === 'a4_landscape') {
      const orient = outputPreset === 'a4_portrait' ? 'portrait' : 'landscape';
      const sheetUrl = await renderA4SheetToDataUrl(a4Items, orient, 'image/jpeg');
      triggerDownload(sheetUrl, `${activeDoc.name}_A4.${ext}`);
    } else {
      await downloadSingleFormattedImage(
        activeDoc.correctedDataUrl,
        'image/jpeg',
        `${activeDoc.name}_Corrected.${ext}`
      );
    }
  };

  const handleDownloadPng = async () => {
    if (!activeDoc) return;
    await downloadSingleFormattedImage(
      activeDoc.correctedDataUrl,
      'image/png',
      `${activeDoc.name}_Corrected.png`
    );
  };

  const handleDownloadA4Jpeg = async () => {
    if (!activeDoc) return;
    const orient = outputPreset === 'a4_landscape' ? 'landscape' : 'portrait';
    const sheetUrl = await renderA4SheetToDataUrl(a4Items, orient, 'image/jpeg');
    triggerDownload(sheetUrl, `${activeDoc.name}_A4_PrintReady.jpeg`);
  };

  const handleDownloadPdf = async () => {
    if (!activeDoc) return;
    await downloadExactPdf({
      preset: outputPreset,
      items: a4Items,
      singleDataUrl: activeDoc.correctedDataUrl,
      singleAspectRatio: activeDoc.correctedWidth / Math.max(1, activeDoc.correctedHeight),
      customWidthMm,
      customHeightMm,
      filename: `${activeDoc.name}_${outputPreset}.pdf`,
    });
  };

  const handlePrint = () => {
    window.print();
  };

  const isLandscapeA4 = outputPreset === 'a4_landscape';
  const currentA4Dimensions = isLandscapeA4 ? A4_LANDSCAPE_MM : A4_PORTRAIT_MM;

  return (
    <div className="w-full max-w-7xl mx-auto px-4 py-6 font-sans text-slate-800">
      {/* Dedicated Borderless A4 Print Stylesheet */}
      <style jsx global>{`
        @media print {
          body * {
            visibility: hidden !important;
          }
          #dhamaka-print-sheet,
          #dhamaka-print-sheet * {
            visibility: visible !important;
          }
          #dhamaka-print-sheet {
            position: fixed !important;
            left: 0 !important;
            top: 0 !important;
            width: ${isLandscapeA4 ? '297mm' : '210mm'} !important;
            height: ${isLandscapeA4 ? '210mm' : '297mm'} !important;
            margin: 0 !important;
            padding: 0 !important;
            box-shadow: none !important;
            border: none !important;
            background: #ffffff !important;
            z-index: 99999 !important;
          }
          @page {
            size: A4 ${isLandscapeA4 ? 'landscape' : 'portrait'};
            margin: 0;
          }
        }
      `}</style>

      {/* Top Status & Workflow Progress Stepper */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 mb-6 shadow-sm no-print">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              100% Local Browser Privacy (No Server Upload)
            </span>
            <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-bold bg-purple-50 text-purple-700 border border-purple-200">
              CV Engine: {cvReady ? 'OpenCV.js + Homography Active' : 'High-Speed Homography Active'}
            </span>
          </div>
          {documents.length > 0 && (
            <button
              onClick={() => fileInputRef.current?.click()}
              className="text-xs font-bold px-3.5 py-2 rounded-xl bg-slate-900 text-white hover:bg-purple-600 transition-colors"
            >
              + Add Another Document (Front/Back)
            </button>
          )}
        </div>

        {/* 8-Step Visual Workflow Indicator */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 text-center text-xs font-bold">
          {[
            { step: 1, label: '1. Upload' },
            { step: 2, label: '2. Auto Detect' },
            { step: 3, label: '3. Auto Fix' },
            { step: 4, label: '4. Preview & Crop' },
            { step: 5, label: '5. Output Size' },
            { step: 6, label: '6. A4 Designer' },
            { step: 7, label: '7. Final View' },
            { step: 8, label: '8. Export / Print' },
          ].map((s) => (
            <button
              key={s.step}
              onClick={() => documents.length > 0 && setActiveStep(s.step)}
              className={`py-2 px-2 rounded-xl border transition-all ${
                activeStep >= s.step && documents.length > 0
                  ? 'bg-purple-600 text-white border-purple-600 shadow-sm'
                  : 'bg-slate-50 text-slate-500 border-slate-200'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {/* Hidden File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/jpg,image/png,image/webp"
        multiple
        className="hidden"
        onChange={(e) => e.target.files && handleFilesAdded(e.target.files)}
      />

      {/* Camera Modal */}
      {cameraOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
              <h3 className="font-bold">Camera Document Capture</h3>
              <button onClick={stopCamera} className="text-sm px-3 py-1 bg-slate-700 rounded-lg">
                Close ✕
              </button>
            </div>
            <div className="bg-black relative aspect-video flex items-center justify-center">
              <video ref={videoRef} autoPlay playsInline className="w-full h-full object-contain" />
              <div className="absolute inset-6 border-2 border-dashed border-emerald-400/80 rounded-xl pointer-events-none" />
            </div>
            <div className="p-4 flex justify-center gap-4 bg-slate-50">
              <button
                onClick={captureFromCamera}
                className="px-8 py-3 bg-purple-600 hover:bg-purple-700 text-white font-black rounded-xl shadow-lg"
              >
                Capture Photo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 1: UPLOAD AREA (Always accessible if no docs, or compact bar when docs exist) */}
      {documents.length === 0 ? (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (e.dataTransfer.files) handleFilesAdded(e.dataTransfer.files);
          }}
          className="border-2 border-dashed border-purple-300 bg-gradient-to-b from-purple-50/60 to-white rounded-3xl p-10 md:p-16 text-center transition-all hover:border-purple-500 shadow-sm"
        >
          <div className="w-20 h-20 mx-auto mb-5 rounded-2xl bg-purple-600 text-white flex items-center justify-center text-3xl font-black shadow-lg shadow-purple-200">
            📄
          </div>
          <h2 className="text-2xl md:text-3xl font-black text-slate-900 mb-2">
            Upload Crooked, Tilted, Upside-Down or Dark Document Photo
          </h2>
          <p className="text-slate-600 max-w-2xl mx-auto mb-8 text-sm md:text-base">
            Supports Aadhaar Card (Front & Back), PAN, Voter ID, Driving Licence, Passport,
            Marksheet, Certificates, Ration Card, Bank Passbook & A4 Forms (JPG, PNG, WEBP).
          </p>

          <div className="flex flex-wrap items-center justify-center gap-4 mb-6">
            <button
              onClick={() => fileInputRef.current?.click()}
              className="px-8 py-4 bg-purple-600 hover:bg-purple-700 text-white font-black rounded-2xl shadow-lg shadow-purple-200 transition-all"
            >
              Browse Images (Single / Multiple)
            </button>
            <button
              onClick={startCamera}
              className="px-7 py-4 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-2xl shadow-md transition-all"
            >
              Capture via Camera
            </button>
          </div>

          <p className="text-xs font-semibold text-slate-500">
            Tip: Drag & drop files here or press <kbd className="px-2 py-0.5 bg-slate-200 rounded">Ctrl + V</kbd> to paste any screenshot/photo directly.
          </p>

          {isProcessing && (
            <div className="mt-6 inline-flex items-center gap-3 px-5 py-2.5 rounded-full bg-purple-100 text-purple-800 font-bold text-sm">
              <span className="w-4 h-4 border-2 border-purple-700 border-t-transparent rounded-full animate-spin" />
              Detecting Edges, Fixing Perspective & Cleaning Shadows...
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-8">
          {/* Document Queue Bar (For Aadhaar Front + Back / Multiple Documents) */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3 overflow-x-auto pb-1">
              {documents.map((doc, idx) => (
                <div
                  key={doc.id}
                  onClick={() => setActiveDocId(doc.id)}
                  className={`cursor-pointer flex items-center gap-3 p-2 pr-4 rounded-xl border-2 transition-all shrink-0 ${
                    doc.id === activeDocId
                      ? 'border-purple-600 bg-purple-50/70'
                      : 'border-slate-200 bg-slate-50 hover:border-slate-300'
                  }`}
                >
                  <img
                    src={doc.correctedDataUrl}
                    alt={doc.name}
                    className="w-12 h-12 object-cover rounded-lg border border-slate-200 bg-white"
                  />
                  <div>
                    <p className="text-xs font-black text-slate-900">
                      #{idx + 1} {doc.name.slice(0, 18)}
                    </p>
                    <p className="text-[11px] font-semibold text-purple-700">
                      {doc.detectedTypeLabel}
                    </p>
                  </div>
                  {documents.length > 1 && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        const filtered = documents.filter((d) => d.id !== doc.id);
                        setDocuments(filtered);
                        if (activeDocId === doc.id) {
                          setActiveDocId(filtered[0]?.id || null);
                        }
                      }}
                      className="ml-1 text-xs text-slate-400 hover:text-red-600 font-bold"
                      title="Remove"
                    >
                      ✕
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={startCamera}
                className="px-3.5 py-2 text-xs font-bold rounded-xl border border-slate-300 hover:bg-slate-100"
              >
                Camera
              </button>
              <button
                onClick={() => {
                  setDocuments([]);
                  setActiveDocId(null);
                  setA4Items([]);
                  setActiveStep(1);
                }}
                className="px-3.5 py-2 text-xs font-bold rounded-xl border border-red-200 text-red-600 hover:bg-red-50"
              >
                Clear All
              </button>
            </div>
          </div>

          {activeDoc && (
            <>
              {/* SPECIAL DOCUMENT MODES & QUICK CORRECTION TOOLBAR */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100">
                  <div>
                    <span className="text-xs font-black uppercase tracking-wider text-purple-600">
                      Special Document Mode
                    </span>
                    <div className="flex flex-wrap gap-2 mt-2">
                      {(
                        [
                          { id: 'aadhaar', label: 'Aadhaar Card Mode' },
                          { id: 'id_card', label: 'ID Card (PAN/DL/Voter)' },
                          { id: 'a4_doc', label: 'A4 Document Mode' },
                          { id: 'custom', label: 'Custom Document' },
                        ] as { id: DocumentMode; label: string }[]
                      ).map((m) => (
                        <button
                          key={m.id}
                          onClick={() => {
                            const updated: EnhancementSettings = {
                              ...getDefaultSettingsForMode(m.id),
                              rotation: activeDoc.settings.rotation,
                              fineAngle: activeDoc.settings.fineAngle,
                            };
                            reprocessDocument(activeDoc, activeDoc.corners, updated);
                          }}
                          className={`px-4 py-2 rounded-xl text-xs font-bold border transition-all ${
                            activeDoc.settings.mode === m.id
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Rotation, Zoom & Compare Controls */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() =>
                        reprocessDocument(activeDoc, activeDoc.corners, {
                          ...activeDoc.settings,
                          rotation: (activeDoc.settings.rotation + 270) % 360,
                        })
                      }
                      className="px-3 py-2 text-xs font-bold bg-slate-100 hover:bg-slate-200 rounded-xl"
                    >
                      ↺ Rotate 90° L
                    </button>
                    <button
                      onClick={() =>
                        reprocessDocument(activeDoc, activeDoc.corners, {
                          ...activeDoc.settings,
                          rotation: (activeDoc.settings.rotation + 90) % 360,
                        })
                      }
                      className="px-3 py-2 text-xs font-bold bg-slate-100 hover:bg-slate-200 rounded-xl"
                    >
                      ↻ Rotate 90° R
                    </button>
                    <button
                      onClick={() =>
                        reprocessDocument(activeDoc, activeDoc.corners, {
                          ...activeDoc.settings,
                          rotation: (activeDoc.settings.rotation + 180) % 360,
                        })
                      }
                      className="px-3 py-2 text-xs font-bold bg-slate-100 hover:bg-slate-200 rounded-xl"
                    >
                      ⇅ Flip 180°
                    </button>
                    <button
                      onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.15).toFixed(2)))}
                      className="px-3 py-2 text-xs font-bold bg-slate-100 hover:bg-slate-200 rounded-xl"
                    >
                      Zoom -
                    </button>
                    <button
                      onClick={() => setZoom((z) => Math.min(2.2, +(z + 0.15).toFixed(2)))}
                      className="px-3 py-2 text-xs font-bold bg-slate-100 hover:bg-slate-200 rounded-xl"
                    >
                      Zoom +
                    </button>
                    <button
                      onClick={() =>
                        setCompareMode((m) => (m === 'side_by_side' ? 'slider' : 'side_by_side'))
                      }
                      className="px-3 py-2 text-xs font-bold bg-purple-100 text-purple-800 hover:bg-purple-200 rounded-xl"
                    >
                      {compareMode === 'side_by_side' ? 'Split Slider Compare' : 'Side-by-Side View'}
                    </button>
                    <button
                      onClick={() => {
                        const resetC = getDefaultCorners();
                        const resetS = getDefaultSettingsForMode(activeDoc.settings.mode);
                        setZoom(1);
                        reprocessDocument(activeDoc, resetC, resetS);
                      }}
                      className="px-3 py-2 text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 rounded-xl"
                    >
                      Reset
                    </button>
                  </div>
                </div>

                {/* Fine Image Enhancement Sliders */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 pt-4">
                  <div>
                    <div className="flex justify-between text-xs font-bold mb-1">
                      <span>Fine Tilt / Skew</span>
                      <span>{activeDoc.settings.fineAngle}°</span>
                    </div>
                    <input
                      type="range"
                      min={-15}
                      max={15}
                      step={0.5}
                      value={activeDoc.settings.fineAngle}
                      onChange={(e) =>
                        reprocessDocument(activeDoc, activeDoc.corners, {
                          ...activeDoc.settings,
                          fineAngle: parseFloat(e.target.value),
                        })
                      }
                      className="w-full accent-purple-600"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-xs font-bold mb-1">
                      <span>Shadow Removal</span>
                      <span>{activeDoc.settings.shadowRemoval}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={activeDoc.settings.shadowRemoval}
                      onChange={(e) =>
                        reprocessDocument(activeDoc, activeDoc.corners, {
                          ...activeDoc.settings,
                          shadowRemoval: parseInt(e.target.value, 10),
                        })
                      }
                      className="w-full accent-purple-600"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-xs font-bold mb-1">
                      <span>Brightness</span>
                      <span>{activeDoc.settings.brightness}</span>
                    </div>
                    <input
                      type="range"
                      min={-40}
                      max={40}
                      value={activeDoc.settings.brightness}
                      onChange={(e) =>
                        reprocessDocument(activeDoc, activeDoc.corners, {
                          ...activeDoc.settings,
                          brightness: parseInt(e.target.value, 10),
                        })
                      }
                      className="w-full accent-purple-600"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-xs font-bold mb-1">
                      <span>Contrast</span>
                      <span>{activeDoc.settings.contrast}</span>
                    </div>
                    <input
                      type="range"
                      min={-40}
                      max={50}
                      value={activeDoc.settings.contrast}
                      onChange={(e) =>
                        reprocessDocument(activeDoc, activeDoc.corners, {
                          ...activeDoc.settings,
                          contrast: parseInt(e.target.value, 10),
                        })
                      }
                      className="w-full accent-purple-600"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-xs font-bold mb-1">
                      <span>Text & QR Sharpness</span>
                      <span>{activeDoc.settings.sharpness}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={activeDoc.settings.sharpness}
                      onChange={(e) =>
                        reprocessDocument(activeDoc, activeDoc.corners, {
                          ...activeDoc.settings,
                          sharpness: parseInt(e.target.value, 10),
                        })
                      }
                      className="w-full accent-purple-600"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-6 mt-4 pt-3 border-t border-slate-100 text-xs font-bold">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={activeDoc.settings.cleanWhiteBg}
                      onChange={(e) =>
                        reprocessDocument(activeDoc, activeDoc.corners, {
                          ...activeDoc.settings,
                          cleanWhiteBg: e.target.checked,
                        })
                      }
                      className="w-4 h-4 accent-purple-600"
                    />
                    Clean White Background (Best for A4 Forms / Certificates)
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={activeDoc.settings.preserveAspectRatio}
                      onChange={(e) =>
                        reprocessDocument(activeDoc, activeDoc.corners, {
                          ...activeDoc.settings,
                          preserveAspectRatio: e.target.checked,
                        })
                      }
                      className="w-4 h-4 accent-purple-600"
                    />
                    Lock Standard Document Proportions (ISO ID / A4)
                  </label>
                </div>
              </div>

              {/* STEP 4: BEFORE & AFTER PREVIEW + INTERACTIVE 4-CORNER ADJUSTMENT */}
              {compareMode === 'side_by_side' ? (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* LEFT PANEL: ORIGINAL + 4-CORNER DRAGGABLE HANDLES */}
                  <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex flex-col">
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-xs font-black uppercase tracking-wider text-slate-600">
                        LEFT: Original Image (Drag 4 Corners to Adjust Crop/Perspective)
                      </span>
                      <button
                        onClick={() => {
                          const img = new Image();
                          img.onload = () => {
                            const autoC = detectDocumentCorners(img);
                            reprocessDocument(activeDoc, autoC, activeDoc.settings);
                          };
                          img.src = activeDoc.originalDataUrl;
                        }}
                        className="text-xs font-bold text-purple-600 hover:underline"
                      >
                        Re-Detect Corners
                      </button>
                    </div>

                    <div className="flex-1 bg-slate-100 rounded-xl p-4 flex items-center justify-center overflow-auto min-h-[360px]">
                      <div
                        ref={cornerBoxRef}
                        onPointerMove={handleCornerPointerMove}
                        onPointerUp={handleCornerPointerUp}
                        onPointerLeave={handleCornerPointerUp}
                        className="relative inline-block select-none touch-none shadow-md"
                      >
                        <img
                          src={activeDoc.originalDataUrl}
                          alt="Original Document"
                          draggable={false}
                          className="max-h-[420px] w-auto block rounded"
                        />
                        {/* SVG Quad Polygon Overlay */}
                        <svg
                          viewBox="0 0 100 100"
                          preserveAspectRatio="none"
                          className="absolute inset-0 w-full h-full pointer-events-none"
                        >
                          <polygon
                            points={`${activeDoc.corners.topLeft.x * 100},${activeDoc.corners.topLeft.y * 100} ${
                              activeDoc.corners.topRight.x * 100
                            },${activeDoc.corners.topRight.y * 100} ${
                              activeDoc.corners.bottomRight.x * 100
                            },${activeDoc.corners.bottomRight.y * 100} ${
                              activeDoc.corners.bottomLeft.x * 100
                            },${activeDoc.corners.bottomLeft.y * 100}`}
                            fill="rgba(124, 58, 237, 0.16)"
                            stroke="#7c3aed"
                            strokeWidth="0.7"
                          />
                        </svg>

                        {/* 4 Draggable Corner Handles */}
                        {(
                          ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'] as CornerKey[]
                        ).map((key) => {
                          const pt: Point = activeDoc.corners[key];
                          return (
                            <div
                              key={key}
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                setDraggingCorner(key);
                              }}
                              style={{ left: `${pt.x * 100}%`, top: `${pt.y * 100}%` }}
                              className="absolute -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-purple-600 border-2 border-white shadow-lg cursor-grab active:cursor-grabbing hover:scale-125 transition-transform"
                              title={`Drag ${key}`}
                            />
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* RIGHT PANEL: AUTOMATICALLY CORRECTED IMAGE */}
                  <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex flex-col">
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-xs font-black uppercase tracking-wider text-emerald-700">
                        RIGHT: Automatically Corrected & Straightened ({activeDoc.correctedWidth} ×{' '}
                        {activeDoc.correctedHeight} px)
                      </span>
                      <span className="text-xs font-bold text-slate-500">
                        Zoom: {Math.round(zoom * 100)}%
                      </span>
                    </div>

                    <div className="flex-1 bg-slate-100 rounded-xl p-4 flex items-center justify-center overflow-auto min-h-[360px]">
                      <img
                        src={activeDoc.correctedDataUrl}
                        alt="Corrected Document"
                        style={{ transform: `scale(${zoom})`, transformOrigin: 'center' }}
                        className="max-h-[420px] w-auto object-contain rounded shadow-lg bg-white transition-transform"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                /* SPLIT SLIDER COMPARE VIEW */
                <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs font-black text-slate-700">
                      Before (Left) vs After Auto-Fix (Right) — Move Slider to Inspect
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={sliderPos}
                      onChange={(e) => setSliderPos(parseInt(e.target.value, 10))}
                      className="w-48 accent-purple-600"
                    />
                  </div>
                  <div className="relative max-w-2xl mx-auto overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
                    <img
                      src={activeDoc.correctedDataUrl}
                      alt="After"
                      className="w-full max-h-[460px] object-contain block bg-white"
                    />
                    <div
                      style={{ width: `${sliderPos}%` }}
                      className="absolute inset-y-0 left-0 overflow-hidden border-r-2 border-purple-600"
                    >
                      <img
                        src={activeDoc.originalDataUrl}
                        alt="Before"
                        className="w-full max-h-[460px] object-contain block"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 5 & STEP 6: OUTPUT SIZE & A4 PAGE DESIGNER (SINGLE / FRONT-BACK / 4-UP / CUSTOM) */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
                  <div>
                    <h3 className="text-lg font-black text-slate-900">
                      Output Size & A4 Print Page Designer
                    </h3>
                    <p className="text-xs text-slate-500">
                      Print Aadhaar Front & Back on one A4 page, arrange multiple docs, or drag/resize freely.
                    </p>
                  </div>

                  {/* Output Size Selector */}
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        { id: 'original', label: 'Original Size' },
                        { id: 'id_card', label: 'Aadhaar / ID Card (85.6×54mm)' },
                        { id: 'a4_portrait', label: 'A4 Portrait (210×297mm)' },
                        { id: 'a4_landscape', label: 'A4 Landscape (297×210mm)' },
                        { id: 'custom', label: 'Custom Size (mm)' },
                      ] as { id: OutputSizePreset; label: string }[]
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        onClick={() => {
                          setOutputPreset(opt.id);
                          setActiveStep(6);
                        }}
                        className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all ${
                          outputPreset === opt.id
                            ? 'bg-purple-600 text-white border-purple-600'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Custom mm inputs if Custom Size chosen */}
                {outputPreset === 'custom' && (
                  <div className="flex flex-wrap items-center gap-4 mb-5 p-4 bg-slate-50 rounded-xl border border-slate-200 text-xs font-bold">
                    <label className="flex items-center gap-2">
                      Width (mm):
                      <input
                        type="number"
                        min={20}
                        max={600}
                        value={customWidthMm}
                        onChange={(e) => setCustomWidthMm(Math.max(20, Number(e.target.value)))}
                        className="w-24 px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                      />
                    </label>
                    <label className="flex items-center gap-2">
                      Height (mm):
                      <input
                        type="number"
                        min={20}
                        max={600}
                        value={customHeightMm}
                        onChange={(e) => setCustomHeightMm(Math.max(20, Number(e.target.value)))}
                        className="w-24 px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                      />
                    </label>
                  </div>
                )}

                {/* A4 Layout Controls (When A4 Portrait or Landscape is selected) */}
                {(outputPreset === 'a4_portrait' || outputPreset === 'a4_landscape') && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    {/* Left Controls */}
                    <div className="lg:col-span-4 space-y-4 bg-slate-50 p-4 rounded-xl border border-slate-200">
                      <div>
                        <label className="block text-xs font-black text-slate-700 mb-2">
                          A4 Multi-Document Layout
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          {(
                            [
                              { id: 'single', label: '1 Document (Fit A4)' },
                              { id: 'front_back', label: '2 Docs (Aadhaar Front+Back)' },
                              { id: 'grid_4', label: '4 Docs Grid' },
                              { id: 'custom', label: 'Custom Free Position' },
                            ] as { id: A4LayoutPreset; label: string }[]
                          ).map((l) => (
                            <button
                              key={l.id}
                              onClick={() => setA4Layout(l.id)}
                              className={`p-2.5 rounded-xl text-xs font-bold border text-left transition-all ${
                                a4Layout === l.id
                                  ? 'bg-slate-900 text-white border-slate-900'
                                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              {l.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <div className="flex justify-between text-xs font-bold mb-1">
                          <span>Page Margin</span>
                          <span>{marginMm} mm</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={35}
                          value={marginMm}
                          onChange={(e) => setMarginMm(parseInt(e.target.value, 10))}
                          className="w-full accent-purple-600"
                        />
                      </div>

                      {/* Add any uploaded document onto the A4 canvas */}
                      <div>
                        <span className="block text-xs font-black text-slate-700 mb-2">
                          Add Document to A4 Sheet
                        </span>
                        <div className="flex flex-wrap gap-2">
                          {documents.map((d, i) => (
                            <button
                              key={d.id}
                              onClick={() => {
                                setA4Layout('custom');
                                const aspect = d.correctedWidth / Math.max(1, d.correctedHeight);
                                const wMm = 85.6;
                                const hMm = Math.round((wMm / aspect) * 10) / 10;
                                setA4Items((prev) => [
                                  ...prev,
                                  {
                                    uid: `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                                    docId: d.id,
                                    label: d.name,
                                    dataUrl: d.correctedDataUrl,
                                    xMm: marginMm + prev.length * 8,
                                    yMm: marginMm + prev.length * 12,
                                    widthMm: wMm,
                                    heightMm: hMm,
                                    aspectRatio: aspect,
                                  },
                                ]);
                              }}
                              className="px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold hover:border-purple-600"
                            >
                              + Place Doc #{i + 1}
                            </button>
                          ))}
                        </div>
                      </div>

                      <button
                        onClick={() =>
                          rebuildA4Layout(
                            a4Layout === 'custom' ? 'single' : a4Layout,
                            outputPreset,
                            marginMm,
                            documents,
                            activeDoc
                          )
                        }
                        className="w-full py-2 text-xs font-bold bg-purple-100 text-purple-800 rounded-xl hover:bg-purple-200"
                      >
                        Auto-Center & Align on A4
                      </button>
                    </div>

                    {/* STEP 7: LIVE INTERACTIVE A4 PAGE PREVIEW (Also used directly by Print CSS) */}
                    <div className="lg:col-span-8 bg-slate-200/80 p-6 rounded-2xl flex flex-col items-center justify-center">
                      <span className="text-xs font-bold text-slate-600 mb-3">
                        Final A4 Preview ({currentA4Dimensions.width} × {currentA4Dimensions.height} mm) — Drag image to move, drag bottom-right corner to resize
                      </span>

                      <div
                        id="dhamaka-print-sheet"
                        ref={a4SheetRef}
                        onPointerMove={handleA4PointerMove}
                        onPointerUp={() => setDraggingA4(null)}
                        onPointerLeave={() => setDraggingA4(null)}
                        style={{
                          aspectRatio: `${currentA4Dimensions.width} / ${currentA4Dimensions.height}`,
                        }}
                        className={`relative bg-white shadow-2xl border border-slate-300 overflow-hidden select-none touch-none ${
                          isLandscapeA4 ? 'w-full max-w-[640px]' : 'w-full max-w-[420px]'
                        }`}
                      >
                        {a4Items.map((item) => {
                          const leftPct = (item.xMm / currentA4Dimensions.width) * 100;
                          const topPct = (item.yMm / currentA4Dimensions.height) * 100;
                          const widthPct = (item.widthMm / currentA4Dimensions.width) * 100;
                          const heightPct = (item.heightMm / currentA4Dimensions.height) * 100;
                          const isSelected = selectedA4Uid === item.uid;

                          return (
                            <div
                              key={item.uid}
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                setSelectedA4Uid(item.uid);
                                setDraggingA4({
                                  uid: item.uid,
                                  mode: 'move',
                                  startX: e.clientX,
                                  startY: e.clientY,
                                  origXMm: item.xMm,
                                  origYMm: item.yMm,
                                  origWMm: item.widthMm,
                                  origHMm: item.heightMm,
                                });
                              }}
                              style={{
                                left: `${leftPct}%`,
                                top: `${topPct}%`,
                                width: `${widthPct}%`,
                                height: `${heightPct}%`,
                              }}
                              className={`absolute cursor-move group ${
                                isSelected ? 'ring-2 ring-purple-600' : 'hover:ring-1 hover:ring-purple-400'
                              }`}
                            >
                              <img
                                src={item.dataUrl}
                                alt={item.label}
                                draggable={false}
                                className="w-full h-full object-fill block"
                              />
                              {/* Resize Handle (Hidden during Print) */}
                              <div
                                onPointerDown={(e) => {
                                  e.stopPropagation();
                                  setSelectedA4Uid(item.uid);
                                  setDraggingA4({
                                    uid: item.uid,
                                    mode: 'resize',
                                    startX: e.clientX,
                                    startY: e.clientY,
                                    origXMm: item.xMm,
                                    origYMm: item.yMm,
                                    origWMm: item.widthMm,
                                    origHMm: item.heightMm,
                                  });
                                }}
                                className="no-print absolute -right-2 -bottom-2 w-4 h-4 bg-purple-600 border-2 border-white rounded-full cursor-nwse-resize opacity-80 group-hover:opacity-100"
                                title="Drag to Resize"
                              />
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {/* Non-A4 Direct Single Preview + Hidden Print Target */}
                {outputPreset !== 'a4_portrait' && outputPreset !== 'a4_landscape' && (
                  <div className="bg-slate-100 rounded-2xl p-6 flex flex-col items-center">
                    <span className="text-xs font-bold text-slate-600 mb-3">
                      Final Output Preview ({outputPreset === 'id_card' ? `${ID_CARD_MM.width} × ${ID_CARD_MM.height} mm` : outputPreset === 'custom' ? `${customWidthMm} × ${customHeightMm} mm` : `${activeDoc.correctedWidth} × ${activeDoc.correctedHeight} px`})
                    </span>
                    <div id="dhamaka-print-sheet" className="bg-white p-2 shadow-lg rounded-lg inline-block">
                      <img
                        src={activeDoc.correctedDataUrl}
                        alt="Final Output"
                        className="max-h-[380px] w-auto object-contain block"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* STEP 8: FINAL EXPORT & DIRECT PRINT ACTION BAR */}
              <div className="bg-slate-900 text-white rounded-2xl p-6 shadow-xl">
                <div className="flex flex-col md:flex-row items-center justify-between gap-4 mb-6">
                  <div>
                    <h3 className="text-xl font-black">Final Export & Direct A4 Print</h3>
                    <p className="text-xs text-slate-300">
                      High-resolution print-ready files with preserved QR codes, photos, and exact A4 dimensions.
                    </p>
                  </div>

                  {/* 3 Primary Final Action Buttons */}
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      onClick={() => handleDownloadJpeg('jpeg')}
                      className="px-6 py-3.5 bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-black rounded-xl text-sm shadow-lg transition-all"
                    >
                      DOWNLOAD JPEG
                    </button>
                    <button
                      onClick={handleDownloadPdf}
                      className="px-6 py-3.5 bg-purple-600 hover:bg-purple-500 text-white font-black rounded-xl text-sm shadow-lg transition-all"
                    >
                      DOWNLOAD PDF
                    </button>
                    <button
                      onClick={handlePrint}
                      className="px-6 py-3.5 bg-amber-400 hover:bg-amber-300 text-slate-950 font-black rounded-xl text-sm shadow-lg transition-all"
                    >
                      PRINT DOCUMENT
                    </button>
                  </div>
                </div>

                {/* All 6 Specific Download Format Buttons */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-4 border-t border-slate-800 text-xs font-bold">
                  <button
                    onClick={() =>
                      downloadSingleFormattedImage(
                        activeDoc.correctedDataUrl,
                        'image/jpeg',
                        `${activeDoc.name}_Corrected.jpeg`
                      )
                    }
                    className="py-2.5 px-3 bg-slate-800 hover:bg-slate-700 rounded-xl text-center"
                  >
                    1. Corrected JPEG
                  </button>
                  <button
                    onClick={() =>
                      downloadSingleFormattedImage(
                        activeDoc.correctedDataUrl,
                        'image/jpeg',
                        `${activeDoc.name}_Corrected.jpg`
                      )
                    }
                    className="py-2.5 px-3 bg-slate-800 hover:bg-slate-700 rounded-xl text-center"
                  >
                    2. Corrected JPG
                  </button>
                  <button
                    onClick={handleDownloadPng}
                    className="py-2.5 px-3 bg-slate-800 hover:bg-slate-700 rounded-xl text-center"
                  >
                    3. Corrected PNG
                  </button>
                  <button
                    onClick={handleDownloadA4Jpeg}
                    className="py-2.5 px-3 bg-slate-800 hover:bg-slate-700 rounded-xl text-center"
                  >
                    4. A4 JPEG
                  </button>
                  <button
                    onClick={handleDownloadPdf}
                    className="py-2.5 px-3 bg-slate-800 hover:bg-slate-700 rounded-xl text-center"
                  >
                    5. A4 PDF
                  </button>
                  <button
                    onClick={() =>
                      triggerDownload(activeDoc.originalDataUrl, `${activeDoc.name}_Original.jpg`)
                    }
                    className="py-2.5 px-3 bg-slate-800 hover:bg-slate-700 rounded-xl text-center"
                  >
                    6. Original Size
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}