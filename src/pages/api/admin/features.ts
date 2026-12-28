import type { APIRoute } from 'astro';
import { isAdmin } from '../../../lib/admin-auth';
import { FEATURES, ANNOUNCEMENT_MAX, getFlags, setFlags, isFlagKey } from '../../../lib/features.js';
export const prerender = false;
const H = { 'Cache-Control': 'no-store' };
const unauthorized = () => Response.json({ error: 'Unauthorized' }, { status: 401, headers: H });
export const GET: APIRoute = async ({ request }) => {
  if (!isAdmin(request)) return unauthorized();
  const { source, ...flags } = await getFlags({ fresh: true });
  return Response.json({ flags, source, defs: FEATURES.map(({ key, label, desc }) => ({ key, label, desc })), announcementMax: ANNOUNCEMENT_MAX }, { headers: H });
};
export const PUT: APIRoute = async ({ request }) => {
  if (!isAdmin(request)) return unauthorized();
  const origin = request.headers.get('origin');
  if (origin && new URL(origin).host !== new URL(request.url).host) return Response.json({ error: 'Origin tidak diizinkan' }, { status: 403, headers: H });
  if (!(request.headers.get('content-type') || '').includes('application/json')) return Response.json({ error: 'Content-Type harus application/json' }, { status: 415, headers: H });
  const body = await request.json().catch(() => null);
  if (!body || typeof body.key !== 'string' || !isFlagKey(body.key)) return Response.json({ error: 'Fitur tidak dikenal' }, { status: 400, headers: H });
  try {
    const { source, ...flags } = await setFlags({ [body.key]: body.value });
    return Response.json({ flags, source }, { headers: H });
  } catch (error: any) {
    const invalid = /tidak valid|tidak dikenal/.test(error?.message || '');
    if (!invalid) console.error('Simpan fitur gagal:', error);
    return Response.json({ error: invalid ? error.message : 'Gagal menyimpan ke database' }, { status: invalid ? 400 : 500, headers: H });
  }
};
