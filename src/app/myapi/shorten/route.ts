import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';

const supabase = createClient((process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co'), (process.env.SUPABASE_SERVICE_ROLE_KEY || 'placeholder-service-key'));

export async function POST(req: Request) {
  const { longUrl, mobile, expiresInDays } = await req.json();
  const shortCode = Math.random().toString(36).substring(2, 8);

  let expires_at = null;
  if (expiresInDays) {
    const date = new Date();
    date.setDate(date.getDate() + parseInt(expiresInDays));
    expires_at = date.toISOString();
  }

  const { error } = await supabase.from('short_urls').insert([{ long_url: longUrl, short_code: shortCode, mobile, expires_at }]);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ shortCode });
}