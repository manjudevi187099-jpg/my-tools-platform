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

  const [isShopLoggedIn, setIsShopLoggedIn] = useState(false);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [loginCode, setLoginCode] = useState('');
  const [loginPhone, setLoginPhone] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginBusy, setLoginBusy] = useState(false);

  const isDirectCustomerQrScan = Boolean(urlShopCode);

  useEffect(() => {
    if (typeof window !== 'undefined' && !isDirectCustomerQrScan) {
      const authFlag = localStorage.getItem('dhamaka_shop_logged_in');
      if (authFlag === 'true') setIsShopLoggedIn(true);
    }
  }, [isDirectCustomerQrScan]);

  const loadShopAndOrders = useCallback(async (targetCode?: string) => {
    const savedCode = typeof window !== 'undefined' ? localStorage.getItem('dhamaka_active_shop') : null;
    const codeToLoad = targetCode || urlShopCode || savedCode || 'dhamaka-demo';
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
    if (tab !== 'dashboard' || !shop?.shop_code || !isShopLoggedIn) return;
    const timer = setInterval(() => {
      loadShopAndOrders(shop.shop_code);
    }, 3000);
    return () => clearInterval(timer);
  }, [tab, shop?.shop_code, isShopLoggedIn, loadShopAndOrders]);

  const handleShopLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoginBusy(true);
    try {
      const cleanCode = loginCode.trim().toUpperCase();
      const cleanPhone = loginPhone.replace(/\D/g, '').slice(-10);
      const { data } = await supabase
        .from('print_shops')
        .select('*')
        .eq('shop_code', cleanCode)
        .maybeSingle();

      if (!data) {
        setLoginError('Shop Code nahi mila. Sahi Shop Code daalein (e.g. DP-211901).');
        return;
      }
      const dbPhone = String(data.owner_phone || '').replace(/\D/g, '').slice(-10);
      if (dbPhone && cleanPhone !== dbPhone) {
        setLoginError('Registered Mobile Number match nahi hua.');
        return;
      }

      if (typeof window !== 'undefined') {
        localStorage.setItem('dhamaka_active_shop', data.shop_code);
        localStorage.setItem('dhamaka_shop_logged_in', 'true');
      }
      setShop(data as PrintShop);
      setIsShopLoggedIn(true);
      setShowLoginModal(false);
      setTab('dashboard');
      loadShopAndOrders(data.shop_code);
    } finally {
      setLoginBusy(false);
    }
  };

  const handleLogout = () => {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('dhamaka_shop_logged_in');
    }
    setIsShopLoggedIn(false);
    setTab('customer');
  };

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-800">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-40">
        <div className="max-w-6xl mx-auto px-4 min-h-16 py-2 flex flex-wrap items-center justify-between gap-3">
          <Link href="/" className="flex items-center gap-2.5">
            <img src="/logo-icon.png" alt="DhamakaTools" className="w-9 h-9 object-contain" />
            <span className="text-lg font-black text-slate-900">DHAMAKA PRINT</span>
            {shop && isShopLoggedIn && !isDirectCustomerQrScan && (
              <span className="px-2.5 py-1 rounded-lg bg-purple-100 text-purple-800 text-xs font-black">
                {shop.shop_code}
              </span>
            )}
          </Link>

          {!isDirectCustomerQrScan && (
            <div className="flex flex-wrap items-center gap-2">
              {isShopLoggedIn ? (
                <>
                  {(
                    [
                      { id: 'dashboard', label: `Shop Dashboard (${orders.length})` },
                      { id: 'settings', label: 'Shop Settings' },
                      { id: 'register_qr', label: 'Reprint QR' },
                      { id: 'customer', label: 'Customer Screen' },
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
                  <button
                    onClick={handleLogout}
                    className="px-3 py-2 rounded-xl text-xs font-bold bg-red-50 text-red-700 hover:bg-red-100 border border-red-200"
                  >
                    Logout
                  </button>
                </>
              ) : (
                <button
                  onClick={() => {
                    setLoginError(null);
                    setShowLoginModal(true);
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-black bg-slate-900 text-white hover:bg-purple-600 transition-all"
                >
                  {String.fromCodePoint(0x1F510)} Shop Login
                </button>
              )}
            </div>
          )}
        </div>
      </header>

      {/* Shop Login Modal */}
      {showLoginModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-black text-slate-900">Shopkeeper Login</h3>
              <button
                onClick={() => setShowLoginModal(false)}
                className="text-slate-400 hover:text-slate-700 font-bold text-lg"
              >
                X
              </button>
            </div>
            <form onSubmit={handleShopLogin} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Shop Code</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. DP-211901"
                  value={loginCode}
                  onChange={(e) => setLoginCode(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm uppercase"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Registered Mobile Number</label>
                <input
                  type="tel"
                  required
                  placeholder="10-digit mobile number"
                  value={loginPhone}
                  onChange={(e) => setLoginPhone(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm"
                />
              </div>
              {loginError && (
                <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-red-700">
                  {loginError}
                </div>
              )}
              <button
                type="submit"
                disabled={loginBusy}
                className="w-full py-2.5 bg-purple-600 hover:bg-purple-700 text-white font-black rounded-xl text-sm disabled:opacity-60"
              >
                {loginBusy ? 'Verifying...' : 'Login to Shop Dashboard'}
              </button>
            </form>
            <div className="pt-2 border-t border-slate-100 text-center">
              <button
                type="button"
                onClick={() => {
                  setShowLoginModal(false);
                  setTab('register_qr');
                }}
                className="text-xs font-bold text-purple-600 hover:underline"
              >
                Nayi Shop Register karni hai? Yahan click karein -&gt;
              </button>
            </div>
          </div>
        </div>
      )}

      <main className="max-w-6xl mx-auto px-4 py-6 md:py-8">
        {loading ? (
          <div className="text-center py-20 text-sm font-bold text-slate-500">
            Loading Dhamaka Print System...
          </div>
        ) : tab === 'register_qr' && !isDirectCustomerQrScan ? (
          <ShopRegistrationAndQr
            onShopSelected={(selectedShop, nextTab) => {
              if (typeof window !== 'undefined') {
                localStorage.setItem('dhamaka_active_shop', selectedShop.shop_code);
                localStorage.setItem('dhamaka_shop_logged_in', 'true');
              }
              setShop(selectedShop);
              setIsShopLoggedIn(true);
              loadShopAndOrders(selectedShop.shop_code);
              if (nextTab) setTab(nextTab);
            }}
          />
        ) : !shop ? (
          <div className="p-6 bg-amber-50 border border-amber-300 rounded-2xl text-sm font-bold text-amber-900">
            Shop code <code>{urlShopCode || 'dhamaka-demo'}</code> nahi mila. Kripya Shop Login karein ya sahi QR scan karein.
          </div>
        ) : (
          <>
            {(tab === 'customer' || isDirectCustomerQrScan || !isShopLoggedIn) && (
              <CustomerPaymentScreen
                shop={shop}
                onOrderCreated={() => loadShopAndOrders(shop.shop_code)}
              />
            )}
            {!isDirectCustomerQrScan && isShopLoggedIn && tab === 'dashboard' && (
              <ShopOrderDashboard
                shop={shop}
                orders={orders}
                onRefresh={() => loadShopAndOrders(shop.shop_code)}
              />
            )}
            {!isDirectCustomerQrScan && isShopLoggedIn && tab === 'settings' && (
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