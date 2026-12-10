'use client';

import React, { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import {
  getAllowedMethodsForShop,
  PaymentMethod,
  PrintOrder,
  PrintShop,
} from '../../types/dhamakaPrint';

interface Props {
  shop: PrintShop;
  onOrderCreated: () => void;
}

export default function CustomerPaymentScreen({ shop, onOrderCreated }: Props) {
  const allowed = getAllowedMethodsForShop(shop);

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [colorMode, setColorMode] = useState<'bw' | 'color'>('bw');
  const [copies, setCopies] = useState<number>(1);
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethod>(
    allowed.allowUpiQr ? 'upi_qr' : allowed.allowCash ? 'pay_at_counter' : (shop.gateway_provider as PaymentMethod)
  );

  const [submitting, setSubmitting] = useState(false);
  const [activeOrder, setActiveOrder] = useState<PrintOrder | null>(null);
  const [utrInput, setUtrInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const rate = colorMode === 'color' ? shop.color_rate_per_page : shop.bw_rate_per_page;
  const totalAmount = +(totalPages * copies * rate).toFixed(2);

  // Live poll order status so customer sees real-time verification & print start
  useEffect(() => {
    if (!activeOrder) return;
    const interval = setInterval(async () => {
      const { data } = await supabase
        .from('print_orders')
        .select('*')
        .eq('id', activeOrder.id)
        .single();
      if (data) setActiveOrder(data as PrintOrder);
    }, 3000);
    return () => clearInterval(interval);
  }, [activeOrder?.id]);

  const handleCreateOrder = async () => {
    if (!customerName.trim() || !file) {
      setErrorMsg('Kripya apna naam likhein aur print karne ke liye document upload karein.');
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);

    try {
      const orderCode = `DP-${Math.floor(100000 + Math.random() * 900000)}`;
      const storagePath = `${shop.shop_code}/${orderCode}-${file.name.replace(/\s+/g, '_')}`;
      let documentUrl: string | null = null;

      const { error: uploadErr } = await supabase.storage
        .from('print-documents')
        .upload(storagePath, file);

      if (!uploadErr) {
        const { data: pub } = supabase.storage.from('print-documents').getPublicUrl(storagePath);
        documentUrl = pub.publicUrl;
      }

      const { data: order, error: insertErr } = await supabase
        .from('print_orders')
        .insert({
          order_code: orderCode,
          shop_id: shop.id,
          customer_name: customerName.trim(),
          customer_phone: customerPhone.trim() || null,
          document_name: file.name,
          document_storage_path: uploadErr ? null : storagePath,
          document_url: documentUrl,
          total_pages: totalPages,
          color_mode: colorMode,
          copies,
          total_amount: totalAmount,
          payment_method: selectedMethod,
          payment_status: 'pending_payment',
          print_status: 'waiting_payment',
        })
        .select()
        .single();

      if (insertErr || !order) {
        setErrorMsg(insertErr?.message || 'Order create nahi ho saka.');
        return;
      }

      setActiveOrder(order as PrintOrder);
      onOrderCreated();
    } finally {
      setSubmitting(false);
    }
  };

  // SECURITY: Customer clicking "I Paid" NEVER triggers printing; only marks 'customer_claimed_paid'
  const handleNotifyShopPaid = async () => {
    if (!activeOrder) return;
    const { data, error } = await supabase
      .from('print_orders')
      .update({
        payment_status: 'customer_claimed_paid',
        transaction_ref: utrInput.trim() || null,
      })
      .eq('id', activeOrder.id)
      .eq('payment_status', 'pending_payment')
      .select()
      .single();

    if (!error && data) {
      setActiveOrder(data as PrintOrder);
      onOrderCreated();
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-6">
      <div className="border-b border-slate-100 pb-4 flex flex-wrap justify-between items-center gap-2">
        <div>
          <h2 className="text-xl font-black text-slate-900">{shop.shop_name} — Upload &amp; Print</h2>
          <p className="text-xs text-slate-500">
            Document upload karein, price dekhein aur seedha dukaan par UPI QR ya Cash se pay karein.
          </p>
        </div>
        <span className="text-xs font-black px-3 py-1.5 rounded-xl bg-slate-100 text-slate-800">
          B&amp;W: ₹{shop.bw_rate_per_page}/pg • Color: ₹{shop.color_rate_per_page}/pg
        </span>
      </div>

      {!activeOrder ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Document & Print Settings */}
          <div className="lg:col-span-7 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Customer Name *</label>
                <input
                  type="text"
                  placeholder="Apna naam likhein"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Mobile Number (Optional)</label>
                <input
                  type="tel"
                  placeholder="10-digit mobile"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Upload Document (PDF / JPG / PNG) *
              </label>
              <input
                type="file"
                accept=".pdf,image/jpeg,image/png,image/webp"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
                className="block w-full text-xs text-slate-600 p-3 border-2 border-dashed border-purple-300 rounded-xl bg-purple-50/40"
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Total Pages</label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={totalPages}
                  onChange={(e) => setTotalPages(Math.max(1, Number(e.target.value)))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Color / B&amp;W</label>
                <select
                  value={colorMode}
                  onChange={(e) => setColorMode(e.target.value as 'bw' | 'color')}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-bold bg-white"
                >
                  <option value="bw">Black &amp; White</option>
                  <option value="color">Color Print</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Copies</label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={copies}
                  onChange={(e) => setCopies(Math.max(1, Number(e.target.value)))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-bold"
                />
              </div>
            </div>

            {/* Payment Mode Picker */}
            <div>
              <label className="block text-xs font-black text-slate-800 mb-2">Choose Payment Option</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {allowed.allowUpiQr && (
                  <button
                    type="button"
                    onClick={() => setSelectedMethod('upi_qr')}
                    className={`p-3.5 rounded-xl border-2 text-left transition-all ${
                      selectedMethod === 'upi_qr'
                        ? 'border-purple-600 bg-purple-50'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <p className="font-black text-sm text-slate-900">Scan Shop UPI QR</p>
                    <p className="text-[11px] text-slate-600">PhonePe / Google Pay / Paytm / BHIM</p>
                  </button>
                )}

                {allowed.allowCash && (
                  <button
                    type="button"
                    onClick={() => setSelectedMethod('pay_at_counter')}
                    className={`p-3.5 rounded-xl border-2 text-left transition-all ${
                      selectedMethod === 'pay_at_counter'
                        ? 'border-purple-600 bg-purple-50'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <p className="font-black text-sm text-slate-900">Pay at Counter</p>
                    <p className="text-[11px] text-slate-600">Dukaan par Cash ya UPI se payment karein</p>
                  </button>
                )}

                {allowed.allowGateway && shop.gateway_provider !== 'none' && (
                  <button
                    type="button"
                    onClick={() => setSelectedMethod(shop.gateway_provider as PaymentMethod)}
                    className={`p-3.5 rounded-xl border-2 text-left transition-all ${
                      selectedMethod === shop.gateway_provider
                        ? 'border-purple-600 bg-purple-50'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <p className="font-black text-sm text-slate-900 uppercase">
                      Online Pay ({shop.gateway_provider})
                    </p>
                    <p className="text-[11px] text-slate-600">Instant verified online payment</p>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Right: Live Price Summary & Shop QR Preview */}
          <div className="lg:col-span-5 bg-slate-50 border border-slate-200 rounded-2xl p-5 flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <h3 className="text-sm font-black text-slate-900 uppercase tracking-wide">
                Print Charge Summary
              </h3>
              <div className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-600">Total Pages</span>
                  <span className="font-bold">{totalPages}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Print Type</span>
                  <span className="font-bold">{colorMode === 'color' ? 'Color' : 'Black & White'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Copies</span>
                  <span className="font-bold">{copies}</span>
                </div>
                <div className="flex justify-between pt-3 border-t border-slate-200 text-lg font-black text-slate-900">
                  <span>Total Payable</span>
                  <span className="text-purple-700">₹{totalAmount.toFixed(2)}</span>
                </div>
              </div>
            </div>

            {errorMsg && (
              <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs font-bold text-red-700">
                {errorMsg}
              </div>
            )}

            <button
              onClick={handleCreateOrder}
              disabled={submitting}
              className="w-full py-3.5 bg-purple-600 hover:bg-purple-700 text-white font-black rounded-xl text-sm shadow-md transition-colors disabled:opacity-60"
            >
              {submitting ? 'Creating Print Order...' : `Proceed to Pay ₹${totalAmount.toFixed(2)}`}
            </button>
          </div>
        </div>
      ) : (
        /* ACTIVE ORDER PAYMENT & LIVE STATUS SCREEN */
        <div className="max-w-2xl mx-auto bg-slate-50 border border-slate-200 rounded-2xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-4">
            <div>
              <p className="text-xs font-bold text-slate-500">Order Code</p>
              <p className="text-xl font-black text-slate-900">{activeOrder.order_code}</p>
            </div>
            <div className="text-right">
              <p className="text-xs font-bold text-slate-500">Exact Payable Amount</p>
              <p className="text-2xl font-black text-purple-700">₹{Number(activeOrder.total_amount).toFixed(2)}</p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center text-xs bg-white p-3 rounded-xl border border-slate-200">
            <div>
              <p className="text-slate-500">Pages</p>
              <p className="font-black text-slate-900">{activeOrder.total_pages}</p>
            </div>
            <div>
              <p className="text-slate-500">Mode</p>
              <p className="font-black text-slate-900">
                {activeOrder.color_mode === 'color' ? 'Color' : 'B&W'}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Copies</p>
              <p className="font-black text-slate-900">{activeOrder.copies}</p>
            </div>
          </div>

          {/* Payment Status Banner */}
          <div
            className={`p-4 rounded-xl border font-bold text-sm text-center ${
              activeOrder.payment_status === 'payment_verified'
                ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                : activeOrder.payment_status === 'rejected'
                ? 'bg-red-50 border-red-300 text-red-800'
                : 'bg-amber-50 border-amber-300 text-amber-900'
            }`}
          >
            {activeOrder.payment_status === 'pending_payment' &&
              (activeOrder.payment_method === 'pay_at_counter'
                ? 'Status: Pending Payment — Kripya counter par paisa dein, shopkeeper confirm karte hi print start hoga.'
                : 'Status: Pending Payment — Niche diye Shop UPI QR par exact amount pay karein.')}
            {activeOrder.payment_status === 'customer_claimed_paid' &&
              'Status: Waiting for Shop Verification — Dukaandar apne UPI app mein payment check karke print shuru karenge.'}
            {activeOrder.payment_status === 'payment_verified' &&
              (activeOrder.print_status === 'authorized_for_print'
                ? 'Payment Verified! Aapka document Print Agent ko bhej diya gaya hai.'
                : 'Payment Verified! Shopkeeper manual approval ke baad print shuru hoga.')}
            {activeOrder.payment_status === 'rejected' &&
              'Payment Rejected — Kripya counter par shopkeeper se sampark karein.'}
          </div>

          {/* Show Shop UPI QR if UPI mode and not yet verified */}
          {activeOrder.payment_method === 'upi_qr' &&
            activeOrder.payment_status !== 'payment_verified' && (
              <div className="bg-white p-5 rounded-xl border border-slate-200 text-center space-y-3">
                <p className="text-xs font-black text-slate-700 uppercase">
                  Scan &amp; Pay Directly to {shop.shop_name}
                </p>
                {shop.upi_qr_image_url ? (
                  <img
                    src={shop.upi_qr_image_url}
                    alt="Shop UPI QR"
                    className="w-52 h-52 mx-auto object-contain rounded-xl border border-slate-200 p-2"
                  />
                ) : (
                  <p className="text-xs text-red-600 font-bold">
                    Shop owner ne abhi QR upload nahi kiya hai. Kripya counter par pay karein.
                  </p>
                )}
                {shop.upi_id && (
                  <p className="text-xs font-bold text-slate-700">
                    UPI ID: <span className="font-mono bg-slate-100 px-2 py-1 rounded">{shop.upi_id}</span>
                  </p>
                )}

                {activeOrder.payment_status === 'pending_payment' && (
                  <div className="pt-3 border-t border-slate-100 space-y-2">
                    <input
                      type="text"
                      placeholder="Optional: Last 4 digits of UPI Ref / UTR"
                      value={utrInput}
                      onChange={(e) => setUtrInput(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs text-center"
                    />
                    <button
                      onClick={handleNotifyShopPaid}
                      className="w-full py-2.5 bg-slate-900 hover:bg-purple-600 text-white font-bold rounded-xl text-xs"
                    >
                      I Have Paid ₹{Number(activeOrder.total_amount).toFixed(2)} (Notify Shopkeeper to Verify)
                    </button>
                    <p className="text-[11px] text-slate-500">
                      Note: Print tabhi start hoga jab shopkeeper apne PhonePe/GPay/Bank app mein payment confirm karenge.
                    </p>
                  </div>
                )}
              </div>
            )}

          <button
            onClick={() => {
              setActiveOrder(null);
              setFile(null);
              setUtrInput('');
            }}
            className="w-full py-2.5 text-xs font-bold text-slate-600 bg-white border border-slate-300 rounded-xl hover:bg-slate-100"
          >
            + Place Another Print Order
          </button>
        </div>
      )}
    </div>
  );
}