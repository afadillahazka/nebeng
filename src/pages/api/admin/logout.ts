import type { APIRoute } from 'astro';
import { cookie } from '../../../lib/admin-auth';
export const prerender = false;
export const POST: APIRoute = async () => new Response(JSON.stringify({ ok: true }), { headers: { 'Content-Type': 'application/json', 'Set-Cookie': cookie('', true), 'Cache-Control': 'no-store' } });
