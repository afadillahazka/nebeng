// Pengaturan fitur (on/off) yang disimpan di PostgreSQL (public.app_settings, key = 'features').
// Aman: kalau DB bermasalah, semua fitur memakai nilai bawaan (tidak pernah melempar error ke pengunjung).
export const FEATURES = [
  { key: 'scan_receipt', label: 'Scan struk & screenshot', desc: 'Tombol "Scan struk" (OCR jalan di HP pengguna, gratis). Matikan kalau ada masalah akurasi atau unduhan model.', def: true },
  { key: 'multi_place', label: 'Tipe "Beberapa tempat"', desc: 'Pilihan tagihan dengan banyak tempat dan penalang berbeda. Mati = hanya "Satu tempat".', def: true },
  { key: 'multi_payee', label: 'Bayar ke 2 orang atau lebih', desc: 'Opsi banyak penerima di tipe satu tempat maupun per tempat.', def: true },
  { key: 'publish_bills', label: 'Buat link bagikan', desc: 'Menyimpan tagihan ke database dan membuat link pendek. Mati = tidak ada penulisan baru ke database (berguna saat DB bermasalah atau disalahgunakan).', def: true },
  { key: 'bill_history', label: 'Riwayat link di perangkat', desc: 'Daftar 5 tagihan terakhir (tersimpan di browser pengguna).', def: true },
  { key: 'qr_code', label: 'QR code saat bagikan', desc: 'QR di dialog bagikan link.', def: true },
  { key: 'update_popup', label: 'Popup "Update V2"', desc: 'Popup info pembaruan perhitungan saat halaman dibuka.', def: true },
];
export const ANNOUNCEMENT_MAX = 200;
export const defaultFlags = () => ({ ...Object.fromEntries(FEATURES.map(f => [f.key, f.def])), announcement: false, announcement_text: '' });

export function sanitizeFlags(raw) {
  const out = defaultFlags();
  if (raw && typeof raw === 'object') {
    for (const f of FEATURES) if (typeof raw[f.key] === 'boolean') out[f.key] = raw[f.key];
    if (typeof raw.announcement === 'boolean') out.announcement = raw.announcement;
    if (typeof raw.announcement_text === 'string') out.announcement_text = raw.announcement_text.replace(/\s+/g, ' ').trim().slice(0, ANNOUNCEMENT_MAX);
  }
  return out;
}
export const flagAttrs = flags => Object.fromEntries(FEATURES.map(f => ['data-ff-' + f.key.replaceAll('_', '-'), flags[f.key] ? '1' : '0']));
export const isFlagKey = key => key === 'announcement' || key === 'announcement_text' || FEATURES.some(f => f.key === key);

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

export function createFeatureStore(getPool, { ttlMs = 20000, failTtlMs = 5000, timeoutMs = 1500 } = {}) {
  let cache = null, ensured = null;
  const ensure = pool => ensured ||= pool.query(`CREATE TABLE IF NOT EXISTS public.app_settings (key text PRIMARY KEY, value jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())`).catch(err => { ensured = null; throw err; });
  async function read() {
    const pool = await getPool();
    await ensure(pool);
    const res = await pool.query(`SELECT value FROM public.app_settings WHERE key = 'features' LIMIT 1`);
    return sanitizeFlags(res.rows?.[0]?.value);
  }
  return {
    async get({ fresh = false } = {}) {
      if (!fresh && cache && cache.until > Date.now()) return { ...cache.flags, source: cache.source };
      try {
        const flags = await withTimeout(read(), timeoutMs);
        cache = { flags, source: 'db', until: Date.now() + ttlMs };
      } catch {
        cache = { flags: cache?.flags || defaultFlags(), source: 'default', until: Date.now() + failTtlMs };
      }
      return { ...cache.flags, source: cache.source };
    },
    async set(patch) {
      const clean = {};
      for (const [k, v] of Object.entries(patch || {})) {
        if (!isFlagKey(k)) throw new Error('Fitur tidak dikenal: ' + k);
        if (k === 'announcement_text' ? typeof v !== 'string' : typeof v !== 'boolean') throw new Error('Nilai tidak valid untuk ' + k);
        clean[k] = v;
      }
      const pool = await getPool();
      await ensure(pool);
      const current = await read();
      const next = sanitizeFlags({ ...current, ...clean });
      await pool.query(`INSERT INTO public.app_settings (key, value) VALUES ('features', $1::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [JSON.stringify(next)]);
      cache = { flags: next, source: 'db', until: Date.now() + ttlMs };
      return { ...next, source: 'db' };
    },
  };
}

export const featureStore = createFeatureStore(async () => (await import('./db')).default);
export const getFlags = opts => featureStore.get(opts);
export const setFlags = patch => featureStore.set(patch);
