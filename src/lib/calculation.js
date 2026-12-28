export function calculateBill(orders, people, fees, method) {
  const totalOrder = orders.reduce((s, o) => s + o.qty * o.price, 0);
  const extra = fees.shipping + fees.tax + fees.other;
  const grandTotal = totalOrder - fees.discount + extra;
  const prices = new Map(orders.map(o => [String(o.id), o.price]));
  const raw = people.map(p => Object.entries(p.allocations).reduce((s, [id, qty]) => s + (prices.get(id) || 0) * qty, 0));
  const totalRaw = raw.reduce((s, n) => s + n, 0);
  const len = people.length || 1;
  // Pro-rate: diskon, ongkir, pajak, biaya lain dibagi proporsional pesanan. Average: dibagi rata.
  const exact = raw.map(n => {
    const share = method === 'Pro-rate' ? (totalRaw ? n / totalRaw : 1 / len) : 1 / len;
    return n - fees.discount * share + extra * share;
  });
  const amounts = exact.map(Math.floor);
  let diff = Math.round(grandTotal) - amounts.reduce((s, n) => s + n, 0);
  const ranks = exact.map((n, i) => ({ i, fraction: n - Math.floor(n) })).sort((a, b) => b.fraction - a.fraction);
  // Largest-remainder allocation; also handles negative rounding differences.
  let i = 0;
  while (diff !== 0 && ranks.length && i < 100000) {
    amounts[ranks[i % ranks.length].i] += Math.sign(diff);
    diff -= Math.sign(diff);
    i++;
  }
  return { totalOrder, grandTotal, amounts };
}
