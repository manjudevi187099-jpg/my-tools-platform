'use client';

import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { supabase } from '../../lib/supabase';
import { PrintShop } from '../../types/dhamakaPrint';

interface Props {
  onShopSelected: (shop: PrintShop, goToTab?: 'dashboard' | 'settings' | 'customer') => void;
}

function generateUniqueShopCode(): string {
  const num = Math.floor(100000 + Math.random() * 900000);
  return `DP-${num}`;
}

export default function ShopRegistrationAndQr({ onShopSelected }: Props) {
  const [subMode, setSubMode] = useState<'register' | 'reprint'>('register');

  // Registration Form State
  const [shopName, setShopName] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [upiId, setUpiId] = useState('');
  const [bwRate, setBwRate] = useState<number>(2);
  const [colorRate, setColorRate] = useState<number>(10);
  const [submitting, setSubmitting] = useState(false);

  // Reprint / Lookup State
  const [lookupInput, setLookupInput] = useState('');
  const [searching, setSearching] = useState(false);

  // Active Shop & Generated QR Poster State
  const [foundShop, setFoundShop] = useState<PrintShop | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [shopPrintUrl, setShopPrintUrl] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const posterCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Generate high-res QR & Printable A4 Standee Poster whenever foundShop updates
  useEffect(() => {
    if (!foundShop) return;
    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'https://dhamakatools.com';
    const url = `${origin}/dhamaka-print?shop=${encodeURIComponent(foundShop.shop_code)}`;
    setShopPrintUrl(url);

    QRCode.toDataURL(url, {
      width: 600,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
      errorCorrectionLevel: 'H',
    }).then((dataUrl) => {
      setQrDataUrl(dataUrl);
      drawStandeePoster(foundShop, dataUrl, url);
    });
  }, [foundShop]);

  const drawStandeePoster = (shop: PrintShop, qrImgUrl: string, targetUrl: string) => {
    const canvas = posterCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // A4 Aspect Ratio Poster (1240 x 1754 px -> 150 DPI crisp standee)
    canvas.width = 1240;
    canvas.height = 1754;

    // White background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Top Purple Header Banner
    ctx.fillStyle = '#6d28d9';
    ctx.fillRect(0, 0, canvas.width, 320);

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.font = 'bold 42px sans-serif';
    ctx.fillText('DHAMAKA PRINT • SELF-SERVICE', canvas.width / 2, 105);

    ctx.font = 'bold 64px sans-serif';
    ctx.fillText(shop.shop_name.slice(0, 28).toUpperCase(), canvas.width / 2, 200);

    ctx.font = 'bold 34px sans-serif';
    ctx.fillStyle = '#fde047';
    ctx.fillText('SCAN QR → UPLOAD DOCUMENT → PAY → PRINT', canvas.width / 2, 275);

    // QR Code Frame Box
    const qrSize = 720;
    const qrX = (canvas.width - qrSize) / 2;
    const qrY = 390;

    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = '#6d28d9';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.roundRect(qrX - 35, qrY - 35, qrSize + 70, qrSize + 70, 36);
    ctx.fill();
    ctx.stroke();

    const qrImg = new Image();
    qrImg.onload = () => {
      ctx.drawImage(qrImg, qrX, qrY, qrSize, qrSize);

      // Unique Shop Code & Mobile Info
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 54px sans-serif';
      ctx.fillText(`SHOP ID: ${shop.shop_code}`, canvas.width / 2, 1255);

      ctx.fillStyle = '#475569';
      ctx.font = 'bold 36px sans-serif';
      ctx.fillText(
        `B&W: ₹${shop.bw_rate_per_page}/Page   |   Color: ₹${shop.color_rate_per_page}/Page`,
        canvas.width / 2,
        1335
      );

      // Instructions Box
      ctx.fillStyle = '#f1f5f9';
      ctx.beginPath();
      ctx.roundRect(100, 1400, canvas.width - 200, 210, 24);
      ctx.fill();

      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 32px sans-serif';
      ctx.fillText('1. Mobile se QR Scan karein (No App Needed)', canvas.width / 2, 1460);
      ctx.fillText('2. PDF / Photo / Aadhaar Front-Back Upload karein', canvas.width / 2, 1515);
      ctx.fillText('3. UPI QR ya Counter par Cash dekar Print lein', canvas.width / 2, 1570);

      // Footer
      ctx.fillStyle = '#64748b';
      ctx.font = '26px sans-serif';
      ctx.fillText(
        `Powered by DhamakaTools.com  •  ${shop.owner_phone ? `Shop Mob: ${shop.owner_phone}` : targetUrl}`,
        canvas.width / 2,
        1690
      );
    };
    qrImg.src = qrImgUrl;
  };

  // Register New Cyber Cafe / Printing Shop
  const handleRegisterShop = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const cleanPhone = ownerPhone.replace(/\D/g, '');
    if (!shopName.trim() || cleanPhone.length < 10) {
      setErrorMsg('Kripya Shop Name aur sahi 10-digit Mobile Number dalein.');
      return;
    }

    setSubmitting(true);
    try {
      // Check if phone already registered
      const { data: existing } = await supabase
        .from('print_shops')
        .select('*')
        .eq('owner_phone', cleanPhone)
        .maybeSingle();

      if (existing) {
        setFoundShop(existing as PrintShop);
        setSuccessMsg(
          `Is mobile number se "${existing.shop_name}" pehle se registered hai! Aapka Shop QR niche load ho gaya hai.`
        );
        return;
      }

      const uniqueCode = generateUniqueShopCode();
      const { data, error } = await supabase
        .from('print_shops')
        .insert({
          shop_code: uniqueCode,
          shop_name: shopName.trim(),
          owner_phone: cleanPhone,
          upi_id: upiId.trim() || null,
          payment_mode_preset: 'upi_and_cash',
          bw_rate_per_page: Number(bwRate),
          color_rate_per_page: Number(colorRate),
        })
        .select()
        .single();

      if (error || !data) {
        setErrorMsg(error?.message || 'Shop register nahi ho saki.');
        return;
      }

      setFoundShop(data as PrintShop);
      setSuccessMsg(
        `Badhai ho! Aapki shop register ho gayi. Unique Shop ID: ${data.shop_code} (Isko save kar lein).`
      );
    } finally {
      setSubmitting(false);
    }
  };

  // Lookup Existing Shop QR by Mobile Number OR Unique Shop Code
  const handleLookupShop = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const raw = lookupInput.trim();
    if (!raw) {
      setErrorMsg('Kripya apna Registered Mobile Number ya Unique Shop Code (jaise DP-123456) dalein.');
      return;
    }

    setSearching(true);
    try {
      const digitsOnly = raw.replace(/\D/g, '');
      const upperCode = raw.toUpperCase();

      const { data, error } = await supabase
        .from('print_shops')
        .select('*')
        .or(`owner_phone.eq.${digitsOnly || 'NONE'},shop_code.ilike.${upperCode}`)
        .limit(1)
        .maybeSingle();

      if (error) {
        setErrorMsg(error.message);
        return;
      }

      if (!data) {
        setErrorMsg('Is Mobile Number ya Shop Code se koi dukaan nahi mili. Kripya spelling check karein ya New Shop Register karein.');
        setFoundShop(null);
        return;
      }

      setFoundShop(data as PrintShop);
      setSuccessMsg(`Shop Mil Gayi: ${data.shop_name} (${data.shop_code}) — Niche se QR dubara Print ya Download karein.`);
    } finally {
      setSearching(false);
    }
  };

  const handleDownloadPoster = () => {
    const canvas = posterCanvasRef.current;
    if (!canvas || !foundShop) return;
    const link = document.createElement('a');
    link.download = `${foundShop.shop_code}_Counter_QR_Poster.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  const handlePrintPoster = () => {
    const canvas = posterCanvasRef.current;
    if (!canvas) return;
    const posterDataUrl = canvas.toDataURL('image/png');

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc) return;
    doc.open();
    doc.write(`<!DOCTYPE html><html><head><style>
      @page { size: A4 portrait; margin: 0; }
      body { margin: 0; display: flex; justify-content: center; align-items: center; height: 296mm; }
      img { width: 210mm; height: 296mm; object-fit: contain; }
    </style></head><body><img src="${posterDataUrl}" onload="window.print(); setTimeout(()=>parent.document.body.removeChild(window.frameElement), 1500);" /></body></html>`);
    doc.close();
  };

  return (
    <div className="space-y-6">
      {/* Mode Switcher: New Registration vs Reprint QR */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 mb-5">
          <div>
            <h2 className="text-xl font-black text-slate-900">
              Shop Registration &amp; Counter QR Center
            </h2>
            <p className="text-xs text-slate-500">
              Free Cyber Cafe Registration — Apni dukaan par chipkane ke liye QR Poster banayein ya Mobile/Shop ID se dubara reprint karein.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => {
                setSubMode('register');
                setErrorMsg(null);
              }}
              className={`px-4 py-2 rounded-xl text-xs font-black ${
                subMode === 'register'
                  ? 'bg-purple-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              + New Shop Register
            </button>
            <button
              onClick={() => {
                setSubMode('reprint');
                setErrorMsg(null);
              }}
              className={`px-4 py-2 rounded-xl text-xs font-black ${
                subMode === 'reprint'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              ↻ Reprint QR / Open My Shop
            </button>
          </div>
        </div>

        {subMode === 'register' ? (
          <form onSubmit={handleRegisterShop} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4 items-end">
            <div className="lg:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Cyber Cafe / Shop Name *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Niraj Cyber Cafe Madhuban"
                value={shopName}
                onChange={(e) => setShopName(e.target.value)}
                className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Owner Mobile Number *
              </label>
              <input
                type="tel"
                required
                placeholder="10-digit mobile"
                value={ownerPhone}
                onChange={(e) => setOwnerPhone(e.target.value)}
                className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                B&amp;W / Color Rate (₹)
              </label>
              <div className="flex gap-2">
                <input
                  type="number"
                  min={1}
                  value={bwRate}
                  onChange={(e) => setBwRate(Number(e.target.value))}
                  className="w-1/2 px-2.5 py-2.5 border border-slate-300 rounded-xl text-sm"
                  title="B&W Rate"
                />
                <input
                  type="number"
                  min={1}
                  value={colorRate}
                  onChange={(e) => setColorRate(Number(e.target.value))}
                  className="w-1/2 px-2.5 py-2.5 border border-slate-300 rounded-xl text-sm"
                  title="Color Rate"
                />
              </div>
            </div>

            <div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 bg-purple-600 hover:bg-purple-700 text-white font-black rounded-xl text-sm shadow-sm disabled:opacity-60"
              >
                {submitting ? 'Generating...' : 'Register & Get QR'}
              </button>
            </div>

            <div className="md:col-span-2 lg:col-span-5">
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Shop UPI ID (Optional — PhonePe / GPay / Paytm)
              </label>
              <input
                type="text"
                placeholder="e.g. yourshop@ybl (QR image baad mein Payment Settings mein upload kar sakte hain)"
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                className="w-full max-w-md px-3 py-2 border border-slate-300 rounded-xl text-sm"
              />
            </div>
          </form>
        ) : (
          <form onSubmit={handleLookupShop} className="flex flex-col sm:flex-row gap-3 items-end">
            <div className="flex-1 w-full">
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Enter Registered Mobile Number OR Unique Shop Code (e.g. DP-482910 ya 9876543210)
              </label>
              <input
                type="text"
                required
                placeholder="Mobile Number ya Unique Shop Code dalein..."
                value={lookupInput}
                onChange={(e) => setLookupInput(e.target.value)}
                className="w-full px-4 py-3 border border-slate-300 rounded-xl text-sm font-bold"
              />
            </div>
            <button
              type="submit"
              disabled={searching}
              className="w-full sm:w-auto px-7 py-3 bg-slate-900 hover:bg-purple-600 text-white font-black rounded-xl text-sm"
            >
              {searching ? 'Searching...' : 'Find Shop & Reprint QR'}
            </button>
          </form>
        )}

        {errorMsg && (
          <div className="mt-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-red-700">
            {errorMsg}
          </div>
        )}
        {successMsg && (
          <div className="mt-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800">
            {successMsg}
          </div>
        )}
      </div>

      {/* Generated Printable Counter QR Poster Card */}
      {foundShop && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-5 flex flex-col items-center">
            <canvas
              ref={posterCanvasRef}
              className="w-full max-w-[320px] rounded-xl shadow-lg border border-slate-200"
            />
          </div>

          <div className="lg:col-span-7 space-y-4">
            <span className="inline-block px-3 py-1 rounded-full bg-purple-100 text-purple-800 text-xs font-black">
              READY TO STICK ON SHOP COUNTER
            </span>
            <h3 className="text-2xl font-black text-slate-900">{foundShop.shop_name}</h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-slate-50 p-4 rounded-xl border border-slate-200">
              <div>
                <p className="text-slate-500 font-bold">Unique Shop Code</p>
                <p className="text-lg font-black text-purple-700">{foundShop.shop_code}</p>
              </div>
              <div>
                <p className="text-slate-500 font-bold">Registered Mobile</p>
                <p className="text-lg font-black text-slate-900">
                  {foundShop.owner_phone || 'Not Set'}
                </p>
              </div>
              <div className="sm:col-span-2 pt-2 border-t border-slate-200">
                <p className="text-slate-500 font-bold mb-1">Direct Customer Scan Link:</p>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={shopPrintUrl}
                    className="flex-1 px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => navigator.clipboard.writeText(shopPrintUrl)}
                    className="px-3 py-1.5 bg-slate-800 text-white rounded-lg font-bold"
                  >
                    Copy
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-3 pt-2">
              <button
                onClick={handlePrintPoster}
                className="px-6 py-3 bg-amber-400 hover:bg-amber-300 text-slate-950 font-black rounded-xl text-sm shadow-md"
              >
                🖨 Print A4 QR Poster
              </button>
              <button
                onClick={handleDownloadPoster}
                className="px-6 py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-xl text-sm shadow-md"
              >
                ⬇ Download QR Poster (PNG)
              </button>
              <button
                onClick={() => onShopSelected(foundShop, 'dashboard')}
                className="px-5 py-3 bg-slate-900 hover:bg-purple-600 text-white font-bold rounded-xl text-sm"
              >
                Open Shop Dashboard →
              </button>
              <button
                onClick={() => onShopSelected(foundShop, 'settings')}
                className="px-5 py-3 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded-xl text-sm"
              >
                Upload Shop UPI QR
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}