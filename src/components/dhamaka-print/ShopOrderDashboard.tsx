'use client';

import React, { useState } from 'react';
import { PrintOrder, PrintShop } from '../../types/dhamakaPrint';
import { printCleanA4Pages } from '../../utils/a4ExportEngine';

interface Props {
  shop: PrintShop;
  orders: PrintOrder[];
  onRefresh: () => void;
}

/**
 * Triggers direct A4 printing for both uploaded A4 JPEGs and PDFs.
 */
async function triggerOrderPrint(order: PrintOrder): Promise<{ ok: boolean; error?: string }> {
  if (!order.document_url) {
    return {
      ok: false,
      error:
        'Is purane order mein document file save nahi hui thi (Storage bucket missing tha). Naya test order upload karein.',
    };
  }

  const isPdf =
    order.document_name.toLowerCase().endsWith('.pdf') ||
    order.document_url.toLowerCase().includes('.pdf');

  try {
    if (isPdf) {
      // Fetch PDF as local Blob so browser allows instant iframe printing without CORS block
      const res = await fetch(order.document_url);
      if (!res.ok) throw new Error('PDF download failed');
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);

      const oldFrame = document.getElementById('dhamaka-pdf-print-frame');
      if (oldFrame) oldFrame.remove();

      const iframe = document.createElement('iframe');
      iframe.id = 'dhamaka-pdf-print-frame';
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      iframe.src = blobUrl;
      document.body.appendChild(iframe);

      iframe.onload = () => {
        setTimeout(() => {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
          setTimeout(() => {
            URL.revokeObjectURL(blobUrl);
            iframe.remove();
          }, 5000);
        }, 300);
      };
      return { ok: true };
    }

    // For A4 JPEG / PNG: repeat page according to customer's requested copies
    const copyCount = Math.max(1, Math.min(50, order.copies || 1));
    const pagesToPrint = Array.from({ length: copyCount }, () => order.document_url as string);
    printCleanA4Pages(pagesToPrint, 'portrait');
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Print start karne mein problem aayi.' };
  }
}

