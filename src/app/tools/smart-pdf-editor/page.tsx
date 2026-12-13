'use client';

import dynamic from 'next/dynamic';

const SmartPdfEditorApp = dynamic(
  () => import('../../../components/smart-pdf-editor/SmartPdfEditorApp'),
  {
    ssr: false,
    loading: () => (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-600 text-sm font-bold">
        Loading Dhamaka Smart PDF Editor...
      </div>
    ),
  }
);

export default function SmartPdfEditorPage() {
  return <SmartPdfEditorApp />;
}