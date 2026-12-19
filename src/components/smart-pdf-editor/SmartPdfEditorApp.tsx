'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  AlertTriangle,
  ArrowLeft,
  Bold,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Eye,
  EyeOff,
  Lock,
  FileSearch,
  FileText,
  Italic,
  Languages,
  Layers,
  Loader2,
  Plus,
  Redo2,
  RotateCcw,
  RotateCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Underline,
  Undo2,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  analyzeAndExtractPdf,
  loadPdfDocument,
  renderPdfPageToCanvas,
  sampleBgColorFromCanvas,
  sampleBlockColorsFromCanvas,
  validatePdfFile,
} from '../../lib/smart-pdf-editor/pdfEngine';
import {
  convertKrutiDevOrDevLysToUnicode,
  EDITOR_FONT_FAMILIES,
  ensureHindiFontsLoaded,
  hasBrokenHindiGlyphs,
} from '../../lib/smart-pdf-editor/hindiFontEngine';
import type {
  DocumentAnalysis,
  EditorMode,
  ExtractedTextBlock,
} from '../../lib/smart-pdf-editor/types';
import RichTextEditorModeB, { buildHtmlFromBlocks } from './RichTextEditorModeB';
import OcrAndExportBar from './OcrAndExportBar';
import ProToolsBar from './ProToolsBar';
import OverlayCanvasLayer from './OverlayCanvasLayer';
import SignaturePadModal from './SignaturePadModal';
import StampCreatorModal from './StampCreatorModal';
import PdfPageCard from './PdfPageCard';
import BulkStampSignModal, { type BulkApplyPayload } from './BulkStampSignModal';
import {
  deleteSavedAsset,
  listSavedAssets,
  removeWhiteBackgroundFromDataUrl,
  saveAssetToLocal,
} from '../../lib/smart-pdf-editor/assetStorage';
import type {
  ActiveTool,
  OverlayItem,
  PageSlot,
  PendingPlaceAsset,
  SavedAsset,
} from '../../lib/smart-pdf-editor/overlayTypes';
import { ocrSingleBlockFromPdf, runOcrOnPdfPages, type OcrLang, type OcrProgressInfo } from '../../lib/smart-pdf-editor/ocrEngine';
import {
  exportDocumentAsDocx,
  exportDocumentAsJpeg,
  exportDocumentAsPdf,
} from '../../lib/smart-pdf-editor/exportEngine';

const ENCODING_LABELS: Record<DocumentAnalysis['detectedEncoding'], string> = {
  'unicode-hindi': 'Unicode Hindi (Mangal / Noto)',
  krutidev: 'Kruti Dev 010 (Legacy Hindi)',
  devlys: 'DevLys (Legacy Hindi)',
  english: 'English / Latin Text',
  'mixed-hindi-english': 'Hindi + English Mixed (Unicode)',
  'scanned-image': 'Scanned / Image PDF (OCR Needed)',
};

