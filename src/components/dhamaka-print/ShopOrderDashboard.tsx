'use client';

import React, { useState } from 'react';
import { PrintOrder, PrintShop } from '../../types/dhamakaPrint';

interface Props {
  shop: PrintShop;
  orders: PrintOrder[];
  onRefresh: () => void;
}

export default function ShopOrderDashboard({ shop, orders, onRefresh }: Props) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [refMap, setRefMap] = useState<Record<string, string>>({});
  const [alertMsg, setAlertMsg] = useState<string | null>(null);

  const handleAction = async (
    orderId: string,
    action: 'confirm_payment' | 'approve_print' | 'reject_payment'
  ) => {
    setBusyId(orderId);
    setAlertMsg(null);
    try {
      const res = await fetch('/api/dhamaka-print/verify-payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId,
          shopId: shop.id,
          action,
          transactionRef: refMap[orderId] || undefined,
          verifiedBy: shop.shop_name,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setAlertMsg(json.error || 'Action failed');
      } else {
        setAlertMsg(
          action === 'confirm_payment'
            ? 'Payment Verified! Authorized print job Print Agent queue mein bhej diya gaya hai.'
            : action === 'approve_print'
            ? 'Print approved and sent to Print Agent!'
            : 'Order marked rejected.'
        );
        onRefresh();
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteDocument = async (orderId: string) => {
    setBusyId(orderId);
    setAlertMsg(null);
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
        setAlertMsg(json.error || 'Delete failed');
      }
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <h2 className="text-xl font-black text-slate-900">Shop Print Orders &amp; Payment Verification</h2>
          <p className="text-xs text-slate-500">
            Security Rule: UPI QR orders mein hamesha apne PhonePe / GPay / Paytm / Bank app mein real credit check karke hi &ldquo;Payment Received&rdquo; dabayein.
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

      {orders.length === 0 ? (
        <div className="py-12 text-center text-sm text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-200">
          Abhi koi print order nahi aaya hai. Customer tab se test order create karein.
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
                    {order.total_pages} Pages × {order.copies} Copies ({order.color_mode === 'color' ? 'Color' : 'B&W'}) •{' '}
                    <strong className="text-purple-700 text-sm">₹{Number(order.total_amount).toFixed(2)}</strong>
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
                    ) : (
                      order.document_url && (
                        <a
                          href={order.document_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-purple-600 font-bold hover:underline"
                        >
                          View Document
                        </a>
                      )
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
                        onClick={() => handleAction(order.id, 'confirm_payment')}
                        disabled={isBusy}
                        className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-xl text-xs shadow-sm disabled:opacity-50"
                      >
                        {isBusy ? 'Verifying...' : '✓ Payment Received'}
                      </button>
                      <button
                        onClick={() => handleAction(order.id, 'reject_payment')}
                        disabled={isBusy}
                        className="px-3 py-2.5 bg-red-50 hover:bg-red-100 text-red-700 font-bold rounded-xl text-xs border border-red-200"
                      >
                        Reject
                      </button>
                    </>
                  )}

                  {isVerified && order.print_status === 'waiting_manual_approval' && (
                    <button
                      onClick={() => handleAction(order.id, 'approve_print')}
                      disabled={isBusy}
                      className="px-4 py-2.5 bg-purple-600 hover:bg-purple-700 text-white font-black rounded-xl text-xs"
                    >
                      Approve &amp; Start Print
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