'use client';

import React, { useMemo, useState } from 'react';
import { Calendar, Check, Sparkles, Stamp, Upload, X } from 'lucide-react';
import {
  buildStampDataUrl,
  removeWhiteBackgroundFromDataUrl,
} from '../../lib/smart-pdf-editor/assetStorage';

interface Props {
  open: boolean;
  onClose: () => void;
  onCreateStamp: (payload: { name: string; dataUrl: string; width: number; height: number }) => void;
}

const PRESET_STAMPS = ['DRAFT', 'APPROVED', 'CONFIDENTIAL', 'VERIFIED', 'PAID', 'ORIGINAL', 'COPY'];
const STAMP_COLORS = ['#dc2626', '#1d4ed8', '#15803d', '#111827', '#7c3aed', '#b45309'];

export default function StampCreatorModal({ open, onClose, onCreateStamp }: Props) {
  const [tab, setTab] = useState<'create' | 'upload'>('create');
  const [text, setText] = useState('DRAFT');
  const [includeDate, setIncludeDate] = useState(false);
  const [customSub, setCustomSub] = useState('');
  const [color, setColor] = useState('#dc2626');
  const [style, setStyle] = useState<'box' | 'double' | 'rounded'>('box');

  const [manualName, setManualName] = useState('');
  const [manualRawUrl, setManualRawUrl] = useState<string | null>(null);
  const [manualCleanUrl, setManualCleanUrl] = useState<string | null>(null);
  const [removeBg, setRemoveBg] = useState(true);
  const [manualDims, setManualDims] = useState<{ w: number; h: number }>({ w: 140, h: 140 });

  const todayStr = useMemo(() => {
    const d = new Date();
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    return `${dd}-${mm}-${d.getFullYear()}`;
  }, []);

  const subText = includeDate
    ? [customSub.trim(), todayStr].filter(Boolean).join(' | ')
    : customSub.trim();

  const preview = useMemo(() => {
    if (!open || tab !== 'create' || typeof document === 'undefined') return null;
    return buildStampDataUrl({ text: text || 'DRAFT', subText, color, style });
  }, [open, tab, text, subText, color, style]);

  if (!open) return null;

  const handleManualFile = (file?: File) => {
    if (!file) return;
    setManualName(file.name.replace(/\.[^.]+$/, '') || 'Manual Mohar');
    const reader = new FileReader();
    reader.onload = async () => {
      const raw = String(reader.result || '');
      setManualRawUrl(raw);
      const img = new window.Image();
      img.onload = () => {
        const maxW = 160;
        const ratio = img.width > 0 ? img.height / img.width : 1;
        const w = Math.min(maxW, Math.max(70, img.width || 130));
        const h = Math.max(40, Math.round(w * ratio));
        setManualDims({ w, h });
      };
      img.src = raw;
      const cleaned = await removeWhiteBackgroundFromDataUrl(raw);
      setManualCleanUrl(cleaned);
    };
    reader.readAsDataURL(file);
  };

  const activeManualPreview = removeBg ? manualCleanUrl || manualRawUrl : manualRawUrl;

  const handleSave = () => {
    if (tab === 'upload') {
      if (!activeManualPreview) return;
      onCreateStamp({
        name: manualName.trim() || 'Manual Mohar',
        dataUrl: activeManualPreview,
        width: manualDims.w,
        height: manualDims.h,
      });
      onClose();
      return;
    }
    const built = buildStampDataUrl({ text: text || 'DRAFT', subText, color, style });
    if (!built.dataUrl) return;
    onCreateStamp({
      name: (text || 'STAMP').trim(),
      dataUrl: built.dataUrl,
      width: built.width,
      height: built.height,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
          <h3 className="text-sm font-black text-slate-900 flex items-center gap-1.5">
            <Stamp className="w-4 h-4 text-red-600" /> Custom / Manual Stamp (Mohar)
          </h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          {/* Tab Switch: Create Text Stamp vs Upload Manual Mohar */}
          <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setTab('create')}
              className={`py-1.5 rounded-lg text-xs font-black flex items-center justify-center gap-1.5 ${
                tab === 'create' ? 'bg-white text-sky-800 shadow-xs' : 'text-slate-600'
              }`}
            >
              <Stamp className="w-3.5 h-3.5" /> Create Text Stamp
            </button>
            <button
              type="button"
              onClick={() => setTab('upload')}
              className={`py-1.5 rounded-lg text-xs font-black flex items-center justify-center gap-1.5 ${
                tab === 'upload' ? 'bg-white text-emerald-800 shadow-xs' : 'text-slate-600'
              }`}
            >
              <Upload className="w-3.5 h-3.5" /> Upload Manual Mohar
            </button>
          </div>

          {tab === 'create' ? (
            <>
              <div className="flex flex-wrap gap-1.5">
                {PRESET_STAMPS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setText(preset)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-black border ${
                      text === preset
                        ? 'bg-sky-100 border-sky-400 text-sky-900'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="block text-[10px] font-black text-slate-500 uppercase">
                  Stamp Text (Hindi / Eng)
                  <input
                    type="text"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    placeholder="DRAFT / VERIFIED..."
                    className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900"
                  />
                </label>
                <label className="block text-[10px] font-black text-slate-500 uppercase">
                  Subtitle (Optional)
                  <input
                    type="text"
                    value={customSub}
                    onChange={(e) => setCustomSub(e.target.value)}
                    placeholder="Name / Office..."
                    className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-bold text-slate-600">Color:</span>
                  {STAMP_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setColor(c)}
                      style={{ backgroundColor: c }}
                      className={`w-6 h-6 rounded-full border-2 ${
                        color === c ? 'border-slate-900 scale-110' : 'border-white shadow-xs'
                      }`}
                    />
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setIncludeDate((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                    includeDate
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                      : 'bg-white border-slate-300 text-slate-600'
                  }`}
                >
                  <Calendar className="w-3.5 h-3.5" /> {includeDate ? `Date: ${todayStr}` : '+ Add Date'}
                </button>
              </div>

              <div className="grid grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-xl">
                {(['box', 'double', 'rounded'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStyle(st)}
                    className={`py-1.5 rounded-lg text-xs font-black capitalize ${
                      style === st ? 'bg-white text-sky-800 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    {st} Border
                  </button>
                ))}
              </div>

              <div className="h-28 rounded-xl bg-slate-50 border border-dashed border-slate-300 flex items-center justify-center p-3">
                {preview?.dataUrl && (
                  <img src={preview.dataUrl} alt="Stamp preview" className="max-h-full max-w-full object-contain" />
                )}
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <label className="block text-[10px] font-black text-slate-500 uppercase">
                Mohar Name
                <input
                  type="text"
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  placeholder="Example: Office Round Mohar"
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-900"
                />
              </label>

              <label className="block w-full p-3 rounded-xl border-2 border-dashed border-sky-300 bg-sky-50/50 hover:bg-sky-50 text-center cursor-pointer">
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => handleManualFile(e.target.files?.[0])}
                  className="hidden"
                />
                <span className="text-xs font-black text-sky-800 flex items-center justify-center gap-1.5">
                  <Upload className="w-4 h-4" /> Apna Scanned / Photo Mohar Select Karein
                </span>
              </label>

              <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={removeBg}
                  onChange={(e) => setRemoveBg(e.target.checked)}
                />
                <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                Auto Remove White Background (Transparent Mohar)
              </label>

              <div className="h-32 rounded-xl bg-slate-100 border border-dashed border-slate-300 flex items-center justify-center p-3">
                {activeManualPreview ? (
                  <img
                    src={activeManualPreview}
                    alt="Manual Mohar preview"
                    className="max-h-full max-w-full object-contain"
                  />
                ) : (
                  <span className="text-xs font-bold text-slate-400">Mohar preview yahan dikhega</span>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-white border border-slate-300 text-xs font-black text-slate-700"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={tab === 'upload' && !activeManualPreview}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-40 text-white text-xs font-black"
          >
            <Check className="w-3.5 h-3.5" /> Save &amp; Place Stamp
          </button>
        </div>
      </div>
    </div>
  );
}