export default function SmartPdfEditorApp() {
  const [pdfDoc, setPdfDoc] = useState<any>(null);
  const [originalBytes, setOriginalBytes] = useState<Uint8Array | null>(null);
  const [ocrRunning, setOcrRunning] = useState(false);
  const [fixingBlockOcr, setFixingBlockOcr] = useState(false);
  const [ocrProgress, setOcrProgress] = useState<OcrProgressInfo | null>(null);
  const [lastOcrSummary, setLastOcrSummary] = useState<{
    avgConfidence: number;
    lineCount: number;
    lowConfidenceCount: number;
  } | null>(null);
  const [exportingType, setExportingType] = useState<'pdf' | 'jpeg' | 'docx' | null>(null);
  const [analysis, setAnalysis] = useState<DocumentAnalysis | null>(null);
  const [blocks, setBlocks] = useState<ExtractedTextBlock[]>([]);
  const [history, setHistory] = useState<ExtractedTextBlock[][]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const [richHtml, setRichHtml] = useState('<p></p>');

  const [mode, setMode] = useState<EditorMode>('layout');
  const [currentPage, setCurrentPage] = useState(0);
  const [zoom, setZoom] = useState(1.1);
  const [rotations, setRotations] = useState<Record<number, number>>({});
  const [showTextBoxes, setShowTextBoxes] = useState(true);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);

  const [showFindBar, setShowFindBar] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [loadingMsg, setLoadingMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingLockedFile, setPendingLockedFile] = useState<{ file: File; bytes: Uint8Array } | null>(null);
  const [pdfPassword, setPdfPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [showMobileInfo, setShowMobileInfo] = useState(false);
  const [activeTool, setActiveTool] = useState<ActiveTool>('text');
  const [overlays, setOverlays] = useState<OverlayItem[]>([]);
  const [overlayUndoStack, setOverlayUndoStack] = useState<OverlayItem[][]>([]);
  const [undoOrder, setUndoOrder] = useState<Array<'blocks' | 'overlays'>>([]);
  const [selectedOverlayId, setSelectedOverlayId] = useState<string | null>(null);
  const [signModalOpen, setSignModalOpen] = useState(false);
  const [stampModalOpen, setStampModalOpen] = useState(false);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [savedAssets, setSavedAssets] = useState<SavedAsset[]>([]);
  const [pendingAsset, setPendingAsset] = useState<PendingPlaceAsset | null>(null);
  const [deleteImageMode, setDeleteImageMode] = useState(false);
  const [pageSlots, setPageSlots] = useState<PageSlot[]>([]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasMapRef = useRef<Record<string, HTMLCanvasElement | null>>({});
  const ocrSessionRef = useRef(0);
  const registerPageCanvas = useCallback((pageId: string, el: HTMLCanvasElement | null) => {
    canvasMapRef.current[pageId] = el;
  }, []);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isRestricted = Boolean(analysis?.isRestrictedCredential);
  const totalPagesCount = pageSlots.length > 0 ? pageSlots.length : (analysis?.pageCount ?? 0);
  const activeSlot: PageSlot | null = useMemo(() => {
    if (pageSlots[currentPage]) return pageSlots[currentPage];
    if (!analysis) return null;
    return {
      id: `orig-${currentPage}`,
      sourcePageIndex: currentPage,
      width: 595.28,
      height: 841.89,
      rotation: rotations[currentPage] || 0,
    };
  }, [pageSlots, currentPage, analysis, rotations]);

  const activePageId = activeSlot?.id || `orig-${currentPage}`;
  const currentRotation = activeSlot?.rotation ?? (rotations[currentPage] || 0);

  const pageBlocks = useMemo(
    () =>
      blocks.filter((b) =>
        b.pageId
          ? b.pageId === activePageId
          : activeSlot?.sourcePageIndex !== null && b.pageIndex === activeSlot?.sourcePageIndex
      ),
    [blocks, activePageId, activeSlot]
  );
  const pageOverlays = useMemo(
    () => overlays.filter((o) => o.pageId === activePageId),
    [overlays, activePageId]
  );
  const selectedBlock = useMemo(
    () => pageBlocks.find((b) => b.id === selectedBlockId) || null,
    [pageBlocks, selectedBlockId]
  );
  const selectedOverlay = useMemo(
    () => pageOverlays.find((o) => o.id === selectedOverlayId) || null,
    [pageOverlays, selectedOverlayId]
  );

  useEffect(() => {
    ensureHindiFontsLoaded();
    if (typeof window !== 'undefined' && window.innerWidth < 640) {
      setZoom(0.62);
    }
    listSavedAssets().then(setSavedAssets).catch(() => {});
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPendingAsset(null);
        setDeleteImageMode(false);
        setActiveTool('text');
      } else if (e.key === 'Delete' && selectedOverlayId) {
        const tag = (document.activeElement?.tagName || '').toUpperCase();
        if (tag !== 'INPUT' && tag !== 'TEXTAREA') {
          setOverlays((prev) => prev.filter((o) => o.id !== selectedOverlayId));
          setSelectedOverlayId(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedOverlayId]);

  useEffect(() => {
    if (!pdfDoc || !analysis) {
      setPageSlots([]);
      setOverlays([]);
      setOverlayUndoStack([]);
      setUndoOrder([]);
      setSelectedOverlayId(null);
      setActiveTool('text');
      return;
    }
    const initSlots: PageSlot[] = Array.from({ length: analysis.pageCount }, (_, i) => ({
      id: `orig-${i}`,
      sourcePageIndex: i,
      width: 595.28,
      height: 841.89,
      rotation: 0,
    }));
    setPageSlots(initSlots);
    setOverlays([]);
    setOverlayUndoStack([]);
    setUndoOrder([]);
    setSelectedOverlayId(null);
    setActiveTool('text');
  }, [pdfDoc, analysis]);

  useEffect(() => {
    if (!pdfDoc || mode !== 'layout' || !canvasRef.current || !activeSlot) return;
    let cancelled = false;
    if (activeSlot.sourcePageIndex === null) {
      const c = canvasRef.current;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = Math.floor(activeSlot.width * zoom);
      const cssH = Math.floor(activeSlot.height * zoom);
      c.width = Math.floor(cssW * dpr);
      c.height = Math.floor(cssH * dpr);
      c.style.width = `${cssW}px`;
      c.style.height = `${cssH}px`;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, c.width, c.height);
      }
      return;
    }
    renderPdfPageToCanvas(
      pdfDoc,
      activeSlot.sourcePageIndex,
      canvasRef.current,
      zoom,
      currentRotation
    ).catch((err) => {
      if (!cancelled) setErrorMsg(err?.message || 'Page render error.');
    });
    return () => {
      cancelled = true;
    };
  }, [pdfDoc, activeSlot, zoom, currentRotation, mode]);

  useEffect(() => {
    return () => {
      if (pdfDoc && typeof pdfDoc.destroy === 'function') {
        pdfDoc.destroy().catch(() => {});
      }
    };
  }, [pdfDoc]);

  const commitBlocks = (next: ExtractedTextBlock[]) => {
    setBlocks(next);
    setHistory((prev) => {
      const sliced = prev.slice(0, historyIdx + 1);
      const updated = [...sliced, next].slice(-30);
      setHistoryIdx(updated.length - 1);
      return updated;
    });
    setUndoOrder((prev) => [...prev.slice(-29), 'blocks']);
  };

  const commitOverlays = (next: OverlayItem[]) => {
    setOverlayUndoStack((prev) => [...prev.slice(-29), overlays]);
    setOverlays(next);
    setUndoOrder((prev) => [...prev.slice(-29), 'overlays']);
  };

  const handleAddOverlay = (item: OverlayItem) => {
    commitOverlays([...overlays, item]);
    setSelectedBlockId(null);
    setSelectedOverlayId(item.id);
  };

  const handleUpdateOverlay = (id: string, patch: Partial<OverlayItem>, commit = false) => {
    const next = overlays.map((o) => (o.id === id ? { ...o, ...patch } : o));
    if (commit) commitOverlays(next);
    else setOverlays(next);
  };

  const handleDeleteSelectedOverlay = () => {
    if (!selectedOverlayId) return;
    commitOverlays(overlays.filter((o) => o.id !== selectedOverlayId));
    setSelectedOverlayId(null);
  };

  const handleUndo = () => {
    const last = undoOrder[undoOrder.length - 1];
    if ((last === 'overlays' || historyIdx <= 0) && overlayUndoStack.length > 0) {
      const prevOverlays = overlayUndoStack[overlayUndoStack.length - 1];
      setOverlayUndoStack((prev) => prev.slice(0, -1));
      setOverlays(prevOverlays);
      setUndoOrder((prev) => prev.slice(0, -1));
      return;
    }
    if (historyIdx <= 0) return;
    const prevIdx = historyIdx - 1;
    setHistoryIdx(prevIdx);
    setBlocks(history[prevIdx]);
    setUndoOrder((prev) => prev.slice(0, -1));
  };

  const handleRedo = () => {
    if (historyIdx >= history.length - 1) return;
    const nextIdx = historyIdx + 1;
    setHistoryIdx(nextIdx);
    setBlocks(history[nextIdx]);
  };

  const handleClearDocument = () => {
    if (pdfDoc && typeof pdfDoc.destroy === 'function') {
      pdfDoc.destroy().catch(() => {});
    }
    setPdfDoc(null);
    setOriginalBytes(null);
    setLastOcrSummary(null);
    setOcrProgress(null);
    setAnalysis(null);
    setBlocks([]);
    setHistory([]);
    setHistoryIdx(-1);
    setRichHtml('<p></p>');
    setCurrentPage(0);
    setRotations({});
    setSelectedBlockId(null);
    setErrorMsg(null);
    setStatusNotice(null);
    setPendingLockedFile(null);
    setPdfPassword('');
    setPasswordError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const openValidatedPdfBytes = async (file: File, bytes: Uint8Array, password?: string) => {
    setErrorMsg(null);
    setPasswordError(null);
    setStatusNotice(null);
    setLoadingMsg(password ? 'Password verify karke PDF unlock ho rahi hai...' : 'PDF validate aur analyze ho rahi hai...');

    try {
      const doc = await loadPdfDocument(bytes, password);
      setLoadingMsg(`Total ${doc.numPages} page(s) ke fonts aur text blocks scan ho rahe hain...`);
      const { analysis: report, blocks: extracted } = await analyzeAndExtractPdf(
        doc,
        file.name,
        file.size
      );

      if (pdfDoc && typeof pdfDoc.destroy === 'function') {
        pdfDoc.destroy().catch(() => {});
      }
      setPdfDoc(doc);
      setOriginalBytes(bytes.slice());
      setLastOcrSummary(null);
      setPendingLockedFile(null);
      setPdfPassword('');
      setPasswordError(null);
      setAnalysis(report);
      setBlocks(extracted);
      setHistory([extracted]);
      setHistoryIdx(0);
      setRichHtml(buildHtmlFromBlocks(extracted, report.pageCount));
      setCurrentPage(0);
      setRotations({});
      setSelectedBlockId(null);
      setMode('layout');
      if (password) {
        setStatusNotice('PDF unlock ho gayi hai. Export karne par unlocked copy download hogi.');
      }
      if (report.scannedPages.length > 0 && !report.isRestrictedCredential) {
        setStatusNotice(
          `${report.scannedPages.length} scanned page(s) detect hue — Fast Parallel OCR background mein shuru ho gaya hai.`
        );
        void runParallelOcrForDoc(doc, report, report.scannedPages, 'hin+eng');
      }
    } catch (err: any) {
      if (err?.code === 'NEED_PASSWORD' || err?.code === 'INCORRECT_PASSWORD') {
        setPendingLockedFile({ file, bytes });
        setPasswordError(err.code === 'INCORRECT_PASSWORD' ? err.message : null);
      } else {
        setErrorMsg(err?.message || 'PDF analyze nahi ho saki.');
      }
    } finally {
      setLoadingMsg(null);
    }
  };

  const handleFileSelected = async (file?: File) => {
    if (!file) return;
    setErrorMsg(null);
    setPasswordError(null);
    setPendingLockedFile(null);
    setPdfPassword('');
    setLoadingMsg('PDF validate ho rahi hai...');

    try {
      const check = await validatePdfFile(file);
      if (!check.valid || !check.bytes) {
        setErrorMsg(check.error || 'Invalid PDF file.');
        setLoadingMsg(null);
        return;
      }
      await openValidatedPdfBytes(file, check.bytes);
    } catch (err: any) {
      setErrorMsg(err?.message || 'PDF analyze nahi ho saki.');
      setLoadingMsg(null);
    }
  };

  const handleUnlockLockedPdf = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingLockedFile || !pdfPassword.trim()) {
      setPasswordError('Kripya PDF ka password daalein.');
      return;
    }
    await openValidatedPdfBytes(pendingLockedFile.file, pendingLockedFile.bytes, pdfPassword);
  };

  const updateSelectedBlock = (
    patch: Partial<ExtractedTextBlock>,
    recordHistory = true
  ) => {
    if (!selectedBlock) return;
    if (isRestricted && !selectedBlock.isUserAdded) {
      setErrorMsg('Official government credential ka original text alter karna restricted hai.');
      return;
    }
    const sampled =
      !selectedBlock.edited && !selectedBlock.isUserAdded
        ? sampleBlockColorsFromCanvas(
            canvasMapRef.current[selectedBlock.pageId || pageSlots.find((s) => s.sourcePageIndex === selectedBlock.pageIndex)?.id || activePageId] || canvasRef.current,
            selectedBlock.x,
            selectedBlock.y,
            selectedBlock.width,
            selectedBlock.height,
            zoom
          )
        : { bgColor: selectedBlock.bgColor, textColor: selectedBlock.color, isBold: selectedBlock.bold };

    const next = blocks.map((b) =>
      b.id === selectedBlock.id
        ? { ...b, bgColor: sampled.bgColor, color: sampled.textColor, bold: b.bold || sampled.isBold, ...patch, baselineY: patch.y !== undefined && b.baselineY !== undefined ? b.baselineY + (patch.y - b.y) : b.baselineY, edited: true }
        : b
    );
    if (recordHistory) commitBlocks(next);
    else setBlocks(next);
  };

  const handleAddTextBox = () => {
    if (!analysis) return;
    const newId = `user-p${currentPage + 1}-${Date.now()}`;
    const newBlock: ExtractedTextBlock = {
      id: newId,
      pageIndex: activeSlot?.sourcePageIndex ?? -1,
      pageId: activePageId,
      rawText: '',
      text: isRestricted ? 'Annotation Note' : 'Naya Text Yahan Likhein',
      x: 60,
      y: 80 + (pageBlocks.filter((b) => b.isUserAdded).length % 6) * 32,
      width: 220,
      height: 28,
      fontSize: 14,
      fontName: 'Noto Sans Devanagari',
      fontFamily: EDITOR_FONT_FAMILIES[0].value,
      color: isRestricted ? '#b45309' : '#111827',
      bgColor: isRestricted ? '#fef3c7' : '#ffffff',
      bold: false,
      italic: false,
      underline: false,
      align: 'left',
      isLegacyHindi: false,
      edited: true,
      isUserAdded: true,
      source: 'user',
    };
    commitBlocks([...blocks, newBlock]);
    setSelectedOverlayId(null);
    setSelectedBlockId(newId);
    setShowTextBoxes(true);
  };

  const handleDeleteSelectedBlock = () => {
    if (!selectedBlock) return;
    if (isRestricted && !selectedBlock.isUserAdded) {
      setErrorMsg('Official credential ke original blocks delete nahi kiye ja sakte.');
      return;
    }
    if (selectedBlock.isUserAdded) {
      commitBlocks(blocks.filter((b) => b.id !== selectedBlock.id));
    } else {
      // Mask original text cleanly with background color
      updateSelectedBlock({ text: '' }, true);
    }
    setSelectedBlockId(null);
  };

  const handleFindReplaceLayout = () => {
    if (!findQuery.trim()) return;
    if (isRestricted) {
      setErrorMsg('Official government credential par bulk text replace restricted hai.');
      return;
    }
    const escaped = findQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'gi');
    let count = 0;
    const next = blocks.map((b) => {
      const m = b.text.match(regex);
      if (!m) return b;
      count += m.length;
      return {
        ...b,
        text: b.text.replace(regex, replaceQuery),
        edited: true,
        fontFamily: /[\u0900-\u097F]/.test(replaceQuery)
          ? EDITOR_FONT_FAMILIES[0].value
          : b.fontFamily,
      };
    });
    if (count > 0) {
      commitBlocks(next);
      setStatusNotice(`Poore PDF mein ${count} jagah text replace ho gaya.`);
    } else {
      setStatusNotice('Koi matching text nahi mila.');
    }
  };

  const handleConvertBlockLegacyHindi = () => {
    if (!selectedBlock) return;
    const converted = convertKrutiDevOrDevLysToUnicode(selectedBlock.rawText || selectedBlock.text);
    updateSelectedBlock(
      {
        text: converted,
        isLegacyHindi: true,
        fontFamily: EDITOR_FONT_FAMILIES[0].value,
      },
      true
    );
    setStatusNotice('Selected block Unicode Hindi mein convert ho gaya.');
  };

  const handleRepairBlockWithLineOcr = async (target: ExtractedTextBlock) => {
    if (!pdfDoc || fixingBlockOcr) return;
    setFixingBlockOcr(true);
    try {
      const cleanText = await ocrSingleBlockFromPdf(pdfDoc, target, 'hin+eng');
      if (cleanText && cleanText !== target.text) {
        setBlocks((prev) =>
          prev.map((b) =>
            b.id === target.id
              ? {
                  ...b,
                  rawText: cleanText,
                  text: cleanText,
                  fontFamily: EDITOR_FONT_FAMILIES[0].value,
                }
              : b
          )
        );
        setStatusNotice('Hindi conjuncts (box glyphs) clean Unicode mein read ho gaye.');
      }
    } catch {
      // Keep existing text if offline
    } finally {
      setFixingBlockOcr(false);
    }
  };

  const handleSelectBlock = (blk: ExtractedTextBlock, pageId?: string, slotIndex?: number) => {
    if (typeof slotIndex === 'number' && slotIndex !== currentPage) {
      setCurrentPage(slotIndex);
    }
    setSelectedBlockId(blk.id);
    const resolvedPageId =
      pageId ||
      blk.pageId ||
      pageSlots.find((s) => s.sourcePageIndex === blk.pageIndex)?.id ||
      activePageId;
    const targetCanvas = canvasMapRef.current[resolvedPageId] || canvasRef.current;
    if (!blk.edited && !blk.isUserAdded && targetCanvas) {
      const sampled = sampleBlockColorsFromCanvas(
        targetCanvas,
        blk.x,
        blk.y,
        blk.width,
        blk.height,
        zoom
      );
      setBlocks((prev) =>
        prev.map((b) =>
          b.id === blk.id && !b.edited
            ? { ...b, bgColor: sampled.bgColor, color: sampled.textColor, bold: b.bold || sampled.isBold }
            : b
        )
      );
    }
    if (!blk.isUserAdded && hasBrokenHindiGlyphs(blk.text)) {
      void handleRepairBlockWithLineOcr(blk);
    }
  };

  const runParallelOcrForDoc = async (
    targetDoc: any,
    targetReport: DocumentAnalysis,
    pages: number[],
    lang: OcrLang
  ) => {
    if (!targetDoc || !targetReport || pages.length === 0) return;
    if (targetReport.isRestrictedCredential) {
      setErrorMsg('Official government credential par OCR editing restricted hai.');
      return;
    }
    const sessionId = ++ocrSessionRef.current;
    setErrorMsg(null);
    setOcrRunning(true);
    setShowTextBoxes(true);
    setOcrProgress({
      pageNumber: 1,
      totalPages: pages.length,
      status: `Fast Parallel OCR shuru ho raha hai (${pages.length} page)...`,
      progress: 5,
    });

    try {
      const res = await runOcrOnPdfPages(
        targetDoc,
        pages,
        lang,
        (info) => {
          if (ocrSessionRef.current === sessionId) setOcrProgress(info);
        },
        (donePageIdx, doneBlocks) => {
          if (ocrSessionRef.current !== sessionId) return;
          setBlocks((prev) => [
            ...prev.filter((b) => b.pageIndex !== donePageIdx),
            ...doneBlocks,
          ]);
        },
        () => ocrSessionRef.current !== sessionId
      );

      if (ocrSessionRef.current !== sessionId) return;

      const targetSet = new Set(pages);
      setBlocks((prev) => {
        const kept = prev.filter((b) => !targetSet.has(b.pageIndex));
        const merged = [...kept, ...res.blocks];
        setRichHtml(buildHtmlFromBlocks(merged, targetReport.pageCount));
        return merged;
      });
      setLastOcrSummary({
        avgConfidence: res.avgConfidence,
        lineCount: res.lineCount,
        lowConfidenceCount: res.lowConfidenceCount,
      });
      setStatusNotice(
        `Fast OCR complete: ${res.lineCount} lines ready (Avg Confidence: ${res.avgConfidence}%). Kisi bhi box par click karke edit karein.`
      );
    } catch (err: any) {
      if (ocrSessionRef.current === sessionId) {
        setErrorMsg(err?.message || 'OCR process fail ho gaya. Internet connection check karke dobara try karein.');
      }
    } finally {
      if (ocrSessionRef.current === sessionId) {
        setOcrRunning(false);
      }
    }
  };

  const handleRunOcr = async (pages: number[], lang: OcrLang) => {
    if (!pdfDoc || !analysis) return;
    await runParallelOcrForDoc(pdfDoc, analysis, pages, lang);
  };

  const handleExport = async (format: 'pdf' | 'jpeg' | 'docx', pageIndices: number[]) => {
    if (!pdfDoc || !analysis) return;
    setErrorMsg(null);
    setExportingType(format);
    try {
      if (format === 'pdf') {
        await exportDocumentAsPdf({
          mode,
          originalBytes,
          pdfDoc,
          blocks,
          rotations,
          pageIndices,
          richHtml,
          fileName: analysis.fileName,
          overlays,
          pageSlots,
        });
        setStatusNotice('Edited PDF successfully download ho gayi.');
      } else if (format === 'jpeg') {
        await exportDocumentAsJpeg({
          mode,
          pdfDoc,
          blocks,
          rotations,
          pageIndices,
          richHtml,
          fileName: analysis.fileName,
          overlays,
          pageSlots,
        });
        setStatusNotice(
          pageIndices.length > 1
            ? `${pageIndices.length} pages ki High-DPI JPEG ZIP download ho gayi.`
            : 'High-DPI JPEG image download ho gayi.'
        );
      } else {
        const docxIndices = pageIndices
          .map((idx) => (pageSlots[idx] ? pageSlots[idx].sourcePageIndex : idx))
          .filter((v): v is number => v !== null && v >= 0);
        await exportDocumentAsDocx({
          mode,
          richHtml,
          blocks,
          pageIndices: docxIndices.length > 0 ? docxIndices : [0],
          fileName: analysis.fileName,
        });
        setStatusNotice('Editable Word (.docx) document download ho gaya.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || `${format.toUpperCase()} export nahi ho saka.`);
    } finally {
      setExportingType(null);
    }
  };

  const rotateCurrentPage = (delta: number) => {
    setPageSlots((prev) =>
      prev.map((slot, idx) =>
        idx === currentPage
          ? { ...slot, rotation: (((slot.rotation || 0) + delta) % 360 + 360) % 360 }
          : slot
      )
    );
    setRotations((prev) => ({
      ...prev,
      [currentPage]: (((prev[currentPage] || 0) + delta) % 360 + 360) % 360,
    }));
  };

  const handleRotateSlotPage = (slotIdx: number, delta: number) => {
    setPageSlots((prev) =>
      prev.map((slot, idx) =>
        idx === slotIdx
          ? { ...slot, rotation: (((slot.rotation || 0) + delta) % 360 + 360) % 360 }
          : slot
      )
    );
    setRotations((prev) => ({
      ...prev,
      [slotIdx]: (((prev[slotIdx] || 0) + delta) % 360 + 360) % 360,
    }));
  };

  const handleDeleteSlotPage = (slotIdx: number) => {
    if (pageSlots.length <= 1) return;
    const removedId = pageSlots[slotIdx]?.id;
    const nextSlots = pageSlots.filter((_, idx) => idx !== slotIdx);
    setPageSlots(nextSlots);
    if (removedId) {
      setOverlays((prev) => prev.filter((o) => o.pageId !== removedId));
    }
    setCurrentPage((p) => Math.min(p, nextSlots.length - 1));
    setSelectedBlockId(null);
    setSelectedOverlayId(null);
    setStatusNotice(`Page ${slotIdx + 1} delete ho gaya.`);
  };

  const handleInsertBlankPageAfter = (slotIdx: number) => {
    const refSlot = pageSlots[slotIdx] || activeSlot;
    const newSlot: PageSlot = {
      id: `blank-${Date.now()}`,
      sourcePageIndex: null,
      width: refSlot?.width || 595.28,
      height: refSlot?.height || 841.89,
      rotation: 0,
    };
    const insertAt = slotIdx + 1;
    setPageSlots((prev) => [...prev.slice(0, insertAt), newSlot, ...prev.slice(insertAt)]);
    setCurrentPage(insertAt);
    setSelectedBlockId(null);
    setSelectedOverlayId(null);
    setStatusNotice(`Blank Page ${insertAt + 1} insert ho gaya.`);
  };

  const handlePlacePendingAssetOnPage = (
    x: number,
    y: number,
    targetPageId: string,
    slotIdx: number
  ) => {
    if (!pendingAsset) return;
    setCurrentPage(slotIdx);
    handleAddOverlay({
      id: `ov-${pendingAsset.kind}-${Date.now()}`,
      pageId: targetPageId,
      kind: pendingAsset.kind,
      x,
      y,
      width: pendingAsset.width,
      height: pendingAsset.height,
      color: '#111827',
      opacity: 1,
      rotation: 0,
      borderRadius: 0,
      lockAspect: true,
      imageDataUrl: pendingAsset.dataUrl,
    });
    setPendingAsset(null);
    setActiveTool('text');
    setStatusNotice('Placed! 8 blue handles se resize karein, upar wale knob se rotate karein ya drag karke move karein.');
  };

  const handleDeleteCurrentPage = () => {
    if (pageSlots.length <= 1) return;
    const removedId = pageSlots[currentPage]?.id;
    const nextSlots = pageSlots.filter((_, idx) => idx !== currentPage);
    setPageSlots(nextSlots);
    if (removedId) {
      setOverlays((prev) => prev.filter((o) => o.pageId !== removedId));
    }
    setCurrentPage((p) => Math.min(p, nextSlots.length - 1));
    setSelectedBlockId(null);
    setSelectedOverlayId(null);
    setStatusNotice(`Page ${currentPage + 1} delete ho gaya.`);
  };

  const handleInsertBlankPage = () => {
    const newSlot: PageSlot = {
      id: `blank-${Date.now()}`,
      sourcePageIndex: null,
      width: activeSlot?.width || 595.28,
      height: activeSlot?.height || 841.89,
      rotation: 0,
    };
    const insertAt = currentPage + 1;
    setPageSlots((prev) => [...prev.slice(0, insertAt), newSlot, ...prev.slice(insertAt)]);
    setCurrentPage(insertAt);
    setSelectedBlockId(null);
    setSelectedOverlayId(null);
    setStatusNotice(`Blank Page ${insertAt + 1} insert ho gaya.`);
  };

  const handleUploadNewImage = async (name: string, dataUrl: string, w: number, h: number) => {
    const asset: SavedAsset = {
      id: `asset-img-${Date.now()}`,
      category: 'image',
      name: name || 'Saved Image',
      dataUrl,
      width: w,
      height: h,
      createdAt: Date.now(),
    };
    const nextList = await saveAssetToLocal(asset);
    setSavedAssets(nextList);
    setDeleteImageMode(false);
    setSelectedBlockId(null);
    setSelectedOverlayId(null);
    setPendingAsset({ kind: 'image', dataUrl, width: w, height: h, name: asset.name });
    setStatusNotice('Image PC mein save ho gayi! Ab PDF page par jahan lagana hai wahan click karke drop karein.');
  };

  const handleCreateStampAsset = async (payload: {
    name: string;
    dataUrl: string;
    width: number;
    height: number;
  }) => {
    const asset: SavedAsset = {
      id: `asset-stamp-${Date.now()}`,
      category: 'stamp',
      name: payload.name || 'STAMP',
      dataUrl: payload.dataUrl,
      width: payload.width,
      height: payload.height,
      createdAt: Date.now(),
    };
    const nextList = await saveAssetToLocal(asset);
    setSavedAssets(nextList);
    setDeleteImageMode(false);
    setSelectedBlockId(null);
    setSelectedOverlayId(null);
    setPendingAsset({
      kind: 'image',
      dataUrl: payload.dataUrl,
      width: payload.width,
      height: payload.height,
      name: asset.name,
    });
    setStatusNotice('Stamp PC mein save ho gaya! PDF page par jahan lagana hai wahan click karke drop karein.');
  };

  const handleSaveSignatureOverlay = async (dataUrl: string) => {
    const asset: SavedAsset = {
      id: `asset-sig-${Date.now()}`,
      category: 'signature',
      name: `Signature ${new Date().toLocaleDateString()}`,
      dataUrl,
      width: 170,
      height: 60,
      createdAt: Date.now(),
    };
    const nextList = await saveAssetToLocal(asset);
    setSavedAssets(nextList);
    setDeleteImageMode(false);
    setSelectedBlockId(null);
    setSelectedOverlayId(null);
    setPendingAsset({ kind: 'signature', dataUrl, width: 170, height: 60, name: asset.name });
    setStatusNotice('Signature PC mein save ho gaya! Page par jahan sign lagana hai wahan click karein.');
  };

  const handlePickSavedAsset = (asset: SavedAsset) => {
    setDeleteImageMode(false);
    setSelectedBlockId(null);
    setSelectedOverlayId(null);
    setPendingAsset({
      kind: asset.category === 'signature' ? 'signature' : 'image',
      dataUrl: asset.dataUrl,
      width: asset.width,
      height: asset.height,
      name: asset.name,
    });
    setStatusNotice(`"${asset.name}" cursor par ready hai — PDF par jahan chahein click karke drop karein.`);
  };

  const handleDeleteSavedAssetItem = async (id: string) => {
    const nextList = await deleteSavedAsset(id);
    setSavedAssets(nextList);
  };

  const handlePlacePendingAsset = (x: number, y: number) => {
    if (!pendingAsset) return;
    handleAddOverlay({
      id: `ov-${pendingAsset.kind}-${Date.now()}`,
      pageId: activePageId,
      kind: pendingAsset.kind,
      x,
      y,
      width: pendingAsset.width,
      height: pendingAsset.height,
      color: '#111827',
      opacity: 1,
      rotation: 0,
      borderRadius: 0,
      lockAspect: true,
      imageDataUrl: pendingAsset.dataUrl,
    });
    setPendingAsset(null);
    setActiveTool('text');
    setStatusNotice('Placed! 8 blue handles se resize karein, upar wale knob se rotate karein ya drag karke move karein.');
  };

  const handleDeleteOverlayById = (id: string) => {
    commitOverlays(overlays.filter((o) => o.id !== id));
    if (selectedOverlayId === id) setSelectedOverlayId(null);
    setDeleteImageMode(false);
  };

  const handleDeleteExistingImageAction = () => {
    if (selectedOverlay && (selectedOverlay.kind === 'image' || selectedOverlay.kind === 'signature')) {
      handleDeleteOverlayById(selectedOverlay.id);
      setStatusNotice('Selected image delete ho gayi.');
      return;
    }
    const hasImgOnPage = pageOverlays.some((o) => o.kind === 'image' || o.kind === 'signature');
    if (!hasImgOnPage) {
      setStatusNotice('Is page par koi placed image nahi hai. PDF ke purane photo ko dhakne ke liye Whiteout tool use karein.');
      return;
    }
    setPendingAsset(null);
    setDeleteImageMode((v) => !v);
    setStatusNotice('Delete mode ON: Jis placed image ko hatana hai us par click karein.');
  };

  const handleDuplicateOverlayById = (id: string) => {
    const src = overlays.find((o) => o.id === id);
    if (!src) return;
    const copyId = `ov-copy-${Date.now()}`;
    const copy: OverlayItem = {
      ...src,
      id: copyId,
      x: src.x + 18,
      y: src.y + 18,
      points: src.points ? src.points.map((pt) => ({ x: pt.x + 18, y: pt.y + 18 })) : undefined,
    };
    commitOverlays([...overlays, copy]);
    setSelectedOverlayId(copyId);
  };

  const handleRemoveWhiteBgById = async (id: string) => {
    const target = overlays.find((o) => o.id === id);
    if (!target || !target.imageDataUrl) return;
    const transparentUrl = await removeWhiteBackgroundFromDataUrl(target.imageDataUrl);
    handleUpdateOverlay(id, { imageDataUrl: transparentUrl }, true);
    setStatusNotice('White background transparent ho gaya!');
  };

  const handleApplyBulkSignStamp = (payload: BulkApplyPayload) => {
    const slots = pageSlots.length > 0 ? pageSlots : activeSlot ? [activeSlot] : [];
    if (slots.length === 0 || payload.assets.length === 0) return;

    const newItems: OverlayItem[] = [];
    const baseTs = Date.now();
    const gap = 10;

    payload.pageIndices.forEach((slotIdx, pNum) => {
      const slot = slots[slotIdx];
      if (!slot) return;
      const pageW = slot.width || 595.28;
      const pageH = slot.height || 841.89;

      if (payload.customPlacements && payload.customPlacements.length > 0) {
        const sx = pageW / 595.28;
        const sy = pageH / 841.89;
        payload.customPlacements.forEach(({ asset, x, y, w, h }, aIdx) => {
          newItems.push({
            id: `ov-bulk-${baseTs}-${pNum}-${aIdx}`,
            pageId: slot.id,
            kind: asset.category === 'signature' ? 'signature' : 'image',
            x: Math.round(x * sx * 10) / 10,
            y: Math.round(y * sy * 10) / 10,
            width: Math.max(20, Math.round(w * sx)),
            height: Math.max(16, Math.round(h * sy)),
            color: '#111827',
            opacity: 1,
            rotation: 0,
            borderRadius: 0,
            lockAspect: true,
            imageDataUrl: asset.dataUrl,
          });
        });
        return;
      }

      const sized = payload.assets.map((asset) => ({
        asset,
        w: Math.max(24, Math.round(asset.width * payload.scale)),
        h: Math.max(18, Math.round(asset.height * payload.scale)),
      }));
      let groupW = 0;
      let groupH = 0;
      if (payload.layout === 'overlap' && sized.length === 2) {
        groupW = Math.max(sized[0].w, sized[1].w);
        groupH = Math.max(sized[0].h, sized[1].h);
      } else if (payload.layout === 'stacked' && sized.length === 2) {
        groupW = Math.max(sized[0].w, sized[1].w);
        groupH = sized[0].h + sized[1].h + 6;
      } else {
        groupW = sized.reduce((s, x) => s + x.w, 0) + gap * Math.max(0, sized.length - 1);
        groupH = sized.reduce((m, x) => Math.max(m, x.h), 0);
      }

      let startX = payload.margin;
      if (payload.position.endsWith('right')) {
        startX = Math.max(8, pageW - payload.margin - groupW);
      } else if (payload.position.endsWith('center') || payload.position === 'center') {
        startX = Math.max(8, (pageW - groupW) / 2);
      }

      let baseY = Math.max(8, pageH - payload.margin - groupH);
      if (payload.position.startsWith('top')) {
        baseY = payload.margin;
      } else if (payload.position === 'center') {
        baseY = Math.max(8, (pageH - groupH) / 2);
      }

      const placed: Array<{ asset: SavedAsset; x: number; y: number; w: number; h: number }> = [];
      if (payload.layout === 'overlap' && sized.length === 2) {
        sized.forEach(({ asset, w, h }) => {
          placed.push({
            asset,
            x: startX + (groupW - w) / 2,
            y: baseY + (groupH - h) / 2,
            w,
            h,
          });
        });
      } else if (payload.layout === 'stacked' && sized.length === 2) {
        const st = sized[0];
        const sig = sized[1];
        placed.push({ asset: st.asset, x: startX + (groupW - st.w) / 2, y: baseY + sig.h + 6, w: st.w, h: st.h });
        placed.push({ asset: sig.asset, x: startX + (groupW - sig.w) / 2, y: baseY, w: sig.w, h: sig.h });
      } else {
        let curX = startX;
        sized.forEach(({ asset, w, h }) => {
          placed.push({ asset, x: curX, y: baseY + (groupH - h) / 2, w, h });
          curX += w + gap;
        });
      }

      placed.forEach(({ asset, x, y, w, h }, aIdx) => {
        newItems.push({
          id: `ov-bulk-${baseTs}-${pNum}-${aIdx}`,
          pageId: slot.id,
          kind: asset.category === 'signature' ? 'signature' : 'image',
          x: Math.round(x * 10) / 10,
          y: Math.round(y * 10) / 10,
          width: w,
          height: h,
          color: '#111827',
          opacity: 1,
          rotation: 0,
          borderRadius: 0,
          lockAspect: true,
          imageDataUrl: asset.dataUrl,
        });
      });
    });

    if (newItems.length > 0) {
      commitOverlays([...overlays, ...newItems]);
      setSelectedBlockId(null);
      setSelectedOverlayId(newItems[0].id);
      setStatusNotice(
        `${payload.pageIndices.length} page(s) par automatic chipak gaya! Kisi bhi page par mouse se move/resize karke fit kar sakte hain.`
      );
    }
  };

  const handleCopyOverlayToAllPages = (id: string) => {
    const src = overlays.find((o) => o.id === id);
    const slots = pageSlots.length > 0 ? pageSlots : activeSlot ? [activeSlot] : [];
    if (!src || slots.length <= 1) return;
    const baseTs = Date.now();
    const copies: OverlayItem[] = [];
    slots.forEach((slot, idx) => {
      if (slot.id === src.pageId) return;
      copies.push({
        ...src,
        id: `ov-all-${baseTs}-${idx}`,
        pageId: slot.id,
      });
    });
    if (copies.length > 0) {
      commitOverlays([...overlays, ...copies]);
      setStatusNotice(`Same position & size baaki ${copies.length} page(s) par bhi chipak gaya!`);
    }
  };

  const handleReorderOverlay = (id: string, dir: 'front' | 'back') => {
    const target = overlays.find((o) => o.id === id);
    if (!target) return;
    const others = overlays.filter((o) => o.id !== id);
    commitOverlays(dir === 'front' ? [...others, target] : [target, ...others]);
  };

  const formatSize = (bytes: number) =>
    bytes < 1024 * 1024
      ? `${(bytes / 1024).toFixed(1)} KB`
      : `${(bytes / (1024 * 1024)).toFixed(2)} MB`;

  const editedCount = useMemo(
    () => blocks.filter((b) => b.edited || b.isUserAdded).length,
    [blocks]
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200 px-4 py-3">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700"
              title="Back to DhamakaTools"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <h1 className="text-base sm:text-lg font-black tracking-tight text-slate-900 flex items-center gap-2">
                DHAMAKA SMART PDF EDITOR
                <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-purple-100 text-purple-700">
                  HINDI + ENG
                </span>
              </h1>
              <p className="text-[11px] font-medium text-slate-500">
                Original Layout Editing &bull; Kruti Dev / DevLys / Unicode &bull; Word-Like Editor
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-full">
              <ShieldCheck className="w-3.5 h-3.5" /> Private Browser Processing
            </span>
            {analysis && (
              <button
                type="button"
                onClick={handleClearDocument}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-black"
              >
                <Trash2 className="w-3.5 h-3.5" /> Close &amp; Clear
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto p-3 sm:p-4 space-y-4">
        {errorMsg && (
          <div className="p-3.5 rounded-2xl bg-red-50 border border-red-200 text-red-800 text-xs sm:text-sm font-bold flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {errorMsg}
            </span>
            <button type="button" onClick={() => setErrorMsg(null)} className="text-xs underline">
              Dismiss
            </button>
          </div>
        )}

        {statusNotice && (
          <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-bold flex items-center justify-between">
            <span>{statusNotice}</span>
            <button type="button" onClick={() => setStatusNotice(null)} className="underline">
              OK
            </button>
          </div>
        )}

        {loadingMsg && (
          <div className="p-8 rounded-3xl bg-white border border-slate-200 text-center space-y-3 shadow-sm">
            <Loader2 className="w-9 h-9 text-purple-600 animate-spin mx-auto" />
            <p className="text-sm font-black text-slate-800">{loadingMsg}</p>
          </div>
        )}

        {/* Password Unlock Prompt for Encrypted PDFs */}
        {!analysis && !loadingMsg && pendingLockedFile && (
          <div className="max-w-md mx-auto mt-8 bg-white border-2 border-purple-200 rounded-3xl p-6 sm:p-8 shadow-sm space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-purple-100 text-purple-700 flex items-center justify-center mx-auto">
              <Lock className="w-7 h-7" />
            </div>
            <div className="text-center space-y-1">
              <h2 className="text-lg font-black text-slate-900">Password-Protected PDF</h2>
              <p className="text-xs text-slate-500 break-all">
                {pendingLockedFile.file.name}
              </p>
              <p className="text-xs text-slate-600 pt-1">
                PDF open aur edit karne ke liye iska password daalein (100% browser ke andar unlock hoga).
              </p>
            </div>

            {passwordError && (
              <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold text-center">
                {passwordError}
              </div>
            )}

            <form onSubmit={handleUnlockLockedPdf} className="space-y-3">
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoFocus
                  value={pdfPassword}
                  onChange={(e) => setPdfPassword(e.target.value)}
                  placeholder="PDF Password daalein..."
                  className="w-full pl-3.5 pr-10 py-3 rounded-xl border border-slate-300 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-purple-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-slate-800"
                  title={showPassword ? 'Hide Password' : 'Show Password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="flex-1 py-3 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-black shadow-sm"
                >
                  Unlock &amp; Open PDF
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPendingLockedFile(null);
                    setPdfPassword('');
                    setPasswordError(null);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                  className="px-4 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-black"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Upload Dropzone */}
        {!analysis && !loadingMsg && !pendingLockedFile && (
          <div className="max-w-2xl mx-auto mt-6">
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                handleFileSelected(e.dataTransfer.files?.[0]);
              }}
              onClick={() => fileInputRef.current?.click()}
              className="cursor-pointer bg-white border-2 border-dashed border-purple-300 hover:border-purple-600 rounded-3xl p-8 sm:p-12 text-center shadow-sm hover:shadow-md transition-all space-y-4"
            >
              <div className="w-16 h-16 rounded-2xl bg-purple-100 text-purple-700 flex items-center justify-center mx-auto">
                <Upload className="w-8 h-8" />
              </div>
              <div>
                <h2 className="text-xl sm:text-2xl font-black text-slate-900">
                  PDF Upload Karein (Hindi / English / Scanned)
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 mt-1.5 max-w-md mx-auto">
                  Upload karte hi Kruti Dev, DevLys, Unicode aur Scanned pages auto-detect honge.
                </p>
              </div>
              <button
                type="button"
                className="px-6 py-3.5 rounded-2xl bg-purple-600 hover:bg-purple-700 text-white text-sm font-black shadow-md"
              >
                Select PDF File (Max 30 MB)
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={(e) => handleFileSelected(e.target.files?.[0])}
              />
            </div>
          </div>
        )}

        {/* Active Editor Workspace */}
        {analysis && !loadingMsg && (
          <>
            {analysis.isRestrictedCredential && analysis.correctionGuidance && (
              <div className="p-4 rounded-2xl bg-amber-50 border-2 border-amber-300 text-amber-950 space-y-1.5">
                <div className="flex items-center gap-2 font-black text-sm">
                  <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0" />
                  Official Credential Protected: {analysis.correctionGuidance.category}
                </div>
                <p className="text-xs font-medium leading-relaxed">
                  {analysis.correctionGuidance.note}
                </p>
                <a
                  href={analysis.correctionGuidance.portalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block mt-1 text-xs font-black text-purple-700 underline"
                >
                  Open {analysis.correctionGuidance.portalName} &rarr;
                </a>
              </div>
            )}

            {/* Mode Switcher + Main Toolbar */}
            <div className="bg-white border border-slate-200 rounded-2xl p-3 shadow-sm space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex p-1 rounded-xl bg-slate-100 gap-1">
                  <button
                    type="button"
                    onClick={() => setMode('layout')}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-black ${
                      mode === 'layout' ? 'bg-purple-600 text-white shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5" /> Mode A: Original Layout
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('full-text')}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-black ${
                      mode === 'full-text' ? 'bg-purple-600 text-white shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" /> Mode B: Full Text Editor
                  </button>
                </div>

                {/* Page Navigation */}
                {mode === 'layout' && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={currentPage === 0}
                      onClick={() => {
                        setCurrentPage((p) => Math.max(0, p - 1));
                        setSelectedBlockId(null);
                      }}
                      className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-40"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="text-xs font-black px-2">
                      Page {currentPage + 1} / {analysis.pageCount}
                    </span>
                    <button
                      type="button"
                      disabled={currentPage >= analysis.pageCount - 1}
                      onClick={() => {
                        setCurrentPage((p) => Math.min(analysis.pageCount - 1, p + 1));
                        setSelectedBlockId(null);
                      }}
                      className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-40"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>

              {/* Mode A Full Editing Toolbar */}
              {mode === 'layout' && (
                <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleUndo}
                    disabled={historyIdx <= 0}
                    className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-40"
                    title="Undo"
                  >
                    <Undo2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleRedo}
                    disabled={historyIdx >= history.length - 1}
                    className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-40"
                    title="Redo"
                  >
                    <Redo2 className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={handleAddTextBox}
                    className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-xs font-black"
                  >
                    <Plus className="w-3.5 h-3.5" /> {isRestricted ? 'Add Note' : 'Add Text Box'}
                  </button>

                  {selectedBlock && (
                    <button
                      type="button"
                      onClick={handleDeleteSelectedBlock}
                      className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-black"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete Box
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowFindBar((v) => !v)}
                    className={`inline-flex items-center gap-1 px-2.5 py-2 rounded-lg text-xs font-black ${
                      showFindBar ? 'bg-purple-100 text-purple-800' : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    <Search className="w-3.5 h-3.5" /> Find/Replace
                  </button>

                  <div className="flex items-center gap-1 ml-auto">
                    <button
                      type="button"
                      onClick={() => setZoom((z) => Math.max(0.4, Number((z - 0.15).toFixed(2))))}
                      className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200"
                      title="Zoom Out"
                    >
                      <ZoomOut className="w-4 h-4" />
                    </button>
                    <span className="text-xs font-black min-w-[44px] text-center">
                      {Math.round(zoom * 100)}%
                    </span>
                    <button
                      type="button"
                      onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.15).toFixed(2))))}
                      className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200"
                      title="Zoom In"
                    >
                      <ZoomIn className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => rotateCurrentPage(-90)}
                      className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200"
                      title="Rotate Left"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => rotateCurrentPage(90)}
                      className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200"
                      title="Rotate Right"
                    >
                      <RotateCw className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowTextBoxes((v) => !v)}
                      className={`inline-flex items-center gap-1 px-2.5 py-2 rounded-lg text-xs font-black border ${
                        showTextBoxes
                          ? 'bg-purple-50 text-purple-700 border-purple-300'
                          : 'bg-slate-100 text-slate-600 border-slate-200'
                      }`}
                    >
                      <Eye className="w-3.5 h-3.5" /> {showTextBoxes ? 'Boxes ON' : 'Boxes OFF'}
                    </button>
                  </div>
                </div>
              )}

              {/* Find & Replace Bar for Mode A */}
              {mode === 'layout' && showFindBar && (
                <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={findQuery}
                    onChange={(e) => setFindQuery(e.target.value)}
                    placeholder="Find text (Hindi/English)..."
                    className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold flex-1 min-w-[140px]"
                  />
                  <input
                    type="text"
                    value={replaceQuery}
                    onChange={(e) => setReplaceQuery(e.target.value)}
                    placeholder="Replace with..."
                    className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold flex-1 min-w-[140px]"
                  />
                  <button
                    type="button"
                    onClick={handleFindReplaceLayout}
                    className="px-3.5 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-xs font-black"
                  >
                    Replace All
                  </button>
                </div>
              )}
            </div>

            {/* Broken Subset Hindi Font Auto-Alert */}
            {!isRestricted && pageBlocks.some((b) => !b.isUserAdded && hasBrokenHindiGlyphs(b.text)) && (
              <div className="p-3.5 rounded-2xl bg-indigo-50 border-2 border-indigo-300 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-indigo-950">
                  <p className="font-black">Broken Hindi PDF Font Detected (Box Glyphs)</p>
                  <p className="text-[11px] font-medium">
                    Is PDF ke Hindi conjuncts (ksha, tra, dra) subset font mein locked hain. 1 click mein poora page shuddh Unicode Hindi banayein:
                  </p>
                </div>
                <button
                  type="button"
                  disabled={ocrRunning}
                  onClick={() => void handleRunOcr([currentPage], 'hin+eng')}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black shadow-sm disabled:opacity-50"
                >
                  {ocrRunning ? 'Fixing Page...' : `Fix Full Page ${currentPage + 1} Hindi (OCR)`}
                </button>
              </div>
            )}

            {/* OCR & Export Controls */}
            <OcrAndExportBar
              totalPages={totalPagesCount}
              currentPage={currentPage}
              scannedPages={analysis.scannedPages}
              isRestricted={isRestricted}
              ocrRunning={ocrRunning}
              ocrProgress={ocrProgress}
              lastOcrSummary={lastOcrSummary}
              exportingType={exportingType}
              onRunOcr={handleRunOcr}
              onExport={handleExport}
            />

            {mode === 'layout' && (
              <div className="sticky top-2 z-30 bg-white/95 backdrop-blur-sm border border-slate-200 rounded-2xl p-3 space-y-2 shadow-sm">
                <ProToolsBar
                  activeTool={activeTool}
                  onSelectTool={(t) => {
                    setPendingAsset(null);
                    setDeleteImageMode(false);
                    setActiveTool(t);
                    if (t !== 'text') setSelectedBlockId(null);
                  }}
                  onAddTextBox={() => {
                    if (activeTool === 'text') handleAddTextBox();
                  }}
                  savedAssets={savedAssets}
                  onUploadNewImage={(name, dataUrl, w, h) => void handleUploadNewImage(name, dataUrl, w, h)}
                  onPickSavedAsset={handlePickSavedAsset}
                  onDeleteSavedAsset={(id) => void handleDeleteSavedAssetItem(id)}
                  onDeleteExistingImage={handleDeleteExistingImageAction}
                  deleteImageMode={deleteImageMode}
                  onOpenStampModal={() => setStampModalOpen(true)}
                  onOpenSignModal={() => setSignModalOpen(true)}
                  onOpenBulkModal={() => setBulkModalOpen(true)}
                  onUndo={handleUndo}
                  canUndo={historyIdx > 0 || overlayUndoStack.length > 0}
                  pageNumber={currentPage + 1}
                  totalPages={totalPagesCount}
                  zoom={zoom}
                  onZoomIn={() => setZoom((z) => Math.min(2.2, +(z + 0.15).toFixed(2)))}
                  onZoomOut={() => setZoom((z) => Math.max(0.5, +(z - 0.15).toFixed(2)))}
                  onRotateLeft={() => rotateCurrentPage(-90)}
                  onRotateRight={() => rotateCurrentPage(90)}
                  onDeletePage={handleDeleteCurrentPage}
                  onInsertBlankPage={handleInsertBlankPage}
                  isRestricted={isRestricted}
                />
                {pendingAsset && (
                  <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] font-bold text-emerald-900 bg-emerald-100/80 rounded-xl px-3 py-1.5">
                    <span>
                      Drop Mode: <strong>{pendingAsset.name || pendingAsset.kind}</strong> cursor par hai - PDF par jahan lagana hai wahan click karein (Esc to cancel).
                    </span>
                    <button
                      type="button"
                      onClick={() => setPendingAsset(null)}
                      className="px-2.5 py-0.5 rounded-lg bg-emerald-700 text-white text-[10px] font-black"
                    >
                      Cancel Drop
                    </button>
                  </div>
                )}
                {deleteImageMode && (
                  <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] font-bold text-red-900 bg-red-100/80 rounded-xl px-3 py-1.5">
                    <span>Delete Image Mode ON - kisi bhi placed image par click karke delete karein.</span>
                    <button
                      type="button"
                      onClick={() => setDeleteImageMode(false)}
                      className="px-2.5 py-0.5 rounded-lg bg-red-700 text-white text-[10px] font-black"
                    >
                      Exit Delete Mode
                    </button>
                  </div>
                )}
                {!pendingAsset && !deleteImageMode && activeTool !== 'text' && (
                  <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] font-bold text-sky-900 bg-sky-100/80 rounded-xl px-3 py-1.5">
                    <span>
                      Active Tool: <strong className="uppercase">{activeTool}</strong> - PDF page par click ya drag karein.
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveTool('text')}
                      className="px-2.5 py-0.5 rounded-lg bg-sky-700 text-white text-[10px] font-black"
                    >
                      Done (Text Mode)
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Mobile Analysis Toggle */}
            <button
              type="button"
              onClick={() => setShowMobileInfo((v) => !v)}
              className="lg:hidden w-full flex items-center justify-between px-4 py-3 rounded-2xl bg-white border border-slate-200 text-xs font-black"
            >
              <span className="flex items-center gap-2">
                <FileSearch className="w-4 h-4 text-purple-600" />
                Document Info &amp; Selected Text ({editedCount} edits)
              </span>
              {showMobileInfo ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>

            {mode === 'layout' ? (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                {/* Left Panel: Selected Block Editor + Document Analysis */}
                <aside className={`${showMobileInfo || selectedBlock || selectedOverlay ? 'block' : 'hidden'} lg:block lg:col-span-4 space-y-4 lg:sticky lg:top-28 lg:max-h-[calc(100vh-8rem)] lg:overflow-y-auto`}>
                  {selectedOverlay ? (
                    <div className="bg-white border-2 border-sky-300 rounded-2xl p-4 space-y-3 shadow-sm">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-black text-sky-800 uppercase">
                          Edit {selectedOverlay.kind}
                        </p>
                        <button
                          type="button"
                          onClick={handleDeleteSelectedOverlay}
                          className="px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 text-[10px] font-black"
                        >
                          Delete
                        </button>
                      </div>

                      {selectedOverlay.kind === 'link' && (
                        <div className="space-y-2">
                          <label className="block text-[10px] font-black text-slate-500 uppercase">
                            Link Display Text
                            <input
                              type="text"
                              value={selectedOverlay.label || ''}
                              onChange={(e) => handleUpdateOverlay(selectedOverlay.id, { label: e.target.value })}
                              className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-bold text-slate-900"
                            />
                          </label>
                          <label className="block text-[10px] font-black text-slate-500 uppercase">
                            Target URL (Clickable in PDF)
                            <input
                              type="text"
                              value={selectedOverlay.url || ''}
                              onChange={(e) => handleUpdateOverlay(selectedOverlay.id, { url: e.target.value })}
                              placeholder="https://example.com"
                              className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-bold text-slate-900"
                            />
                          </label>
                        </div>
                      )}

                      {selectedOverlay.kind === 'form' && selectedOverlay.formType === 'textbox' && (
                        <label className="block text-[10px] font-black text-slate-500 uppercase">
                          Form Input Value
                          <input
                            type="text"
                            value={selectedOverlay.label || ''}
                            onChange={(e) => handleUpdateOverlay(selectedOverlay.id, { label: e.target.value })}
                            className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-bold text-slate-900"
                          />
                        </label>
                      )}

                      {selectedOverlay.kind !== 'image' && selectedOverlay.kind !== 'signature' && (
                        <div className="grid grid-cols-2 gap-2">
                          <label className="block text-[10px] font-black text-slate-500 uppercase">
                            Color
                            <input
                              type="color"
                              value={selectedOverlay.color || '#1d4ed8'}
                              onChange={(e) => handleUpdateOverlay(selectedOverlay.id, { color: e.target.value })}
                              className="mt-1 w-full h-8 rounded-lg border border-slate-300 cursor-pointer"
                            />
                          </label>
                          {(selectedOverlay.kind === 'whiteout' ||
                            selectedOverlay.kind === 'highlight' ||
                            selectedOverlay.kind === 'shape' ||
                            selectedOverlay.formType === 'textbox') && (
                            <label className="block text-[10px] font-black text-slate-500 uppercase">
                              Fill Color
                              <input
                                type="color"
                                value={
                                  selectedOverlay.fillColor && selectedOverlay.fillColor !== 'transparent'
                                    ? selectedOverlay.fillColor
                                    : '#ffffff'
                                }
                                onChange={(e) => handleUpdateOverlay(selectedOverlay.id, { fillColor: e.target.value })}
                                className="mt-1 w-full h-8 rounded-lg border border-slate-300 cursor-pointer"
                              />
                            </label>
                          )}
                        </div>
                      )}

                      {(selectedOverlay.kind === 'shape' || selectedOverlay.kind === 'draw') && (
                        <label className="block text-[10px] font-black text-slate-500 uppercase">
                          Stroke Width ({selectedOverlay.strokeWidth || 2}px)
                          <input
                            type="range"
                            min={1}
                            max={10}
                            step={0.5}
                            value={selectedOverlay.strokeWidth || 2}
                            onChange={(e) =>
                              handleUpdateOverlay(selectedOverlay.id, { strokeWidth: Number(e.target.value) })
                            }
                            className="mt-1 w-full"
                          />
                        </label>
                      )}

                      {(selectedOverlay.kind === 'image' || selectedOverlay.kind === 'signature') && (
                        <div className="space-y-2.5 pt-1 border-t border-slate-200">
                          <div className="grid grid-cols-2 gap-2">
                            <label className="block text-[10px] font-black text-slate-500 uppercase">
                              Width (px)
                              <input
                                type="number"
                                min={16}
                                value={Math.round(selectedOverlay.width)}
                                onChange={(e) => {
                                  const nw = Math.max(16, Number(e.target.value) || 16);
                                  const ratio = selectedOverlay.width / Math.max(1, selectedOverlay.height);
                                  handleUpdateOverlay(
                                    selectedOverlay.id,
                                    selectedOverlay.lockAspect !== false
                                      ? { width: nw, height: Math.max(14, Math.round(nw / ratio)) }
                                      : { width: nw }
                                  );
                                }}
                                className="mt-1 w-full px-2 py-1 rounded-lg border border-slate-300 text-xs font-bold"
                              />
                            </label>
                            <label className="block text-[10px] font-black text-slate-500 uppercase">
                              Height (px)
                              <input
                                type="number"
                                min={14}
                                value={Math.round(selectedOverlay.height)}
                                onChange={(e) => {
                                  const nh = Math.max(14, Number(e.target.value) || 14);
                                  const ratio = selectedOverlay.width / Math.max(1, selectedOverlay.height);
                                  handleUpdateOverlay(
                                    selectedOverlay.id,
                                    selectedOverlay.lockAspect !== false
                                      ? { height: nh, width: Math.max(16, Math.round(nh * ratio)) }
                                      : { height: nh }
                                  );
                                }}
                                className="mt-1 w-full px-2 py-1 rounded-lg border border-slate-300 text-xs font-bold"
                              />
                            </label>
                          </div>

                          <label className="flex items-center gap-2 text-[11px] font-bold text-slate-700 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={selectedOverlay.lockAspect !== false}
                              onChange={(e) =>
                                handleUpdateOverlay(selectedOverlay.id, { lockAspect: e.target.checked })
                              }
                            />
                            Lock Aspect Ratio (Hold Shift for free stretch)
                          </label>

                          <label className="block text-[10px] font-black text-slate-500 uppercase">
                            Rotation ({selectedOverlay.rotation || 0} deg)
                            <input
                              type="range"
                              min={-180}
                              max={180}
                              value={selectedOverlay.rotation || 0}
                              onChange={(e) =>
                                handleUpdateOverlay(selectedOverlay.id, { rotation: Number(e.target.value) })
                              }
                              className="mt-1 w-full"
                            />
                          </label>

                          <label className="block text-[10px] font-black text-slate-500 uppercase">
                            Opacity ({Math.round((selectedOverlay.opacity ?? 1) * 100)}%)
                            <input
                              type="range"
                              min={15}
                              max={100}
                              value={Math.round((selectedOverlay.opacity ?? 1) * 100)}
                              onChange={(e) =>
                                handleUpdateOverlay(selectedOverlay.id, { opacity: Number(e.target.value) / 100 })
                              }
                              className="mt-1 w-full"
                            />
                          </label>

                          <label className="block text-[10px] font-black text-slate-500 uppercase">
                            Corner Radius ({selectedOverlay.borderRadius || 0}px)
                            <input
                              type="range"
                              min={0}
                              max={40}
                              value={selectedOverlay.borderRadius || 0}
                              onChange={(e) =>
                                handleUpdateOverlay(selectedOverlay.id, { borderRadius: Number(e.target.value) })
                              }
                              className="mt-1 w-full"
                            />
                          </label>

                          <div className="grid grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleRemoveWhiteBgById(selectedOverlay.id)}
                              className="px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-[11px] font-black"
                            >
                              Remove White BG
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDuplicateOverlayById(selectedOverlay.id)}
                              className="px-2.5 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-900 text-[11px] font-black"
                            >
                              Duplicate
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReorderOverlay(selectedOverlay.id, 'front')}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-black"
                            >
                              Bring to Front
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReorderOverlay(selectedOverlay.id, 'back')}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-black"
                            >
                              Send to Back
                            </button>
                          </div>
                          {totalPagesCount > 1 && (
                            <button
                              type="button"
                              onClick={() => handleCopyOverlayToAllPages(selectedOverlay.id)}
                              className="w-full px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black"
                            >
                              Apply Same Position to All {totalPagesCount} Pages
                            </button>
                          )}
                        </div>
                      )}

                      <p className="text-[11px] text-slate-500 font-medium">
                        Tip: 8 blue handles se mouse drag karke resize karein, upar wale circle se rotate karein, ya floating bar use karein.
                      </p>
                    </div>
                  ) : selectedBlock ? (
                    <div className="bg-white border-2 border-purple-300 rounded-2xl p-4 space-y-3 shadow-sm">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-black text-purple-700 uppercase">
                          {selectedBlock.isUserAdded
                            ? 'Custom Text Box'
                            : selectedBlock.source === 'ocr'
                              ? `OCR Block (${selectedBlock.confidence ?? 0}% Conf)`
                              : 'Edit Selected PDF Text'}
                        </p>
                        <div className="flex items-center gap-1">
                          {!selectedBlock.isUserAdded && (
                            <button
                              type="button"
                              disabled={fixingBlockOcr}
                              onClick={() => void handleRepairBlockWithLineOcr(selectedBlock)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-[10px] font-black disabled:opacity-50"
                              title="Read broken Hindi box characters from PDF image"
                            >
                              {fixingBlockOcr ? 'Reading...' : 'Fix Box Text'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={handleConvertBlockLegacyHindi}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-black"
                            title="Convert Kruti Dev / DevLys to Unicode Hindi"
                          >
                            <Languages className="w-3 h-3" /> Kruti&rarr;Unicode
                          </button>
                        </div>
                      </div>

                      <textarea
                        lang="hi"
                        rows={3}
                        disabled={isRestricted && !selectedBlock.isUserAdded}
                        value={selectedBlock.text}
                        onChange={(e) => updateSelectedBlock({ text: e.target.value }, false)}
                        onBlur={() => commitBlocks(blocks)}
                        style={{ fontFamily: selectedBlock.fontFamily }}
                        className="w-full p-2.5 rounded-xl border border-slate-300 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-purple-500 disabled:bg-slate-100"
                        placeholder="Hindi ya English text likhein..."
                      />

                      {/* Styling Controls */}
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={selectedBlock.fontFamily}
                          onChange={(e) => updateSelectedBlock({ fontFamily: e.target.value })}
                          className="col-span-2 px-2.5 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
                        >
                          {EDITOR_FONT_FAMILIES.map((f) => (
                            <option key={f.label} value={f.value}>
                              {f.label}
                            </option>
                          ))}
                        </select>

                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 mb-1">Font Size</label>
                          <input
                            type="number"
                            min={6}
                            max={72}
                            step={0.5}
                            value={selectedBlock.fontSize}
                            onChange={(e) =>
                              updateSelectedBlock({ fontSize: Math.max(6, Number(e.target.value) || 12) })
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-bold"
                          />
                        </div>

                        <div className="flex items-end gap-2">
                          <div className="flex-1">
                            <label className="block text-[10px] font-bold text-slate-500 mb-1">Text</label>
                            <input
                              type="color"
                              value={selectedBlock.color}
                              onChange={(e) => updateSelectedBlock({ color: e.target.value })}
                              className="w-full h-8 rounded-lg border border-slate-300 cursor-pointer p-0.5"
                            />
                          </div>
                          <div className="flex-1">
                            <label className="block text-[10px] font-bold text-slate-500 mb-1">Mask BG</label>
                            <input
                              type="color"
                              value={selectedBlock.bgColor}
                              onChange={(e) => updateSelectedBlock({ bgColor: e.target.value })}
                              className="w-full h-8 rounded-lg border border-slate-300 cursor-pointer p-0.5"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Bold / Italic / Underline / Align */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => updateSelectedBlock({ bold: !selectedBlock.bold })}
                          className={`p-2 rounded-lg ${selectedBlock.bold ? 'bg-purple-600 text-white' : 'bg-slate-100'}`}
                        >
                          <Bold className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => updateSelectedBlock({ italic: !selectedBlock.italic })}
                          className={`p-2 rounded-lg ${selectedBlock.italic ? 'bg-purple-600 text-white' : 'bg-slate-100'}`}
                        >
                          <Italic className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => updateSelectedBlock({ underline: !selectedBlock.underline })}
                          className={`p-2 rounded-lg ${selectedBlock.underline ? 'bg-purple-600 text-white' : 'bg-slate-100'}`}
                        >
                          <Underline className="w-3.5 h-3.5" />
                        </button>
                        <div className="w-px h-5 bg-slate-200 mx-0.5" />
                        {(['left', 'center', 'right'] as const).map((al) => (
                          <button
                            key={al}
                            type="button"
                            onClick={() => updateSelectedBlock({ align: al })}
                            className={`p-2 rounded-lg ${selectedBlock.align === al ? 'bg-purple-600 text-white' : 'bg-slate-100'}`}
                          >
                            {al === 'left' ? (
                              <AlignLeft className="w-3.5 h-3.5" />
                            ) : al === 'center' ? (
                              <AlignCenter className="w-3.5 h-3.5" />
                            ) : (
                              <AlignRight className="w-3.5 h-3.5" />
                            )}
                          </button>
                        ))}
                      </div>

                      {/* Fine Position & Width */}
                      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100">
                        <div>
                          <label className="block text-[10px] font-bold text-slate-500">X Pos</label>
                          <input
                            type="number"
                            value={Math.round(selectedBlock.x)}
                            onChange={(e) => updateSelectedBlock({ x: Number(e.target.value) || 0 })}
                            className="w-full px-2 py-1 rounded-lg border border-slate-300 text-xs font-bold"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-500">Y Pos</label>
                          <input
                            type="number"
                            value={Math.round(selectedBlock.y)}
                            onChange={(e) => updateSelectedBlock({ y: Number(e.target.value) || 0 })}
                            className="w-full px-2 py-1 rounded-lg border border-slate-300 text-xs font-bold"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-500">Width</label>
                          <input
                            type="number"
                            min={20}
                            value={Math.round(selectedBlock.width)}
                            onChange={(e) => updateSelectedBlock({ width: Math.max(20, Number(e.target.value) || 50) })}
                            className="w-full px-2 py-1 rounded-lg border border-slate-300 text-xs font-bold"
                          />
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="p-4 rounded-2xl bg-purple-50 border border-purple-200 text-xs font-bold text-purple-900">
                      PDF par kisi bhi blue text box par click karein — turant Hindi/English mein edit kar sakte hain, ya upar se &ldquo;Add Text Box&rdquo; dabayein.
                    </div>
                  )}

                  {/* Document Analysis Summary */}
                  <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5 shadow-sm text-xs">
                    <h2 className="text-[11px] font-black uppercase tracking-wider text-slate-500">
                      Document Analysis
                    </h2>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">File</span>
                      <span className="font-bold truncate max-w-[190px]">{analysis.fileName}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Size / Pages</span>
                      <span className="font-bold">{formatSize(analysis.fileSizeBytes)} &bull; {analysis.pageCount} Pg</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">Encoding</span>
                      <span className="font-black text-purple-700 text-right">{ENCODING_LABELS[analysis.detectedEncoding]}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Modified Blocks</span>
                      <span className="font-black text-emerald-700">{editedCount}</span>
                    </div>
                    {analysis.warnings.map((w, i) => (
                      <div key={i} className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-900">
                        {w}
                      </div>
                    ))}
                  </div>
                </aside>

                {/* Interactive Mode A PDF Canvas */}
                <section className="lg:col-span-8">
                  <div className="bg-slate-200/80 border border-slate-300 rounded-2xl p-3 sm:p-5 overflow-x-auto min-h-[540px] flex flex-col items-center gap-8">
                    {(pageSlots.length > 0 ? pageSlots : activeSlot ? [activeSlot] : []).map((slot, slotIdx) => {
                      const slotBlocks = blocks.filter((b) =>
                        b.pageId
                          ? b.pageId === slot.id
                          : slot.sourcePageIndex !== null && b.pageIndex === slot.sourcePageIndex
                      );
                      const slotOverlays = overlays.filter((o) => o.pageId === slot.id);
                      const isScanned =
                        slot.sourcePageIndex !== null &&
                        analysis.scannedPages.includes(slot.sourcePageIndex);

                      return (
                        <PdfPageCard
                          key={slot.id}
                          slot={slot}
                          slotIndex={slotIdx}
                          totalPages={totalPagesCount}
                          isActivePage={currentPage === slotIdx}
                          pdfDoc={pdfDoc}
                          zoom={zoom}
                          pageBlocks={slotBlocks}
                          pageOverlays={slotOverlays}
                          showTextBoxes={showTextBoxes}
                          selectedBlockId={selectedBlockId}
                          selectedOverlayId={selectedOverlayId}
                          activeTool={activeTool}
                          pendingAsset={pendingAsset}
                          deleteImageMode={deleteImageMode}
                          isScannedPage={isScanned}
                          ocrRunning={ocrRunning}
                          isRestricted={isRestricted}
                          onRegisterCanvas={registerPageCanvas}
                          onActivatePage={(idx) => setCurrentPage(idx)}
                          onSelectBlock={(blk, pid, idx) => {
                            setSelectedOverlayId(null);
                            handleSelectBlock(blk, pid, idx);
                          }}
                          onSelectOverlay={(id, idx) => {
                            setCurrentPage(idx);
                            setSelectedOverlayId(id);
                            if (id) setSelectedBlockId(null);
                          }}
                          onAddOverlay={handleAddOverlay}
                          onUpdateOverlay={handleUpdateOverlay}
                          onDeleteOverlay={handleDeleteOverlayById}
                          onDuplicateOverlay={handleDuplicateOverlayById}
                          onRemoveWhiteBg={(id) => void handleRemoveWhiteBgById(id)}
                          onPlacePendingAsset={handlePlacePendingAssetOnPage}
                          onResetTool={() => setActiveTool('text')}
                          onZoomIn={() => setZoom((z) => Math.min(2.2, +(z + 0.15).toFixed(2)))}
                          onZoomOut={() => setZoom((z) => Math.max(0.5, +(z - 0.15).toFixed(2)))}
                          onRotatePage={handleRotateSlotPage}
                          onDeletePage={handleDeleteSlotPage}
                          onInsertBlankPageAfter={handleInsertBlankPageAfter}
                          onRunSinglePageOcr={(srcIdx) => void handleRunOcr([srcIdx], 'hin+eng')}
                        />
                      );
                    })}
                  </div>
                  <SignaturePadModal
                    open={signModalOpen}
                    onClose={() => setSignModalOpen(false)}
                    onSave={(url) => void handleSaveSignatureOverlay(url)}
                  />
                  <StampCreatorModal
                    open={stampModalOpen}
                    onClose={() => setStampModalOpen(false)}
                    onCreateStamp={(payload) => void handleCreateStampAsset(payload)}
                  />
                  <BulkStampSignModal
                    open={bulkModalOpen}
                    onClose={() => setBulkModalOpen(false)}
                    totalPages={totalPagesCount}
                    currentPage={currentPage}
                    savedAssets={savedAssets}
                    onOpenSignModal={() => setSignModalOpen(true)}
                    onOpenStampModal={() => setStampModalOpen(true)}
                    onDeleteAsset={(id) => void handleDeleteSavedAssetItem(id)}
                    onApply={handleApplyBulkSignStamp}
                  />
                </section>
              </div>
            ) : (
              <RichTextEditorModeB
                html={richHtml}
                onChange={setRichHtml}
                onSyncFromPdf={() => {
                  setRichHtml(buildHtmlFromBlocks(blocks, analysis.pageCount));
                  setStatusNotice('PDF ke latest blocks se Mode B document sync ho gaya.');
                }}
                readOnly={isRestricted}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}