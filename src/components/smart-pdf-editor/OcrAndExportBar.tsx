'use client';

import React, { useState } from 'react';
import {
  Download,
  FileImage,
  FileSpreadsheet,
  FileText,
  Loader2,
  ScanText,
} from 'lucide-react';
import type { OcrLang, OcrProgressInfo } from '../../lib/smart-pdf-editor/ocrEngine';
import { parsePageRange } from '../../lib/smart-pdf-editor/exportEngine';

interface Props {
  totalPages: number;
  currentPage: number;
  scannedPages: number[];
  isRestricted: boolean;
  ocrRunning: boolean;
  ocrProgress: OcrProgressInfo | null;
  lastOcrSummary: { avgConfidence: number; lineCount: number; lowConfidenceCount: number } | null;
  exportingType: 'pdf' | 'jpeg' | 'docx' | null;
  onRunOcr: (pages: number[], lang: OcrLang) => void;
  onExport: (format: 'pdf' | 'jpeg' | 'docx', pageIndices: number[]) => void;
}

export default function OcrAndExportBar({
  totalPages,
  currentPage,
  scannedPages,
  isRestricted,
  ocrRunning,
  ocrProgress,
  lastOcrSummary,
  exportingType,
  onRunOcr,
  onExport,
}: Props) {
  const [ocrLang, setOcrLang] = useState<OcrLang>('hin+eng');
  const [exportScope, setExportScope] = useState<'all' | 'current' | 'custom'>('all');
  const [customRange, setCustomRange] = useState(`1-${totalPages}`);

  const resolveSelectedPages = (): number[] => {
    if (exportScope === 'current') return [currentPage];
    if (exportScope === 'custom') {
      const parsed = parsePageRange(customRange, totalPages);
      return parsed.length > 0 ? parsed : [currentPage];
    }
    return Array.from({ length: totalPages }, (_, i) => i);
  };

  const scannedIndices =
    scannedPages.length > 0
      ? scannedPages.map((p) => p - 1)
      : Array.from({ length: totalPages }, (_, i) => i);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
      {/* Phase 5: OCR Engine Panel */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-sm space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-lg bg-indigo-100 text-indigo-700">
              <ScanText className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-xs font-black text-slate-900">
                Scanned PDF OCR Engine (Hindi + English)
              </h3>
              <p className="text-[11px] text-slate-500">
                {scannedPages.length > 0
                  ? `${scannedPages.length} scanned page(s) detected`
                  : 'Scanned ya image-text pages ko editable blocks mein badlein'}
              </p>
            </div>
          </div>

          <select
            value={ocrLang}
            disabled={ocrRunning}
            onChange={(e) => setOcrLang(e.target.value as OcrLang)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold"
          >
            <option value="hin+eng">Hindi + English</option>
            <option value="hin">Hindi Only</option>
            <option value="eng">English Only</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={ocrRunning || isRestricted}
            onClick={() => onRunOcr([currentPage], ocrLang)}
            className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black disabled:opacity-50"
          >
            {ocrRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ScanText className="w-3.5 h-3.5" />}
            OCR Page {currentPage + 1}
          </button>

          <button
            type="button"
            disabled={ocrRunning || isRestricted}
            onClick={() => onRunOcr(scannedIndices, ocrLang)}
            className="flex-1 min-w-[155px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-xs font-black disabled:opacity-50"
          >
            OCR All {scannedPages.length > 0 ? `Scanned (${scannedPages.length})` : `Pages (${totalPages})`}
          </button>
        </div>

        {ocrRunning && ocrProgress && (
          <div className="space-y-1">
            <div className="flex justify-between text-[11px] font-bold text-indigo-800">
              <span>
                Page {ocrProgress.pageNumber}/{ocrProgress.totalPages}: {ocrProgress.status}
              </span>
              <span>{ocrProgress.progress}%</span>
            </div>
            <div className="w-full h-2 rounded-full bg-indigo-100 overflow-hidden">
              <div
                className="h-full bg-indigo-600 transition-all duration-200"
                style={{ width: `${Math.max(5, ocrProgress.progress)}%` }}
              />
            </div>
          </div>
        )}

        {lastOcrSummary && !ocrRunning && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-900">
            <span>
              OCR Done: {lastOcrSummary.lineCount} editable lines &bull; Confidence: {lastOcrSummary.avgConfidence}%
            </span>
            {lastOcrSummary.lowConfidenceCount > 0 && (
              <span className="text-amber-800">
                {lastOcrSummary.lowConfidenceCount} line(s) review karein
              </span>
            )}
          </div>
        )}
      </div>

      {/* Phase 6: Export System Panel */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-sm space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-lg bg-emerald-100 text-emerald-700">
              <Download className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-xs font-black text-slate-900">Export Document</h3>
              <p className="text-[11px] text-slate-500">
                Original size PDF, High-DPI JPEG ya editable Word (.docx)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <select
              value={exportScope}
              onChange={(e) => setExportScope(e.target.value as 'all' | 'current' | 'custom')}
              className="px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold"
            >
              <option value="all">All Pages ({totalPages})</option>
              <option value="current">Current Page ({currentPage + 1})</option>
              <option value="custom">Selected Pages</option>
            </select>
            {exportScope === 'custom' && (
              <input
                type="text"
                value={customRange}
                onChange={(e) => setCustomRange(e.target.value)}
                placeholder="e.g. 1,3-5"
                className="w-24 px-2 py-1.5 rounded-lg border border-slate-300 text-xs font-bold"
              />
            )}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            disabled={Boolean(exportingType) || ocrRunning}
            onClick={() => onExport('pdf', resolveSelectedPages())}
            className="inline-flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-black shadow-sm disabled:opacity-50"
          >
            {exportingType === 'pdf' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
            PDF
          </button>

          <button
            type="button"
            disabled={Boolean(exportingType) || ocrRunning}
            onClick={() => onExport('jpeg', resolveSelectedPages())}
            className="inline-flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-black shadow-sm disabled:opacity-50"
          >
            {exportingType === 'jpeg' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileImage className="w-3.5 h-3.5" />}
            JPEG
          </button>

          <button
            type="button"
            disabled={Boolean(exportingType) || ocrRunning}
            onClick={() => onExport('docx', resolveSelectedPages())}
            className="inline-flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black shadow-sm disabled:opacity-50"
          >
            {exportingType === 'docx' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileSpreadsheet className="w-3.5 h-3.5" />}
            DOCX
          </button>
        </div>
      </div>
    </div>
  );
}