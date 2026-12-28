// Parser struk (bahasa Indonesia) dari baris-baris hasil OCR. Fungsi murni, tanpa DOM.
const NUM = String.raw`(?:\d{1,3}(?:[.,]\d{3})+|\d+)(?:[.,]\d{1,2})?`;
const M = String.raw`-?Rp\.?\s*-?${NUM}|-?(?:\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d{3,9})`;
const RP_G = () => new RegExp(String.raw`-?Rp\.?\s*-?${NUM}`, 'gi');
const QTY_LINE = /^x\s*(\d{1,3})$/i;
const TOTALS_START = /^\W*(sub\s*-?total|total|grand\s*total|diskon|voucher|potongan|biaya|ongkir|ongkos|pajak|ppn|pb\s*-?1|service|layanan|tax|delivery|pengiriman)\b/i;
const MONEY_G = () => new RegExp(M, 'gi');
const RX = {
  nxuT: new RegExp(`^(.*?[A-Za-z].*?)\\s+(\\d{1,3})\\s*[x×@]\\s*(${M})\\s+(${M})$`, 'i'),
  nuT: new RegExp(`^(.*?[A-Za-z].*?)\\s+(\\d{1,2})\\s+(${M})\\s+(${M})$`, 'i'),
  xName: new RegExp(`^(\\d{1,2})\\s*[x×]\\s*(.*?[A-Za-z].*?)\\s+(${M})$`, 'i'),
  qNameT: new RegExp(`^(\\d{1,2})\\s+(.*?[A-Za-z]{3}.*?)\\s+(${M})$`, 'i'),
  nameT: new RegExp(`^(.*?[A-Za-z].*?)\\s+(${M})$`, 'i'),
  qtyLine: new RegExp(`^(\\d{1,3})\\s*[x×@]?\\s*(${M})(?:\\s+(${M}))?$`, 'i'),
  moneyOnly: new RegExp(`^(${M})$`, 'i'),
};
const KW = {
  skipCount: /(total|jumlah)\s*(item|qty|barang|produk|pesanan)/,
  subtotal: /sub\s*-?\s*total/,
  grand: /grand\s*total|total\s*(bayar|tagihan|pembayaran|belanja|akhir)|jumlah\s*(bayar|tagihan)/,
  discount: /\b(diskon|discount|disc|potongan|promo|voucher|hemat|cashback)\b/,
  shipping: /\b(ongkir|ongkos|delivery|pengiriman|biaya\s*kirim)\b/,
  tax: /\b(pb\s*-?\s*1|ppn|pajak|tax|vat)\b/,
  other: /\b(service|servis|svc|s\.?\s*charge|layanan|admin|packaging|kemasan|pengemasan|platform|handling|penanganan|biaya\s*lain|biaya\s*aplikasi)\b/,
  total: /^\W*total\b/,
  pay: /\b(tunai|cash|kembali|kembalian|change|debit|kredit|credit|kartu|card|qris|gopay|ovo|dana|shopeepay|linkaja|edc|dibayar|paid|pembayaran|bayar)\b/,
};
const NOT_ITEM = /^(kasir|cashier|tgl|tanggal|date|jam|time|waktu|meja|table|no\b|nota|struk|order|pelanggan|customer|telp|tel\b|hp\b|npwp|alamat|jl\b|jalan|terima|thank|wifi|password|tunai|cash|kembali|change|debit|kredit|credit|kartu|card|qris|gopay|ovo|dana|bayar|dibayar|paid|pembayaran|selamat|www|http)/i;

export function parseIdr(raw) {
  let s = String(raw ?? '').trim();
  const neg = /^\(.*\)$/.test(s) || /^-/.test(s.replace(/^Rp\.?\s*/i, ''));
  s = s.replace(/Rp\.?/i, '').replace(/[\s()-]/g, '');
  let n;
  const g = s.match(/^(\d{1,3}(?:[.,]\d{3})+)(?:[.,]\d{1,2})?$/);
  if (g) n = Number(g[1].replace(/[.,]/g, ''));
  else if (/^\d+[.,]\d{1,2}$/.test(s)) n = Math.round(Number(s.replace(',', '.')));
  else n = Number(s.replace(/\D/g, ''));
  return Number.isFinite(n) ? (neg ? -n : n) : 0;
}

