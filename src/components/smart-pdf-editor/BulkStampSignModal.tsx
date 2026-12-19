'use client';

import React, { useMemo, useState } from 'react';
import { Check, Layers, PenTool, Stamp, X } from 'lucide-react';
import type { SavedAsset } from '../../lib/smart-pdf-editor/overlayTypes';

export type BulkPosition =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'center'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

export interface BulkApplyPayload {
  assets: SavedAsset[];
  pageIndices: number[];
  position: BulkPosition;
  scale: number;
  margin: number;
}

interface Props {
  open: boolean;
  onClose: () => void;
  totalPages: number;
  currentPage: number;
  savedAssets: SavedAsset[];
  onOpenSignModal: () => void;
  onOpenStampModal: () => void;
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

export default function BulkStampSignModal({
  open,
  onClose,
  totalPages,
  currentPage,
  savedAssets,
  onOpenSignModal,
  onOpenStampModal,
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
  const [scalePct, setScalePct] = useState(100);
  const [margin, setMargin] = useState(28);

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

  const handleConfirm = () => {
    if (!canApply) return;
    onApply({
      assets: selectedList,
      pageIndices: targetPages,
      position,
      scale: scalePct / 100,
      margin,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 sticky top-0 bg-white z-10">
          <h3 className="text-sm font-black text-slate-900 flex items-center gap-1.5">
            <Layers className="w-4 h-4 text-emerald-600" /> Auto Sign + Mohar (All / Custom Pages)
          </h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          {/* 1. Pick Signature */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-black text-slate-600 uppercase flex items-center gap-1">
                <PenTool className="w-3.5 h-3.5 text-sky-600" /> 1. Signature Chunein (Optional)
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
                Abhi koi saved signature nahi hai. Upar "+ New Sign" se bana lein.
              </p>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedSigId('')}
                  className={`h-14 rounded-xl border text-[11px] font-black ${
                    selectedSigId === ''
                      ? 'border-sky-500 bg-sky-50 text-sky-900'
                      : 'border-slate-200 text-slate-500 hover:bg-slate-50'
                  }`}
                >
                  None
                </button>
                {signatures.map((sig) => (
                  <button
                    key={sig.id}
                    type="button"
                    onClick={() => setSelectedSigId(sig.id)}
                    className={`h-14 rounded-xl border p-1.5 flex items-center justify-center overflow-hidden ${
                      selectedSigId === sig.id
                        ? 'border-sky-600 bg-sky-50 ring-2 ring-sky-300'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <img src={sig.dataUrl} alt={sig.name} className="max-h-full max-w-full object-contain" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 2. Pick Mohar / Stamp / Image */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-black text-slate-600 uppercase flex items-center gap-1">
                <Stamp className="w-3.5 h-3.5 text-red-600" /> 2. Mohar / Stamp / Image Chunein (Optional)
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenStampModal();
                }}
                className="text-[11px] font-black text-red-700 hover:underline"
              >
                + New Stamp
              </button>
            </div>
            {stampsAndImages.length === 0 ? (
              <p className="text-xs text-slate-500 bg-slate-50 rounded-xl p-2.5 border border-dashed border-slate-200">
                Abhi koi saved mohar/image nahi hai. "+ New Stamp" ya Images se upload karein.
              </p>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedStampId('')}
                  className={`h-14 rounded-xl border text-[11px] font-black ${
                    selectedStampId === ''
                      ? 'border-sky-500 bg-sky-50 text-sky-900'
                      : 'border-slate-200 text-slate-500 hover:bg-slate-50'
                  }`}
                >
                  None
                </button>
                {stampsAndImages.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setSelectedStampId(st.id)}
                    className={`h-14 rounded-xl border p-1.5 flex items-center justify-center overflow-hidden ${
                      selectedStampId === st.id
                        ? 'border-emerald-600 bg-emerald-50 ring-2 ring-emerald-300'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <img src={st.dataUrl} alt={st.name} className="max-h-full max-w-full object-contain" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 3. Pages Selection */}
          <div className="space-y-2">
            <p className="text-[11px] font-black text-slate-600 uppercase">3. Kin Pages Par Lagana Hai?</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {[
                { id: 'all', label: `All (${totalPages})` },
                { id: 'custom', label: 'Custom Pages' },
                { id: 'first-last', label: 'First & Last' },
                { id: 'current', label: `Page ${currentPage + 1}` },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPageMode(opt.id as any)}
                  className={`py-2 px-2 rounded-xl border text-xs font-black ${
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

          {/* 4. Position Selection */}
          <div className="space-y-2">
            <p className="text-[11px] font-black text-slate-600 uppercase">
              4. Page Par Kahan Chipkana Hai? (Baad mein mouse se bhi move/fit kar sakte hain)
            </p>
            <div className="grid grid-cols-3 gap-1.5">
              {POSITIONS.map((pos) => (
                <button
                  key={pos.id}
                  type="button"
                  onClick={() => setPosition(pos.id)}
                  className={`py-2 px-2 rounded-xl border text-[11px] font-black ${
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

          {/* 5. Size & Margin */}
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
                onChange={(e) => setMargin(Number(e.target.value))}
                className="mt-1 w-full"
              />
            </label>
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