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

export type A4LayoutPreset = 'single' | 'front_back' | 'grid_4' | 'custom';

export interface EnhancementSettings {
  mode: DocumentMode;
  rotation: number; // 0, 90, 180, 270
  fineAngle: number; // -15 to +15 degrees skew adjustment
  shadowRemoval: number; // 0 to 100
  brightness: number; // -50 to +50
  contrast: number; // -50 to +50
  sharpness: number; // 0 to 100
  noiseReduction: number; // 0 to 100
  cleanWhiteBg: boolean; // High-clarity text/white paper boost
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