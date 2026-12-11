import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '../../../../lib/supabase';

export const runtime = 'nodejs';

function hashSecret(value: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(value, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifySecret(value: string, storedHash?: string | null): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(value, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function sanitizeShop(shop: Record<string, any>) {
  const {
    password_hash,
    security_answer_hash,
    failed_login_attempts,
    locked_until,
    ...safeShop
  } = shop;
  return safeShop;
}

async function findShopByIdentifier(identifier: string) {
  const raw = identifier.trim();
  const digits = raw.replace(/\D/g, '');
  const isMobile = digits.length >= 10 && !raw.toUpperCase().startsWith('DP-');

  if (isMobile) {
    const last10 = digits.slice(-10);
    const { data } = await supabase
      .from('print_shops')
      .select('*')
      .ilike('owner_phone', `%${last10}`)
      .limit(1)
      .maybeSingle();
    return data;
  }

  const { data } = await supabase
    .from('print_shops')
    .select('*')
    .ilike('shop_code', raw)
    .limit(1)
    .maybeSingle();
  return data;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action } = body as { action?: string };

    // 1. REGISTER NEW SHOP WITH ENCRYPTED PASSWORD & SECURITY QUESTION
    if (action === 'register') {
      const {
        shopName,
        ownerPhone,
        upiId,
        bwRate,
        colorRate,
        password,
        securityQuestion,
        securityAnswer,
      } = body;

      const cleanPhone = String(ownerPhone || '').replace(/\D/g, '').slice(-10);
      if (!shopName?.trim() || cleanPhone.length < 10) {
        return NextResponse.json(
          { error: 'Shop Name aur sahi 10-digit Mobile Number daalein.' },
          { status: 400 }
        );
      }
      if (!password || String(password).trim().length < 4) {
        return NextResponse.json(
          { error: 'Kam se kam 4 digit ka Password / PIN banayein.' },
          { status: 400 }
        );
      }
      if (!securityQuestion?.trim() || !securityAnswer?.trim()) {
        return NextResponse.json(
          { error: 'Forgot Password ke liye Security Question aur Answer zaroori hai.' },
          { status: 400 }
        );
      }

      const { data: existing } = await supabase
        .from('print_shops')
        .select('id, shop_code')
        .ilike('owner_phone', `%${cleanPhone}`)
        .limit(1)
        .maybeSingle();

      if (existing) {
        return NextResponse.json(
          {
            error:
              'Yeh mobile number pehle se registered hai. Kripya upar "Shop Login" se login karein.',
          },
          { status: 409 }
        );
      }

      const uniqueCode = `DP-${Math.floor(100000 + Math.random() * 900000)}`;
      const { data, error } = await supabase
        .from('print_shops')
        .insert({
          shop_code: uniqueCode,
          shop_name: String(shopName).trim(),
          owner_phone: cleanPhone,
          upi_id: upiId ? String(upiId).trim() : null,
          payment_mode_preset: 'upi_and_cash',
          bw_rate_per_page: Number(bwRate) || 2,
          color_rate_per_page: Number(colorRate) || 10,
          password_hash: hashSecret(String(password).trim()),
          security_question: String(securityQuestion).trim(),
          security_answer_hash: hashSecret(String(securityAnswer).trim().toLowerCase()),
          failed_login_attempts: 0,
          locked_until: null,
        })
        .select()
        .single();

      if (error || !data) {
        return NextResponse.json(
          { error: error?.message || 'Shop register nahi ho saki.' },
          { status: 500 }
        );
      }

      return NextResponse.json({ shop: sanitizeShop(data) });
    }

    // 2. LOGIN WITH IDENTIFIER + PASSWORD/PIN (5-ATTEMPT LOCKOUT)
    if (action === 'login') {
      const { identifier, password } = body;
      if (!identifier?.trim()) {
        return NextResponse.json(
          { error: 'Registered Mobile Number ya Shop Code daalein.' },
          { status: 400 }
        );
      }

      const shop = await findShopByIdentifier(String(identifier));
      if (!shop) {
        return NextResponse.json(
          { error: 'Shop nahi mili. Sahi Mobile Number ya Shop Code daalein.' },
          { status: 404 }
        );
      }

      // Existing legacy shop without password yet -> trigger one-time secure setup
      if (!shop.password_hash) {
        return NextResponse.json({
          needsPasswordSetup: true,
          shopCode: shop.shop_code,
          shopName: shop.shop_name,
        });
      }

      if (shop.locked_until && new Date(shop.locked_until).getTime() > Date.now()) {
        const minsLeft = Math.ceil(
          (new Date(shop.locked_until).getTime() - Date.now()) / 60000
        );
        return NextResponse.json(
          {
            error: `5 galat attempts ke kaaran login ${minsLeft} minute ke liye lock hai. Forgot Password use kar sakte hain.`,
          },
          { status: 429 }
        );
      }

      if (!password || !verifySecret(String(password).trim(), shop.password_hash)) {
        const nextFails = (Number(shop.failed_login_attempts) || 0) + 1;
        if (nextFails >= 5) {
          const lockUntil = new Date(Date.now() + 15 * 60 * 1000).toISOString();
          await supabase
            .from('print_shops')
            .update({ failed_login_attempts: 0, locked_until: lockUntil })
            .eq('id', shop.id);
          return NextResponse.json(
            { error: '5 baar galat password! Account 15 minute ke liye lock ho gaya hai.' },
            { status: 429 }
          );
        }

        await supabase
          .from('print_shops')
          .update({ failed_login_attempts: nextFails })
          .eq('id', shop.id);

        return NextResponse.json(
          { error: `Galat Password / PIN! (${5 - nextFails} attempts bache hain)` },
          { status: 401 }
        );
      }

      await supabase
        .from('print_shops')
        .update({ failed_login_attempts: 0, locked_until: null })
        .eq('id', shop.id);

      return NextResponse.json({ shop: sanitizeShop(shop) });
    }

    // 3. ONE-TIME PASSWORD SETUP FOR EXISTING SHOPS (e.g. DP-211901)
    if (action === 'setup_password') {
      const { shopCode, ownerPhone, password, securityQuestion, securityAnswer } = body;
      if (!shopCode?.trim() || !ownerPhone?.trim()) {
        return NextResponse.json(
          { error: 'Shop Code aur Registered Mobile Number dono zaroori hain.' },
          { status: 400 }
        );
      }
      if (!password || String(password).trim().length < 4) {
        return NextResponse.json(
          { error: 'Kam se kam 4 digit ka Password / PIN daalein.' },
          { status: 400 }
        );
      }
      if (!securityQuestion?.trim() || !securityAnswer?.trim()) {
        return NextResponse.json(
          { error: 'Security Question aur Answer dono bharna zaroori hai.' },
          { status: 400 }
        );
      }

      const { data: shop } = await supabase
        .from('print_shops')
        .select('*')
        .ilike('shop_code', String(shopCode).trim())
        .limit(1)
        .maybeSingle();

      if (!shop) {
        return NextResponse.json({ error: 'Shop nahi mili.' }, { status: 404 });
      }
      if (shop.password_hash) {
        return NextResponse.json(
          { error: 'Is shop ka password pehle se set hai. Forgot Password use karein.' },
          { status: 403 }
        );
      }

      const inputPhone = String(ownerPhone).replace(/\D/g, '').slice(-10);
      const dbPhone = String(shop.owner_phone || '').replace(/\D/g, '').slice(-10);
      if (dbPhone && inputPhone !== dbPhone) {
        return NextResponse.json(
          { error: 'Registered Mobile Number match nahi hua.' },
          { status: 401 }
        );
      }

      const { data: updated, error } = await supabase
        .from('print_shops')
        .update({
          password_hash: hashSecret(String(password).trim()),
          security_question: String(securityQuestion).trim(),
          security_answer_hash: hashSecret(String(securityAnswer).trim().toLowerCase()),
          failed_login_attempts: 0,
          locked_until: null,
        })
        .eq('id', shop.id)
        .select()
        .single();

      if (error || !updated) {
        return NextResponse.json(
          { error: error?.message || 'Password save nahi ho saka.' },
          { status: 500 }
        );
      }

      return NextResponse.json({ shop: sanitizeShop(updated) });
    }

    // 4. GET SECURITY QUESTION FOR FORGOT PASSWORD
    if (action === 'get_security_question') {
      const { identifier } = body;
      if (!identifier?.trim()) {
        return NextResponse.json(
          { error: 'Mobile Number ya Shop Code daalein.' },
          { status: 400 }
        );
      }

      const shop = await findShopByIdentifier(String(identifier));
      if (!shop) {
        return NextResponse.json({ error: 'Shop nahi mili.' }, { status: 404 });
      }
      if (!shop.password_hash) {
        return NextResponse.json({
          needsPasswordSetup: true,
          shopCode: shop.shop_code,
          shopName: shop.shop_name,
        });
      }
      if (!shop.security_question) {
        return NextResponse.json(
          { error: 'Is shop mein Security Question set nahi hai.' },
          { status: 400 }
        );
      }

      return NextResponse.json({
        shopCode: shop.shop_code,
        shopName: shop.shop_name,
        securityQuestion: shop.security_question,
      });
    }

    // 5. RESET PASSWORD USING SECURITY ANSWER
    if (action === 'reset_password') {
      const { identifier, securityAnswer, newPassword } = body;
      if (!identifier?.trim() || !securityAnswer?.trim() || !newPassword) {
        return NextResponse.json(
          { error: 'Saare fields bharna zaroori hai.' },
          { status: 400 }
        );
      }
      if (String(newPassword).trim().length < 4) {
        return NextResponse.json(
          { error: 'Naya Password / PIN kam se kam 4 digit ka hona chahiye.' },
          { status: 400 }
        );
      }

      const shop = await findShopByIdentifier(String(identifier));
      if (!shop) {
        return NextResponse.json({ error: 'Shop nahi mili.' }, { status: 404 });
      }

      const normalizedAns = String(securityAnswer).trim().toLowerCase();
      if (!verifySecret(normalizedAns, shop.security_answer_hash)) {
        return NextResponse.json(
          { error: 'Security Answer galat hai. Sahi jawaab daalein.' },
          { status: 401 }
        );
      }

      await supabase
        .from('print_shops')
        .update({
          password_hash: hashSecret(String(newPassword).trim()),
          failed_login_attempts: 0,
          locked_until: null,
        })
        .eq('id', shop.id);

      return NextResponse.json({
        ok: true,
        message: 'Password/PIN reset ho gaya! Ab naye password se login karein.',
      });
    }

    return NextResponse.json({ error: 'Invalid auth action.' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Server error' },
      { status: 500 }
    );
  }
}