'use client';

import React, { useRef, useState } from 'react';
import {
  ChevronDown,
  ClipboardList,
  Eraser,
  Highlighter,
  Image as ImageIcon,
  Layers,
  Link2,
  PenTool,
  Plus,
  PlusCircle,
  RotateCcw,
  RotateCw,
  Shapes,
  Stamp,
  Trash2,
  Type,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ActiveTool, SavedAsset } from '../../lib/smart-pdf-editor/overlayTypes';

interface Props {
  activeTool: ActiveTool;
  onSelectTool: (tool: ActiveTool) => void;
  onAddTextBox: () => void;
  savedAssets: SavedAsset[];
  onUploadNewImage: (name: string, dataUrl: string, w: number, h: number) => void;
  onPickSavedAsset: (asset: SavedAsset) => void;
  onDeleteSavedAsset: (id: string) => void;
  onDeleteExistingImage: () => void;
  deleteImageMode: boolean;
  onOpenStampModal: () => void;
  onOpenSignModal: () => void;
  onOpenBulkModal: () => void;
  onUndo: () => void;
  canUndo: boolean;
  pageNumber: number;
  totalPages: number;
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onRotateLeft: () => void;
  onRotateRight: () => void;
  onDeletePage: () => void;
  onInsertBlankPage: () => void;
  isRestricted: boolean;
}

