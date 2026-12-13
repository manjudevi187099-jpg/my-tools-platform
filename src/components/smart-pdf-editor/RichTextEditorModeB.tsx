'use client';

import React, { useEffect, useState } from 'react';
import { EditorContent, Extension, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import TextAlign from '@tiptap/extension-text-align';
import TextStyle from '@tiptap/extension-text-style';
import Color from '@tiptap/extension-color';
import FontFamily from '@tiptap/extension-font-family';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Italic,
  List,
  ListOrdered,
  Redo2,
  RefreshCw,
  Search,
  Table as TableIcon,
  Underline as UnderlineIcon,
  Undo2,
} from 'lucide-react';
import { EDITOR_FONT_FAMILIES } from '../../lib/smart-pdf-editor/hindiFontEngine';
import type { ExtractedTextBlock } from '../../lib/smart-pdf-editor/types';

const FontSizeExtension = Extension.create({
  name: 'fontSize',
  addOptions() {
    return { types: ['textStyle'] };
  },
  addGlobalAttributes() {
    return [
      {
        types: this.options.types,
        attributes: {
          fontSize: {
            default: null,
            parseHTML: (el: HTMLElement) => el.style.fontSize || null,
            renderHTML: (attrs: Record<string, any>) =>
              attrs.fontSize ? { style: `font-size: ${attrs.fontSize}` } : {},
          },
        },
      },
    ];
  },
  addCommands() {
    return {
      setFontSize:
        (fontSize: string) =>
        ({ chain }: any) =>
          chain().setMark('textStyle', { fontSize }).run(),
      unsetFontSize:
        () =>
        ({ chain }: any) =>
          chain().setMark('textStyle', { fontSize: null }).removeEmptyTextStyle().run(),
    } as any;
  },
});

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function buildHtmlFromBlocks(blocks: ExtractedTextBlock[], pageCount: number): string {
  if (!blocks.length) {
    return '<p>Is PDF mein selectable text nahi mila. Scanned PDF ke liye OCR chalayein ya yahan apna text type karein.</p>';
  }
  const parts: string[] = [];
  for (let p = 0; p < pageCount; p++) {
    const pBlocks = blocks
      .filter((b) => b.pageIndex === p)
      .sort((a, b) => (Math.abs(a.y - b.y) > 6 ? a.y - b.y : a.x - b.x));
    if (!pBlocks.length) continue;
    if (pageCount > 1) {
      parts.push(`<h3>Page ${p + 1}</h3>`);
    }
    for (const b of pBlocks) {
      const safe = escapeHtml(b.text).replace(/\n/g, '<br/>');
      if (b.fontSize >= 17 && b.text.length < 120) {
        parts.push(`<h2>${safe}</h2>`);
      } else if (b.bold) {
        parts.push(`<p><strong>${safe}</strong></p>`);
      } else {
        parts.push(`<p>${safe}</p>`);
      }
    }
  }
  return parts.join('') || '<p></p>';
}

interface Props {
  html: string;
  onChange: (html: string) => void;
  onSyncFromPdf: () => void;
  readOnly?: boolean;
}

