'use client';

import React, { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { PaymentModePreset, PrintShop } from '../../types/dhamakaPrint';

interface Props {
  shop: PrintShop;
  onUpdated: (shop: PrintShop) => void;
}

const PRESET_OPTIONS: { id: PaymentModePreset; title: string; desc: string; badge?: string }[] = [
  {
    id: 'upi_and_cash',
    title: 'UPI QR + Cash at Counter',
    desc: 'Customer aapka QR scan kare ya counter par cash/UPI de. Bina gateway ke best option.',
    badge: 'Recommended (Default)',
  },
  {
    id: 'upi_qr_only',
    title: 'UPI QR Only',
    desc: 'Sirf dukaan ka PhonePe / GPay / Paytm / Bank UPI QR dikhega.',
  },
  {
    id: 'cash_only',
    title: 'Cash / Pay at Counter Only',
    desc: 'Customer order bhejega aur counter par paisa dega.',
  },
  {
    id: 'gateway_only',
    title: 'Payment Gateway Only (Optional)',
    desc: 'Sirf Razorpay ya Cashfree se auto-verified payment (credentials zaroori hain).',
  },
  {
    id: 'all',
    title: 'All Available Payment Methods',
    desc: 'UPI QR + Pay at Counter + Online Payment Gateway teeno ek saath.',
  },
];

export default function ShopPaymentSettings({ shop, onUpdated }: Props) {
  const [form, setForm] = useState<PrintShop>(shop);
  const [uploadingQr, setUploadingQr] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const handleQrUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingQr(true);
    setStatusMsg(null);

    try {
      const ext = file.name.split('.').pop() || 'png';
      const path = `${shop.shop_code}/upi-qr-${Date.now()}.${ext}`;
      const { error: uploadErr } = await supabase.storage
        .from('shop-qrs')
        .upload(path, file, { upsert: true });

      if (uploadErr) {
        // Fallback to local Data URL preview if storage bucket isn't created yet
        const reader = new FileReader();
        reader.onload = () => {
          setForm((prev) => ({ ...prev, upi_qr_image_url: reader.result as string }));
          setStatusMsg('QR preview loaded (Supabase "shop-qrs" bucket banakar Save karein).');
          setUploadingQr(false);
        };
        reader.readAsDataURL(file);
        return;
      }

      const { data: pub } = supabase.storage.from('shop-qrs').getPublicUrl(path);
      setForm((prev) => ({ ...prev, upi_qr_image_url: pub.publicUrl }));
      setStatusMsg('UPI QR image uploaded! Ab Save Settings par click karein.');
    } finally {
      setUploadingQr(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setStatusMsg(null);
    const { data, error } = await supabase
      .from('print_shops')
      .update({
        shop_name: form.shop_name,
        payment_mode_preset: form.payment_mode_preset,
        upi_qr_image_url: form.upi_qr_image_url,
        upi_id: form.upi_id,
        bw_rate_per_page: Number(form.bw_rate_per_page),
        color_rate_per_page: Number(form.color_rate_per_page),
        require_manual_print_approval: form.require_manual_print_approval,
        gateway_provider: form.gateway_provider,
        gateway_key_id: form.gateway_key_id || null,
        gateway_key_secret: form.gateway_key_secret || null,
        gateway_webhook_secret: form.gateway_webhook_secret || null,
        whatsapp_channel_url: form.whatsapp_channel_url || null,
        thank_you_message: form.thank_you_message || null,
        shop_address: form.shop_address || null,
        shop_timings: form.shop_timings || null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', shop.id)
      .select()
      .single();

    setSaving(false);
    if (error) {
      setStatusMsg(`Error: ${error.message}`);
      return;
    }
    if (data) {
      onUpdated(data as PrintShop);
      setStatusMsg('Shop payment settings saved successfully!');
    }
  };

  return (
    <div className="space-y-6 bg-white border border-slate-200 rounded-2xl p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
        <div>
          <h2 className="text-xl font-black text-slate-900">Shop Payment & Print Settings</h2>
          <p className="text-xs text-slate-500">
            0% Commission — Paisa seedha aapke UPI / Cash counter mein aayega. Payment gateway bilkul optional hai.
          </p>
        </div>
        <span className="px-3 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
          Free Forever • No Gateway Required
        </span>
      </div>

      {/* Shop Info & Rates */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">Shop Name</label>
          <input
            type="text"
            value={form.shop_name}
            onChange={(e) => setForm({ ...form, shop_name: e.target.value })}
            className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">B&amp;W Rate (₹ / Page)</label>
          <input
            type="number"
            min={0.5}
            step={0.5}
            value={form.bw_rate_per_page}
            onChange={(e) => setForm({ ...form, bw_rate_per_page: Number(e.target.value) })}
            className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">Color Rate (₹ / Page)</label>
          <input
            type="number"
            min={1}
            step={0.5}
            value={form.color_rate_per_page}
            onChange={(e) => setForm({ ...form, color_rate_per_page: Number(e.target.value) })}
            className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
          />
        </div>
      </div>

      {/* 5 Payment Mode Presets */}
      <div>
        <h3 className="text-sm font-black text-slate-900 mb-3">Select Shop Payment Mode</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {PRESET_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setForm({ ...form, payment_mode_preset: opt.id })}
              className={`p-4 rounded-xl border-2 text-left transition-all ${
                form.payment_mode_preset === opt.id
                  ? 'border-purple-600 bg-purple-50/60'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="font-black text-sm text-slate-900">{opt.title}</span>
                {opt.badge && (
                  <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                    {opt.badge}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600">{opt.desc}</p>
            </button>
          ))}
        </div>
      </div>

      {/* Mode 1: Shop's Own UPI QR Upload */}
      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-4">
        <h3 className="text-sm font-black text-slate-900">
          Mode 1: Shop&apos;s Own UPI QR (PhonePe / GPay / Paytm / BHIM / Bank)
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Upload Existing Shop UPI QR Image
              </label>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleQrUpload}
                className="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-slate-900 file:text-white hover:file:bg-purple-600"
              />
              {uploadingQr && <p className="text-xs text-purple-600 mt-1 font-bold">Uploading QR...</p>}
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Shop UPI ID (Optional display below QR)
              </label>
              <input
                type="text"
                placeholder="e.g. nirajcybercafe@okaxis"
                value={form.upi_id || ''}
                onChange={(e) => setForm({ ...form, upi_id: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
              />
            </div>
          </div>

          <div className="flex flex-col items-center justify-center p-4 bg-white rounded-xl border border-dashed border-slate-300 min-h-[160px]">
            {form.upi_qr_image_url ? (
              <img
                src={form.upi_qr_image_url}
                alt="Shop UPI QR"
                className="w-40 h-40 object-contain rounded-lg border border-slate-200"
              />
            ) : (
              <p className="text-xs text-slate-400 text-center">
                Apne PhonePe / GPay / Paytm QR ka photo upload karein
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Mode 2 Option: Manual Print Approval */}
      <label className="flex items-start gap-3 p-4 rounded-xl border border-slate-200 bg-amber-50/50 cursor-pointer">
        <input
          type="checkbox"
          checked={form.require_manual_print_approval}
          onChange={(e) => setForm({ ...form, require_manual_print_approval: e.target.checked })}
          className="mt-1 w-4 h-4 accent-purple-600"
        />
        <div>
          <span className="block text-sm font-black text-slate-900">
            Require Manual Approval Before Printing (Optional)
          </span>
          <span className="text-xs text-slate-600">
            Agar ON rakhenge toh Payment Received ke baad bhi print tabhi start hoga jab aap &ldquo;Approve Print&rdquo; dabayenge (paper check karne ke liye helpful).
          </span>
        </div>
      </label>

      {/* Mode 3: Optional Payment Gateway */}
      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-black text-slate-900">
            Mode 3: Optional Payment Gateway (Razorpay / Cashfree)
          </h3>
          <span className="text-[11px] font-bold text-slate-500">Leave as &ldquo;None&rdquo; if you don&apos;t have one</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Provider</label>
            <select
              value={form.gateway_provider}
              onChange={(e) =>
                setForm({ ...form, gateway_provider: e.target.value as PrintShop['gateway_provider'] })
              }
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
            >
              <option value="none">None (Disabled — Use UPI QR / Cash)</option>
              <option value="razorpay">Razorpay (Own Merchant Account)</option>
              <option value="cashfree">Cashfree (Own Merchant Account)</option>
            </select>
          </div>

          {form.gateway_provider !== 'none' && (
            <>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">API Key ID / App ID</label>
                <input
                  type="text"
                  value={form.gateway_key_id || ''}
                  onChange={(e) => setForm({ ...form, gateway_key_id: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">API Key Secret</label>
                <input
                  type="password"
                  value={form.gateway_key_secret || ''}
                  onChange={(e) => setForm({ ...form, gateway_key_secret: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Webhook Secret</label>
                <input
                  type="password"
                  value={form.gateway_webhook_secret || ''}
                  onChange={(e) => setForm({ ...form, gateway_webhook_secret: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
                />
              </div>
            </>
          )}
        </div>
      </div>

      {/* Customer Experience & Shop Profile */}
      <div className="p-4 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-3">
        <h3 className="text-sm font-black text-emerald-900">
          Customer Thank You Screen &amp; WhatsApp Channel
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              WhatsApp Channel / Group URL
            </label>
            <input
              type="url"
              placeholder="https://whatsapp.com/channel/..."
              value={form.whatsapp_channel_url || ''}
              onChange={(e) => setForm({ ...form, whatsapp_channel_url: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Shop Timings (Optional)
            </label>
            <input
              type="text"
              placeholder="e.g. 9:00 AM - 8:00 PM (Mon-Sun)"
              value={form.shop_timings || ''}
              onChange={(e) => setForm({ ...form, shop_timings: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Shop Address (Optional)
            </label>
            <input
              type="text"
              placeholder="e.g. Main Road, Madhuban, Bihar"
              value={form.shop_address || ''}
              onChange={(e) => setForm({ ...form, shop_address: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Custom Thank You Message
            </label>
            <input
              type="text"
              placeholder="Thank you for visiting! Please visit again."
              value={form.thank_you_message || ''}
              onChange={(e) => setForm({ ...form, thank_you_message: e.target.value })}
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
            />
          </div>
        </div>
      </div>

      {statusMsg && (
        <div className="p-3 rounded-xl bg-purple-50 border border-purple-200 text-xs font-bold text-purple-800">
          {statusMsg}
        </div>
      )}

      <button
        onClick={handleSave}
        disabled={saving}
        className="w-full md:w-auto px-8 py-3 bg-slate-900 hover:bg-purple-600 text-white font-black rounded-xl text-sm transition-colors disabled:opacity-60"
      >
        {saving ? 'Saving Settings...' : 'Save Shop Payment Settings'}
      </button>
    </div>
  );
}