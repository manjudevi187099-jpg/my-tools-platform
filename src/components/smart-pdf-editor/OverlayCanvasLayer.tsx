'use client';

import React, { useRef, useState } from 'react';
import type { ActiveTool, OverlayItem } from '../../lib/smart-pdf-editor/overlayTypes';

interface Props {
  pageId: string;
  zoom: number;
  activeTool: ActiveTool;
  overlays: OverlayItem[];
  selectedOverlayId: string | null;
  onSelectOverlay: (id: string | null) => void;
  onAddOverlay: (item: OverlayItem) => void;
  onUpdateOverlay: (id: string, patch: Partial<OverlayItem>, commit?: boolean) => void;
  onResetTool: () => void;
}

export default function OverlayCanvasLayer({
  pageId,
  zoom,
  activeTool,
  overlays,
  selectedOverlayId,
  onSelectOverlay,
  onAddOverlay,
  onUpdateOverlay,
  onResetTool,
}: Props) {
  const layerRef = useRef<HTMLDivElement | null>(null);
  const [draftPoints, setDraftPoints] = useState<Array<{ x: number; y: number }>>([]);
  const [dragBox, setDragBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);

  const isCreateTool =
    activeTool !== 'text' && activeTool !== 'image' && activeTool !== 'sign';

  const getPdfCoords = (e: React.PointerEvent) => {
    const rect = layerRef.current!.getBoundingClientRect();
    return {
      x: Math.max(0, (e.clientX - rect.left) / zoom),
      y: Math.max(0, (e.clientY - rect.top) / zoom),
    };
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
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
    if (!isCreateTool) return;
    const p = getPdfCoords(e);
    if (activeTool === 'draw' && draftPoints.length > 0) {
      setDraftPoints((prev) => [...prev, p]);
    } else if (dragBox) {
      setDragBox((prev) => (prev ? { ...prev, x1: p.x, y1: p.y } : null));
    }
  };

  const handleStagePointerUp = () => {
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
    if (isCreateTool) return;
    e.stopPropagation();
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

  const startResize = (e: React.PointerEvent, item: OverlayItem) => {
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const origW = item.width;
    const origH = item.height;

    const onMove = (ev: PointerEvent) => {
      onUpdateOverlay(
        item.id,
        {
          width: Math.max(14, origW + (ev.clientX - startX) / zoom),
          height: Math.max(12, origH + (ev.clientY - startY) / zoom),
        },
        false
      );
    };
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      onUpdateOverlay(
        item.id,
        {
          width: Math.max(14, origW + (ev.clientX - startX) / zoom),
          height: Math.max(12, origH + (ev.clientY - startY) / zoom),
        },
        true
      );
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
      className={`absolute inset-0 ${isCreateTool ? 'z-30 cursor-crosshair pointer-events-auto' : 'z-20 pointer-events-none'}`}
    >
      {overlays.map((item) => {
        const selected = selectedOverlayId === item.id;
        const left = item.x * zoom;
        const top = item.y * zoom;
        const w = item.width * zoom;
        const h = item.height * zoom;

        return (
          <div
            key={item.id}
            onPointerDown={(e) => startMove(e, item)}
            style={{ left, top, width: w, height: h }}
            className={`absolute pointer-events-auto select-none ${
              isCreateTool ? '' : 'cursor-move'
            } ${selected ? 'ring-2 ring-purple-600' : 'hover:ring-1 hover:ring-sky-500'}`}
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

            {(item.kind === 'image' || item.kind === 'signature') && item.imageDataUrl && (
              <img
                src={item.imageDataUrl}
                alt={item.kind}
                draggable={false}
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

            {selected && item.kind !== 'draw' && (
              <div
                onPointerDown={(e) => startResize(e, item)}
                className="absolute -right-1.5 -bottom-1.5 w-3.5 h-3.5 rounded-full bg-purple-600 border-2 border-white cursor-nwse-resize shadow-xs"
                title="Drag to resize"
              />
            )}
          </div>
        );
      })}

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