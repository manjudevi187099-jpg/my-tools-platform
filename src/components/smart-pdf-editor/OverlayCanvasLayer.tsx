'use client';

import React, { useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowUpDown,
  Copy,
  RotateCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  ActiveTool,
  OverlayItem,
  PendingPlaceAsset,
} from '../../lib/smart-pdf-editor/overlayTypes';

type ResizeDir = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

interface Props {
  pageId: string;
  zoom: number;
  activeTool: ActiveTool;
  overlays: OverlayItem[];
  selectedOverlayId: string | null;
  pendingAsset: PendingPlaceAsset | null;
  deleteImageMode?: boolean;
  onSelectOverlay: (id: string | null) => void;
  onAddOverlay: (item: OverlayItem) => void;
  onUpdateOverlay: (id: string, patch: Partial<OverlayItem>, commit?: boolean) => void;
  onDeleteOverlay: (id: string) => void;
  onDuplicateOverlay: (id: string) => void;
  onRemoveWhiteBg: (id: string) => void;
  onPlacePendingAsset: (x: number, y: number) => void;
  onResetTool: () => void;
}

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

export default function OverlayCanvasLayer({
  pageId,
  zoom,
  activeTool,
  overlays,
  selectedOverlayId,
  pendingAsset,
  deleteImageMode = false,
  onSelectOverlay,
  onAddOverlay,
  onUpdateOverlay,
  onDeleteOverlay,
  onDuplicateOverlay,
  onRemoveWhiteBg,
  onPlacePendingAsset,
  onResetTool,
}: Props) {
  const layerRef = useRef<HTMLDivElement | null>(null);
  const [draftPoints, setDraftPoints] = useState<Array<{ x: number; y: number }>>([]);
  const [dragBox, setDragBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number } | null>(null);

  const isCreateTool =
    !pendingAsset &&
    !deleteImageMode &&
    activeTool !== 'text' &&
    activeTool !== 'image' &&
    activeTool !== 'sign';

  const getPdfCoords = (e: React.PointerEvent) => {
    const rect = layerRef.current!.getBoundingClientRect();
    return {
      x: Math.max(0, (e.clientX - rect.left) / zoom),
      y: Math.max(0, (e.clientY - rect.top) / zoom),
    };
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pendingAsset) {
      e.stopPropagation();
      const p = getPdfCoords(e);
      const x = Math.max(0, p.x - pendingAsset.width / 2);
      const y = Math.max(0, p.y - pendingAsset.height / 2);
      onPlacePendingAsset(x, y);
      setCursorPos(null);
      return;
    }

    if (!isCreateTool) return;
    e.stopPropagation();
    const p = getPdfCoords(e);

    if (activeTool.startsWith('form-')) {
      const id = `ov-${Date.now()}`;
      const formType =
        activeTool === 'form-check'
          ? 'check'
          : activeTool === 'form-cross'
            ? 'cross'
            : activeTool === 'form-dot'
              ? 'dot'
              : 'textbox';
      const isBox = formType === 'textbox';
      onAddOverlay({
        id,
        pageId,
        kind: 'form',
        formType,
        x: Math.max(0, p.x - (isBox ? 70 : 12)),
        y: Math.max(0, p.y - (isBox ? 13 : 12)),
        width: isBox ? 140 : 24,
        height: isBox ? 26 : 24,
        color: '#111827',
        fillColor: '#ffffff',
        strokeWidth: 2.2,
        label: isBox ? 'Type value...' : '',
      });
      onSelectOverlay(id);
      if (isBox) onResetTool();
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    if (activeTool === 'draw') {
      setDraftPoints([p]);
    } else {
      setDragBox({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
    }
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pendingAsset) {
      setCursorPos(getPdfCoords(e));
      return;
    }
    if (!isCreateTool) return;
    const p = getPdfCoords(e);
    if (activeTool === 'draw' && draftPoints.length > 0) {
      setDraftPoints((prev) => [...prev, p]);
    } else if (dragBox) {
      setDragBox((prev) => (prev ? { ...prev, x1: p.x, y1: p.y } : null));
    }
  };

  const handleStagePointerUp = () => {
    if (pendingAsset) return;
    if (activeTool === 'draw' && draftPoints.length > 1) {
      const xs = draftPoints.map((pt) => pt.x);
      const ys = draftPoints.map((pt) => pt.y);
      const minX = Math.min(...xs);
      const minY = Math.min(...ys);
      const id = `ov-${Date.now()}`;
      onAddOverlay({
        id,
        pageId,
        kind: 'draw',
        x: minX,
        y: minY,
        width: Math.max(10, Math.max(...xs) - minX),
        height: Math.max(10, Math.max(...ys) - minY),
        color: '#dc2626',
        strokeWidth: 2.2,
        points: draftPoints,
      });
      onSelectOverlay(id);
      setDraftPoints([]);
      return;
    }

    if (dragBox) {
      const x = Math.min(dragBox.x0, dragBox.x1);
      const y = Math.min(dragBox.y0, dragBox.y1);
      let w = Math.abs(dragBox.x1 - dragBox.x0);
      let h = Math.abs(dragBox.y1 - dragBox.y0);
      if (w < 10 && h < 10) {
        w = activeTool === 'link' ? 150 : 120;
        h = activeTool === 'shape-line' || activeTool === 'shape-arrow' ? 20 : 32;
      }
      const id = `ov-${Date.now()}`;
      let item: OverlayItem;
      if (activeTool === 'whiteout') {
        item = { id, pageId, kind: 'whiteout', x, y, width: w, height: h, color: '#ffffff', fillColor: '#ffffff' };
      } else if (activeTool === 'highlight') {
        item = { id, pageId, kind: 'highlight', x, y, width: w, height: Math.max(14, h), color: '#fde047', fillColor: '#fde047', opacity: 0.38 };
      } else if (activeTool === 'link') {
        item = { id, pageId, kind: 'link', x, y, width: Math.max(80, w), height: Math.max(20, h), color: '#1d4ed8', label: 'Visit Link', url: 'https://dhamakatools.com' };
      } else {
        const shapeType =
          activeTool === 'shape-circle'
            ? 'circle'
            : activeTool === 'shape-line'
              ? 'line'
              : activeTool === 'shape-arrow'
                ? 'arrow'
                : 'rect';
        item = {
          id,
          pageId,
          kind: 'shape',
          shapeType,
          x,
          y,
          width: Math.max(20, w),
          height: Math.max(16, h),
          color: '#1d4ed8',
          fillColor: 'transparent',
          strokeWidth: 2,
        };
      }
      onAddOverlay(item);
      onSelectOverlay(id);
      setDragBox(null);
      if (activeTool === 'link') onResetTool();
    }
  };

  const startMove = (e: React.PointerEvent, item: OverlayItem) => {
    if (pendingAsset || isCreateTool) return;
    e.stopPropagation();

    if (deleteImageMode && (item.kind === 'image' || item.kind === 'signature')) {
      onDeleteOverlay(item.id);
      return;
    }

    onSelectOverlay(item.id);
    const startX = e.clientX;
    const startY = e.clientY;
    const origX = item.x;
    const origY = item.y;
    const origPts = item.points ? item.points.map((pt) => ({ ...pt })) : undefined;

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / zoom;
      const dy = (ev.clientY - startY) / zoom;
      const patch: Partial<OverlayItem> = { x: Math.max(0, origX + dx), y: Math.max(0, origY + dy) };
      if (origPts) {
        patch.points = origPts.map((pt) => ({ x: Math.max(0, pt.x + dx), y: Math.max(0, pt.y + dy) }));
      }
      onUpdateOverlay(item.id, patch, false);
    };
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      const dx = (ev.clientX - startX) / zoom;
      const dy = (ev.clientY - startY) / zoom;
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
        const patch: Partial<OverlayItem> = { x: Math.max(0, origX + dx), y: Math.max(0, origY + dy) };
        if (origPts) {
          patch.points = origPts.map((pt) => ({ x: Math.max(0, pt.x + dx), y: Math.max(0, pt.y + dy) }));
        }
        onUpdateOverlay(item.id, patch, true);
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startResize = (e: React.PointerEvent, item: OverlayItem, dir: ResizeDir) => {
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const origX = item.x;
    const origY = item.y;
    const origW = item.width;
    const origH = item.height;
    const aspect = origW / Math.max(1, origH);
    const isCorner = dir.length === 2;
    const isImg = item.kind === 'image' || item.kind === 'signature';

    const computePatch = (ev: PointerEvent): Partial<OverlayItem> => {
      const dx = (ev.clientX - startX) / zoom;
      const dy = (ev.clientY - startY) / zoom;
      let nextX = origX;
      let nextY = origY;
      let nextW = origW;
      let nextH = origH;

      if (dir.includes('e')) nextW = Math.max(16, origW + dx);
      if (dir.includes('s')) nextH = Math.max(14, origH + dy);
      if (dir.includes('w')) {
        nextW = Math.max(16, origW - dx);
        nextX = origX + (origW - nextW);
      }
      if (dir.includes('n')) {
        nextH = Math.max(14, origH - dy);
        nextY = origY + (origH - nextH);
      }

      const keepRatio = isCorner && (item.lockAspect ?? isImg) && !ev.shiftKey;
      if (keepRatio) {
        const scaleW = nextW / Math.max(1, origW);
        const scaleH = nextH / Math.max(1, origH);
        const factor = Math.abs(scaleW - 1) >= Math.abs(scaleH - 1) ? scaleW : scaleH;
        const lockedW = Math.max(16, origW * factor);
        const lockedH = Math.max(14, lockedW / aspect);
        if (dir.includes('w')) nextX = origX + (origW - lockedW);
        if (dir.includes('n')) nextY = origY + (origH - lockedH);
        nextW = lockedW;
        nextH = lockedH;
      }

      return {
        x: Math.max(0, Math.round(nextX * 10) / 10),
        y: Math.max(0, Math.round(nextY * 10) / 10),
        width: Math.round(nextW * 10) / 10,
        height: Math.round(nextH * 10) / 10,
      };
    };

    const onMove = (ev: PointerEvent) => onUpdateOverlay(item.id, computePatch(ev), false);
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      onUpdateOverlay(item.id, computePatch(ev), true);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startRotate = (e: React.PointerEvent, item: OverlayItem) => {
    e.stopPropagation();
    const rect = layerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const cx = rect.left + (item.x + item.width / 2) * zoom;
    const cy = rect.top + (item.y + item.height / 2) * zoom;

    const calcDeg = (ev: PointerEvent) => {
      let deg = (Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180) / Math.PI + 90;
      if (ev.shiftKey) deg = Math.round(deg / 15) * 15;
      else deg = Math.round(deg);
      while (deg > 180) deg -= 360;
      while (deg < -180) deg += 360;
      return deg;
    };

    const onMove = (ev: PointerEvent) => onUpdateOverlay(item.id, { rotation: calcDeg(ev) }, false);
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      onUpdateOverlay(item.id, { rotation: calcDeg(ev) }, true);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div
      ref={layerRef}
      onPointerDown={handleStagePointerDown}
      onPointerMove={handleStagePointerMove}
      onPointerUp={handleStagePointerUp}
      onPointerLeave={() => {
        if (pendingAsset) setCursorPos(null);
      }}
      className={`absolute inset-0 ${
        pendingAsset
          ? 'z-40 cursor-crosshair pointer-events-auto'
          : isCreateTool
            ? 'z-30 cursor-crosshair pointer-events-auto'
            : 'z-20 pointer-events-none'
      }`}
    >
      {overlays.map((item) => {
        const selected = selectedOverlayId === item.id;
        const left = item.x * zoom;
        const top = item.y * zoom;
        const w = item.width * zoom;
        const h = item.height * zoom;
        const isImgOrSig = item.kind === 'image' || item.kind === 'signature';

        const imgTransform = [
          item.rotation ? `rotate(${item.rotation}deg)` : '',
          item.flipX ? 'scaleX(-1)' : '',
          item.flipY ? 'scaleY(-1)' : '',
        ]
          .filter(Boolean)
          .join(' ');

        return (
          <div
            key={item.id}
            onPointerDown={(e) => startMove(e, item)}
            style={{ left, top, width: w, height: h }}
            className={`absolute pointer-events-auto select-none ${
              deleteImageMode && isImgOrSig
                ? 'cursor-pointer ring-2 ring-red-500 ring-offset-1'
                : isCreateTool || pendingAsset
                  ? ''
                  : 'cursor-move'
            } ${
              selected
                ? 'border-2 border-dashed border-sky-600'
                : 'hover:ring-1 hover:ring-sky-500'
            }`}
          >
            {item.kind === 'whiteout' && (
              <div
                style={{ backgroundColor: item.fillColor || '#ffffff' }}
                className="w-full h-full border border-slate-300/60"
              />
            )}

            {item.kind === 'highlight' && (
              <div
                style={{ backgroundColor: item.fillColor || '#fde047', opacity: item.opacity ?? 0.38 }}
                className="w-full h-full"
              />
            )}

            {isImgOrSig && item.imageDataUrl && (
              <img
                src={item.imageDataUrl}
                alt={item.kind}
                draggable={false}
                style={{
                  opacity: item.opacity ?? 1,
                  borderRadius: `${(item.borderRadius || 0) * zoom}px`,
                  transform: imgTransform || undefined,
                }}
                className="w-full h-full object-fill pointer-events-none"
              />
            )}

            {item.kind === 'shape' && (
              <svg width="100%" height="100%" className="overflow-visible">
                {item.shapeType === 'circle' && (
                  <ellipse
                    cx={w / 2}
                    cy={h / 2}
                    rx={Math.max(1, w / 2 - 1)}
                    ry={Math.max(1, h / 2 - 1)}
                    stroke={item.color}
                    strokeWidth={(item.strokeWidth || 2) * zoom}
                    fill={item.fillColor || 'transparent'}
                  />
                )}
                {item.shapeType === 'rect' && (
                  <rect
                    x={1}
                    y={1}
                    width={Math.max(2, w - 2)}
                    height={Math.max(2, h - 2)}
                    stroke={item.color}
                    strokeWidth={(item.strokeWidth || 2) * zoom}
                    fill={item.fillColor || 'transparent'}
                  />
                )}
                {(item.shapeType === 'line' || item.shapeType === 'arrow') && (
                  <>
                    <line
                      x1={0}
                      y1={h / 2}
                      x2={w}
                      y2={h / 2}
                      stroke={item.color}
                      strokeWidth={(item.strokeWidth || 2) * zoom}
                      strokeLinecap="round"
                    />
                    {item.shapeType === 'arrow' && (
                      <polygon
                        points={`${w},${h / 2} ${Math.max(0, w - 10 * zoom)},${h / 2 - 5 * zoom} ${Math.max(0, w - 10 * zoom)},${h / 2 + 5 * zoom}`}
                        fill={item.color}
                      />
                    )}
                  </>
                )}
              </svg>
            )}

            {item.kind === 'draw' && item.points && item.points.length > 1 && (
              <svg width="100%" height="100%" className="overflow-visible">
                <polyline
                  fill="none"
                  stroke={item.color}
                  strokeWidth={(item.strokeWidth || 2) * zoom}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={item.points
                    .map((pt) => `${(pt.x - item.x) * zoom},${(pt.y - item.y) * zoom}`)
                    .join(' ')}
                />
              </svg>
            )}

            {item.kind === 'form' && (
              item.formType === 'textbox' ? (
                <div
                  style={{
                    backgroundColor: item.fillColor || '#ffffff',
                    borderColor: item.color,
                    color: item.color,
                    fontSize: `${Math.max(9, Math.min(14, item.height * 0.56)) * zoom}px`,
                  }}
                  className="w-full h-full border px-1 flex items-center overflow-hidden whitespace-nowrap font-medium"
                >
                  {item.label}
                </div>
              ) : (
                <svg width="100%" height="100%">
                  {item.formType === 'check' && (
                    <polyline
                      fill="none"
                      stroke={item.color}
                      strokeWidth={Math.max(2, 2.2 * zoom)}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={`${w * 0.18},${h * 0.55} ${w * 0.42},${h * 0.8} ${w * 0.85},${h * 0.22}`}
                    />
                  )}
                  {item.formType === 'cross' && (
                    <>
                      <line x1={w * 0.2} y1={h * 0.2} x2={w * 0.8} y2={h * 0.8} stroke={item.color} strokeWidth={Math.max(2, 2.2 * zoom)} strokeLinecap="round" />
                      <line x1={w * 0.8} y1={h * 0.2} x2={w * 0.2} y2={h * 0.8} stroke={item.color} strokeWidth={Math.max(2, 2.2 * zoom)} strokeLinecap="round" />
                    </>
                  )}
                  {item.formType === 'dot' && (
                    <circle cx={w / 2} cy={h / 2} r={Math.min(w, h) * 0.34} fill={item.color} />
                  )}
                </svg>
              )
            )}

            {item.kind === 'link' && (
              <div
                style={{ color: item.color, fontSize: `${Math.max(9, Math.min(13, item.height * 0.6)) * zoom}px` }}
                className="w-full h-full bg-sky-100/40 border border-dashed border-sky-500 px-1 flex items-center underline font-semibold overflow-hidden whitespace-nowrap"
                title={item.url}
              >
                {item.label || item.url}
              </div>
            )}

            {/* 8-Handle Blue Dashed Resize Controls (Sejda Style) */}
            {selected && item.kind !== 'draw' && (
              <>
                {HANDLES.map((hDef) => (
                  <div
                    key={hDef.dir}
                    onPointerDown={(e) => startResize(e, item, hDef.dir)}
                    style={{ cursor: hDef.cursor }}
                    className={`absolute ${hDef.posClass} w-3 h-3 bg-white border-2 border-sky-600 shadow-xs z-30`}
                    title="Drag to resize (Hold Shift for free stretch)"
                  />
                ))}

                {/* Rotate Handle for Images & Signatures */}
                {isImgOrSig && (
                  <div
                    onPointerDown={(e) => startRotate(e, item)}
                    className="absolute -top-8 left-1/2 -translate-x-1/2 flex flex-col items-center cursor-grab active:cursor-grabbing z-30"
                    title="Drag to rotate"
                  >
                    <div className="w-5 h-5 rounded-full bg-sky-600 text-white flex items-center justify-center shadow-sm">
                      <RotateCw className="w-3 h-3" />
                    </div>
                    <div className="w-0.5 h-2.5 bg-sky-600" />
                  </div>
                )}

                {/* Floating Mini Pro Action Bar */}
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  className="absolute left-1/2 -translate-x-1/2 -bottom-10 z-40 flex items-center gap-0.5 bg-slate-900 text-white rounded-lg px-1.5 py-1 shadow-lg whitespace-nowrap"
                >
                  {isImgOrSig && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateOverlay(item.id, { rotation: ((item.rotation || 0) + 90) % 360 }, true)
                        }
                        className="p-1 rounded hover:bg-slate-700"
                        title="Rotate 90 deg"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateOverlay(item.id, { flipX: !item.flipX }, true)}
                        className={`p-1 rounded hover:bg-slate-700 ${item.flipX ? 'bg-sky-600' : ''}`}
                        title="Flip Horizontal"
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateOverlay(item.id, { flipY: !item.flipY }, true)}
                        className={`p-1 rounded hover:bg-slate-700 ${item.flipY ? 'bg-sky-600' : ''}`}
                        title="Flip Vertical"
                      >
                        <ArrowUpDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveWhiteBg(item.id)}
                        className="p-1 rounded hover:bg-slate-700 text-amber-300"
                        title="Remove White Background (Make Transparent)"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => onDuplicateOverlay(item.id)}
                    className="p-1 rounded hover:bg-slate-700"
                    title="Duplicate"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteOverlay(item.id)}
                    className="p-1 rounded hover:bg-red-600 text-red-300 hover:text-white"
                    title="Delete"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </>
            )}
          </div>
        );
      })}

      {/* Mouse Cursor Ghost Preview for Click-to-Drop Images, Stamps & Signatures */}
      {pendingAsset && cursorPos && (
        <div
          style={{
            left: Math.max(0, (cursorPos.x - pendingAsset.width / 2) * zoom),
            top: Math.max(0, (cursorPos.y - pendingAsset.height / 2) * zoom),
            width: pendingAsset.width * zoom,
            height: pendingAsset.height * zoom,
          }}
          className="absolute pointer-events-none border-2 border-dashed border-sky-600 bg-sky-100/20 opacity-85 z-50"
        >
          <img
            src={pendingAsset.dataUrl}
            alt="Drop preview"
            className="w-full h-full object-fill"
          />
          <span className="absolute -top-6 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded bg-sky-700 text-white text-[10px] font-black whitespace-nowrap shadow">
            Click to Drop
          </span>
        </div>
      )}

      {/* Live drag rectangle preview */}
      {dragBox && (
        <div
          style={{
            left: Math.min(dragBox.x0, dragBox.x1) * zoom,
            top: Math.min(dragBox.y0, dragBox.y1) * zoom,
            width: Math.abs(dragBox.x1 - dragBox.x0) * zoom,
            height: Math.abs(dragBox.y1 - dragBox.y0) * zoom,
          }}
          className="absolute border-2 border-dashed border-sky-600 bg-sky-200/25 pointer-events-none"
        />
      )}

      {/* Live freehand stroke preview */}
      {draftPoints.length > 1 && (
        <svg className="absolute inset-0 w-full h-full pointer-events-none">
          <polyline
            fill="none"
            stroke="#dc2626"
            strokeWidth={2.2 * zoom}
            strokeLinecap="round"
            strokeLinejoin="round"
            points={draftPoints.map((pt) => `${pt.x * zoom},${pt.y * zoom}`).join(' ')}
          />
        </svg>
      )}
    </div>
  );
}