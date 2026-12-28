import type { APIRoute } from 'astro';
import { verifyPassword, makeSession, cookie } from '../../../lib/admin-auth';
export const prerender = false;
export const POST: APIRoute = async ({ request }) => {
  const { username, password } = await request.json().catch(() => ({}));
  const valid = typeof username === 'string' && typeof password === 'string' && username === process.env.ADMIN_USERNAME && verifyPassword(password);
  if (!valid) return new Response(JSON.stringify({ error: 'Username atau password salah' }), { status: 401, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  return new Response(JSON.stringify({ ok: true }), { headers: { 'Content-Type': 'application/json', 'Set-Cookie': cookie(makeSession()), 'Cache-Control': 'no-store' } });
};
