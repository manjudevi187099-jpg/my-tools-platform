'use client';

import React, { useMemo, useState } from 'react';
import { Check, Eye, Layers, Move, PenTool, RotateCcw, Stamp, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { SavedAsset } from '../../lib/smart-pdf-editor/overlayTypes';

export type BulkPosition =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'center'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

export type BulkLayoutMode = 'overlap' | 'side-by-side' | 'stacked';

export interface BulkPlacedAsset {
  asset: SavedAsset;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface BulkApplyPayload {
  assets: SavedAsset[];
  pageIndices: number[];
  position: BulkPosition;
  layout: BulkLayoutMode;
  scale: number;
  margin: number;
  customPlacements?: BulkPlacedAsset[];
}

interface Props {
  open: boolean;
  onClose: () => void;
  totalPages: number;
  currentPage: number;
  savedAssets: SavedAsset[];
  onOpenSignModal: () => void;
  onOpenStampModal: () => void;
  onDeleteAsset: (id: string) => void;
  onApply: (payload: BulkApplyPayload) => void;
}

type ResizeDir = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

const HANDLES: Array<{ dir: ResizeDir; posClass: string; cursor: string }> = [
  { dir: 'nw', posClass: '-left-1.5 -top-1.5', cursor: 'nwse-resize' },
  { dir: 'n', posClass: 'left-1/2 -translate-x-1/2 -top-1.5', cursor: 'ns-resize' },
  { dir: 'ne', posClass: '-right-1.5 -top-1.5', cursor: 'nesw-resize' },
  { dir: 'e', posClass: '-right-1.5 top-1/2 -translate-y-1/2', cursor: 'ew-resize' },
  { dir: 'se', posClass: '-right-1.5 -bottom-1.5', cursor: 'nwse-resize' },
  { dir: 's', posClass: 'left-1/2 -translate-x-1/2 -bottom-1.5', cursor: 'ns-resize' },
  { dir: 'sw', posClass: '-left-1.5 -bottom-1.5', cursor: 'nesw-resize' },
  { dir: 'w', posClass: '-left-1.5 top-1/2 -translate-y-1/2', cursor: 'ew-resize' },
];

function parseCustomPages(input: string, total: number): number[] {
  const out = new Set<number>();
  const parts = input.split(/[\s,]+/).filter(Boolean);
  for (const part of parts) {
    const range = part.match(/^(\d+)-(\d+)$/);
    if (range) {
      const a = Math.max(1, Math.min(total, Number(range[1])));
      const b = Math.max(1, Math.min(total, Number(range[2])));
      const start = Math.min(a, b);
      const end = Math.max(a, b);
      for (let p = start; p <= end; p++) out.add(p - 1);
    } else if (/^\d+$/.test(part)) {
      const p = Number(part);
      if (p >= 1 && p <= total) out.add(p - 1);
    }
  }
  return Array.from(out).sort((a, b) => a - b);
}

const POSITIONS: Array<{ id: BulkPosition; label: string }> = [
  { id: 'top-left', label: 'Top Left' },
  { id: 'top-center', label: 'Top Center' },
  { id: 'top-right', label: 'Top Right' },
  { id: 'center', label: 'Center' },
  { id: 'bottom-left', label: 'Bottom Left' },
  { id: 'bottom-center', label: 'Bottom Center' },
  { id: 'bottom-right', label: 'Bottom Right' },
];

const PREVIEW_W = 350;
const PREVIEW_H = 495;
const A4_W = 595.28;
const A4_H = 841.89;
const PV_SCALE = PREVIEW_W / A4_W;

export default function BulkStampSignModal({
  open,
  onClose,
  totalPages,
  currentPage,
  savedAssets,
  onOpenSignModal,
  onOpenStampModal,
  onDeleteAsset,
  onApply,
}: Props) {
  const signatures = useMemo(
    () => savedAssets.filter((a) => a.category === 'signature'),
    [savedAssets]
  );
  const stampsAndImages = useMemo(
    () => savedAssets.filter((a) => a.category === 'stamp' || a.category === 'image'),
    [savedAssets]
  );

  const [selectedSigId, setSelectedSigId] = useState<string>('');
  const [selectedStampId, setSelectedStampId] = useState<string>('');
  const [pageMode, setPageMode] = useState<'all' | 'custom' | 'current' | 'first-last'>('all');
  const [customRange, setCustomRange] = useState(`1-${Math.max(1, totalPages)}`);
  const [position, setPosition] = useState<BulkPosition>('bottom-right');
  const [layout, setLayout] = useState<BulkLayoutMode>('overlap');
  const [scalePct, setScalePct] = useState(100);
  const [margin, setMargin] = useState(28);
  const [manualBoxes, setManualBoxes] = useState<
    Record<string, { x: number; y: number; w: number; h: number }>
  >({});
  const [activePreviewId, setActivePreviewId] = useState<string | null>(null);
  const [previewZoom, setPreviewZoom] = useState<number>(1);
  const effectiveScale = PV_SCALE * previewZoom;

  const activeSig = signatures.find((s) => s.id === selectedSigId) || null;
  const activeStamp = stampsAndImages.find((s) => s.id === selectedStampId) || null;

  const targetPages = useMemo(() => {
    if (pageMode === 'all') {
      return Array.from({ length: totalPages }, (_, i) => i);
    }
    if (pageMode === 'current') {
      return [Math.max(0, Math.min(totalPages - 1, currentPage))];
    }
    if (pageMode === 'first-last') {
      return totalPages <= 1 ? [0] : [0, totalPages - 1];
    }
    return parseCustomPages(customRange, totalPages);
  }, [pageMode, customRange, totalPages, currentPage]);

  if (!open) return null;

  const selectedList = [activeStamp, activeSig].filter((x): x is SavedAsset => Boolean(x));
  const canApply = selectedList.length > 0 && targetPages.length > 0;
  const hasManualEdits = Object.keys(manualBoxes).length > 0;

  // Compute Base + Mouse-Dragged/Resized Preview Placements (in A4 PDF points)
  const scaleFactor = scalePct / 100;
  const previewItems: BulkPlacedAsset[] = (() => {
    if (selectedList.length === 0) return [];
    const gap = 10;
    const sized = selectedList.map((asset) => ({
      asset,
      w: Math.max(24, Math.round(asset.width * scaleFactor)),
      h: Math.max(18, Math.round(asset.height * scaleFactor)),
    }));

    let groupW = 0;
    let groupH = 0;
    if (layout === 'overlap' && sized.length === 2) {
      groupW = Math.max(sized[0].w, sized[1].w);
      groupH = Math.max(sized[0].h, sized[1].h);
    } else if (layout === 'stacked' && sized.length === 2) {
      groupW = Math.max(sized[0].w, sized[1].w);
      groupH = sized[0].h + sized[1].h + 6;
    } else {
      groupW = sized.reduce((s, x) => s + x.w, 0) + gap * Math.max(0, sized.length - 1);
      groupH = sized.reduce((m, x) => Math.max(m, x.h), 0);
    }

    let startX = margin;
    if (position.endsWith('right')) startX = Math.max(8, A4_W - margin - groupW);
    else if (position.endsWith('center') || position === 'center') startX = Math.max(8, (A4_W - groupW) / 2);

    let baseY = Math.max(8, A4_H - margin - groupH);
    if (position.startsWith('top')) baseY = margin;
    else if (position === 'center') baseY = Math.max(8, (A4_H - groupH) / 2);

    let basePlaced: BulkPlacedAsset[] = [];
    if (layout === 'overlap' && sized.length === 2) {
      basePlaced = sized.map(({ asset, w, h }) => ({
        asset,
        x: startX + (groupW - w) / 2,
        y: baseY + (groupH - h) / 2,
        w,
        h,
      }));
    } else if (layout === 'stacked' && sized.length === 2) {
      const sig = sized[1];
      const st = sized[0];
      basePlaced = [
        { asset: st.asset, x: startX + (groupW - st.w) / 2, y: baseY + sig.h + 6, w: st.w, h: st.h },
        { asset: sig.asset, x: startX + (groupW - sig.w) / 2, y: baseY, w: sig.w, h: sig.h },
      ];
    } else {
      let curX = startX;
      basePlaced = sized.map(({ asset, w, h }) => {
        const item = { asset, x: curX, y: baseY + (groupH - h) / 2, w, h };
        curX += w + gap;
        return item;
      });
    }

    return basePlaced.map((it) => {
      const custom = manualBoxes[it.asset.id];
      if (!custom) return it;
      return {
        asset: it.asset,
        x: custom.x,
        y: custom.y,
        w: custom.w,
        h: custom.h,
      };
    });
  })();

  const startPreviewDrag = (e: React.PointerEvent, item: BulkPlacedAsset) => {
    e.preventDefault();
    e.stopPropagation();
    setActivePreviewId(item.asset.id);
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = { x: item.x, y: item.y, w: item.w, h: item.h };

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / effectiveScale;
      const dy = (ev.clientY - startY) / effectiveScale;
      const nx = Math.max(0, Math.min(A4_W - orig.w, orig.x + dx));
      const ny = Math.max(0, Math.min(A4_H - orig.h, orig.y + dy));
      setManualBoxes((prev) => ({
        ...prev,
        [item.asset.id]: { ...orig, x: Math.round(nx * 10) / 10, y: Math.round(ny * 10) / 10 },
      }));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startPreviewResize = (e: React.PointerEvent, item: BulkPlacedAsset, dir: ResizeDir) => {
    e.preventDefault();
    e.stopPropagation();
    setActivePreviewId(item.asset.id);
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = { x: item.x, y: item.y, w: item.w, h: item.h };

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / effectiveScale;
      const dy = (ev.clientY - startY) / effectiveScale;
      let nx = orig.x;
      let ny = orig.y;
      let nw = orig.w;
      let nh = orig.h;

      if (dir.includes('e')) nw = Math.max(20, Math.min(A4_W - orig.x, orig.w + dx));
      if (dir.includes('s')) nh = Math.max(16, Math.min(A4_H - orig.y, orig.h + dy));
      if (dir.includes('w')) {
        const clampedDx = Math.min(orig.w - 20, Math.max(-orig.x, dx));
        nx = orig.x + clampedDx;
        nw = orig.w - clampedDx;
      }
      if (dir.includes('n')) {
        const clampedDy = Math.min(orig.h - 16, Math.max(-orig.y, dy));
        ny = orig.y + clampedDy;
        nh = orig.h - clampedDy;
      }

      setManualBoxes((prev) => ({
        ...prev,
        [item.asset.id]: {
          x: Math.round(nx * 10) / 10,
          y: Math.round(ny * 10) / 10,
          w: Math.round(nw * 10) / 10,
          h: Math.round(nh * 10) / 10,
        },
      }));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleConfirm = () => {
    if (!canApply) return;
    onApply({
      assets: selectedList,
      pageIndices: targetPages,
      position,
      layout,
      scale: scalePct / 100,
      margin,
      customPlacements: previewItems,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-5xl max-h-[94vh] overflow-y-auto">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 sticky top-0 bg-white z-20">
          <h3 className="text-sm font-black text-slate-900 flex items-center gap-1.5">
            <Layers className="w-4 h-4 text-emerald-600" /> Auto Sign + Mohar (Bada Live Preview &amp; Mouse Fit)
          </h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Controls */}
          <div className="lg:col-span-5 space-y-4">
            {/* 1. Pick Signature */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-black text-slate-600 uppercase flex items-center gap-1">
                  <PenTool className="w-3.5 h-3.5 text-sky-600" /> 1. Signature Chunein
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenSignModal();
                  }}
                  className="text-[11px] font-black text-sky-700 hover:underline"
                >
                  + New Sign
                </button>
              </div>
              {signatures.length === 0 ? (
                <p className="text-xs text-slate-500 bg-slate-50 rounded-xl p-2.5 border border-dashed border-slate-200">
                  Abhi koi saved signature nahi hai. "+ New Sign" se bana lein.
                </p>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedSigId('')}
                    className={`h-12 rounded-xl border text-[11px] font-black ${
                      selectedSigId === ''
                        ? 'border-sky-500 bg-sky-50 text-sky-900'
                        : 'border-slate-200 text-slate-500 hover:bg-slate-50'
                    }`}
                  >
                    None
                  </button>
                  {signatures.map((sig) => (
                    <div key={sig.id} className="relative group">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedSigId(sig.id);
                          setActivePreviewId(sig.id);
                        }}
                        className={`w-full h-12 rounded-xl border p-1 flex items-center justify-center overflow-hidden ${
                          selectedSigId === sig.id
                            ? 'border-sky-600 bg-sky-50 ring-2 ring-sky-300'
                            : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <img src={sig.dataUrl} alt={sig.name} className="max-h-full max-w-full object-contain" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (selectedSigId === sig.id) setSelectedSigId('');
                          onDeleteAsset(sig.id);
                        }}
                        className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-red-600 text-white flex items-center justify-center shadow-sm hover:bg-red-700"
                        title="Delete saved signature"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 2. Pick Mohar / Stamp / Manual Image */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-black text-slate-600 uppercase flex items-center gap-1">
                  <Stamp className="w-3.5 h-3.5 text-red-600" /> 2. Mohar / Manual Stamp Chunein
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenStampModal();
                  }}
                  className="text-[11px] font-black text-red-700 hover:underline"
                >
                  + Create / Upload Mohar
                </button>
              </div>
              {stampsAndImages.length === 0 ? (
                <p className="text-xs text-slate-500 bg-slate-50 rounded-xl p-2.5 border border-dashed border-slate-200">
                  Abhi koi saved mohar nahi hai. "+ Create / Upload Mohar" se add karein.
                </p>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedStampId('')}
                    className={`h-12 rounded-xl border text-[11px] font-black ${
                      selectedStampId === ''
                        ? 'border-sky-500 bg-sky-50 text-sky-900'
                        : 'border-slate-200 text-slate-500 hover:bg-slate-50'
                    }`}
                  >
                    None
                  </button>
                  {stampsAndImages.map((st) => (
                    <div key={st.id} className="relative group">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedStampId(st.id);
                          setActivePreviewId(st.id);
                        }}
                        className={`w-full h-12 rounded-xl border p-1 flex items-center justify-center overflow-hidden ${
                          selectedStampId === st.id
                            ? 'border-emerald-600 bg-emerald-50 ring-2 ring-emerald-300'
                            : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <img src={st.dataUrl} alt={st.name} className="max-h-full max-w-full object-contain" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (selectedStampId === st.id) setSelectedStampId('');
                          onDeleteAsset(st.id);
                        }}
                        className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-red-600 text-white flex items-center justify-center shadow-sm hover:bg-red-700"
                        title="Delete saved mohar"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 3. Sign + Mohar Style */}
            {selectedList.length === 2 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-black text-slate-600 uppercase">
                  3. Sign + Mohar Style
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { id: 'overlap', label: 'Mohar ke Beech Sign' },
                    { id: 'stacked', label: 'Mohar ke Upar Sign' },
                    { id: 'side-by-side', label: 'Side by Side' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setLayout(opt.id as BulkLayoutMode);
                        setManualBoxes({});
                      }}
                      className={`py-2 px-2 rounded-xl border text-[11px] font-black ${
                        layout === opt.id
                          ? 'bg-purple-600 text-white border-purple-600'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* 4. Pages Selection */}
            <div className="space-y-2">
              <p className="text-[11px] font-black text-slate-600 uppercase">Pages Chunein</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {[
                  { id: 'all', label: `All (${totalPages})` },
                  { id: 'custom', label: 'Custom' },
                  { id: 'first-last', label: 'First & Last' },
                  { id: 'current', label: `Page ${currentPage + 1}` },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPageMode(opt.id as any)}
                    className={`py-1.5 px-2 rounded-xl border text-xs font-black ${
                      pageMode === opt.id
                        ? 'bg-sky-600 text-white border-sky-600'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {pageMode === 'custom' && (
                <input
                  type="text"
                  value={customRange}
                  onChange={(e) => setCustomRange(e.target.value)}
                  placeholder="Example: 1, 3, 5-8"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900"
                />
              )}
            </div>

            {/* 5. Position + Size */}
            <div className="space-y-2">
              <p className="text-[11px] font-black text-slate-600 uppercase">Quick Page Position</p>
              <div className="grid grid-cols-3 gap-1.5">
                {POSITIONS.map((pos) => (
                  <button
                    key={pos.id}
                    type="button"
                    onClick={() => {
                      setPosition(pos.id);
                      setManualBoxes({});
                    }}
                    className={`py-1.5 px-2 rounded-xl border text-[11px] font-black ${
                      pos.id === 'center' ? 'col-span-3' : ''
                    } ${
                      position === pos.id
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {pos.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block text-[10px] font-black text-slate-500 uppercase">
                Quick Size ({scalePct}%)
                <input
                  type="range"
                  min={50}
                  max={160}
                  step={5}
                  value={scalePct}
                  onChange={(e) => {
                    setScalePct(Number(e.target.value));
                    setManualBoxes({});
                  }}
                  className="mt-1 w-full"
                />
              </label>
              <label className="block text-[10px] font-black text-slate-500 uppercase">
                Edge Margin ({margin}px)
                <input
                  type="range"
                  min={12}
                  max={80}
                  step={2}
                  value={margin}
                  onChange={(e) => {
                    setMargin(Number(e.target.value));
                    setManualBoxes({});
                  }}
                  className="mt-1 w-full"
                />
              </label>
            </div>
          </div>

          {/* Right: Large Interactive Mouse-Draggable + 8-Handle Resizable Live Page Preview */}
          <div className="lg:col-span-7 flex flex-col items-center justify-center bg-slate-100 rounded-2xl border border-slate-200 p-4 space-y-2.5 overflow-x-auto">
            <div className="w-full flex flex-wrap items-center justify-between gap-2 px-1">
              <p className="text-xs font-black text-slate-700 uppercase flex items-center gap-1.5">
                <Eye className="w-4 h-4 text-emerald-600" /> Live Preview (A4)
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="inline-flex items-center rounded-lg border border-slate-300 bg-white overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setPreviewZoom((z) => Math.max(0.75, +(z - 0.25).toFixed(2)))}
                    className="p-1 text-slate-700 hover:bg-sky-50 border-r border-slate-200"
                    title="Zoom Out"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewZoom(1)}
                    className="px-2 py-0.5 text-[10px] font-black text-slate-700 hover:bg-sky-50"
                    title="Reset Zoom to 100%"
                  >
                    {Math.round(previewZoom * 100)}%
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewZoom((z) => Math.min(2.5, +(z + 0.25).toFixed(2)))}
                    className="p-1 text-slate-700 hover:bg-sky-50 border-l border-slate-200"
                    title="Zoom In"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                </div>
                {selectedList.length === 2 && (
                  <div className="flex items-center gap-1">
                    {selectedList.map((asset) => (
                      <button
                        key={asset.id}
                        type="button"
                        onClick={() => setActivePreviewId(asset.id)}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-black border ${
                          activePreviewId === asset.id
                            ? 'bg-sky-600 text-white border-sky-600'
                            : 'bg-white text-slate-600 border-slate-300'
                        }`}
                      >
                        {asset.category === 'signature' ? 'Select Sign' : 'Select Mohar'}
                      </button>
                    ))}
                  </div>
                )}
                {hasManualEdits && (
                  <button
                    type="button"
                    onClick={() => setManualBoxes({})}
                    className="inline-flex items-center gap-1 text-[11px] font-black text-sky-700 hover:underline"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Reset
                  </button>
                )}
              </div>
            </div>

            <div className="w-full max-h-[520px] overflow-auto rounded-xl border border-slate-200 bg-slate-200/70 p-3 flex items-start justify-center">
            <div
              onPointerDown={() => setActivePreviewId(null)}
              style={{ width: Math.round(PREVIEW_W * previewZoom), height: Math.round(PREVIEW_H * previewZoom) }}
              className="relative bg-white border border-slate-300 shadow-lg rounded-sm overflow-hidden select-none shrink-0"
            >
              <div className="p-6 space-y-3 opacity-25 pointer-events-none">
                <div className="h-3.5 w-2/3 bg-slate-400 rounded" />
                <div className="h-2 w-full bg-slate-300 rounded" />
                <div className="h-2 w-5/6 bg-slate-300 rounded" />
                <div className="h-2 w-full bg-slate-300 rounded" />
                <div className="h-2 w-4/5 bg-slate-300 rounded" />
                <div className="h-2 w-full bg-slate-300 rounded mt-8" />
                <div className="h-2 w-3/4 bg-slate-300 rounded" />
                <div className="h-2 w-5/6 bg-slate-300 rounded" />
                <div className="h-2 w-2/3 bg-slate-300 rounded" />
              </div>

              {previewItems.map((it) => {
                const isSelected = activePreviewId === it.asset.id || previewItems.length === 1;
                return (
                  <div
                    key={it.asset.id}
                    onPointerDown={(e) => startPreviewDrag(e, it)}
                    style={{
                      left: it.x * effectiveScale,
                      top: it.y * effectiveScale,
                      width: it.w * effectiveScale,
                      height: it.h * effectiveScale,
                      zIndex: isSelected ? 20 : 10,
                    }}
                    title="Drag karke move karein, 8 blue dots se chhota/bada/lamba/chauda karein"
                    className={`absolute cursor-move ${
                      isSelected
                        ? 'border-2 border-dashed border-sky-600 bg-sky-100/10'
                        : 'border border-dashed border-slate-400/80 hover:border-sky-500'
                    }`}
                  >
                    <img
                      src={it.asset.dataUrl}
                      alt={it.asset.name}
                      draggable={false}
                      className="w-full h-full object-fill pointer-events-none"
                    />
                    {isSelected &&
                      HANDLES.map((hDef) => (
                        <div
                          key={hDef.dir}
                          onPointerDown={(e) => startPreviewResize(e, it, hDef.dir)}
                          style={{ cursor: hDef.cursor }}
                          className={`absolute ${hDef.posClass} w-3 h-3 bg-white border-2 border-sky-600 shadow-xs z-30`}
                          title="Drag to resize"
                        />
                      ))}
                  </div>
                );
              })}

              {previewItems.length === 0 && (
                <div className="absolute inset-0 flex items-center justify-center p-6 text-center">
                  <span className="text-xs font-bold text-slate-400">
                    Left se Signature ya Mohar select karein - bada preview yahan dikhega
                  </span>
                </div>
              )}
            </div>
            </div>

            <p className="text-[11px] text-slate-600 text-center font-bold flex items-center gap-1.5">
              <Move className="w-3.5 h-3.5 text-sky-600 shrink-0" />
              Click karke select karein: mouse se drag karein aur 8 blue dots se chhota / bada / lamba / chauda fit karein
            </p>
          </div>
        </div>

        <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2 sticky bottom-0 z-20">
          <span className="text-[11px] font-bold text-slate-600">
            {targetPages.length} page(s) selected
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white border border-slate-300 text-xs font-black text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!canApply}
              onClick={handleConfirm}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-black"
            >
              <Check className="w-3.5 h-3.5" /> Apply on {targetPages.length} Page(s)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}