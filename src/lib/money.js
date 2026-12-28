export const formatRupiah = n => new Intl.NumberFormat('id-ID').format(n);
export const parseRupiah = str => Number(String(str).replace(/[^0-9-]/g, '')) || 0;
export function parsePortion(value) {
  const s = String(value ?? '').trim().replace(',', '.');
  const m = s.match(/^((?:\d+(?:\.\d*)?|\.\d+))\s*\/\s*((?:\d+(?:\.\d*)?|\.\d+))$/);
  const n = m ? Number(m[1]) / Number(m[2]) : /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(s) ? Number(s) : NaN;
  return Number.isFinite(n) && n > 0 ? n : 1;
}
export const formatPortion = n => new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(n);
export const escapeHtml = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
export function evaluateAmount(value) {
  const s = String(value).trim().replace(/\./g, '');
  if (!/^[0-9+\-*/()\s]+$/.test(s) || !s) return null;
  // Restricted to arithmetic characters only; no identifiers or property access.
  try { const n = Function('"use strict"; return (' + s + ')')(); return Number.isFinite(n) ? Math.round(n) : null; } catch { return null; }
}
export function attachRupiahFormatting(input, onChange) {
  input.addEventListener('input', () => {
    if (!/[+\-*/()]/.test(input.value)) {
      const end = input.value.length - (input.selectionStart ?? input.value.length);
      input.value = input.value === '' ? '' : formatRupiah(parseRupiah(input.value));
      const pos = Math.max(0, input.value.length - end);
      input.setSelectionRange(pos, pos);
    }
    onChange();
  });
  const commit = () => { const n = evaluateAmount(input.value); input.value = formatRupiah(n ?? parseRupiah(input.value)); onChange(); };
  input.addEventListener('blur', commit);
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); commit(); input.blur(); } });
}
