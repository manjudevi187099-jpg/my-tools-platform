'use client';

import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { PrintShop } from '../../types/dhamakaPrint';

interface Props {
  onShopSelected: (shop: PrintShop, goToTab?: 'dashboard' | 'settings' | 'customer') => void;
  isShopLoggedIn?: boolean;
  activeShop?: PrintShop | null;
}

const SECURITY_QUESTIONS = [
  'Aapke pehle school ka naam kya tha?',
  'Aapke gaon ya shahar ka naam kya hai?',
  'Aapki pasandida jagah kaun si hai?',
  'Aapke bachpan ka nickname kya tha?',
  'Aapki pehli bike ya phone ka naam?',
];

export default function ShopRegistrationAndQr({
  onShopSelected,
  isShopLoggedIn = false,
  activeShop = null,
}: Props) {
  const [shopName, setShopName] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [upiId, setUpiId] = useState('');
  const [bwRate, setBwRate] = useState<number>(2);
  const [colorRate, setColorRate] = useState<number>(10);
  const [password, setPassword] = useState('');
  const [securityQuestion, setSecurityQuestion] = useState(SECURITY_QUESTIONS[0]);
  const [securityAnswer, setSecurityAnswer] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [foundShop, setFoundShop] = useState<PrintShop | null>(
    isShopLoggedIn && activeShop ? activeShop : null
  );
  const [shopPrintUrl, setShopPrintUrl] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const posterCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (isShopLoggedIn && activeShop && !foundShop) {
      setFoundShop(activeShop);
    }
  }, [isShopLoggedIn, activeShop, foundShop]);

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
      drawStandeePoster(foundShop, dataUrl, url);
    });
  }, [foundShop]);

  const drawStandeePoster = (shop: PrintShop, qrImgUrl: string, targetUrl: string) => {
    const canvas = posterCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.width = 1240;
    canvas.height = 1754;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#6d28d9';
    ctx.fillRect(0, 0, canvas.width, 320);

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.font = 'bold 42px sans-serif';
    ctx.fillText('DHAMAKA PRINT \u2022 SELF-SERVICE', canvas.width / 2, 105);

    ctx.font = 'bold 64px sans-serif';
    ctx.fillText(shop.shop_name.slice(0, 28).toUpperCase(), canvas.width / 2, 200);

    ctx.font = 'bold 34px sans-serif';
    ctx.fillStyle = '#fde047';
    ctx.fillText('SCAN QR -> UPLOAD DOCUMENT -> PAY -> PRINT', canvas.width / 2, 275);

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

      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 54px sans-serif';
      ctx.fillText(`SHOP ID: ${shop.shop_code}`, canvas.width / 2, 1255);

      ctx.fillStyle = '#475569';
      ctx.font = 'bold 36px sans-serif';
      ctx.fillText(
        `B&W: Rs.${shop.bw_rate_per_page}/Page   |   Color: Rs.${shop.color_rate_per_page}/Page`,
        canvas.width / 2,
        1335
      );

      ctx.fillStyle = '#f1f5f9';
      ctx.beginPath();
      ctx.roundRect(100, 1400, canvas.width - 200, 210, 24);
      ctx.fill();

      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 32px sans-serif';
      ctx.fillText('1. Mobile se QR Scan karein (No App Needed)', canvas.width / 2, 1460);
      ctx.fillText('2. PDF / Photo / ID Front-Back Upload karein', canvas.width / 2, 1515);
      ctx.fillText('3. UPI QR ya Counter par Cash dekar Print lein', canvas.width / 2, 1570);

      ctx.fillStyle = '#64748b';
      ctx.font = '26px sans-serif';
      ctx.fillText(
        `Powered by DhamakaTools.com  |  ${shop.owner_phone ? `Shop Mob: ${shop.owner_phone}` : targetUrl}`,
        canvas.width / 2,
        1690
      );
    };
    qrImg.src = qrImgUrl;
  };

  const handleRegisterShop = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setSubmitting(true);

    try {
      const res = await fetch('/api/dhamaka-print/shop-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'register',
          shopName,
          ownerPhone,
          upiId,
          bwRate,
          colorRate,
          password,
          securityQuestion,
          securityAnswer,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.shop) {
        setErrorMsg(json.error || 'Shop register nahi ho saki.');
        return;
      }

      setFoundShop(json.shop as PrintShop);
      setSuccessMsg(
        `Badhai ho! Aapki shop secure password ke saath register ho gayi. Unique Shop ID: ${json.shop.shop_code}`
      );
      onShopSelected(json.shop as PrintShop);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Network error');
    } finally {
      setSubmitting(false);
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
      {!isShopLoggedIn && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm">
          <div className="border-b border-slate-100 pb-4 mb-5">
            <h2 className="text-xl font-black text-slate-900">
              New Cyber Cafe / Shop Registration
            </h2>
            <p className="text-xs text-slate-500">
              Free Registration with Encrypted Password &amp; Security Question — Pehle se shop hai toh upar "Shop Login" dabayein.
            </p>
          </div>

          <form onSubmit={handleRegisterShop} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Cyber Cafe / Shop Name *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Niraj Cyber Cafe"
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
                Secret Password / PIN * (Min 4 chars)
              </label>
              <input
                type="password"
                required
                minLength={4}
                placeholder="Apna secret PIN/Password banayein"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Security Question * (Forgot Password ke liye)
              </label>
              <select
                value={securityQuestion}
                onChange={(e) => setSecurityQuestion(e.target.value)}
                className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm bg-white"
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
                Security Answer * (Yaad rakhein)
              </label>
              <input
                type="text"
                required
                placeholder="Apna secret jawaab likhein"
                value={securityAnswer}
                onChange={(e) => setSecurityAnswer(e.target.value)}
                className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                B&amp;W / Color Rate (Rs)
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

            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Shop UPI ID (Optional)
              </label>
              <input
                type="text"
                placeholder="e.g. yourshop@ybl"
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm"
              />
            </div>

            <div className="flex items-end">
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 bg-purple-600 hover:bg-purple-700 text-white font-black rounded-xl text-sm shadow-sm disabled:opacity-60"
              >
                {submitting ? 'Registering...' : 'Register Securely & Get QR'}
              </button>
            </div>
          </form>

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
      )}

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
                Print A4 QR Poster
              </button>
              <button
                onClick={handleDownloadPoster}
                className="px-6 py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-xl text-sm shadow-md"
              >
                Download QR Poster (PNG)
              </button>
              <button
                onClick={() => onShopSelected(foundShop, 'dashboard')}
                className="px-5 py-3 bg-slate-900 hover:bg-purple-600 text-white font-bold rounded-xl text-sm"
              >
                Open Shop Dashboard -&gt;
              </button>
              <button
                onClick={() => onShopSelected(foundShop, 'settings')}
                className="px-5 py-3 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded-xl text-sm"
              >
                Shop Settings
              </button>
            </div>

            <div className="p-4 rounded-xl bg-purple-50 border border-purple-200 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-black text-purple-900">
                  Auto-Print Windows Software (.exe) — Cyber Cafe PC Ke Liye
                </p>
                <a
                  href="https://drive.google.com/uc?export=download&id=14RXYCOoDJnPKrcvkGUPE7LAnmtai59xQ"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white font-black rounded-lg text-xs shadow-sm"
                >
                  Download Windows .exe
                </a>
              </div>
              <ol className="text-[11px] text-purple-900/90 space-y-0.5 list-decimal list-inside">
                <li>Download karke install karein (Google Drive par &ldquo;Download anyway&rdquo; aur Windows popup par &ldquo;More info &rarr; Run anyway&rdquo; dabayein).</li>
                <li>App khol kar apna Shop Code (<strong>{foundShop.shop_code}</strong>) aur Printer select karke <strong>Save Settings</strong> dabayein.</li>
                <li>Bas — ab Dashboard par Payment Verify karte hi printer se turant auto-print nikal jayega.</li>
              </ol>
            </div>

            <div className="p-4 rounded-xl bg-purple-50 border border-purple-200 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-black text-purple-900">
                  Auto-Print Windows Software (.exe) — Cyber Cafe PC Ke Liye
                </p>
                <a
                  href="https://drive.google.com/uc?export=download&id=14RXYCOoDJnPKrcvkGUPE7LAnmtai59xQ"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white font-black rounded-lg text-xs shadow-sm"
                >
                  Download Windows .exe
                </a>
              </div>
              <ol className="text-[11px] text-purple-900/90 space-y-0.5 list-decimal list-inside">
                <li>Download karke install karein (Google Drive par &ldquo;Download anyway&rdquo; aur Windows popup par &ldquo;More info &rarr; Run anyway&rdquo; dabayein).</li>
                <li>App khol kar apna Shop Code (<strong>{foundShop.shop_code}</strong>) aur Printer select karke <strong>Save Settings</strong> dabayein.</li>
                <li>Bas — ab Dashboard par Payment Verify karte hi printer se turant auto-print nikal jayega.</li>
              </ol>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}