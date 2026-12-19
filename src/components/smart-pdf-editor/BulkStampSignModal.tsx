'use client';

import React, { useMemo, useState } from 'react';
import { Check, Eye, Layers, Move, PenTool, RotateCcw, Stamp, X } from 'lucide-react';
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

const PREVIEW_W = 200;
const PREVIEW_H = 283;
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
  const [manualOffsets, setManualOffsets] = useState<Record<string, { dx: number; dy: number }>>({});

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
  const hasManualDrag = Object.keys(manualOffsets).length > 0;

  // Compute Base + Mouse-Dragged Preview Placements (in A4 PDF points)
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
      const off = manualOffsets[it.asset.id];
      if (!off) return it;
      return {
        ...it,
        x: Math.max(0, Math.min(A4_W - it.w, it.x + off.dx)),
        y: Math.max(0, Math.min(A4_H - it.h, it.y + off.dy)),
      };
    });
  })();

  const startPreviewDrag = (e: React.PointerEvent, assetId: string) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = manualOffsets[assetId] || { dx: 0, dy: 0 };

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / PV_SCALE;
      const dy = (ev.clientY - startY) / PV_SCALE;
      setManualOffsets((prev) => ({
        ...prev,
        [assetId]: { dx: orig.dx + dx, dy: orig.dy + dy },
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
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 sticky top-0 bg-white z-10">
          <h3 className="text-sm font-black text-slate-900 flex items-center gap-1.5">
            <Layers className="w-4 h-4 text-emerald-600" /> Auto Sign + Mohar (Live Preview)
          </h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 grid grid-cols-1 md:grid-cols-12 gap-4">
          {/* Left Controls */}
          <div className="md:col-span-7 space-y-4">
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
                        onClick={() => setSelectedSigId(sig.id)}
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
                        onClick={() => setSelectedStampId(st.id)}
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
                        setManualOffsets({});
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
              <p className="text-[11px] font-black text-slate-600 uppercase">Page Position</p>
              <div className="grid grid-cols-3 gap-1.5">
                {POSITIONS.map((pos) => (
                  <button
                    key={pos.id}
                    type="button"
                    onClick={() => {
                      setPosition(pos.id);
                      setManualOffsets({});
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
                Size ({scalePct}%)
                <input
                  type="range"
                  min={50}
                  max={150}
                  step={5}
                  value={scalePct}
                  onChange={(e) => setScalePct(Number(e.target.value))}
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
                    setManualOffsets({});
                  }}
                  className="mt-1 w-full"
                />
              </label>
            </div>
          </div>

          {/* Right: Interactive Mouse-Draggable Live Page Preview */}
          <div className="md:col-span-5 flex flex-col items-center justify-center bg-slate-100 rounded-2xl border border-slate-200 p-3 space-y-2">
            <div className="w-full flex items-center justify-between px-1">
              <p className="text-[11px] font-black text-slate-600 uppercase flex items-center gap-1">
                <Eye className="w-3.5 h-3.5 text-emerald-600" /> Live Preview
              </p>
              {hasManualDrag && (
                <button
                  type="button"
                  onClick={() => setManualOffsets({})}
                  className="inline-flex items-center gap-1 text-[10px] font-black text-sky-700 hover:underline"
                >
                  <RotateCcw className="w-3 h-3" /> Reset
                </button>
              )}
            </div>

            <div
              style={{ width: PREVIEW_W, height: PREVIEW_H }}
              className="relative bg-white border border-slate-300 shadow-md rounded-sm overflow-hidden select-none"
            >
              <div className="p-3.5 space-y-2 opacity-25 pointer-events-none">
                <div className="h-2.5 w-2/3 bg-slate-400 rounded" />
                <div className="h-1.5 w-full bg-slate-300 rounded" />
                <div className="h-1.5 w-5/6 bg-slate-300 rounded" />
                <div className="h-1.5 w-full bg-slate-300 rounded" />
                <div className="h-1.5 w-4/5 bg-slate-300 rounded" />
                <div className="h-1.5 w-full bg-slate-300 rounded mt-5" />
                <div className="h-1.5 w-3/4 bg-slate-300 rounded" />
              </div>

              {previewItems.map((it) => (
                <div
                  key={it.asset.id}
                  onPointerDown={(e) => startPreviewDrag(e, it.asset.id)}
                  style={{
                    left: it.x * PV_SCALE,
                    top: it.y * PV_SCALE,
                    width: it.w * PV_SCALE,
                    height: it.h * PV_SCALE,
                  }}
                  title="Mouse se drag karke exact fit karein"
                  className="absolute cursor-move border border-dashed border-sky-500/80 hover:border-emerald-600 hover:bg-emerald-50/20 rounded-xs"
                >
                  <img
                    src={it.asset.dataUrl}
                    alt={it.asset.name}
                    draggable={false}
                    className="w-full h-full object-contain pointer-events-none"
                  />
                </div>
              ))}

              {previewItems.length === 0 && (
                <div className="absolute inset-0 flex items-center justify-center p-4 text-center">
                  <span className="text-[10px] font-bold text-slate-400">
                    Left se Signature ya Mohar select karein - preview yahan dikhega
                  </span>
                </div>
              )}
            </div>

            <p className="text-[10px] text-slate-600 text-center font-bold flex items-center gap-1">
              <Move className="w-3 h-3 text-sky-600 shrink-0" /> Preview mein mouse se drag karke exact fit set karein
            </p>
          </div>
        </div>

        <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2 sticky bottom-0">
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