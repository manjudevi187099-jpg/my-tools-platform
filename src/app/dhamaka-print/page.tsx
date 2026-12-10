'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { supabase } from '../../lib/supabase';
import { PrintOrder, PrintShop } from '../../types/dhamakaPrint';
import CustomerPaymentScreen from '../../components/dhamaka-print/CustomerPaymentScreen';
import ShopOrderDashboard from '../../components/dhamaka-print/ShopOrderDashboard';
import ShopPaymentSettings from '../../components/dhamaka-print/ShopPaymentSettings';

export default function DhamakaPrintPage() {
  const [tab, setTab] = useState<'customer' | 'dashboard' | 'settings'>('customer');
  const [shop, setShop] = useState<PrintShop | null>(null);
  const [orders, setOrders] = useState<PrintOrder[]>([]);
  const [loading, setLoading] = useState(true);

  const loadShopAndOrders = useCallback(async () => {
    const { data: shopData } = await supabase
      .from('print_shops')
      .select('*')
      .eq('shop_code', 'dhamaka-demo')
      .single();

    if (shopData) {
      setShop(shopData as PrintShop);
      const { data: orderData } = await supabase
        .from('print_orders')
        .select('*')
        .eq('shop_id', shopData.id)
        .order('created_at', { ascending: false })
        .limit(50);

      setOrders((orderData as PrintOrder[]) || []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadShopAndOrders();
  }, [loadShopAndOrders]);

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-800">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-40">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <img src="/logo-icon.png" alt="DhamakaTools" className="w-9 h-9 object-contain" />
            <span className="text-lg font-black text-slate-900">DHAMAKA PRINT</span>
          </Link>

          <div className="flex items-center gap-2">
            {(
              [
                { id: 'customer', label: 'Customer Screen' },
                { id: 'dashboard', label: `Shop Dashboard (${orders.length})` },
                { id: 'settings', label: 'Payment Settings' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-black transition-all ${
                  tab === t.id
                    ? 'bg-purple-600 text-white shadow-sm'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-8">
        {loading ? (
          <div className="text-center py-20 text-sm font-bold text-slate-500">
            Loading Dhamaka Print System...
          </div>
        ) : !shop ? (
          <div className="p-6 bg-amber-50 border border-amber-300 rounded-2xl text-sm font-bold text-amber-900">
            Supabase mein <code>print_shops</code> table aur <code>dhamaka-demo</code> row nahi mili. Kripya Step 1 ka SQL pehle Supabase SQL Editor mein run karein.
          </div>
        ) : (
          <>
            {tab === 'customer' && (
              <CustomerPaymentScreen shop={shop} onOrderCreated={loadShopAndOrders} />
            )}
            {tab === 'dashboard' && (
              <ShopOrderDashboard shop={shop} orders={orders} onRefresh={loadShopAndOrders} />
            )}
            {tab === 'settings' && (
              <ShopPaymentSettings shop={shop} onUpdated={(updated) => setShop(updated)} />
            )}
          </>
        )}
      </main>
    </div>
  );
}