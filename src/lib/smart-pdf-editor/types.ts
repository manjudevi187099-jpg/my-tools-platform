export type EncodingType =
  | 'unicode-hindi'
  | 'krutidev'
  | 'devlys'
  | 'english'
  | 'mixed-hindi-english'
  | 'scanned-image';

export type EditorMode = 'layout' | 'full-text';

export interface ExtractedTextBlock {
  id: string;
  pageIndex: number;
  pageId?: string;
  rawText: string;
  text: string;
  x: number;
  y: number;
  baselineY?: number;
  width: number;
  height: number;
  fontSize: number;
  fontName: string;
  fontFamily: string;
  color: string;
  bgColor: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  align: 'left' | 'center' | 'right';
  isLegacyHindi: boolean;
  legacyEncoding?: 'krutidev' | 'devlys';
  edited: boolean;
  isUserAdded: boolean;
  source: 'pdf' | 'ocr' | 'user';
  confidence?: number;
}

export interface PageAnalysis {
  pageIndex: number;
  pageId?: string;
  width: number;
  height: number;
  charCount: number;
  blockCount: number;
  isScanned: boolean;
  fonts: string[];
}

export interface CorrectionGuidance {
  category: string;
  portalName: string;
  portalUrl: string;
  note: string;
}

export interface DocumentAnalysis {
  fileName: string;
  fileSizeBytes: number;
  pageCount: number;
  isScannedPdf: boolean;
  scannedPages: number[];
  detectedEncoding: EncodingType;
  detectedFonts: string[];
  hasHindi: boolean;
  hasEnglish: boolean;
  isRestrictedCredential: boolean;
  correctionGuidance?: CorrectionGuidance;
  warnings: string[];
  pages: PageAnalysis[];
}