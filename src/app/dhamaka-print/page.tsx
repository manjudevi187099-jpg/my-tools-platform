'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { supabase } from '../../lib/supabase';
import { PrintOrder, PrintShop } from '../../types/dhamakaPrint';
import CustomerPaymentScreen from '../../components/dhamaka-print/CustomerPaymentScreen';
import ShopOrderDashboard from '../../components/dhamaka-print/ShopOrderDashboard';
import ShopPaymentSettings from '../../components/dhamaka-print/ShopPaymentSettings';
import ShopRegistrationAndQr from '../../components/dhamaka-print/ShopRegistrationAndQr';

function DhamakaPrintContent() {
  const searchParams = useSearchParams();
  const urlShopCode = searchParams.get('shop');

  const [tab, setTab] = useState<'customer' | 'dashboard' | 'settings' | 'register_qr'>('customer');
  const [shop, setShop] = useState<PrintShop | null>(null);
  const [orders, setOrders] = useState<PrintOrder[]>([]);
  const [loading, setLoading] = useState(true);

  const loadShopAndOrders = useCallback(async (targetCode?: string) => {
    const savedCode = typeof window !== 'undefined' ? localStorage.getItem('dhamaka_active_shop') : null; const codeToLoad = targetCode || urlShopCode || savedCode || 'dhamaka-demo';
    const { data: shopData } = await supabase
      .from('print_shops')
      .select('*')
      .eq('shop_code', codeToLoad)
      .maybeSingle();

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
  }, [urlShopCode]);

  useEffect(() => {
    loadShopAndOrders();
  }, [loadShopAndOrders]);

  useEffect(() => {
    if (tab !== 'dashboard' || !shop?.shop_code) return;
    const timer = setInterval(() => {
      loadShopAndOrders(shop.shop_code);
    }, 3000);
    return () => clearInterval(timer);
  }, [tab, shop?.shop_code, loadShopAndOrders]);

  // Customer landed directly via Shop Counter QR Scan -> clean customer-only view
  const isDirectCustomerQrScan = Boolean(urlShopCode);

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-800">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-40">
        <div className="max-w-6xl mx-auto px-4 min-h-16 py-2 flex flex-wrap items-center justify-between gap-3">
          <Link href="/" className="flex items-center gap-2.5">
            <img src="/logo-icon.png" alt="DhamakaTools" className="w-9 h-9 object-contain" />
            <span className="text-lg font-black text-slate-900">DHAMAKA PRINT</span>{shop && !isDirectCustomerQrScan && (<span className="px-2.5 py-1 rounded-lg bg-purple-100 text-purple-800 text-xs font-black">{shop.shop_code}</span>)}
          </Link>

          {!isDirectCustomerQrScan && (
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'register_qr', label: 'Shop Register / Reprint QR' },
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
          )}
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6 md:py-8">
        {loading ? (
          <div className="text-center py-20 text-sm font-bold text-slate-500">
            Loading Dhamaka Print System...
          </div>
        ) : tab === 'register_qr' && !isDirectCustomerQrScan ? (
          <ShopRegistrationAndQr
            onShopSelected={(selectedShop, nextTab) => {
              if (typeof window !== 'undefined') localStorage.setItem('dhamaka_active_shop', selectedShop.shop_code); setShop(selectedShop);
              loadShopAndOrders(selectedShop.shop_code);
              if (nextTab) setTab(nextTab);
            }}
          />
        ) : !shop ? (
          <div className="p-6 bg-amber-50 border border-amber-300 rounded-2xl text-sm font-bold text-amber-900">
            Shop code <code>{urlShopCode || 'dhamaka-demo'}</code> nahi mila. Kripya Shop Register karein ya sahi QR scan karein.
          </div>
        ) : (
          <>
            {(tab === 'customer' || isDirectCustomerQrScan) && (
              <CustomerPaymentScreen
                shop={shop}
                onOrderCreated={() => loadShopAndOrders(shop.shop_code)}
              />
            )}
            {!isDirectCustomerQrScan && tab === 'dashboard' && (
              <ShopOrderDashboard
                shop={shop}
                orders={orders}
                onRefresh={() => loadShopAndOrders(shop.shop_code)}
              />
            )}
            {!isDirectCustomerQrScan && tab === 'settings' && (
              <ShopPaymentSettings shop={shop} onUpdated={(updated) => setShop(updated)} />
            )}
          </>
        )}
      </main>
    </div>
  );
}

export default function DhamakaPrintPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center text-sm font-bold text-slate-500">
          Loading Dhamaka Print...
        </div>
      }
    >
      <DhamakaPrintContent />
    </Suspense>
  );
}