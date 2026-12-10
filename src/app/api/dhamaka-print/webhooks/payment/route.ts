import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '../../../../../lib/supabase';

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const provider = req.nextUrl.searchParams.get('provider'); // 'razorpay' | 'cashfree'
    const shopCode = req.nextUrl.searchParams.get('shop');

    if (!provider || !shopCode) {
      return NextResponse.json({ error: 'Missing provider or shop parameter.' }, { status: 400 });
    }

    const { data: shop } = await supabase
      .from('print_shops')
      .select('id, gateway_provider, gateway_webhook_secret, require_manual_print_approval')
      .eq('shop_code', shopCode)
      .single();

    if (!shop || !shop.gateway_webhook_secret) {
      return NextResponse.json({ error: 'Gateway webhook not configured for this shop.' }, { status: 400 });
    }

    let orderCode: string | null = null;
    let transactionRef: string | null = null;

    if (provider === 'razorpay') {
      const signature = req.headers.get('x-razorpay-signature') || '';
      const expected = crypto
        .createHmac('sha256', shop.gateway_webhook_secret)
        .update(rawBody)
        .digest('hex');

      if (!signature || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
        return NextResponse.json({ error: 'Invalid Razorpay signature.' }, { status: 401 });
      }

      const payload = JSON.parse(rawBody);
      if (payload.event === 'payment.captured' || payload.event === 'order.paid') {
        const paymentEntity = payload.payload?.payment?.entity;
        orderCode = paymentEntity?.notes?.order_code || null;
        transactionRef = paymentEntity?.id || null;
      }
    } else if (provider === 'cashfree') {
      const signature = req.headers.get('x-webhook-signature') || '';
      const timestamp = req.headers.get('x-webhook-timestamp') || '';
      const expected = crypto
        .createHmac('sha256', shop.gateway_webhook_secret)
        .update(timestamp + rawBody)
        .digest('base64');

      if (!signature || signature !== expected) {
        return NextResponse.json({ error: 'Invalid Cashfree signature.' }, { status: 401 });
      }

      const payload = JSON.parse(rawBody);
      if (payload.type === 'PAYMENT_SUCCESS_WEBHOOK') {
        orderCode = payload.data?.order?.order_id || null;
        transactionRef = String(payload.data?.payment?.cf_payment_id || '');
      }
    } else {
      return NextResponse.json({ error: 'Unsupported gateway provider.' }, { status: 400 });
    }

    if (!orderCode) {
      return NextResponse.json({ received: true, ignored: true });
    }

    const nextPrintStatus = shop.require_manual_print_approval
      ? 'waiting_manual_approval'
      : 'authorized_for_print';

    // Atomic update prevents duplicate webhook confirmation
    await supabase
      .from('print_orders')
      .update({
        payment_status: 'payment_verified',
        print_status: nextPrintStatus,
        transaction_ref: transactionRef || `${provider.toUpperCase()}-VERIFIED`,
        verified_by: `${provider.toUpperCase()} Webhook`,
        verified_at: new Date().toISOString(),
      })
      .eq('order_code', orderCode)
      .eq('shop_id', shop.id)
      .neq('payment_status', 'payment_verified');

    return NextResponse.json({ received: true, verified: true });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Webhook error' }, { status: 500 });
  }
}