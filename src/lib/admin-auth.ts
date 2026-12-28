import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
const cookieName = 'nb_admin';
const secret = () => { const s = process.env.ADMIN_SESSION_SECRET; if (!s || s.length < 32) throw new Error('ADMIN_SESSION_SECRET minimal 32 karakter'); return s; };
const sign = (payload: string) => createHmac('sha256', secret()).update(payload).digest('base64url');
export function verifyPassword(password: string) {
  const stored = process.env.ADMIN_PASSWORD_HASH || '';
  const [salt, hash] = stored.split(':');
  if (!salt || !hash || !/^[0-9a-f]+$/i.test(hash)) return false;
  const expected = Buffer.from(hash, 'hex');
  const actual = scryptSync(password, salt, expected.length);
  return timingSafeEqual(expected, actual);
}
export function makeSession() {
  const payload = Buffer.from(JSON.stringify({ role: 'superadmin', exp: Date.now() + 8 * 60 * 60 * 1000, nonce: randomBytes(12).toString('hex') })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}
export function isAdmin(request: Request) {
  const raw = request.headers.get('cookie')?.split(';').map(x => x.trim()).find(x => x.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
  if (!raw) return false;
  const [payload, signature] = raw.split('.');
  if (!payload || !signature) return false;
  const a = Buffer.from(signature), b = Buffer.from(sign(payload));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  try { const session = JSON.parse(Buffer.from(payload, 'base64url').toString()); return session.role === 'superadmin' && session.exp > Date.now(); } catch { return false; }
}
export function cookie(value: string, clear = false) { return `${cookieName}=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${clear ? 0 : 28800}`; }