const clean = s => String(s ?? '').replace(/[×✕]/g, 'x').replace(/\|+/g, ' ').replace(/_{3,}/g, ' ').replace(/\s+/g, ' ').trim();
function stripNoise(line) {
  return line
    .replace(/\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/g, ' ')
    .replace(/\b\d{1,2}[:.]\d{2}(?::\d{2})?(?![\d.,])/g, ' ')
    .replace(/\d{2,}-\d{3,}[\d-]*/g, ' ')
    .replace(/\b\d{10,}\b/g, ' ')
    .replace(/\d+(?:[.,]\d+)?\s*%/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
const lastAmount = line => { const t = stripNoise(line).match(MONEY_G()); return t && t.length ? parseIdr(t[t.length - 1]) : null; };
function niceName(s) {
  let n = s.replace(/^[\s.\-*•·:]+|[\s.\-*•·:@x]+$/gi, '').replace(/\s{2,}/g, ' ');
  const letters = n.replace(/[^A-Za-z]/g, '');
  if (letters.length > 2 && letters.replace(/[^A-Z]/g, '').length / letters.length > 0.8)
    n = n.toLowerCase().replace(/(^|[\s(/-])([a-z])/g, (_, a, b) => a + b.toUpperCase());
  return n;
}
const hasLetters = (s, n = 2) => (s.match(/[A-Za-z]/g) || []).length >= n;

// Format "Rincian Pesanan" group order (ShopeeFood dkk): username, lalu item + harga, opsi, catatan, dan baris "x N".
const cleanUser = line => {
  const t = line.replace(/\b(saya|host)\b/gi, ' ').replace(/[^\w.@-]+/g, ' ').split(/\s+/).filter(w => w.length >= 2);
  return t.length === 1 ? t[0] : '';
};
function parseGroup(L) {
  const items = []; let member = '', me = '', cur = null, noteMode = false, i = 0;
  const finish = qty => {
    const opts = cur.options.join(', ').replace(/[,\s]+$/, '');
    items.push({ member: cur.member, name: niceName(cur.name + (opts ? ` (${opts})` : '')), qty, raw: cur.raw, price: cur.raw, total: cur.raw });
    cur = null; noteMode = false;
  };
  for (; i < L.length; i++) {
    const line = L[i], qm = line.match(QTY_LINE);
    if (cur) {
      if (qm) { finish(+qm[1]); continue; }
      const toks = stripNoise(line).match(RP_G());
      if (/^catatan/i.test(line)) { noteMode = true; continue; }
      if (noteMode) continue;
      if (toks && toks.length) { const t = line.replace(RP_G(), ' ').replace(/\s+/g, ' ').trim(); if (t) cur.name += ' ' + t; continue; } // lanjutan nama + harga coret
      cur.options.push(line);
      continue;
    }
    if (qm) continue;
    if (TOTALS_START.test(line)) break;
    const toks = stripNoise(line).match(RP_G());
    if (toks && toks.length) {
      const vals = toks.map(parseIdr).filter(v => v > 0), name = line.replace(RP_G(), ' ').replace(/\s+/g, ' ').trim();
      if (vals.length && hasLetters(name)) cur = { member, name, raw: Math.min(...vals), options: [] };
      continue;
    }
    const u = cleanUser(line);
    if (u) { member = u; if (/\bsaya\b/i.test(line)) me = u; }
  }
  if (cur) finish(1); // layar terpotong sebelum baris "x N"
  return { items, me, rest: L.slice(i) };
}

function finalize(out) {
  if (out.grouped) {
    const sumTotal = out.items.reduce((s, i) => s + i.raw, 0), sumUnit = out.items.reduce((s, i) => s + i.raw * i.qty, 0);
    const asUnit = out.subtotal != null && Math.abs(sumUnit - out.subtotal) < Math.abs(sumTotal - out.subtotal);
    out.items.forEach(i => {
      if (asUnit || (i.qty > 1 && i.raw % i.qty)) { i.price = i.raw; i.total = i.raw * i.qty; }
      else { i.total = i.raw; i.price = i.qty > 1 ? i.raw / i.qty : i.raw; }
    });
  }
  out.members = [...new Set(out.items.map(i => i.member).filter(Boolean))];
  out.sum = out.items.reduce((s, i) => s + i.total, 0);
  out.warnings = [];
  const idr = n => 'Rp ' + n.toLocaleString('id-ID');
  if (!out.items.length) out.warnings.push('Tidak ada item yang terbaca. Coba foto yang lebih terang dan lurus, atau isi manual.');
  if (out.subtotal != null && Math.abs(out.sum - out.subtotal) > Math.max(100, out.subtotal * 0.01))
    out.warnings.push(`Jumlah item ${idr(out.sum)} beda dengan subtotal di struk ${idr(out.subtotal)}. Mungkin ada item yang terlewat atau salah baca.`);
  const f = out.fees, expected = (out.subtotal ?? out.sum) - f.discount + f.shipping + f.tax + f.other;
  if (out.total != null && out.items.length && Math.abs(expected - out.total) > Math.max(100, out.total * 0.01))
    out.warnings.push(`Total di struk ${idr(out.total)}, sedangkan item + biaya terbaca ${idr(expected)}. Cek diskon, pajak, atau biaya lain.`);
  return out;
}

// Gabungkan beberapa screenshot/foto yang saling tumpang-tindih (item yang sama di ujung & awal dibuang).
export function mergeParsed(list) {
  const parts = (list || []).filter(Boolean);
  if (parts.length <= 1) return parts[0];
  const key = i => `${i.member || ''}|${i.name}|${i.raw ?? i.total}|${i.qty}`.toLowerCase();
  const out = { merchant: '', date: '', items: [], fees: { discount: 0, shipping: 0, tax: 0, other: 0 }, subtotal: null, total: null, sum: 0, warnings: [], me: '', grouped: false, dupDropped: 0 };
  for (const r of parts) {
    out.merchant ||= r.merchant; out.date ||= r.date; out.me ||= r.me || ''; out.grouped ||= !!r.grouped;
    for (const k of Object.keys(out.fees)) out.fees[k] = Math.max(out.fees[k], r.fees[k]);
    if (r.subtotal != null) out.subtotal = r.subtotal;
    if (r.total != null) out.total = r.total;
    const cur = r.items.map(i => ({ ...i })), carry = out.items.length ? out.items[out.items.length - 1].member : '';
    for (const it of cur) { if (it.member) break; it.member = carry; }
    let k = 0;
    for (let n = Math.min(out.items.length, cur.length); n > 0; n--) {
      if (out.items.slice(-n).every((it, j) => key(it) === key(cur[j]))) { k = n; break; }
    }
    out.dupDropped += k; out.items.push(...cur.slice(k));
  }
  return finalize(out);
}

export function parseReceiptLines(lines) {
  const L = (lines || []).map(clean).filter(Boolean);
  const out = { merchant: '', date: '', items: [], fees: { discount: 0, shipping: 0, tax: 0, other: 0 }, subtotal: null, total: null, sum: 0, warnings: [] };
  for (const line of L.slice(0, 5)) {
    if (hasLetters(line, 3) && !/jl\.?|jalan|telp|tel\b|npwp|www|http|@|\d{4,}|kasir|tgl|tanggal|rincian|pesanan|group|detail|ringkasan/i.test(line) && !/^\W*\d/.test(line)) { out.merchant = niceName(line); break; }
  }
  const dm = L.join(' ').match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/);
  if (dm) out.date = `${dm[3].length === 2 ? '20' + dm[3] : dm[3]}-${dm[2].padStart(2, '0')}-${dm[1].padStart(2, '0')}`;

  let pending = null, itemsDone = false, loopLines = L;
  if (L.some(l => QTY_LINE.test(l)) && L.some(l => RP_G().test(l))) {
    const g = parseGroup(L);
    out.items = g.items; out.me = g.me; out.grouped = true; out.merchant = ''; loopLines = g.rest; itemsDone = true;
  }
  const push = (name, qty, unit, total) => {
    name = niceName(name);
    if (!hasLetters(name) || NOT_ITEM.test(name) || total < 100) return;
    if (qty > 1) unit = unit * qty === total ? unit : total % qty === 0 ? total / qty : unit;
    else unit = total;
    out.items.push({ name, qty, price: unit, total });
  };
  for (const line of loopLines) {
    const low = line.toLowerCase();
    const amount = lastAmount(line);
    if (KW.skipCount.test(low)) continue;
    if (KW.subtotal.test(low)) { if (amount != null) out.subtotal = amount; itemsDone = true; pending = null; continue; }
    if (KW.grand.test(low)) { if (amount != null) out.total = amount; itemsDone = true; pending = null; continue; }
    const fee = KW.discount.test(low) ? 'discount' : KW.shipping.test(low) ? 'shipping' : KW.tax.test(low) ? 'tax' : KW.other.test(low) ? 'other' : null;
    if (fee) { if (amount != null) out.fees[fee] += Math.abs(amount); pending = null; continue; }
    if (KW.total.test(low)) { if (amount != null && out.total == null) out.total = amount; itemsDone = true; pending = null; continue; }
    if (KW.pay.test(low)) { itemsDone = true; pending = null; continue; }
    if (itemsDone) continue;
    if (/^[-+*(]/.test(line)) continue; // baris modifier, mis. "- less sugar"

    const body = stripNoise(line);
    let m;
    if ((m = body.match(RX.nxuT))) { push(m[1], +m[2], parseIdr(m[3]), parseIdr(m[4])); pending = null; continue; }
    if ((m = body.match(RX.nuT))) { push(m[1], +m[2], parseIdr(m[3]), parseIdr(m[4])); pending = null; continue; }
    if (pending && (m = body.match(RX.qtyLine))) {
      const a = parseIdr(m[2]), b = m[3] ? parseIdr(m[3]) : null;
      push(pending, +m[1], a, b ?? a); pending = null; continue;
    }
    if (pending && (m = body.match(RX.moneyOnly))) { const v = parseIdr(m[1]); push(pending, 1, v, v); pending = null; continue; }
    if ((m = body.match(RX.xName))) { const t = parseIdr(m[3]); push(m[2], +m[1], t / +m[1], t); pending = null; continue; }
    if ((m = body.match(RX.qNameT))) { const t = parseIdr(m[3]); push(m[2], +m[1], t / +m[1], t); pending = null; continue; }
    if ((m = body.match(RX.nameT))) { const t = parseIdr(m[2]); push(m[1], 1, t, t); pending = null; continue; }
    if (hasLetters(line, 3) && !NOT_ITEM.test(line) && !/\d{4,}/.test(line)) pending = line;
  }
  return finalize(out);
}