export default function ProToolsBar({
  activeTool,
  onSelectTool,
  onAddTextBox,
  savedAssets,
  onUploadNewImage,
  onPickSavedAsset,
  onDeleteSavedAsset,
  onDeleteExistingImage,
  deleteImageMode,
  onOpenStampModal,
  onOpenSignModal,
  onOpenBulkModal,
  onUndo,
  canUndo,
  pageNumber,
  totalPages,
  zoom,
  onZoomIn,
  onZoomOut,
  onRotateLeft,
  onRotateRight,
  onDeletePage,
  onInsertBlankPage,
  isRestricted,
}: Props) {
  const [openMenu, setOpenMenu] = useState<'forms' | 'images' | 'sign' | 'annotate' | 'shapes' | null>(null);
  const imgInputRef = useRef<HTMLInputElement | null>(null);

  const savedImagesAndStamps = savedAssets.filter(
    (a) => a.category === 'image' || a.category === 'stamp'
  );
  const savedSignatures = savedAssets.filter((a) => a.category === 'signature');

  const pick = (tool: ActiveTool) => {
    onSelectTool(tool);
    setOpenMenu(null);
  };

  const handleImageFile = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result || '');
      const img = new window.Image();
      img.onload = () => {
        const maxW = 200;
        const ratio = img.width > 0 ? img.height / img.width : 1;
        const w = Math.min(maxW, Math.max(60, img.width || 160));
        const h = Math.max(24, Math.round(w * ratio));
        onUploadNewImage(file.name.replace(/\.[^.]+$/, ''), url, w, h);
        setOpenMenu(null);
      };
      img.src = url;
    };
    reader.readAsDataURL(file);
    if (imgInputRef.current) imgInputRef.current.value = '';
  };

  const segBtn = (active: boolean) =>
    `inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold border-r border-sky-200 last:border-r-0 transition-colors whitespace-nowrap ${
      active
        ? 'bg-sky-100 text-sky-900'
        : 'bg-white hover:bg-sky-50 text-sky-700'
    }`;

  return (
    <div className="space-y-2.5">
      {/* Sejda-Style Main Feature Bar */}
      <div className="flex flex-wrap items-center justify-center gap-2">
        <div className="relative inline-flex flex-wrap items-center rounded-xl border border-sky-300 bg-white shadow-xs">
          <button
            type="button"
            onClick={() => {
              pick('text');
              onAddTextBox();
            }}
            className={`${segBtn(activeTool === 'text' && !deleteImageMode)} rounded-l-xl`}
            title="Edit PDF text or add new text box"
          >
            <Type className="w-3.5 h-3.5" /> Text
          </button>

          <button
            type="button"
            onClick={() => pick('link')}
            className={segBtn(activeTool === 'link')}
            title="Click on PDF to add a clickable web link"
          >
            <Link2 className="w-3.5 h-3.5" /> Links
          </button>

          {/* Forms Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'forms' ? null : 'forms'))}
              className={segBtn(activeTool.startsWith('form-'))}
            >
              <ClipboardList className="w-3.5 h-3.5" /> Forms <ChevronDown className="w-3 h-3" />
            </button>
            {openMenu === 'forms' && (
              <div className="absolute left-0 top-full mt-1 z-40 w-44 rounded-xl bg-white border border-slate-200 shadow-lg p-1 text-xs font-bold">
                <button type="button" onClick={() => pick('form-check')} className="w-full text-left px-3 py-2 rounded-lg hover:bg-sky-50">
                  {'\u2713'} Checkmark (Tick)
                </button>
                <button type="button" onClick={() => pick('form-cross')} className="w-full text-left px-3 py-2 rounded-lg hover:bg-sky-50">
                  {'\u2717'} Cross Mark
                </button>
                <button type="button" onClick={() => pick('form-dot')} className="w-full text-left px-3 py-2 rounded-lg hover:bg-sky-50">
                  {'\u25cf'} Radio Dot
                </button>
                <button type="button" onClick={() => pick('form-box')} className="w-full text-left px-3 py-2 rounded-lg hover:bg-sky-50">
                  [ ] Form Input Box
                </button>
              </div>
            )}
          </div>

          {/* Sejda-Style Images Dropdown (Saved Local Library + New Image + Delete + New Stamp) */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'images' ? null : 'images'))}
              className={segBtn(activeTool === 'image' || openMenu === 'images' || deleteImageMode)}
              title="Saved images, upload new image, or create stamp"
            >
              <ImageIcon className="w-3.5 h-3.5" /> Images <ChevronDown className="w-3 h-3" />
            </button>
            <input
              ref={imgInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => handleImageFile(e.target.files?.[0])}
            />
            {openMenu === 'images' && (
              <div className="absolute left-0 top-full mt-1 z-50 w-64 rounded-xl bg-white border border-slate-200 shadow-xl p-2.5 space-y-2">
                {savedImagesAndStamps.length > 0 && (
                  <div className="space-y-1.5 max-h-52 overflow-y-auto pr-0.5 pb-2 border-b border-slate-200">
                    <p className="text-[10px] font-black text-slate-400 uppercase px-1">
                      Saved on This PC ({savedImagesAndStamps.length})
                    </p>
                    {savedImagesAndStamps.map((asset) => (
                      <div
                        key={asset.id}
                        className="group flex items-center justify-between gap-2 p-1.5 rounded-lg border border-transparent hover:border-sky-200 hover:bg-sky-50/70"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onPickSavedAsset(asset);
                            setOpenMenu(null);
                          }}
                          className="flex-1 flex items-center gap-2 text-left min-w-0"
                          title="Click karke PDF par jahan chahein drop karein"
                        >
                          <div className="w-28 h-11 rounded bg-slate-50 border border-slate-200 flex items-center justify-center p-1 shrink-0 overflow-hidden">
                            <img
                              src={asset.dataUrl}
                              alt={asset.name}
                              className="max-h-full max-w-full object-contain"
                            />
                          </div>
                          <span className="text-[11px] font-bold text-slate-700 truncate">
                            {asset.name}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteSavedAsset(asset.id);
                          }}
                          className="p-1 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 shrink-0"
                          title="Remove from saved PC library"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => imgInputRef.current?.click()}
                  className="w-full py-2 px-3 rounded-lg border border-sky-400 text-sky-700 hover:bg-sky-50 text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" /> New Image
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onDeleteExistingImage();
                    setOpenMenu(null);
                  }}
                  className={`w-full py-2 px-3 rounded-lg border text-xs font-bold flex items-center justify-center gap-1.5 ${
                    deleteImageMode
                      ? 'border-red-400 bg-red-50 text-red-700'
                      : 'border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Delete existing image
                </button>

                <div className="pt-1 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      onOpenStampModal();
                    }}
                    className="w-full py-2 px-3 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    <Stamp className="w-3.5 h-3.5" /> New Stamp
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Sejda-Style Sign Dropdown (Saved Local Signatures + New Signature) */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                if (savedSignatures.length === 0) {
                  setOpenMenu(null);
                  onOpenSignModal();
                } else {
                  setOpenMenu((m) => (m === 'sign' ? null : 'sign'));
                }
              }}
              className={segBtn(activeTool === 'sign' || openMenu === 'sign')}
              title="Saved signatures or draw/type/upload new signature"
            >
              <PenTool className="w-3.5 h-3.5" /> Sign <ChevronDown className="w-3 h-3" />
            </button>
            {openMenu === 'sign' && (
              <div className="absolute left-0 top-full mt-1 z-50 w-60 rounded-xl bg-white border border-slate-200 shadow-xl p-2.5 space-y-2">
                <div className="space-y-1.5 max-h-48 overflow-y-auto pb-2 border-b border-slate-200">
                  <p className="text-[10px] font-black text-slate-400 uppercase px-1">
                    Saved Signatures ({savedSignatures.length})
                  </p>
                  {savedSignatures.map((sig) => (
                    <div
                      key={sig.id}
                      className="flex items-center justify-between gap-2 p-1.5 rounded-lg border border-transparent hover:border-sky-200 hover:bg-sky-50/70"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onPickSavedAsset(sig);
                          setOpenMenu(null);
                        }}
                        className="flex-1 h-10 rounded bg-slate-50 border border-slate-200 flex items-center justify-center p-1 overflow-hidden"
                      >
                        <img src={sig.dataUrl} alt={sig.name} className="max-h-full max-w-full object-contain" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteSavedAsset(sig.id);
                        }}
                        className="p-1 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50"
                        title="Delete saved signature"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    onOpenSignModal();
                  }}
                  className="w-full py-2 px-3 rounded-lg border border-sky-400 text-sky-700 hover:bg-sky-50 text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" /> New Signature
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setOpenMenu(null);
              onOpenBulkModal();
            }}
            className={segBtn(false)}
            title="Apply Signature + Mohar on All or Custom Pages in 1 click"
          >
            <Layers className="w-3.5 h-3.5 text-emerald-600" /> Auto Sign+Mohar
          </button>

          <button
            type="button"
            disabled={isRestricted}
            onClick={() => pick('whiteout')}
            className={`${segBtn(activeTool === 'whiteout')} disabled:opacity-40`}
            title="Cover/erase any area on PDF cleanly"
          >
            <Eraser className="w-3.5 h-3.5" /> Whiteout
          </button>

          {/* Annotate Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'annotate' ? null : 'annotate'))}
              className={segBtn(activeTool === 'highlight' || activeTool === 'draw')}
            >
              <Highlighter className="w-3.5 h-3.5" /> Annotate <ChevronDown className="w-3 h-3" />
            </button>
            {openMenu === 'annotate' && (
              <div className="absolute left-0 top-full mt-1 z-40 w-44 rounded-xl bg-white border border-slate-200 shadow-lg p-1 text-xs font-bold">
                <button type="button" onClick={() => pick('highlight')} className="w-full text-left px-3 py-2 rounded-lg hover:bg-amber-50">
                  Highlight Box
                </button>
                <button type="button" onClick={() => pick('draw')} className="w-full text-left px-3 py-2 rounded-lg hover:bg-sky-50">
                  Freehand Pen Draw
                </button>
              </div>
            )}
          </div>

          {/* Shapes Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'shapes' ? null : 'shapes'))}
              className={segBtn(activeTool.startsWith('shape-'))}
            >
              <Shapes className="w-3.5 h-3.5" /> Shapes <ChevronDown className="w-3 h-3" />
            </button>
            {openMenu === 'shapes' && (
              <div className="absolute right-0 top-full mt-1 z-40 w-40 rounded-xl bg-white border border-slate-200 shadow-lg p-1 text-xs font-bold">
                <button type="button" onClick={() => pick('shape-rect')} className="w-full text-left px-3 py-2 rounded-lg hover:bg-sky-50">
                  Rectangle
                </button>
                <button type="button" onClick={() => pick('shape-circle')} className="w-full text-left px-3 py-2 rounded-lg hover:bg-sky-50">
                  Circle / Ellipse
                </button>
                <button type="button" onClick={() => pick('shape-line')} className="w-full text-left px-3 py-2 rounded-lg hover:bg-sky-50">
                  Straight Line
                </button>
                <button type="button" onClick={() => pick('shape-arrow')} className="w-full text-left px-3 py-2 rounded-lg hover:bg-sky-50">
                  Arrow
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndo}
            className={`${segBtn(false)} rounded-r-xl disabled:opacity-40`}
            title="Undo last action"
          >
            <Undo2 className="w-3.5 h-3.5" /> Undo
          </button>
        </div>
      </div>

      {/* Page Control Bar */}
      <div className="flex flex-wrap items-center justify-center gap-2">
        <span className="text-sm font-black text-sky-700 px-1">
          {pageNumber} / {totalPages}
        </span>

        <div className="inline-flex items-center rounded-lg border border-sky-300 bg-white overflow-hidden">
          <button
            type="button"
            disabled={totalPages <= 1}
            onClick={onDeletePage}
            className="p-2 text-sky-700 hover:bg-red-50 hover:text-red-600 border-r border-sky-200 disabled:opacity-40"
            title="Delete this page"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onZoomIn}
            className="p-2 text-sky-700 hover:bg-sky-50 border-r border-sky-200"
            title={`Zoom In (${Math.round(zoom * 100)}%)`}
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onZoomOut}
            className="p-2 text-sky-700 hover:bg-sky-50 border-r border-sky-200"
            title={`Zoom Out (${Math.round(zoom * 100)}%)`}
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onRotateLeft}
            className="p-2 text-sky-700 hover:bg-sky-50 border-r border-sky-200"
            title="Rotate Left 90 deg"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onRotateRight}
            className="p-2 text-sky-700 hover:bg-sky-50"
            title="Rotate Right 90 deg"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={onInsertBlankPage}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-sky-300 bg-white hover:bg-sky-50 text-sky-700 text-xs font-bold"
        >
          <PlusCircle className="w-3.5 h-3.5" /> Insert page here
        </button>
      </div>
    </div>
  );
}