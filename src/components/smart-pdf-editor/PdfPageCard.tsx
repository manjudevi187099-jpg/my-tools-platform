'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  PlusCircle,
  RotateCcw,
  RotateCw,
  ScanText,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { renderPdfPageToCanvas } from '../../lib/smart-pdf-editor/pdfEngine';
import type { ExtractedTextBlock } from '../../lib/smart-pdf-editor/types';
import type {
  ActiveTool,
  OverlayItem,
  PageSlot,
  PendingPlaceAsset,
} from '../../lib/smart-pdf-editor/overlayTypes';
import OverlayCanvasLayer from './OverlayCanvasLayer';

interface Props {
  slot: PageSlot;
  slotIndex: number;
  totalPages: number;
  isActivePage: boolean;
  pdfDoc: any;
  zoom: number;
  pageBlocks: ExtractedTextBlock[];
  pageOverlays: OverlayItem[];
  showTextBoxes: boolean;
  selectedBlockId: string | null;
  selectedOverlayId: string | null;
  activeTool: ActiveTool;
  pendingAsset: PendingPlaceAsset | null;
  deleteImageMode: boolean;
  isScannedPage: boolean;
  ocrRunning: boolean;
  isRestricted: boolean;
  onRegisterCanvas: (pageId: string, canvas: HTMLCanvasElement | null) => void;
  onActivatePage: (slotIndex: number) => void;
  onSelectBlock: (blk: ExtractedTextBlock, pageId: string, slotIndex: number) => void;
  onSelectOverlay: (id: string | null, slotIndex: number) => void;
  onAddOverlay: (item: OverlayItem) => void;
  onUpdateOverlay: (id: string, patch: Partial<OverlayItem>, commit?: boolean) => void;
  onDeleteOverlay: (id: string) => void;
  onDuplicateOverlay: (id: string) => void;
  onRemoveWhiteBg: (id: string) => void;
  onPlacePendingAsset: (x: number, y: number, pageId: string, slotIndex: number) => void;
  onResetTool: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onRotatePage: (slotIndex: number, delta: number) => void;
  onDeletePage: (slotIndex: number) => void;
  onInsertBlankPageAfter: (slotIndex: number) => void;
  onRunSinglePageOcr: (sourcePageIndex: number) => void;
}

