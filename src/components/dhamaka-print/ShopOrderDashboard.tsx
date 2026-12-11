'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PrintOrder, PrintShop } from '../../types/dhamakaPrint';
import { printCleanA4Pages } from '../../utils/a4ExportEngine';

interface Props {
  shop: PrintShop;
  orders: PrintOrder[];
  onRefresh: () => void;
}

function playOrderAlertBeep() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(1174.66, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.16, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.38);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.38);
  } catch {
    // Ignore autoplay restriction before first user interaction
  }
}

function formatOrderTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return iso;
  }
}

function isSameLocalDay(iso: string): boolean {
  const d = new Date(iso);
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

async function triggerOrderPrint(order: PrintOrder): Promise<{ ok: boolean; error?: string }> {
  if (!order.document_url) {
    return {
      ok: false,
      error: 'Is order mein document file available nahi hai ya pehle delete ho chuki hai.',
    };
  }

  const isPdf =
    order.document_name.toLowerCase().endsWith('.pdf') ||
    order.document_url.toLowerCase().includes('.pdf');

  try {
    if (isPdf) {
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

  const [filterStatus, setFilterStatus] = useState<'all' | 'pending' | 'verified' | 'rejected'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const seenIdsRef = useRef<Set<string> | null>(null);

  // Play beep alert whenever a new pending order arrives via 3-sec auto-refresh
  useEffect(() => {
    const currentIds = new Set(orders.map((o) => o.id));
    if (seenIdsRef.current === null) {
      seenIdsRef.current = currentIds;
      return;
    }

    const hasNewPending = orders.some(
      (o) =>
        !seenIdsRef.current?.has(o.id) &&
        (o.payment_status === 'pending_payment' || o.payment_status === 'customer_claimed_paid')
    );

    if (hasNewPending && soundEnabled) {
      playOrderAlertBeep();
    }
    seenIdsRef.current = currentIds;
  }, [orders, soundEnabled]);

  // Live Cyber Cafe Analytics
  const stats = useMemo(() => {
    let todayRevenue = 0;
    let todayUpi = 0;
    let todayCash = 0;
    let todayPages = 0;
    let todayOrders = 0;
    let pendingCount = 0;
    let totalVerifiedRevenue = 0;

    for (const o of orders) {
      const amt = Number(o.total_amount) || 0;
      const isPending =
        o.payment_status === 'pending_payment' || o.payment_status === 'customer_claimed_paid';
      const isPaid = o.payment_status === 'payment_verified';

      if (isPending) pendingCount += 1;
      if (isPaid) {
        totalVerifiedRevenue += amt;
        if (isSameLocalDay(o.created_at)) {
          todayRevenue += amt;
          todayOrders += 1;
          todayPages += (Number(o.total_pages) || 1) * (Number(o.copies) || 1);
          if (o.payment_method === 'pay_at_counter') {
            todayCash += amt;
          } else {
            todayUpi += amt;
          }
        }
      }
    }

    return {
      todayRevenue,
      todayUpi,
      todayCash,
      todayPages,
      todayOrders,
      pendingCount,
      totalVerifiedRevenue,
    };
  }, [orders]);

  // Filtered & Searched Orders
  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((o) => {
      const isPending =
        o.payment_status === 'pending_payment' || o.payment_status === 'customer_claimed_paid';
      if (filterStatus === 'pending' && !isPending) return false;
      if (filterStatus === 'verified' && o.payment_status !== 'payment_verified') return false;
      if (filterStatus === 'rejected' && o.payment_status !== 'rejected') return false;

      if (q) {
        const hay = `${o.order_code} ${o.customer_name} ${o.document_name} ${o.transaction_ref || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [orders, filterStatus, searchQuery]);

  const handleExportCsv = () => {
    const headers = [
      'Order Code',
      'Date & Time',
      'Customer Name',
      'Document',
      'Pages',
      'Copies',
      'Color Mode',
      'Payment Method',
      'Amount (INR)',
      'Payment Status',
      'Print Status',
      'Transaction Ref',
    ];
    const escapeCsv = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rows = filteredOrders.map((o) => [
      o.order_code,
      formatOrderTime(o.created_at),
      o.customer_name,
      o.document_name,
      o.total_pages,
      o.copies,
      o.color_mode.toUpperCase(),
      o.payment_method,
      Number(o.total_amount).toFixed(2),
      o.payment_status,
      o.print_status,
      o.transaction_ref || '',
    ]);

    const csv = [headers.map(escapeCsv).join(','), ...rows.map((r) => r.map(escapeCsv).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${shop.shop_code}_Orders_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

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

      const updatedOrder: PrintOrder = { ...order, ...(json.order || {}) };
      onRefresh();

      if (
        (action === 'confirm_payment' && updatedOrder.print_status === 'authorized_for_print') ||
        action === 'approve_print'
      ) {
        fetch('http://127.0.0.1:4545/trigger', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            shopId: shop.id,
            shopCode: shop.shop_code,
            job: updatedOrder,
          }),
        }).catch(() => {});

        setAlertMsg(`Payment Verified (${order.order_code})! Instant Print Agent par bhej diya gaya hai.`);
      } else if (action === 'confirm_payment') {
        setAlertMsg(
          'Payment Verified! Manual approval ON hai - print shuru karne ke liye "Approve & Print" dabayein.'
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
      setAlertMsg(`Order ${order.order_code} browser print par bhej diya gaya hai.`);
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
    <div className="space-y-5">
      {/* Top Cyber Cafe Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
          <p className="text-[11px] font-bold text-slate-500 uppercase">Today&apos;s Earning</p>
          <p className="text-2xl font-black text-emerald-700 mt-1">
            &#8377;{stats.todayRevenue.toFixed(2)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            Cash: &#8377;{stats.todayCash.toFixed(0)} &bull; UPI: &#8377;{stats.todayUpi.toFixed(0)}
          </p>
        </div>

        <div
          onClick={() => setFilterStatus('pending')}
          className={`cursor-pointer border rounded-2xl p-4 shadow-sm transition-all ${
            stats.pendingCount > 0
              ? 'bg-amber-50 border-amber-300'
              : 'bg-white border-slate-200'
          }`}
        >
          <p className="text-[11px] font-bold text-slate-600 uppercase">Pending Approval</p>
          <p
            className={`text-2xl font-black mt-1 ${
              stats.pendingCount > 0 ? 'text-amber-700' : 'text-slate-900'
            }`}
          >
            {stats.pendingCount}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            {stats.pendingCount > 0 ? 'Click karke turant verify karein' : 'Sab clear hai'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
          <p className="text-[11px] font-bold text-slate-500 uppercase">Printed Today</p>
          <p className="text-2xl font-black text-purple-700 mt-1">{stats.todayPages} Pages</p>
          <p className="text-[11px] text-slate-500 mt-1">{stats.todayOrders} verified orders</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
          <p className="text-[11px] font-bold text-slate-500 uppercase">Recent Total Sale</p>
          <p className="text-2xl font-black text-slate-900 mt-1">
            &#8377;{stats.totalVerifiedRevenue.toFixed(2)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Last {orders.length} records</p>
        </div>
      </div>

      {/* Main Orders Panel */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-xl font-black text-slate-900">
              {shop.shop_name} &mdash; Live Print Queue
            </h2>
            <p className="text-xs text-slate-500">
              Auto-refresh har 3 sec mein ON hai. UPI orders mein apne UPI app mein paisa check karke hi &ldquo;Payment Received &amp; Print&rdquo; dabayein.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => {
                const next = !soundEnabled;
                setSoundEnabled(next);
                if (next) playOrderAlertBeep();
              }}
              className={`px-3.5 py-2 text-xs font-bold rounded-xl border ${
                soundEnabled
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-slate-100 text-slate-600 border-slate-200'
              }`}
              title="New order aane par sound alert"
            >
              {soundEnabled ? 'Sound Alert: ON' : 'Sound Alert: OFF'}
            </button>
            <a
              href="https://drive.google.com/uc?export=download&id=14RXYCOoDJnPKrcvkGUPE7LAnmtai59xQ"
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-2 text-xs font-black bg-purple-600 hover:bg-purple-700 text-white rounded-xl shadow-sm"
              title="Windows PC ke liye Auto-Print Desktop Software (.exe) download karein"
            >
              Download Print Software (.exe)
            </a>
            <button
              onClick={handleExportCsv}
              className="px-3.5 py-2 text-xs font-bold bg-slate-900 hover:bg-purple-600 text-white rounded-xl"
            >
              Export Excel (CSV)
            </button>
            <button
              onClick={onRefresh}
              className="px-3.5 py-2 text-xs font-bold bg-slate-100 hover:bg-slate-200 rounded-xl"
            >
              &#8635; Refresh
            </button>
          </div>
        </div>

        {/* Filter Chips & Search Bar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'all', label: `All (${orders.length})` },
                { id: 'pending', label: `Pending (${stats.pendingCount})` },
                { id: 'verified', label: 'Verified / Printed' },
                { id: 'rejected', label: 'Rejected' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                onClick={() => setFilterStatus(f.id)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition-all ${
                  filterStatus === f.id
                    ? 'bg-purple-600 text-white shadow-sm'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <input
            type="text"
            placeholder="Search Order ID, Name ya File..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full md:w-64 px-3.5 py-2 border border-slate-300 rounded-xl text-xs bg-white"
          />
        </div>

        {alertMsg && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800">
            {alertMsg}
          </div>
        )}

        {errorMsg && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-red-700">
            ! {errorMsg}
          </div>
        )}

        {filteredOrders.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-200">
            Is filter mein koi print order nahi mila.
          </div>
        ) : (
          <div className="space-y-4">
            {filteredOrders.map((order) => {
              const isVerified = order.payment_status === 'payment_verified';
              const isRejected = order.payment_status === 'rejected';
              const isBusy = busyId === order.id;

              return (
                <div
                  key={order.id}
                  className={`p-4 rounded-2xl border flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
                    !isVerified && !isRejected
                      ? 'border-amber-300 bg-amber-50/40'
                      : 'border-slate-200 bg-slate-50/70'
                  }`}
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
                      <span className="text-[11px] font-semibold text-slate-500">
                        {formatOrderTime(order.created_at)}
                      </span>
                    </div>

                    <p className="text-sm font-bold text-slate-800">
                      {order.customer_name} &bull; {order.document_name}
                    </p>
                    <p className="text-xs text-slate-600">
                      {order.total_pages} Pages &times; {order.copies} Copies (
                      {order.color_mode === 'color' ? 'Color' : 'B&W'}) &bull;{' '}
                      <strong className="text-purple-700 text-sm">
                        &#8377;{Number(order.total_amount).toFixed(2)}
                      </strong>
                    </p>

                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                      <span>
                        Print Status:{' '}
                        <strong className="text-slate-800">{order.print_status}</strong>
                      </span>
                      {order.transaction_ref && <span>Ref: {order.transaction_ref}</span>}
                      {order.document_deleted_at ? (
                        <span className="text-emerald-700 font-bold">
                          &#10003; Document Deleted (Payment Record Saved)
                        </span>
                      ) : order.document_url ? (
                        <a
                          href={order.document_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-purple-600 font-bold hover:underline"
                        >
                          View Document
                        </a>
                      ) : (
                        <span className="text-red-600 font-bold">File unavailable</span>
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
                          {isBusy ? 'Verifying...' : 'Payment Received & Print'}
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
                        Print A4 (Backup)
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
    </div>
  );
}