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
  shapeType?: 'rect' | 'circle' | 'line' | 'arrow';
  formType?: 'check' | 'cross' | 'dot' | 'textbox';
  label?: string;
  url?: string;
  imageDataUrl?: string;
  points?: Array<{ x: number; y: number }>;
}

export interface PageSlot {
  id: string;
  sourcePageIndex: number | null; // null = inserted blank page
  width: number;
  height: number;
  rotation: number;
}