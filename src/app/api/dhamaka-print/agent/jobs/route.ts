import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '../../../../../lib/supabase';

// GET: Print Agent fetches ONLY verified & print-authorized jobs
export async function GET(req: NextRequest) {
  const shopId = req.nextUrl.searchParams.get('shopId');
  if (!shopId) {
    return NextResponse.json({ error: 'shopId is required' }, { status: 400 });
  }

  const { data: jobs, error } = await supabase
    .from('print_orders')
    .select('id, order_code, document_name, document_url, total_pages, color_mode, copies, print_status')
    .eq('shop_id', shopId)
    .eq('payment_status', 'payment_verified') // Hard security gate
    .eq('print_status', 'authorized_for_print')
    .is('document_deleted_at', null)
    .order('created_at', { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ jobs: jobs || [] });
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

    // Payment status, total_amount, transaction_ref remain 100% intact for shop accounting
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