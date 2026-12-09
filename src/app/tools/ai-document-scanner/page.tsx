import type { Metadata } from 'next';
import Link from 'next/link';
import DocumentScannerTool from '../../../components/tools/DocumentScannerTool';

export const metadata: Metadata = {
  title: 'AI Smart Document Scanner & Auto Fixer | DhamakaTools',
  description:
    'Automatically straighten tilted documents, fix perspective, remove camera shadows, arrange Aadhaar front & back on one A4 page, and export print-ready JPEG or PDF.',
};

export default function AiDocumentScannerPage() {
  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans">
      {/* Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <img
              src="/logo-icon.png"
              alt="DhamakaTools"
              className="w-10 h-10 object-contain"
            />
            <span className="text-lg font-black text-slate-900 tracking-tight">
              DhamakaTools
            </span>
          </Link>
          <Link
            href="/"
            className="text-xs font-bold text-slate-600 hover:text-purple-600 bg-slate-100 px-3.5 py-2 rounded-full"
          >
            ← Back to All Tools
          </Link>
        </div>
      </header>

      {/* Hero Title */}
      <section className="bg-white border-b border-slate-100 py-8 px-4 text-center">
        <div className="max-w-3xl mx-auto">
          <span className="inline-block px-3 py-1 rounded-full bg-purple-50 text-purple-700 text-xs font-black uppercase tracking-wider mb-3">
            CSC & Cyber Cafe Pro Tool
          </span>
          <h1 className="text-3xl md:text-4xl font-black text-slate-900 tracking-tight mb-2">
            AI Smart Document Scanner & Auto Fixer
          </h1>
          <p className="text-sm md:text-base text-slate-600">
            Upload any crooked, tilted, upside-down, or shadowed document photo. Auto-straighten, clean background, place Aadhaar Front & Back on one A4 sheet, and export PDF or Print directly.
          </p>
        </div>
      </section>

      {/* Main Tool Workspace */}
      <main className="flex-1">
        <DocumentScannerTool />
      </main>
    </div>
  );
}