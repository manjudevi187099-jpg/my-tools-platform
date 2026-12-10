import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '../../../../../lib/supabase';
export const dynamic = 'force-dynamic';

// GET: Print Agent fetches ONLY verified & print-authorized jobs (supports shopId OR shopCode)
export async function GET(req: NextRequest) {
  let shopId = req.nextUrl.searchParams.get('shopId');
  const shopCode = req.nextUrl.searchParams.get('shopCode');

  if (!shopId && !shopCode) {
    return NextResponse.json({ error: 'shopId or shopCode is required' }, { status: 400 });
  }

  if (!shopId && shopCode) {
    const { data: shop } = await supabase
      .from('print_shops')
      .select('id, shop_name')
      .eq('shop_code', shopCode)
      .maybeSingle();

    if (!shop) {
      return NextResponse.json({ error: `Shop code "${shopCode}" not found` }, { status: 404 });
    }
    shopId = shop.id;
  }

  const { data: jobs, error } = await supabase
    .from('print_orders')
    .select(
      'id, order_code, customer_name, document_name, document_url, total_pages, color_mode, copies, print_status'
    )
    .eq('shop_id', shopId)
    .eq('payment_status', 'payment_verified') // Hard security gate
    .eq('print_status', 'authorized_for_print')
    .is('document_deleted_at', null)
    .order('created_at', { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ shopId, jobs: jobs || [] });
}

// PATCH: Print Agent locks job as 'printing' and marks 'completed' after printing
export async function PATCH(req: NextRequest) {
  try {
    const { orderId, shopId, printStatus } = (await req.json()) as {
      orderId: string;
      shopId: string;
      printStatus: 'printing' | 'completed';
    };

    if (!orderId || !shopId || !['printing', 'completed'].includes(printStatus)) {
      return NextResponse.json({ error: 'Invalid status update request' }, { status: 400 });
    }

    const expectedCurrent = printStatus === 'printing' ? 'authorized_for_print' : 'printing';

    const { data: updated, error } = await supabase
      .from('print_orders')
      .update({ print_status: printStatus })
      .eq('id', orderId)
      .eq('shop_id', shopId)
      .eq('payment_status', 'payment_verified')
      .eq('print_status', expectedCurrent)
      .select('id, order_code, print_status')
      .maybeSingle();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    if (!updated) {
      return NextResponse.json({ error: 'Job already claimed or completed' }, { status: 409 });
    }

    return NextResponse.json({ success: true, order: updated });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Update failed' }, { status: 500 });
  }
}

// DELETE: Delete customer document file while preserving payment & transaction record
export async function DELETE(req: NextRequest) {
  try {
    const { orderId, shopId } = await req.json();
    if (!orderId || !shopId) {
      return NextResponse.json({ error: 'Missing orderId or shopId' }, { status: 400 });
    }

    const { data: order } = await supabase
      .from('print_orders')
      .select('document_storage_path')
      .eq('id', orderId)
      .eq('shop_id', shopId)
      .single();

    if (order?.document_storage_path) {
      await supabase.storage.from('print-documents').remove([order.document_storage_path]);
    }

    const { error } = await supabase
      .from('print_orders')
      .update({
        document_url: null,
        document_storage_path: null,
        document_deleted_at: new Date().toISOString(),
      })
      .eq('id', orderId)
      .eq('shop_id', shopId);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      message: 'Customer document deleted securely. Payment record retained.',
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Delete failed' }, { status: 500 });
  }
}