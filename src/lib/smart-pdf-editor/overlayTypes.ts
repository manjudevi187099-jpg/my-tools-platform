export type ActiveTool =
  | 'text'
  | 'link'
  | 'form-check'
  | 'form-cross'
  | 'form-dot'
  | 'form-box'
  | 'image'
  | 'sign'
  | 'whiteout'
  | 'highlight'
  | 'draw'
  | 'shape-rect'
  | 'shape-circle'
  | 'shape-line'
  | 'shape-arrow';

export type OverlayKind =
  | 'whiteout'
  | 'image'
  | 'signature'
  | 'shape'
  | 'highlight'
  | 'draw'
  | 'form'
  | 'link';

export interface OverlayItem {
  id: string;
  pageId: string;
  kind: OverlayKind;
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  fillColor?: string;
  strokeWidth?: number;
  opacity?: number;
  rotation?: number;
  flipX?: boolean;
  flipY?: boolean;
  borderRadius?: number;
  lockAspect?: boolean;
  shapeType?: 'rect' | 'circle' | 'line' | 'arrow';
  formType?: 'check' | 'cross' | 'dot' | 'textbox';
  label?: string;
  url?: string;
  imageDataUrl?: string;
  points?: Array<{ x: number; y: number }>;
}

export interface PageSlot {
  id: string;
  sourcePageIndex: number | null;
  width: number;
  height: number;
  rotation: number;
}

export interface SavedAsset {
  id: string;
  category: 'image' | 'stamp' | 'signature';
  name: string;
  dataUrl: string;
  width: number;
  height: number;
  createdAt: number;
}

export interface PendingPlaceAsset {
  kind: 'image' | 'signature';
  dataUrl: string;
  width: number;
  height: number;
  name?: string;
}