export default function RichTextEditorModeB({ html, onChange, onSyncFromPdf, readOnly }: Props) {
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [showFind, setShowFind] = useState(false);
  const [findMsg, setFindMsg] = useState<string | null>(null);

  const editor = useEditor({
    immediatelyRender: false,
    editable: !readOnly,
    extensions: [
      StarterKit,
      Underline,
      TextStyle,
      Color,
      FontFamily,
      FontSizeExtension,
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Table.configure({ resizable: true }),
      TableRow,
      TableHeader,
      TableCell,
    ],
    content: html,
    onUpdate: ({ editor: ed }) => {
      onChange(ed.getHTML());
    },
    editorProps: {
      attributes: {
        class:
          'prose prose-sm sm:prose max-w-none min-h-[460px] p-5 sm:p-8 focus:outline-none text-slate-900',
        style: 'font-family: "Noto Sans Devanagari", "Mangal", Arial, sans-serif;',
      },
    },
  });

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(!readOnly);
  }, [editor, readOnly]);

  useEffect(() => {
    if (!editor) return;
    if (html !== editor.getHTML()) {
      editor.commands.setContent(html, false);
    }
  }, [html, editor]);

  const handleReplaceAll = () => {
    if (!editor || !findText.trim()) return;
    const current = editor.getHTML();
    const escaped = findText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'gi');
    // Replace only text outside HTML tags
    const parts = current.split(/(<[^>]+>)/g);
    let count = 0;
    const updated = parts
      .map((part) => {
        if (part.startsWith('<')) return part;
        const matches = part.match(regex);
        if (matches) count += matches.length;
        return part.replace(regex, replaceText);
      })
      .join('');

    if (count > 0) {
      editor.commands.setContent(updated, true);
      onChange(updated);
      setFindMsg(`${count} jagah replace ho gaya.`);
    } else {
      setFindMsg('Koi match nahi mila.');
    }
  };

  if (!editor) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-xs font-bold text-slate-500">
        Rich Text Editor load ho raha hai...
      </div>
    );
  }

  const btn = (active: boolean) =>
    `p-2 rounded-lg text-xs font-bold transition-colors ${
      active ? 'bg-purple-600 text-white' : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
    }`;

  return (
    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
      {/* Rich Text Toolbar */}
      <div className="p-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => editor.chain().focus().undo().run()}
          disabled={!editor.can().undo() || readOnly}
          className="p-2 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-40"
          title="Undo"
        >
          <Undo2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().redo().run()}
          disabled={!editor.can().redo() || readOnly}
          className="p-2 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-40"
          title="Redo"
        >
          <Redo2 className="w-3.5 h-3.5" />
        </button>

        <select
          disabled={readOnly}
          onChange={(e) => {
            const v = e.target.value;
            if (v === 'p') editor.chain().focus().setParagraph().run();
            else editor.chain().focus().toggleHeading({ level: Number(v) as 1 | 2 | 3 }).run();
          }}
          className="px-2 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-bold"
          defaultValue="p"
        >
          <option value="p">Paragraph</option>
          <option value="1">Heading 1</option>
          <option value="2">Heading 2</option>
          <option value="3">Heading 3</option>
        </select>

        <select
          disabled={readOnly}
          onChange={(e) => editor.chain().focus().setFontFamily(e.target.value).run()}
          className="px-2 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-bold max-w-[160px]"
          defaultValue={EDITOR_FONT_FAMILIES[0].value}
        >
          {EDITOR_FONT_FAMILIES.map((f) => (
            <option key={f.label} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>

        <select
          disabled={readOnly}
          onChange={(e) => (editor.chain().focus() as any).setFontSize(e.target.value).run()}
          className="px-2 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-bold"
          defaultValue="14px"
        >
          {['10px', '12px', '14px', '16px', '18px', '22px', '26px', '32px'].map((sz) => (
            <option key={sz} value={sz}>
              {sz}
            </option>
          ))}
        </select>

        <input
          type="color"
          disabled={readOnly}
          defaultValue="#111827"
          onChange={(e) => editor.chain().focus().setColor(e.target.value).run()}
          className="w-8 h-8 rounded-lg border border-slate-300 cursor-pointer p-0.5 bg-white"
          title="Text Color"
        />

        <button
          type="button"
          disabled={readOnly}
          onClick={() => editor.chain().focus().toggleBold().run()}
          className={btn(editor.isActive('bold'))}
          title="Bold"
        >
          <Bold className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          disabled={readOnly}
          onClick={() => editor.chain().focus().toggleItalic().run()}
          className={btn(editor.isActive('italic'))}
          title="Italic"
        >
          <Italic className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          disabled={readOnly}
          onClick={() => editor.chain().focus().toggleUnderline().run()}
          className={btn(editor.isActive('underline'))}
          title="Underline"
        >
          <UnderlineIcon className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          disabled={readOnly}
          onClick={() => editor.chain().focus().setTextAlign('left').run()}
          className={btn(editor.isActive({ textAlign: 'left' }))}
          title="Align Left"
        >
          <AlignLeft className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          disabled={readOnly}
          onClick={() => editor.chain().focus().setTextAlign('center').run()}
          className={btn(editor.isActive({ textAlign: 'center' }))}
          title="Align Center"
        >
          <AlignCenter className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          disabled={readOnly}
          onClick={() => editor.chain().focus().setTextAlign('right').run()}
          className={btn(editor.isActive({ textAlign: 'right' }))}
          title="Align Right"
        >
          <AlignRight className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          disabled={readOnly}
          onClick={() => editor.chain().focus().setTextAlign('justify').run()}
          className={btn(editor.isActive({ textAlign: 'justify' }))}
          title="Justify"
        >
          <AlignJustify className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          disabled={readOnly}
          onClick={() => editor.chain().focus().toggleBulletList().run()}
          className={btn(editor.isActive('bulletList'))}
          title="Bullet List"
        >
          <List className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          disabled={readOnly}
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
          className={btn(editor.isActive('orderedList'))}
          title="Numbered List"
        >
          <ListOrdered className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          disabled={readOnly}
          onClick={() =>
            editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
          }
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-xs font-bold"
          title="Insert 3x3 Table"
        >
          <TableIcon className="w-3.5 h-3.5" /> +Table
        </button>

        {editor.isActive('table') && !readOnly && (
          <>
            <button
              type="button"
              onClick={() => editor.chain().focus().addRowAfter().run()}
              className="px-2 py-1.5 rounded-lg bg-purple-50 text-purple-700 border border-purple-200 text-[11px] font-bold"
            >
              +Row
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().addColumnAfter().run()}
              className="px-2 py-1.5 rounded-lg bg-purple-50 text-purple-700 border border-purple-200 text-[11px] font-bold"
            >
              +Col
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().deleteTable().run()}
              className="px-2 py-1.5 rounded-lg bg-red-50 text-red-700 border border-red-200 text-[11px] font-bold"
            >
              Del Table
            </button>
          </>
        )}

        <button
          type="button"
          onClick={() => setShowFind((v) => !v)}
          className={btn(showFind)}
          title="Find & Replace"
        >
          <Search className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          disabled={readOnly}
          onClick={onSyncFromPdf}
          className="ml-auto inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 text-[11px] font-black"
          title="Rebuild document from current PDF blocks"
        >
          <RefreshCw className="w-3 h-3" /> Sync PDF Text
        </button>
      </div>

      {/* Find & Replace Strip */}
      {showFind && !readOnly && (
        <div className="p-2.5 bg-purple-50 border-b border-purple-200 flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={findText}
            onChange={(e) => setFindText(e.target.value)}
            placeholder="Find text (Hindi/Eng)..."
            className="px-3 py-1.5 rounded-lg border border-purple-300 bg-white text-xs font-semibold flex-1 min-w-[140px]"
          />
          <input
            type="text"
            value={replaceText}
            onChange={(e) => setReplaceText(e.target.value)}
            placeholder="Replace with..."
            className="px-3 py-1.5 rounded-lg border border-purple-300 bg-white text-xs font-semibold flex-1 min-w-[140px]"
          />
          <button
            type="button"
            onClick={handleReplaceAll}
            className="px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-xs font-black"
          >
            Replace All
          </button>
          {findMsg && <span className="text-[11px] font-bold text-purple-800">{findMsg}</span>}
        </div>
      )}

      {/* Document Sheet */}
      <div className="bg-slate-100 p-3 sm:p-6 overflow-x-auto">
        <div className="max-w-[794px] mx-auto bg-white border border-slate-200 shadow-md rounded-xl min-h-[520px] [&_table]:border-collapse [&_table]:w-full [&_td]:border [&_td]:border-slate-300 [&_td]:p-2 [&_th]:border [&_th]:border-slate-300 [&_th]:bg-slate-100 [&_th]:p-2 [&_th]:font-bold">
          <EditorContent editor={editor} />
        </div>
      </div>
    </div>
  );
}