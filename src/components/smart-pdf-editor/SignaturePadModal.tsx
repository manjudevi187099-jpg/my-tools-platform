'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Check, Eraser, PenTool, Sparkles, Type, Upload, X } from 'lucide-react';
import { removeWhiteBackgroundFromDataUrl } from '../../lib/smart-pdf-editor/assetStorage';

interface Props {
  open: boolean;
  onClose: () => void;
  onSave: (dataUrl: string) => void;
}

export default function SignaturePadModal({ open, onClose, onSave }: Props) {
  const [tab, setTab] = useState<'draw' | 'type' | 'upload'>('draw');
  const [penColor, setPenColor] = useState('#1d4ed8');
  const [typedName, setTypedName] = useState('');
  const [uploadedRawUrl, setUploadedRawUrl] = useState<string | null>(null);
  const [uploadedCleanUrl, setUploadedCleanUrl] = useState<string | null>(null);
  const [removeBg, setRemoveBg] = useState(true);
  const [bgThreshold, setBgThreshold] = useState(200);
  const [hasStroke, setHasStroke] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  useEffect(() => {
    if (!open || tab !== 'draw') return;
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    setHasStroke(false);
  }, [open, tab]);

  useEffect(() => {
    if (!uploadedRawUrl || !removeBg) return;
    let active = true;
    removeWhiteBackgroundFromDataUrl(uploadedRawUrl, bgThreshold).then((cleaned) => {
      if (active) setUploadedCleanUrl(cleaned);
    });
    return () => {
      active = false;
    };
  }, [uploadedRawUrl, removeBg, bgThreshold]);

  if (!open) return null;

  const getPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current!;
    const rect = c.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) * c.width) / rect.width,
      y: ((e.clientY - rect.top) * c.height) / rect.height,
    };
  };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current;
    if (!c) return;
    c.setPointerCapture(e.pointerId);
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const p = getPos(e);
    drawingRef.current = true;
    ctx.strokeStyle = penColor;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    setHasStroke(true);
  };

  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !canvasRef.current) return;
    const ctx = canvasRef.current.getContext('2d');
    if (!ctx) return;
    const p = getPos(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  };

  const onUp = () => {
    drawingRef.current = false;
  };

  const clearCanvas = () => {
    const c = canvasRef.current;
    if (!c) return;
    c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
    setHasStroke(false);
  };

  const activeUploadUrl = removeBg ? uploadedCleanUrl || uploadedRawUrl : uploadedRawUrl;

  const handleSave = () => {
    if (tab === 'draw') {
      if (!canvasRef.current || !hasStroke) return;
      onSave(canvasRef.current.toDataURL('image/png'));
      onClose();
      return;
    }
    if (tab === 'type') {
      if (!typedName.trim()) return;
      const c = document.createElement('canvas');
      c.width = 480;
      c.height = 150;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = penColor;
      ctx.font = 'italic 54px "Segoe Script", "Brush Script MT", Georgia, cursive';
      ctx.textBaseline = 'middle';
      ctx.fillText(typedName.trim(), 16, 78);
      onSave(c.toDataURL('image/png'));
      onClose();
      return;
    }
    if (tab === 'upload' && activeUploadUrl) {
      onSave(activeUploadUrl);
      onClose();
    }
  };

  const handleUploadFile = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const raw = String(reader.result || '');
      setUploadedRawUrl(raw);
      setUploadedCleanUrl(null);
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
          <h3 className="text-sm font-black text-slate-900">Add Signature</h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <div className="grid grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setTab('draw')}
              className={`py-1.5 rounded-lg text-xs font-black flex items-center justify-center gap-1 ${
                tab === 'draw' ? 'bg-white text-purple-700 shadow-xs' : 'text-slate-600'
              }`}
            >
              <PenTool className="w-3.5 h-3.5" /> Draw
            </button>
            <button
              type="button"
              onClick={() => setTab('type')}
              className={`py-1.5 rounded-lg text-xs font-black flex items-center justify-center gap-1 ${
                tab === 'type' ? 'bg-white text-purple-700 shadow-xs' : 'text-slate-600'
              }`}
            >
              <Type className="w-3.5 h-3.5" /> Type
            </button>
            <button
              type="button"
              onClick={() => setTab('upload')}
              className={`py-1.5 rounded-lg text-xs font-black flex items-center justify-center gap-1 ${
                tab === 'upload' ? 'bg-white text-purple-700 shadow-xs' : 'text-slate-600'
              }`}
            >
              <Upload className="w-3.5 h-3.5" /> Upload
            </button>
          </div>

          {tab !== 'upload' && (
            <div className="flex items-center gap-2 text-xs font-bold text-slate-600">
              <span>Ink Color:</span>
              {['#1d4ed8', '#111827', '#047857', '#b91c1c'].map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setPenColor(c)}
                  style={{ backgroundColor: c }}
                  className={`w-6 h-6 rounded-full border-2 ${
                    penColor === c ? 'border-purple-600 scale-110' : 'border-white shadow-xs'
                  }`}
                />
              ))}
            </div>
          )}

          {tab === 'draw' && (
            <div className="space-y-2">
              <canvas
                ref={canvasRef}
                width={440}
                height={160}
                onPointerDown={onDown}
                onPointerMove={onMove}
                onPointerUp={onUp}
                onPointerLeave={onUp}
                className="w-full h-40 border-2 border-dashed border-slate-300 rounded-xl bg-slate-50 touch-none cursor-crosshair"
              />
              <button
                type="button"
                onClick={clearCanvas}
                className="inline-flex items-center gap-1 text-xs font-bold text-slate-600 hover:text-red-600"
              >
                <Eraser className="w-3.5 h-3.5" /> Clear Pad
              </button>
            </div>
          )}

          {tab === 'type' && (
            <div className="space-y-2">
              <input
                type="text"
                value={typedName}
                onChange={(e) => setTypedName(e.target.value)}
                placeholder="Apna naam likhein..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold"
              />
              <div
                style={{
                  color: penColor,
                  fontFamily: '"Segoe Script", "Brush Script MT", Georgia, cursive',
                }}
                className="h-24 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-center text-3xl italic px-3 overflow-hidden"
              >
                {typedName || 'Signature Preview'}
              </div>
            </div>
          )}

          {tab === 'upload' && (
            <div className="space-y-3">
              <label className="block w-full p-3 rounded-xl border-2 border-dashed border-purple-300 bg-purple-50/50 hover:bg-purple-50 text-center cursor-pointer">
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => handleUploadFile(e.target.files?.[0])}
                  className="hidden"
                />
                <span className="text-xs font-black text-purple-800 flex items-center justify-center gap-1.5">
                  <Upload className="w-4 h-4" /> Signature Photo / PNG Select Karein
                </span>
              </label>

              {uploadedRawUrl && (
                <>
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-black text-slate-500 uppercase">
                      Format Chunein (Background Remove karna hai?)
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setRemoveBg(true)}
                        className={`py-2 px-2.5 rounded-xl border text-xs font-black flex items-center justify-center gap-1 ${
                          removeBg
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <Sparkles className="w-3.5 h-3.5" /> PNG Remove BG
                      </button>
                      <button
                        type="button"
                        onClick={() => setRemoveBg(false)}
                        className={`py-2 px-2.5 rounded-xl border text-xs font-black ${
                          !removeBg
                            ? 'bg-sky-600 text-white border-sky-600'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        Same Format (Original)
                      </button>
                    </div>
                  </div>

                  {removeBg && (
                    <label className="block text-[10px] font-black text-slate-500 uppercase">
                      BG Clean Strength ({bgThreshold})
                      <input
                        type="range"
                        min={150}
                        max={242}
                        step={2}
                        value={bgThreshold}
                        onChange={(e) => setBgThreshold(Number(e.target.value))}
                        className="mt-1 w-full"
                      />
                    </label>
                  )}

                  <div className="h-28 rounded-xl bg-slate-100 border border-dashed border-slate-300 flex items-center justify-center p-2">
                    {activeUploadUrl && (
                      <img src={activeUploadUrl} alt="Signature" className="max-h-full max-w-full object-contain" />
                    )}
                  </div>
                </>
              )}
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
            disabled={tab === 'upload' && !activeUploadUrl}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-40 text-white text-xs font-black"
          >
            <Check className="w-3.5 h-3.5" /> Place Signature
          </button>
        </div>
      </div>
    </div>
  );
}