import type { APIRoute } from 'astro';
import { getFlags } from '../../lib/features.js';
export const prerender = false;
export const GET: APIRoute = async () => {
  const { source, ...flags } = await getFlags();
  return Response.json({ flags }, { headers: { 'Cache-Control': 'public, max-age=10, s-maxage=20' } });
};
