import type { APIRoute } from 'astro';
import pool from '../../../lib/db';
import { isAdmin } from '../../../lib/admin-auth';
export const prerender = false;
export const GET: APIRoute = async ({ request }) => {
  if (!isAdmin(request)) return Response.json({ error: 'Unauthorized' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  const id = new URL(request.url).searchParams.get('id') || '';
  if (!/^[a-zA-Z0-9]{8}$/.test(id)) return Response.json({ error: 'ID tidak valid' }, { status: 400 });
  try {
    const result = await pool.query('SELECT id, restaurant, created_at, bill_data FROM public.bills WHERE id = $1 LIMIT 1', [id]);
    if (!result.rowCount) return Response.json({ error: 'Tagihan tidak ditemukan' }, { status: 404 });
    return Response.json({ bill: result.rows[0] }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { console.error('Admin detail failed:', error); return Response.json({ error: 'Gagal membaca rincian' }, { status: 500 }); }
};
