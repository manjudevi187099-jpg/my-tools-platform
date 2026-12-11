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

const SAFE_SHOP_COLUMNS =
  'id, shop_code, shop_name, owner_phone, payment_mode_preset, upi_qr_image_url, upi_id, bw_rate_per_page, color_rate_per_page, require_manual_print_approval, gateway_provider, gateway_key_id, gateway_key_secret, gateway_webhook_secret, whatsapp_channel_url, thank_you_message, shop_address, shop_timings';

const SECURITY_QUESTIONS = [
  'Aapke pehle school ka naam kya tha?',
  'Aapke gaon ya shahar ka naam kya hai?',
  'Aapki pasandida jagah kaun si hai?',
  'Aapke bachpan ka nickname kya tha?',
  'Aapki pehli bike ya phone ka naam?',
];

function DhamakaPrintContent() {
  const searchParams = useSearchParams();
  const urlShopCode = searchParams.get('shop');

  const [tab, setTab] = useState<'customer' | 'dashboard' | 'settings' | 'register_qr'>('customer');
  const [shop, setShop] = useState<PrintShop | null>(null);
  const [orders, setOrders] = useState<PrintOrder[]>([]);
  const [loading, setLoading] = useState(true);

  const [isShopLoggedIn, setIsShopLoggedIn] = useState(false);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'setup' | 'forgot_find' | 'forgot_reset'>('login');

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [setupShopCode, setSetupShopCode] = useState('');
  const [setupShopName, setSetupShopName] = useState('');
  const [setupPhone, setSetupPhone] = useState('');
  const [securityQuestion, setSecurityQuestion] = useState(SECURITY_QUESTIONS[0]);
  const [securityAnswer, setSecurityAnswer] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const [authError, setAuthError] = useState<string | null>(null);
  const [authInfo, setAuthInfo] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const isDirectCustomerQrScan = Boolean(urlShopCode);

  useEffect(() => {
    if (typeof window !== 'undefined' && !isDirectCustomerQrScan) {
      const authFlag = localStorage.getItem('dhamaka_shop_logged_in');
      if (authFlag === 'true') setIsShopLoggedIn(true);
    }
  }, [isDirectCustomerQrScan]);

  const loadShopAndOrders = useCallback(async (targetCode?: string) => {
    const savedCode =
      typeof window !== 'undefined' ? localStorage.getItem('dhamaka_active_shop') : null;
    const codeToLoad = targetCode || urlShopCode || savedCode || 'dhamaka-demo';
    const { data: shopData } = await supabase
      .from('print_shops')
      .select(SAFE_SHOP_COLUMNS)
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

  const openLoginModal = () => {
    setAuthMode('login');
    setAuthError(null);
    setAuthInfo(null);
    setPassword('');
    setSecurityAnswer('');
    setNewPassword('');
    setShowLoginModal(true);
  };

  const completeLogin = (loggedShop: PrintShop) => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('dhamaka_active_shop', loggedShop.shop_code);
      localStorage.setItem('dhamaka_shop_logged_in', 'true');
    }
    setShop(loggedShop);
    setIsShopLoggedIn(true);
    setShowLoginModal(false);
    setTab('dashboard');
    loadShopAndOrders(loggedShop.shop_code);
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthInfo(null);
    setAuthBusy(true);
    try {
      const res = await fetch('/api/dhamaka-print/shop-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'login', identifier, password }),
      });
      const json = await res.json();

      if (json.needsPasswordSetup) {
        setSetupShopCode(json.shopCode);
        setSetupShopName(json.shopName || json.shopCode);
        setAuthMode('setup');
        setAuthInfo(
          `Aapki shop (${json.shopCode}) mein abhi Password set nahi hai. Pehli baar apna Password/PIN aur Security Question set karein.`
        );
        return;
      }

      if (!res.ok || !json.shop) {
        setAuthError(json.error || 'Login failed');
        return;
      }

      completeLogin(json.shop as PrintShop);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSetupPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await fetch('/api/dhamaka-print/shop-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'setup_password',
          shopCode: setupShopCode,
          ownerPhone: setupPhone,
          password: newPassword,
          securityQuestion,
          securityAnswer,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.shop) {
        setAuthError(json.error || 'Password setup failed');
        return;
      }
      completeLogin(json.shop as PrintShop);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleFindQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthInfo(null);
    setAuthBusy(true);
    try {
      const res = await fetch('/api/dhamaka-print/shop-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'get_security_question', identifier }),
      });
      const json = await res.json();
      if (json.needsPasswordSetup) {
        setSetupShopCode(json.shopCode);
        setSetupShopName(json.shopName || json.shopCode);
        setAuthMode('setup');
        setAuthInfo('Is shop mein abhi password set nahi hai. Niche set karein.');
        return;
      }
      if (!res.ok) {
        setAuthError(json.error || 'Shop nahi mili.');
        return;
      }
      setSecurityQuestion(json.securityQuestion);
      setSetupShopName(json.shopName || json.shopCode);
      setAuthMode('forgot_reset');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await fetch('/api/dhamaka-print/shop-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'reset_password',
          identifier,
          securityAnswer,
          newPassword,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setAuthError(json.error || 'Reset failed');
        return;
      }
      setAuthMode('login');
      setPassword('');
      setAuthInfo(json.message || 'Password reset ho gaya! Ab login karein.');
    } finally {
      setAuthBusy(false);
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
                      { id: 'register_qr', label: 'My QR Poster' },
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
                  onClick={openLoginModal}
                  className="px-4 py-2 rounded-xl text-xs font-black bg-slate-900 text-white hover:bg-purple-600 transition-all"
                >
                  {String.fromCodePoint(0x1F510)} Shop Login
                </button>
              )}
            </div>
          )}
        </div>
      </header>

      {/* Secure Shopkeeper Auth Modal */}
      {showLoginModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-black text-slate-900">
                {authMode === 'login' && 'Secure Shopkeeper Login'}
                {authMode === 'setup' && 'One-Time Password Setup'}
                {authMode === 'forgot_find' && 'Forgot Password / PIN'}
                {authMode === 'forgot_reset' && 'Reset Password / PIN'}
              </h3>
              <button
                onClick={() => setShowLoginModal(false)}
                className="text-slate-400 hover:text-slate-700 font-bold text-lg"
              >
                X
              </button>
            </div>

            {authInfo && (
              <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800">
                {authInfo}
              </div>
            )}

            {authError && (
              <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-red-700">
                {authError}
              </div>
            )}

            {authMode === 'login' && (
              <form onSubmit={handleLoginSubmit} className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Registered Mobile Number ya Shop Code
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. 7779918941 ya DP-211901"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Shop Password / PIN
                  </label>
                  <input
                    type="password"
                    placeholder="Apna secret Password / PIN daalein"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    Purani shop par pehli baar login kar rahe hain? Password khali chhod kar Login dabayein, setup khul jayega.
                  </p>
                </div>
                <button
                  type="submit"
                  disabled={authBusy}
                  className="w-full py-2.5 bg-purple-600 hover:bg-purple-700 text-white font-black rounded-xl text-sm disabled:opacity-60"
                >
                  {authBusy ? 'Verifying...' : 'Login to Shop Dashboard'}
                </button>
                <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthError(null);
                      setAuthInfo(null);
                      setAuthMode('forgot_find');
                    }}
                    className="font-bold text-slate-600 hover:text-purple-600 hover:underline"
                  >
                    Forgot Password?
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowLoginModal(false);
                      setTab('register_qr');
                    }}
                    className="font-bold text-purple-600 hover:underline"
                  >
                    New Shop Register -&gt;
                  </button>
                </div>
              </form>
            )}

            {authMode === 'setup' && (
              <form onSubmit={handleSetupPassword} className="space-y-3">
                <div className="text-xs font-bold text-purple-800 bg-purple-50 p-2.5 rounded-xl">
                  Shop: {setupShopName} ({setupShopCode})
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Verify Registered Mobile Number *
                  </label>
                  <input
                    type="tel"
                    required
                    placeholder="10-digit registered mobile"
                    value={setupPhone}
                    onChange={(e) => setSetupPhone(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Naya Secret Password / PIN * (Min 4 chars)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={4}
                    placeholder="e.g. 482910 ya apna strong password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Security Question * (Reset ke liye)
                  </label>
                  <select
                    value={securityQuestion}
                    onChange={(e) => setSecurityQuestion(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
                  >
                    {SECURITY_QUESTIONS.map((q) => (
                      <option key={q} value={q}>
                        {q}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Security Answer *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Apna secret jawaab likhein"
                    value={securityAnswer}
                    onChange={(e) => setSecurityAnswer(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={authBusy}
                  className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-xl text-sm disabled:opacity-60"
                >
                  {authBusy ? 'Saving...' : 'Save Password & Login'}
                </button>
              </form>
            )}

            {authMode === 'forgot_find' && (
              <form onSubmit={handleFindQuestion} className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Registered Mobile Number ya Shop Code
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. 7779918941 ya DP-211901"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={authBusy}
                  className="w-full py-2.5 bg-purple-600 hover:bg-purple-700 text-white font-black rounded-xl text-sm"
                >
                  {authBusy ? 'Checking...' : 'Show My Security Question'}
                </button>
                <button
                  type="button"
                  onClick={() => setAuthMode('login')}
                  className="w-full text-xs font-bold text-slate-500 hover:underline"
                >
                  &lt;- Back to Login
                </button>
              </form>
            )}

            {authMode === 'forgot_reset' && (
              <form onSubmit={handleResetPassword} className="space-y-3">
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs">
                  <p className="font-bold text-slate-600">Security Question ({setupShopName}):</p>
                  <p className="font-black text-slate-900 mt-1">{securityQuestion}</p>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Aapka Security Answer *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Registration wala answer daalein"
                    value={securityAnswer}
                    onChange={(e) => setSecurityAnswer(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Naya Password / PIN * (Min 4 chars)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={4}
                    placeholder="Naya secret password daalein"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={authBusy}
                  className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-xl text-sm"
                >
                  {authBusy ? 'Resetting...' : 'Reset Password / PIN'}
                </button>
              </form>
            )}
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
            isShopLoggedIn={isShopLoggedIn}
            activeShop={shop}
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