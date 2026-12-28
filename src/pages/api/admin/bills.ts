import type { APIRoute } from 'astro';
import pool from '../../../lib/db';
import { isAdmin } from '../../../lib/admin-auth';
export const prerender = false;
export const GET: APIRoute = async ({ request }) => {
  if (!isAdmin(request)) return Response.json({ error: 'Unauthorized' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  const params = new URL(request.url).searchParams;
  const page = Math.max(1, Math.min(100000, Number.parseInt(params.get('page') || '1', 10) || 1));
  const search = (params.get('q') || '').trim().slice(0, 100);
  const from = params.get('from') || '', to = params.get('to') || '';
  const validDate = (s: string) => !s || /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
  if (!validDate(from) || !validDate(to) || (from && to && from > to)) return Response.json({ error: 'Rentang tanggal tidak valid' }, { status: 400 });
  const where: string[] = []; const values: unknown[] = [];
  if (search) { values.push(`%${search.replace(/[\\%_]/g, '\\$&')}%`); where.push(`(id::text ILIKE $${values.length} ESCAPE '\\' OR restaurant ILIKE $${values.length} ESCAPE '\\')`); }
  if (from) { values.push(from); where.push(`created_at >= $${values.length}::date`); }
  if (to) { values.push(to); where.push(`created_at < ($${values.length}::date + INTERVAL '1 day')`); }
  const clause = where.length ? ' WHERE ' + where.join(' AND ') : '';
  try {
    const count = await pool.query(`SELECT COUNT(*)::int AS total FROM public.bills${clause}`, values);
    const limit = 20;
    const total = count.rows[0].total;
    const actualPage = Math.min(page, Math.max(1, Math.ceil(total / limit)));
    const rows = await pool.query(`SELECT id, restaurant, created_at, bill_data FROM public.bills${clause} ORDER BY created_at DESC, id DESC LIMIT $${values.length + 1} OFFSET $${values.length + 2}`, [...values, limit, (actualPage - 1) * limit]);
    return Response.json({ total, page: actualPage, limit, rows: rows.rows.map(r => ({ id: r.id, restaurant: r.restaurant, created_at: r.created_at, total: r.bill_data?.gt ?? null, people: r.bill_data?.tp ?? null })) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { console.error('Admin read failed:', error); return Response.json({ error: 'Gagal membaca database' }, { status: 500 }); }
};
