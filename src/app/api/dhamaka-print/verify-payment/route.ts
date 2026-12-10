import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '../../../../lib/supabase';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { orderId, shopId, action, transactionRef, verifiedBy } = body as {
      orderId: string;
      shopId: string;
      action: 'confirm_payment' | 'approve_print' | 'reject_payment';
      transactionRef?: string;
      verifiedBy?: string;
    };

    if (!orderId || !shopId || !action) {
      return NextResponse.json({ error: 'Missing required fields.' }, { status: 400 });
    }

    // Fetch shop manual-approval preference
    const { data: shop, error: shopErr } = await supabase
      .from('print_shops')
      .select('id, require_manual_print_approval')
      .eq('id', shopId)
      .single();

    if (shopErr || !shop) {
      return NextResponse.json({ error: 'Shop not found.' }, { status: 404 });
    }

    if (action === 'confirm_payment') {
      const nextPrintStatus = shop.require_manual_print_approval
        ? 'waiting_manual_approval'
        : 'authorized_for_print';

      // ATOMIC GUARD: Prevents duplicate payment confirmation via .neq('payment_status', 'payment_verified')
      const { data: updated, error: updateErr } = await supabase
        .from('print_orders')
        .update({
          payment_status: 'payment_verified',
          print_status: nextPrintStatus,
          transaction_ref: transactionRef?.trim() || `SHOP-VERIFIED-${Date.now()}`,
          verified_by: verifiedBy || 'Shop Owner',
          verified_at: new Date().toISOString(),
        })
        .eq('id', orderId)
        .eq('shop_id', shopId)
        .neq('payment_status', 'payment_verified')
        .select()
        .maybeSingle();

      if (updateErr) {
        return NextResponse.json({ error: updateErr.message }, { status: 500 });
      }
      if (!updated) {
        return NextResponse.json(
          { error: 'Payment pehle hi verify ho chuka hai (Duplicate confirmation blocked).' },
          { status: 409 }
        );
      }

      return NextResponse.json({ success: true, order: updated });
    }

    if (action === 'approve_print') {
      // Only allow print approval if payment is already verified
      const { data: updated, error: updateErr } = await supabase
        .from('print_orders')
        .update({ print_status: 'authorized_for_print' })
        .eq('id', orderId)
        .eq('shop_id', shopId)
        .eq('payment_status', 'payment_verified')
        .eq('print_status', 'waiting_manual_approval')
        .select()
        .maybeSingle();

      if (updateErr || !updated) {
        return NextResponse.json(
          { error: 'Order is either not paid yet or already authorized for print.' },
          { status: 400 }
        );
      }

      return NextResponse.json({ success: true, order: updated });
    }

    if (action === 'reject_payment') {
      const { data: updated, error: updateErr } = await supabase
        .from('print_orders')
        .update({
          payment_status: 'rejected',
          print_status: 'cancelled',
        })
        .eq('id', orderId)
        .eq('shop_id', shopId)
        .neq('payment_status', 'payment_verified')
        .select()
        .maybeSingle();

      if (updateErr || !updated) {
        return NextResponse.json({ error: 'Cannot reject an already verified order.' }, { status: 400 });
      }
      return NextResponse.json({ success: true, order: updated });
    }

    return NextResponse.json({ error: 'Invalid action.' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}