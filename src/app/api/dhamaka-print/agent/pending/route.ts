import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '../../../../../lib/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function verifySecret(value: string, storedHash?: string | null): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(value, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

async function authenticateShop(shopCode: string, shopPassword: string) {
  if (!shopCode?.trim()) {
    return { error: 'Shop Code daalein.', status: 400 };
  }
  const { data: shop } = await supabase
    .from('print_shops')
    .select('id, shop_code, shop_name, password_hash')
    .ilike('shop_code', shopCode.trim())
    .limit(1)
    .maybeSingle();

  if (!shop) {
    return { error: `Shop Code "${shopCode}" nahi mila.`, status: 404 };
  }
  if (!shop.password_hash) {
    return { error: 'Pehle website par apni Shop ka Password/PIN set karein.', status: 403 };
  }
  if (!shopPassword?.trim()) {
    return {
      error: 'Pending orders ke liye Settings mein apna Shop Password/PIN daal kar Save karein.',
      status: 401,
    };
  }
  if (!verifySecret(shopPassword.trim(), shop.password_hash)) {
    return { error: 'Galat Shop Password/PIN. Sahi PIN daal kar Save karein.', status: 401 };
  }
  return { shop };
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { shopCode, shopPassword, action = 'list', orderId } = body as {
      shopCode: string;
      shopPassword: string;
      action?: 'list' | 'approve_and_print' | 'reject';
      orderId?: string;
    };

    const auth = await authenticateShop(shopCode, shopPassword);
    if ('error' in auth) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    const { shop } = auth;

    if (action === 'list') {
      const { data: orders, error } = await supabase
        .from('print_orders')
        .select('*')
        .eq('shop_id', shop.id)
        .is('document_deleted_at', null)
        .or(
          'payment_status.eq.pending_payment,and(payment_status.eq.payment_verified,print_status.eq.waiting_manual_approval)'
        )
        .order('created_at', { ascending: false })
        .limit(30);

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      return NextResponse.json({ shopId: shop.id, shopName: shop.shop_name, orders: orders || [] });
    }

    if (action === 'approve_and_print') {
      if (!orderId) {
        return NextResponse.json({ error: 'orderId missing hai.' }, { status: 400 });
      }
      const { data: existing } = await supabase
        .from('print_orders')
        .select('id, print_status')
        .eq('id', orderId)
        .eq('shop_id', shop.id)
        .maybeSingle();

      if (!existing || ['printing', 'completed', 'cancelled'].includes(String(existing.print_status || ''))) {
        return NextResponse.json({ error: 'Order pehle hi print ya cancel ho chuka hai.' }, { status: 409 });
      }

      const { data: updated, error } = await supabase
        .from('print_orders')
        .update({
          payment_status: 'payment_verified',
          print_status: 'authorized_for_print',
          transaction_ref: `AGENT-VERIFIED-${Date.now()}`,
          verified_by: 'Desktop Agent',
          verified_at: new Date().toISOString(),
        })
        .eq('id', orderId)
        .eq('shop_id', shop.id)
        .select('*')
        .single();

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      return NextResponse.json({ success: true, shopId: shop.id, order: updated });
    }

    if (action === 'reject') {
      if (!orderId) {
        return NextResponse.json({ error: 'orderId missing hai.' }, { status: 400 });
      }
      const { data: existing } = await supabase
        .from('print_orders')
        .select('id, document_storage_path')
        .eq('id', orderId)
        .eq('shop_id', shop.id)
        .maybeSingle();

      if (existing?.document_storage_path) {
        await supabase.storage.from('print-documents').remove([existing.document_storage_path]).catch(() => {});
      }

      const { error } = await supabase
        .from('print_orders')
        .update({
          payment_status: 'rejected',
          print_status: 'cancelled',
          document_url: null,
          document_storage_path: null,
          document_deleted_at: new Date().toISOString(),
        })
        .eq('id', orderId)
        .eq('shop_id', shop.id)
        .neq('print_status', 'completed');

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: 'Invalid action.' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}