export default function PdfPageCard({
  slot,
  slotIndex,
  totalPages,
  isActivePage,
  pdfDoc,
  zoom,
  pageBlocks,
  pageOverlays,
  showTextBoxes,
  selectedBlockId,
  selectedOverlayId,
  activeTool,
  pendingAsset,
  deleteImageMode,
  isScannedPage,
  ocrRunning,
  isRestricted,
  onRegisterCanvas,
  onActivatePage,
  onSelectBlock,
  onSelectOverlay,
  onAddOverlay,
  onUpdateOverlay,
  onDeleteOverlay,
  onDuplicateOverlay,
  onRemoveWhiteBg,
  onPlacePendingAsset,
  onResetTool,
  onZoomIn,
  onZoomOut,
  onRotatePage,
  onDeletePage,
  onInsertBlankPageAfter,
  onRunSinglePageOcr,
}: Props) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderQueueRef = useRef<Promise<void>>(Promise.resolve());
  const [shouldRender, setShouldRender] = useState(slotIndex < 2);

  useEffect(() => {
    if (isActivePage) setShouldRender(true);
  }, [isActivePage]);

  useEffect(() => {
    const el = cardRef.current;
    if (!el || shouldRender) return;
    if (typeof IntersectionObserver === 'undefined') {
      setShouldRender(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setShouldRender(true);
          obs.disconnect();
        }
      },
      { rootMargin: '700px 0px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [shouldRender]);

  useEffect(() => {
    onRegisterCanvas(slot.id, canvasRef.current);
    return () => onRegisterCanvas(slot.id, null);
  }, [slot.id, onRegisterCanvas]);

  useEffect(() => {
    if (!shouldRender || !canvasRef.current) return;
    let cancelled = false;
    const c = canvasRef.current;

    if (slot.sourcePageIndex === null) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = Math.floor(slot.width * zoom);
      const cssH = Math.floor(slot.height * zoom);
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

    if (!pdfDoc) return;
    const srcIdx = slot.sourcePageIndex;
    const rot = slot.rotation || 0;

    renderQueueRef.current = renderQueueRef.current
      .then(async () => {
        if (cancelled || !canvasRef.current) return;
        await renderPdfPageToCanvas(pdfDoc, srcIdx, canvasRef.current, zoom, rot);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [shouldRender, pdfDoc, slot.sourcePageIndex, slot.width, slot.height, slot.rotation, zoom]);

  const placeholderW = Math.floor((slot.rotation % 180 === 0 ? slot.width : slot.height) * zoom);
  const placeholderH = Math.floor((slot.rotation % 180 === 0 ? slot.height : slot.width) * zoom);

  return (
    <div
      ref={cardRef}
      id={`pdf-page-slot-${slotIndex}`}
      onPointerDown={() => onActivatePage(slotIndex)}
      className="flex flex-col items-center gap-2.5 w-full"
    >
      {/* Sejda-Style Per-Page Action Header */}
      <div className="flex flex-wrap items-center justify-center gap-2">
        <span
          className={`text-sm font-black px-2 py-0.5 rounded-lg ${
            isActivePage ? 'bg-sky-600 text-white' : 'text-sky-700 bg-white/80'
          }`}
        >
          {slotIndex + 1}
        </span>

        <div className="inline-flex items-center rounded-lg border border-sky-300 bg-white overflow-hidden shadow-xs">
          <button
            type="button"
            disabled={totalPages <= 1}
            onClick={(e) => {
              e.stopPropagation();
              onDeletePage(slotIndex);
            }}
            className="p-2 text-sky-700 hover:bg-red-50 hover:text-red-600 border-r border-sky-200 disabled:opacity-40"
            title="Delete this page"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onZoomIn();
            }}
            className="p-2 text-sky-700 hover:bg-sky-50 border-r border-sky-200"
            title={`Zoom In (${Math.round(zoom * 100)}%)`}
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onZoomOut();
            }}
            className="p-2 text-sky-700 hover:bg-sky-50 border-r border-sky-200"
            title={`Zoom Out (${Math.round(zoom * 100)}%)`}
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRotatePage(slotIndex, -90);
            }}
            className="p-2 text-sky-700 hover:bg-sky-50 border-r border-sky-200"
            title="Rotate Left 90 deg"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRotatePage(slotIndex, 90);
            }}
            className="p-2 text-sky-700 hover:bg-sky-50"
            title="Rotate Right 90 deg"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onInsertBlankPageAfter(slotIndex);
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-sky-300 bg-white hover:bg-sky-50 text-sky-700 text-xs font-bold shadow-xs"
        >
          <PlusCircle className="w-3.5 h-3.5" /> Insert page here
        </button>

        {isScannedPage && !isRestricted && slot.sourcePageIndex !== null && (
          <button
            type="button"
            disabled={ocrRunning}
            onClick={(e) => {
              e.stopPropagation();
              onRunSinglePageOcr(slot.sourcePageIndex!);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold disabled:opacity-50"
            title="Run fast OCR on this page"
          >
            <ScanText className="w-3.5 h-3.5" /> OCR Page {slotIndex + 1}
          </button>
        )}
      </div>

      {/* Interactive Page Surface */}
      <div
        style={{ minWidth: placeholderW, minHeight: placeholderH }}
        className={`relative inline-block bg-white shadow-lg transition-shadow ${
          isActivePage ? 'ring-2 ring-sky-400/70' : ''
        }`}
      >
        <canvas ref={canvasRef} className="block" />
        {(slot.rotation || 0) === 0 && (
          <div className="absolute inset-0">
            {pageBlocks.map((b) => {
              const isSelected = selectedBlockId === b.id;
              const showLiveOverlay = b.edited || b.isUserAdded;
              if (!showTextBoxes && !showLiveOverlay) return null;
              return (
                <div
                  key={b.id}
                  onClick={() => onSelectBlock(b, slot.id, slotIndex)}
                  style={{
                    left: `${b.x * zoom}px`,
                    top: `${b.y * zoom}px`,
                    width: `${b.width * zoom}px`,
                    minHeight: `${b.height * zoom}px`,
                    backgroundColor: showLiveOverlay && !b.isUserAdded ? b.bgColor : 'transparent',
                    color: b.color,
                    fontFamily: b.fontFamily,
                    fontSize: `${b.fontSize * zoom}px`,
                    fontWeight: b.bold ? 700 : 400,
                    fontStyle: b.italic ? 'italic' : 'normal',
                    textDecoration: b.underline ? 'underline' : 'none',
                    textAlign: b.align,
                    lineHeight: 1.05,
                  }}
                  className={`absolute cursor-pointer overflow-visible whitespace-nowrap select-none transition-shadow ${
                    isSelected
                      ? 'ring-2 ring-purple-600 z-20'
                      : showTextBoxes
                        ? b.source === 'ocr' && (b.confidence ?? 100) < 75
                          ? 'border border-dashed border-amber-500 bg-amber-400/10 hover:border-purple-500 z-10'
                          : 'border border-dashed border-sky-400/70 hover:border-purple-500 z-10'
                        : 'z-10'
                  }`}
                >
                  {showLiveOverlay ? (
                    (() => {
                      const rawLen = Math.max(1, (b.rawText || '').trim().length);
                      const curLen = Math.max(1, (b.text || '').trim().length);
                      const fitScale =
                        !b.isUserAdded && curLen > rawLen
                          ? Math.max(0.72, Math.min(1, rawLen / curLen))
                          : 1;
                      return (
                        <span
                          style={{
                            backgroundColor: b.isUserAdded ? b.bgColor : 'transparent',
                            display: 'inline-block',
                            transformOrigin: 'left center',
                            transform: fitScale < 1 ? `scaleX(${fitScale.toFixed(3)})` : undefined,
                          }}
                        >
                          {b.text}
                        </span>
                      );
                    })()
                  ) : (
                    ''
                  )}
                </div>
              );
            })}
          </div>
        )}
        {(slot.rotation || 0) === 0 && (
          <OverlayCanvasLayer
            pageId={slot.id}
            zoom={zoom}
            activeTool={activeTool}
            overlays={pageOverlays}
            selectedOverlayId={selectedOverlayId}
            pendingAsset={pendingAsset}
            deleteImageMode={deleteImageMode}
            onSelectOverlay={(id) => onSelectOverlay(id, slotIndex)}
            onAddOverlay={onAddOverlay}
            onUpdateOverlay={onUpdateOverlay}
            onDeleteOverlay={onDeleteOverlay}
            onDuplicateOverlay={onDuplicateOverlay}
            onRemoveWhiteBg={onRemoveWhiteBg}
            onPlacePendingAsset={(x, y) => onPlacePendingAsset(x, y, slot.id, slotIndex)}
            onResetTool={onResetTool}
          />
        )}
      </div>
    </div>
  );
}