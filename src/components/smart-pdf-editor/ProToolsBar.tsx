'use client';

import React, { useRef, useState } from 'react';
import {
  ChevronDown,
  ClipboardList,
  Eraser,
  Highlighter,
  Image as ImageIcon,
  Link2,
  PenTool,
  PlusCircle,
  RotateCcw,
  RotateCw,
  Shapes,
  Trash2,
  Type,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ActiveTool } from '../../lib/smart-pdf-editor/overlayTypes';

interface Props {
  activeTool: ActiveTool;
  onSelectTool: (tool: ActiveTool) => void;
  onAddTextBox: () => void;
  onUploadImage: (dataUrl: string, w: number, h: number) => void;
  onOpenSignModal: () => void;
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
  onUploadImage,
  onOpenSignModal,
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
  const [openMenu, setOpenMenu] = useState<'forms' | 'annotate' | 'shapes' | null>(null);
  const imgInputRef = useRef<HTMLInputElement | null>(null);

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
        const maxW = 180;
        const ratio = img.width > 0 ? img.height / img.width : 1;
        const w = Math.min(maxW, img.width || 140);
        const h = Math.max(24, Math.round(w * ratio));
        onUploadImage(url, w, h);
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
            className={`${segBtn(activeTool === 'text')} rounded-l-xl`}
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

          <button
            type="button"
            onClick={() => imgInputRef.current?.click()}
            className={segBtn(activeTool === 'image')}
            title="Upload photo, logo or stamp onto PDF"
          >
            <ImageIcon className="w-3.5 h-3.5" /> Images
          </button>
          <input
            ref={imgInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => handleImageFile(e.target.files?.[0])}
          />

          <button
            type="button"
            onClick={() => {
              setOpenMenu(null);
              onOpenSignModal();
            }}
            className={segBtn(activeTool === 'sign')}
            title="Draw, type or upload signature"
          >
            <PenTool className="w-3.5 h-3.5" /> Sign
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

      {/* Page Control Bar (Delete Page, Zoom, Rotate, + Insert page here) */}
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