export default function ShopOrderDashboard({ shop, orders, onRefresh }: Props) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [refMap, setRefMap] = useState<Record<string, string>>({});
  const [alertMsg, setAlertMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleAction = async (
    order: PrintOrder,
    action: 'confirm_payment' | 'approve_print' | 'reject_payment'
  ) => {
    setBusyId(order.id);
    setAlertMsg(null);
    setErrorMsg(null);

    try {
      const res = await fetch('/api/dhamaka-print/verify-payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: order.id,
          shopId: shop.id,
          action,
          transactionRef: refMap[order.id] || undefined,
          verifiedBy: shop.shop_name,
        }),
      });
      const json = await res.json();

      if (!res.ok) {
        setErrorMsg(json.error || 'Action failed');
        return;
      }

      const updatedOrder: PrintOrder = json.order || order;
      onRefresh();

      // Auto-trigger print immediately once authorized_for_print!
      if (
        (action === 'confirm_payment' && updatedOrder.print_status === 'authorized_for_print') ||
        action === 'approve_print'
      ) {
        setAlertMsg(`Payment Verified (${order.order_code})! Print shuru ho raha hai...`);
        const printRes = await triggerOrderPrint(updatedOrder);
        if (!printRes.ok && printRes.error) {
          setErrorMsg(printRes.error);
        }
      } else if (action === 'confirm_payment') {
        setAlertMsg(
          'Payment Verified! Manual approval ON hai — print shuru karne ke liye "Approve & Print" dabayein.'
        );
      } else {
        setAlertMsg('Order rejected & document auto-deleted.');
        fetch('/api/dhamaka-print/agent/jobs', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: order.id, shopId: shop.id }),
        }).catch(() => {});
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Network error');
    } finally {
      setBusyId(null);
    }
  };

  const handleManualPrint = async (order: PrintOrder) => {
    setAlertMsg(null);
    setErrorMsg(null);
    const res = await triggerOrderPrint(order);
    if (!res.ok && res.error) {
      setErrorMsg(res.error);
    } else {
      setAlertMsg(`Order ${order.order_code} printer par bhej diya gaya hai.`);
    }
  };

  const handleDeleteDocument = async (orderId: string) => {
    setBusyId(orderId);
    setAlertMsg(null);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/dhamaka-print/agent/jobs', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId, shopId: shop.id }),
      });
      const json = await res.json();
      if (res.ok) {
        setAlertMsg(json.message);
        onRefresh();
      } else {
        setErrorMsg(json.error || 'Delete failed');
      }
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <h2 className="text-xl font-black text-slate-900">
            Shop Print Orders &amp; Payment Verification
          </h2>
          <p className="text-xs text-slate-500">
            Security Rule: UPI QR orders mein apne PhonePe / GPay / Paytm app mein payment check karke hi &ldquo;Payment Received &amp; Print&rdquo; dabayein.
          </p>
        </div>
        <button
          onClick={onRefresh}
          className="px-4 py-2 text-xs font-bold bg-slate-100 hover:bg-slate-200 rounded-xl"
        >
          ↻ Refresh Orders
        </button>
      </div>

      {alertMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800">
          {alertMsg}
        </div>
      )}

      {errorMsg && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-red-700">
          ⚠ {errorMsg}
        </div>
      )}

      {orders.length === 0 ? (
        <div className="py-12 text-center text-sm text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-200">
          Abhi koi print order nahi aaya hai. Customer Screen se naya order create karein.
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => {
            const isVerified = order.payment_status === 'payment_verified';
            const isRejected = order.payment_status === 'rejected';
            const isBusy = busyId === order.id;

            return (
              <div
                key={order.id}
                className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                {/* Order Details */}
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-black text-sm text-slate-900">{order.order_code}</span>
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-200 text-slate-800 uppercase">
                      {order.payment_method.replace(/_/g, ' ')}
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-black ${
                        isVerified
                          ? 'bg-emerald-100 text-emerald-800'
                          : order.payment_status === 'customer_claimed_paid'
                          ? 'bg-amber-100 text-amber-900'
                          : isRejected
                          ? 'bg-red-100 text-red-700'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {order.payment_status === 'customer_claimed_paid'
                        ? 'Customer Clicked Paid (Verify in UPI App!)'
                        : order.payment_status.replace(/_/g, ' ').toUpperCase()}
                    </span>
                  </div>

                  <p className="text-sm font-bold text-slate-800">
                    {order.customer_name} • {order.document_name}
                  </p>
                  <p className="text-xs text-slate-600">
                    {order.total_pages} Pages × {order.copies} Copies (
                    {order.color_mode === 'color' ? 'Color' : 'B&W'}) •{' '}
                    <strong className="text-purple-700 text-sm">
                      ₹{Number(order.total_amount).toFixed(2)}
                    </strong>
                  </p>

                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                    <span>
                      Print Status: <strong className="text-slate-800">{order.print_status}</strong>
                    </span>
                    {order.transaction_ref && <span>Ref: {order.transaction_ref}</span>}
                    {order.document_deleted_at ? (
                      <span className="text-emerald-700 font-bold">
                        ✓ Document Deleted (Payment Record Saved)
                      </span>
                    ) : order.document_url ? (
                      <a
                        href={order.document_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-purple-600 font-bold hover:underline"
                      >
                        👁 View Document
                      </a>
                    ) : (
                      <span className="text-red-600 font-bold">
                        ⚠ File missing (Storage bucket setup se pehle ka order)
                      </span>
                    )}
                  </div>
                </div>

                {/* Action Controls */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                  {!isVerified && !isRejected && (
                    <>
                      <input
                        type="text"
                        placeholder="UTR / Cash Note (Optional)"
                        value={refMap[order.id] ?? order.transaction_ref ?? ''}
                        onChange={(e) => setRefMap({ ...refMap, [order.id]: e.target.value })}
                        className="px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white w-full sm:w-40"
                      />
                      <button
                        onClick={() => handleAction(order, 'confirm_payment')}
                        disabled={isBusy}
                        className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-xl text-xs shadow-sm disabled:opacity-50"
                      >
                        {isBusy ? 'Verifying...' : '✓ Payment Received & Print'}
                      </button>
                      <button
                        onClick={() => handleAction(order, 'reject_payment')}
                        disabled={isBusy}
                        className="px-3 py-2.5 bg-red-50 hover:bg-red-100 text-red-700 font-bold rounded-xl text-xs border border-red-200"
                      >
                        Reject
                      </button>
                    </>
                  )}

                  {isVerified && order.print_status === 'waiting_manual_approval' && (
                    <button
                      onClick={() => handleAction(order, 'approve_print')}
                      disabled={isBusy}
                      className="px-4 py-2.5 bg-purple-600 hover:bg-purple-700 text-white font-black rounded-xl text-xs"
                    >
                      Approve &amp; Print Now
                    </button>
                  )}

                  {isVerified && !order.document_deleted_at && order.document_url && (
                    <button
                      onClick={() => handleManualPrint(order)}
                      className="px-4 py-2.5 bg-amber-400 hover:bg-amber-300 text-slate-950 font-black rounded-xl text-xs shadow-sm"
                    >
                      🖨 Print A4
                    </button>
                  )}

                  {!order.document_deleted_at && (
                    <button
                      onClick={() => handleDeleteDocument(order.id)}
                      disabled={isBusy}
                      className="px-3 py-2.5 bg-white hover:bg-slate-100 text-slate-700 font-bold rounded-xl text-xs border border-slate-300"
                      title="Delete customer file while keeping payment record"
                    >
                      Delete Doc
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}