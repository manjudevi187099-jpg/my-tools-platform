import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '../../../../../lib/supabase';
export const dynamic = 'force-dynamic';

let lastCleanupAt = 0;

async function removeStoragePaths(paths: (string | null | undefined)[]) {
  const validPaths = paths.filter((p): p is string => Boolean(p && p.trim()));
  if (validPaths.length === 0) return;
  for (let i = 0; i < validPaths.length; i += 50) {
    const chunk = validPaths.slice(i, i + 50);
    await supabase.storage.from('print-documents').remove(chunk).catch(() => {});
  }
}

// Runs at most once every 5 minutes to keep Supabase Storage & DB completely clean
async function runAutoCleanupIfDue() {
  const now = Date.now();
  if (now - lastCleanupAt < 5 * 60 * 1000) return;
  lastCleanupAt = now;

  try {
    const nowIso = new Date(now).toISOString();
    const cutoff30m = new Date(now - 30 * 60 * 1000).toISOString();
    const cutoff2h = new Date(now - 2 * 60 * 60 * 1000).toISOString();

    // 1. Delete abandoned unpaid orders + their storage files older than 30 minutes
    const { data: abandoned } = await supabase
      .from('print_orders')
      .select('id, document_storage_path')
      .eq('payment_status', 'pending_payment')
      .lt('created_at', cutoff30m)
      .limit(100);

    if (abandoned && abandoned.length > 0) {
      await removeStoragePaths(abandoned.map((r) => r.document_storage_path));
      await supabase
        .from('print_orders')
        .delete()
        .in('id', abandoned.map((r) => r.id));
    }

    // 2. Shred leftover files from completed/cancelled/rejected orders OR any file older than 2 hours
    const { data: staleFiles } = await supabase
      .from('print_orders')
      .select('id, document_storage_path')
      .not('document_storage_path', 'is', null)
      .or(`print_status.in.(completed,cancelled),payment_status.eq.rejected,created_at.lt.${cutoff2h}`)
      .limit(100);

    if (staleFiles && staleFiles.length > 0) {
      await removeStoragePaths(staleFiles.map((r) => r.document_storage_path));
      await supabase
        .from('print_orders')
        .update({
          document_url: null,
          document_storage_path: null,
          document_deleted_at: nowIso,
        })
        .in('id', staleFiles.map((r) => r.id));
    }
  } catch {
    // Non-fatal cleanup error
  }
}

// GET: Print Agent fetches ONLY verified & print-authorized jobs (supports shopId OR shopCode)
export async function GET(req: NextRequest) {
  let shopId = req.nextUrl.searchParams.get('shopId');
  const shopCode = req.nextUrl.searchParams.get('shopCode');

  if (!shopId && !shopCode) {
    return NextResponse.json({ error: 'shopId or shopCode is required' }, { status: 400 });
  }

  // Trigger lightweight background storage/DB cleanup when due
  await runAutoCleanupIfDue();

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

// PATCH: Print Agent locks job as 'printing' and marks 'completed' -> INSTANTLY auto-shreds file!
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
      .select('id, order_code, print_status, document_storage_path')
      .maybeSingle();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    if (!updated) {
      return NextResponse.json({ error: 'Job already claimed or completed' }, { status: 409 });
    }

    // Zero-Retention: Immediately shred customer document from Supabase Storage once printed
    if (printStatus === 'completed') {
      await removeStoragePaths([updated.document_storage_path]);
      await supabase
        .from('print_orders')
        .update({
          document_url: null,
          document_storage_path: null,
          document_deleted_at: new Date().toISOString(),
        })
        .eq('id', orderId)
        .eq('shop_id', shopId);
    }

    return NextResponse.json({
      success: true,
      order: {
        id: updated.id,
        order_code: updated.order_code,
        print_status: updated.print_status,
      },
      fileAutoDeleted: printStatus === 'completed',
    });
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

    await removeStoragePaths([order?.document_storage_path]);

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