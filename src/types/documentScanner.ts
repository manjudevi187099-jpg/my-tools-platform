export interface Point {
  x: number; // Normalized 0 to 1 relative to image width
  y: number; // Normalized 0 to 1 relative to image height
}

export interface FourCorners {
  topLeft: Point;
  topRight: Point;
  bottomRight: Point;
  bottomLeft: Point;
}

export type DocumentMode = 'aadhaar' | 'id_card' | 'a4_doc' | 'custom';

export type OutputSizePreset =
  | 'original'
  | 'id_card'
  | 'a4_portrait'
  | 'a4_landscape'
  | 'custom';

export type A4LayoutPreset =
  | 'both_sides_horizontal' // Aadhaar/ID Front & Back Side-by-Side on 1 A4 Page
  | 'both_sides_vertical'   // Any 2 Sides Top-Bottom on 1 A4 Page
  | 'separate_pages'        // Multi-Page: Har Document Alag A4 Page Par
  | 'single'                // 1 Selected Document Fit to A4
  | 'grid_4'                // 4 Documents on 1 A4 Page
  | 'custom';               // Free Drag & Resize on 1 A4 Page

export interface EnhancementSettings {
  mode: DocumentMode;
  rotation: number; // 0, 90, 180, 270
  fineAngle: number; // -15 to +15 degrees skew adjustment
  shadowRemoval: number; // 0 to 100
  brightness: number; // -50 to +50
  contrast: number; // -50 to +50
  sharpness: number; // 0 to 100
  noiseReduction: number; // 0 to 100
  cleanWhiteBg: boolean;
  preserveAspectRatio: boolean;
}

export interface ScannedDocument {
  id: string;
  name: string;
  originalDataUrl: string;
  originalWidth: number;
  originalHeight: number;
  corners: FourCorners;
  correctedDataUrl: string;
  correctedWidth: number;
  correctedHeight: number;
  detectedTypeLabel: string;
  settings: EnhancementSettings;
}

export interface A4PlacedItem {
  uid: string;
  docId: string;
  label: string;
  dataUrl: string;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  aspectRatio: number;
}