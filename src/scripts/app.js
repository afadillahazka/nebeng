import { formatRupiah as fmt, parseRupiah as money, parsePortion, formatPortion, escapeHtml as esc, attachRupiahFormatting } from '../lib/money.js';
import { calculateBill } from '../lib/calculation.js';
import QRCode from 'qrcode';
import { SHARE_PREFIX, encodeShareData, decodeShareData, publishToSheets, fetchFromSheets } from '../lib/share.js';

const $ = id => document.getElementById(id);
let nextOrderId = 0;
let nextMethodSelectId = 0;
let pending = null;
const DRAFT_KEY = 'nebengbayar_draft_v2';
let clearingDraft = false;
let restoringDraft = false;
function syncMethodSelect(select) {
  const wrapper = select.closest('.method-select');
  if (!wrapper) return;
  const selected = select.options[select.selectedIndex];
  wrapper.querySelector('.method-select-current').textContent = selected?.textContent || '';
  wrapper.querySelectorAll('[role="option"]').forEach(option => {
    const isSelected = option.dataset.value === select.value;
    option.setAttribute('aria-selected', String(isSelected));
    option.tabIndex = isSelected ? 0 : -1;
  });
}
function closeMethodSelect(wrapper, restoreFocus = false) {
  wrapper.classList.remove('is-open');
  wrapper.querySelector('.method-select-trigger').setAttribute('aria-expanded', 'false');
  wrapper.querySelector('.method-select-popover').hidden = true;
  if (restoreFocus) wrapper.querySelector('.method-select-trigger').focus();
}
function openMethodSelect(wrapper) {
  document.querySelectorAll('.method-select.is-open').forEach(open => {
    if (open !== wrapper) closeMethodSelect(open);
  });
  wrapper.classList.add('is-open');
  wrapper.querySelector('.method-select-trigger').setAttribute('aria-expanded', 'true');
  wrapper.querySelector('.method-select-popover').hidden = false;
  wrapper.querySelector('[role="option"][aria-selected="true"]')?.focus();
}
function enhanceMethodSelect(select) {
  if (!select || select.dataset.enhanced) return;
  select.dataset.enhanced = 'true';
  const wrapper = document.createElement('div');
  wrapper.className = 'method-select';
  select.before(wrapper);
  wrapper.append(select);
  select.classList.add('method-select-native');
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');

  const label = select.closest('.field')?.querySelector('label');
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.id = `methodSelect${++nextMethodSelectId}`;
  trigger.className = 'method-select-trigger';
  trigger.setAttribute('role', 'combobox');
  trigger.setAttribute('aria-label', 'Metode pembagian');
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.innerHTML = '<span class="method-select-current"></span><span class="method-select-chevron" aria-hidden="true"></span>';
  if (label) label.htmlFor = trigger.id;
  wrapper.append(trigger);

  const popover = document.createElement('div');
  popover.className = 'method-select-popover';
  popover.id = `methodSelectOptions${nextMethodSelectId}`;
  popover.setAttribute('role', 'listbox');
  popover.hidden = true;
  trigger.setAttribute('aria-controls', popover.id);
  [...select.options].forEach(nativeOption => {
    const option = document.createElement('button');
    option.type = 'button';
    option.className = 'method-select-option';
    option.setAttribute('role', 'option');
    option.dataset.value = nativeOption.value;
    const optionLabel = document.createElement('span');
    optionLabel.textContent = nativeOption.textContent;
    option.append(optionLabel);
    option.tabIndex = -1;
    option.addEventListener('click', () => {
      select.value = option.dataset.value;
      syncMethodSelect(select);
      select.dispatchEvent(new Event('change', { bubbles: true }));
      closeMethodSelect(wrapper, true);
    });
    option.addEventListener('keydown', event => {
      const options = [...popover.querySelectorAll('[role="option"]')];
      const index = options.indexOf(option);
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        options[(index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length].focus();
      } else if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault();
        options[event.key === 'Home' ? 0 : options.length - 1].focus();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        closeMethodSelect(wrapper, true);
      } else if (event.key === 'Tab') {
        closeMethodSelect(wrapper);
      }
    });
    popover.append(option);
  });
  wrapper.append(popover);
  trigger.addEventListener('click', () => {
    if (wrapper.classList.contains('is-open')) closeMethodSelect(wrapper);
    else openMethodSelect(wrapper);
  });
  trigger.addEventListener('keydown', event => {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
      event.preventDefault();
      openMethodSelect(wrapper);
    }
  });
  select.addEventListener('change', () => syncMethodSelect(select));
  syncMethodSelect(select);
}
function syncMethodSelects() {
  document.querySelectorAll('.method-select-native').forEach(syncMethodSelect);
}
const MAIN = () => $('singleForm');
const rootOf = el => el.closest('.place') || MAIN();
const orderRows = r => [...r.querySelectorAll('.orders-body tr')];
const personRows = r => [...r.querySelectorAll('.people-body tr')];
const selected = d => (d.dataset.selected || '').split(',').filter(Boolean);
const allocations = d => { try { return JSON.parse(d.dataset.allocations || '{}'); } catch { return {}; } };

function getPeople(r = MAIN()) {
  return personRows(r).map(tr => {
    const d = tr.querySelector('.order-select');
    const a = allocations(d);
    return { name: tr.querySelector('.name').value.trim(), payTo: (tr.querySelector('.payto')?.value || '').trim(), tr, allocations: Object.fromEntries(selected(d).map(id => [id, parsePortion(a[id])])) };
  });
}
function getOrders(r = MAIN()) {
  const qty = {};
  getPeople(r).forEach(p => Object.entries(p.allocations).forEach(([id, n]) => { qty[id] = (qty[id] || 0) + n; }));
  return orderRows(r).map(tr => ({ id: tr.dataset.orderId, name: tr.querySelector('.order-name').value.trim(), price: money(tr.querySelector('.order-price').value), qty: qty[tr.dataset.orderId] || 0 }));
}
const fees = (r = MAIN()) => Object.fromEntries(['discount', 'shipping', 'other', 'tax'].map(k => [k, money(r.querySelector('.f-' + k).value)]));

function renderOptions(d) {
  const root = rootOf(d);
  const orders = getOrders(root);
  const ids = selected(d).filter(id => orders.some(o => o.id === id));
  const a = allocations(d);
  d.dataset.selected = ids.join(',');
  Object.keys(a).forEach(id => { if (!ids.includes(id)) delete a[id]; });
  ids.forEach(id => { a[id] = parsePortion(a[id]); });
  d.dataset.allocations = JSON.stringify(a);
  const label = d.querySelector('.summary-label');
  label.textContent = ids.length ? ids.map(id => orders.find(o => o.id === id)?.name || 'Pesanan tanpa nama').join(', ') : 'Pilih pesanan';
  label.classList.toggle('placeholder', !ids.length);
  d.querySelector('.option-list').innerHTML = orders.length ? orders.map(o => {
    const isSelected = ids.includes(o.id);
    const participantCount = personRows(root).filter(row => selected(row.querySelector('.order-select')).includes(o.id)).length;
    return `<div class="option-item">
      <label class="option-choice">
        <input type="checkbox" value="${o.id}" ${isSelected ? 'checked' : ''}>
        <span>${esc(o.name || 'Pesanan tanpa nama')} <small class="qty-tag">(${formatPortion(o.qty)} porsi total · ${participantCount} pemesan)</small></span>
      </label>
      ${isSelected ? `<div class="allocation-controls">
        <div class="portion-stepper">
          <button type="button" data-portion-step="-1" data-order-id="${o.id}" aria-label="Kurangi total porsi ${esc(o.name)}" ${o.qty <= 1 ? 'disabled' : ''}>−</button>
          <span>${formatPortion(o.qty)} porsi</span>
          <button type="button" data-portion-step="1" data-order-id="${o.id}" aria-label="Tambah total porsi ${esc(o.name)}">+</button>
        </div>
        <button type="button" class="share-one-button" data-share-one data-order-id="${o.id}">Bagi 1 porsi rata</button>
        <small>${participantCount ? `${formatPortion(o.qty / participantCount)} porsi per orang` : ''}</small>
      </div>
      <details class="manual-allocation">
        <summary>Manual</summary>
        <input class="allocation-input" type="text" value="${formatPortion(a[o.id])}" aria-label="Porsi untuk pemesan ini: ${esc(o.name)}">
      </details>` : ''}
    </div>`;
  }).join('') : '<div class="option-empty">Belum ada pesanan. Tambah dulu di atas.</div>';
}
function rebuild() { document.querySelectorAll('.order-select').forEach(renderOptions); }
function addOrder(r = MAIN()) {
  const tr = document.createElement('tr');
  tr.dataset.orderId = String(++nextOrderId);
  tr.innerHTML = `<td data-label="Pesanan"><input class="order-name" placeholder="mis. Nasi Goreng"></td>
    <td data-label="Harga Satuan"><input type="text" inputmode="numeric" class="order-price price-input" value="0"></td>
    <td class="remove-row"><button type="button" class="row-remove" data-remove-order aria-label="Hapus pesanan"><span class="remove-icon">✕</span><span class="remove-text">Hapus Pesanan</span></button></td>`;
  r.querySelector('.orders-body').append(tr);
  attachRupiahFormatting(tr.querySelector('.order-price'), calculate);
  tr.querySelector('.order-name').addEventListener('input', () => { rebuild(); calculate(); });
  rebuild(); calculate(); tr.querySelector('.order-name').focus();
}
function addPerson(r = MAIN()) {
  const tr = document.createElement('tr');
  tr.innerHTML = `<td data-label="Nama"><input class="name" list="peopleNames" placeholder="Nama" autocomplete="off"></td>
    <td data-label="Pesanan"><details class="order-select"><summary><span class="summary-label placeholder">Pilih pesanan</span></summary><div class="option-list"></div></details></td>
    <td class="payto-cell is-off" data-label="Bayar ke"><input class="payto" list="${r === MAIN() ? 'payeeOptions' : 'peopleNames'}" placeholder="Nama penerima" autocomplete="off"></td>
    <td class="final-cell final final-row" data-label="Final">0</td>
    <td class="remove-row"><button type="button" class="row-remove" data-remove-person aria-label="Hapus pemesan"><span class="remove-icon">✕</span><span class="remove-text">Hapus Pemesan</span></button></td>`;
  r.querySelector('.people-body').append(tr);
  tr.querySelector('.name').addEventListener('input', calculate);
  tr.querySelector('.payto')?.addEventListener('input', calculate);
  rebuild(); calculate(); tr.querySelector('.name').focus();
}
const payMode = () => document.querySelector('input[name="payMode"]:checked')?.value || 'single';
const keyOf = s => String(s || '').trim().toLowerCase();
let payeeInfo = {}, payeeSig = null, optsSig = null;
function computePayees(people, amounts) {
  const map = new Map();
  people.forEach((p, i) => {
    const k = keyOf(p.payTo); if (!k) return;
    if (!map.has(k)) map.set(k, { k, n: p.payTo, from: [], total: 0 });
    const e = map.get(k);
    if (k !== keyOf(p.name)) { e.from.push(p.name || 'Tanpa nama'); e.total += amounts[i] || 0; }
  });
  return [...map.values()];
}
function applyPayMode() {
  const multi = payMode() === 'multi';
  $('formView').dataset.payMode = multi ? 'multi' : 'single';
  MAIN().querySelectorAll('.payto-cell').forEach(el => el.classList.toggle('is-off', !multi));
  $('paySingle').classList.toggle('is-off', multi);
  $('payMulti').classList.toggle('is-off', !multi);
}
function renderPayees(payees, people) {
  const names = [...new Map(people.flatMap(p => [p.name, p.payTo]).filter(Boolean).map(n => [keyOf(n), n])).values()];
  const os = names.join('|');
  if (os !== optsSig) { optsSig = os; $('payeeOptions').innerHTML = names.map(n => `<option value="${esc(n)}">`).join(''); }
  const totalText = e => e.from.length ? `Menerima Rp ${fmt(e.total)} dari ${e.from.length} orang` : 'Belum ada yang transfer ke sini';
  const sig = payees.map(e => e.k).join('|');
  if (sig !== payeeSig) {
    payeeSig = sig;
    $('payeeCards').innerHTML = payees.length ? payees.map(e => { const i = payeeInfo[e.k] || {}; return `<div class="payee-card" data-key="${esc(e.k)}"><strong>${esc(e.n)}</strong><div class="payee-total field-hint">${esc(totalText(e))}</div><div class="row-fields-2"><div><label>No. Rekening <span class="opt">(opsional)</span></label><input class="payee-acc" inputmode="numeric" placeholder="mis. 1234567890" value="${esc(i.a || '')}"></div><div><label>Bank <span class="opt">(opsional)</span></label><input class="payee-bank" placeholder="mis. BCA" value="${esc(i.b || '')}"></div></div></div>`; }).join('') : '<div class="option-empty">Isi kolom "Bayar ke" di Pemesan, penerimanya muncul di sini.</div>';
  } else payees.forEach(e => { const el = [...$('payeeCards').querySelectorAll('.payee-card')].find(c => c.dataset.key === e.k)?.querySelector('.payee-total'); if (el) el.textContent = totalText(e); });
}
function calculate() {
  syncMethodSelects();
  applyType();
  if (billType() === 'multi') return calcPlaces();
  const orders = getOrders(), people = getPeople(), f = fees();
  const bill = calculateBill(orders, people, f, $('method').value);
  people.forEach((p, i) => { p.tr.querySelector('.final').textContent = fmt(bill.amounts[i] || 0); });
  const names = people.map(p => p.name);
  const unassigned = orders.filter(o => !o.qty);
  const warnings = [];
  const restaurantName = $('restaurant').value.trim();
  const restaurantWarning = $('restaurantWarning');
  if (restaurantWarning) restaurantWarning.style.display = restaurantName ? 'none' : 'block';
  $('restaurant').setAttribute('aria-invalid', String(!restaurantName));
  if (unassigned.length) warnings.push('Pilih pemesan untuk pesanan ini: ' + unassigned.map(o => o.name || 'Pesanan tanpa nama').join('; '));
  if (names.some(n => !n)) warnings.push('Isi nama untuk setiap pemesan.');
  if (new Set(names).size !== names.length) warnings.push('Nama pemesan harus unik.');
  if (payMode() === 'multi' && people.some(p => !p.payTo)) warnings.push('Isi "Bayar ke" untuk setiap pemesan.');
  if (!people.length) warnings.push('Tambahkan minimal satu pemesan.');
  if (!orders.length) warnings.push('Tambahkan minimal satu pesanan.');
  if (f.discount > bill.totalOrder) warnings.push('Diskon tidak boleh melebihi total pesanan.');
  $('warningArea').innerHTML = warnings.map(s => `<div class="warning-note">${esc(s)}</div>`).join('');
  formInvalid = !!warnings.length || !restaurantName;
  setSaveHint('saveHint', restaurantName ? warnings : ['Isi nama resto.', ...warnings]);
  $('totalPeople').textContent = `${new Set(names.filter(Boolean)).size} orang`;
  $('totalOrder').textContent = fmt(bill.totalOrder);
  [['totalDiscount', f.discount, '−'], ['totalShipping', f.shipping, '+'], ['totalOtherFee', f.other, '+'], ['totalTax', f.tax, '+']].forEach(([id, n, sign]) => { $(id).textContent = `${sign} ${fmt(n)}`; });
  $('grandTotal').textContent = fmt(bill.grandTotal);
  applyPayMode(); renderPayees(computePayees(people, bill.amounts), people);
  updateStickyBar();
  return bill;
}

function buildBillBreakdown(orders, people, bill, f, method) {
  const totalRaw = orders.reduce((sum, o) => sum + o.price * o.qty, 0);
  const count = people.length;
  return people.map((person, index) => {
    const items = Object.entries(person.allocations).map(([id, qty]) => {
      const order = orders.find(o => o.id === id);
      if (!order) return null;
      const original = order.price * qty;
      const discount = method === 'Pro-rate' && totalRaw > 0 ? f.discount * original / totalRaw : 0;
      return { name: order.name || 'Pesanan tanpa nama', qty, unitPrice: order.price, original, discount, afterDiscount: original - discount };
    }).filter(Boolean);
    const subtotal = items.reduce((sum, item) => sum + item.original, 0);
    const discount = method === 'Pro-rate' ? items.reduce((sum, item) => sum + item.discount, 0) : (count ? f.discount / count : 0);
    const share = method === 'Pro-rate' ? (totalRaw > 0 ? subtotal / totalRaw : (count ? 1 / count : 0)) : (count ? 1 / count : 0);
    const extraPerPerson = (f.shipping + f.tax + f.other) * share;
    return {
      items, subtotal, discount,
      shipping: f.shipping * share,
      tax: f.tax * share,
      other: f.other * share,
      method, total: bill.amounts[index] || 0,
      v: 2, roundingAdjustment: (bill.amounts[index] || 0) - (subtotal - discount + extraPerPerson)
    };
  });
}
function buildData() {
  const orders = getOrders(), people = getPeople(), f = fees(), method = $('method').value;
  const bill = calculate();
  const multi = payMode() === 'multi', payees = computePayees(people, bill.amounts);
  const breakdowns = buildBillBreakdown(orders, people, bill, f, method);
  const now = new Date();
  return {
    r: $('restaurant').value.trim(), m: method,
    p: people.map((person, index) => ({
      n: person.name,
      o: Object.entries(person.allocations).map(([id, qty]) => {
        const name = orders.find(o => o.id === id)?.name || 'Pesanan tanpa nama';
        return name + (qty !== 1 ? ` ×${formatPortion(qty)}` : '');
      }).join(', '),
      f: bill.amounts[index], breakdown: breakdowns[index],
      ...(multi ? { py: person.payTo, ps: keyOf(person.payTo) === keyOf(person.name) } : {})
    })),
    tp: `${people.length} orang`, to: bill.totalOrder, gt: bill.grandTotal,
    disc: f.discount, ship: f.shipping, tax: f.tax, other: f.other,
    pm: multi ? 'multi' : 'single',
    pts: multi ? payees.map(e => ({ n: e.n, a: payeeInfo[e.k]?.a || '', b: payeeInfo[e.k]?.b || '', t: e.total, c: e.from.length })) : undefined,
    pt: !multi && $('payToName').value.trim() ? { n: $('payToName').value.trim(), a: $('payToAccount').value.trim(), b: $('payToBank').value.trim() } : null,
    dt: now.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }) + ' · ' + now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
  };
}
function breakdownHtml(person) {
  const b = person.breakdown;
  if (!b || !Array.isArray(b.items)) return '';
  const row = (label, value, cls = '') => `<div class="bill-detail-row ${cls}"><span>${esc(label)}</span><span>${value}</span></div>`;
  const itemsHtml = b.items.map(item => {
    const original = Number(item.original) || 0, discount = Number(item.discount) || 0;
    return `<div class="bill-detail-item">
      <div class="bill-item-name">${esc(item.name)} ${item.qty !== 1 ? `<span>×${formatPortion(item.qty)}</span>` : ''}</div>
      ${row('Harga asli', `Rp ${fmt(original)}`)}
      ${b.method === 'Pro-rate' && discount > 0 ? `
        ${row('Diskon', `− Rp ${fmt(Math.round(discount))}`, 'bill-discount')}
        ${row('Setelah diskon', `Rp ${fmt(Math.round(original - discount))}`, 'bill-after-discount')}` : ''}
    </div>`;
  }).join('');
  const adjustments = b.method === 'Average' && !b.v
    ? '<p class="bill-detail-note">Metode Average: Grand Total dibagi rata. Harga makanan di atas hanya sebagai referensi.</p>'
    : `${row('Subtotal', `Rp ${fmt(b.subtotal)}`, 'bill-subtotal')}
       ${b.discount > 0 ? row(b.method === 'Average' ? 'Diskon (dibagi rata)' : 'Total Diskon', `− Rp ${fmt(Math.round(b.discount))}`, 'bill-discount') : ''}
       ${b.shipping ? row('Ongkir', `+ Rp ${fmt(Math.round(b.shipping))}`) : ''}
       ${b.tax ? row('Pajak', `+ Rp ${fmt(Math.round(b.tax))}`) : ''}
       ${b.other ? row('Biaya Lain', `+ Rp ${fmt(Math.round(b.other))}`) : ''}
       ${Math.abs(b.roundingAdjustment || 0) > 0.001 ? row('Penyesuaian Pembulatan', `${b.roundingAdjustment >= 0 ? '+' : '−'} Rp ${fmt(Number(Math.abs(b.roundingAdjustment).toFixed(2)))}`) : ''}`;
  return `<details class="bill-breakdown"><summary><span class="detail-open">Lihat Rincian</span><span class="detail-close">Tutup Rincian</span></summary>
    <div class="bill-detail-content">${itemsHtml}<div class="bill-detail-adjustments">${adjustments}${row('Total Bayar', `Rp ${fmt(b.total)}`, 'bill-detail-total')}</div></div></details>`;
}
function summaryHtml(d, readOnly = false) {
  if (d.bt === 'multi') return summaryHtml2(d, readOnly);
  const people = (d.p || []).map(person => `<div class="bill-person-card"><div class="share-person-row"><div class="share-person-main">
    <span class="p-name">${esc(person.n)}</span>${person.o ? `<span class="p-order">${esc(person.o)}</span>` : ''}${person.py ? `<span class="p-payto">${person.ps ? 'Bayar sendiri, tidak perlu transfer' : 'Transfer ke ' + esc(person.py)}</span>` : ''}</div>
    <span class="p-amount">Rp ${fmt(Math.round(person.f))}</span></div>${breakdownHtml(person)}</div>`).join('');
  const adjustments = [['Diskon', d.disc, '−'], ['Ongkos Kirim', d.ship, '+'], ['Pajak', d.tax, '+'], ['Biaya Lain', d.other, '+']]
    .filter(([, n]) => n).map(([label, n, sign]) => `<div class="summary-row"><span class="label">${label}</span><span class="value">${sign} Rp ${fmt(n)}</span></div>`).join('');
  const paymentHtml = d.pt ? `<section class="receipt"><div class="section-label">Bayar ke</div><strong>${esc(d.pt.n)}</strong>
    ${d.pt.b ? `<div class="bank-name">${esc(d.pt.b)}</div>` : ''}
    ${d.pt.a ? `<div class="account-row"><span class="account-number">${esc(d.pt.a)}</span>
      <button type="button" class="btn btn-copy-account" data-copy-account="${esc(d.pt.a)}">Salin</button></div>` : ''}</section>` : '';
  const multiPayHtml = d.pm === 'multi' && Array.isArray(d.pts) ? `<section class="receipt"><div class="section-label">Bayar ke</div>${d.pts.map(t => `<div class="payee-block"><strong>${esc(t.n)}</strong>
    <div class="bank-name">${t.c ? `Menerima Rp ${fmt(t.t)} dari ${t.c} orang` : 'Belum ada yang transfer ke sini'}</div>
    ${t.b ? `<div class="bank-name">${esc(t.b)}</div>` : ''}
    ${t.a ? `<div class="account-row"><span class="account-number">${esc(t.a)}</span><button type="button" class="btn btn-copy-account" data-copy-account="${esc(t.a)}">Salin</button></div>` : ''}</div>`).join('')}</section>` : '';
  const actionsHtml = readOnly ? `<div class="summary-panel-actions"><button type="button" class="btn btn-save" id="shareBillBtn">Bagikan Tagihan</button></div><p class="footer">Dibuat dengan Nebeng Bayar</p>`
    : `<div class="summary-panel-actions"><button type="button" class="btn btn-secondary" id="editBtn">← Edit</button><button type="button" class="btn btn-save" id="publishBtn">Buat Link Bagikan</button></div>`;
  return `${multiPayHtml || paymentHtml}<section class="receipt"><div class="section-label">${esc(d.r)}</div><p class="field-hint">${esc(d.dt || '')} · dibagi ${d.m === 'Pro-rate' ? 'pro-rate' : 'rata'}</p>${people}</section>
    <section class="receipt"><div class="summary-row"><span class="label">Jumlah Pemesan</span><span class="value">${esc(d.tp)}</span></div>
    <div class="summary-row"><span class="label">Total Pesanan</span><span class="value">Rp ${fmt(d.to)}</span></div>${adjustments}
    <div class="summary-row total"><span>Grand Total</span><span class="value">Rp ${fmt(d.gt)}</span></div></section>${actionsHtml}`;
}
function showSummary() {
  calculate();
  const multi = billType() === 'multi', nameEl = $(multi ? 'eventName' : 'restaurant');
  if (!nameEl.value.trim()) { nameEl.focus(); return; }
  if (formInvalid) { jumpToProblem(multi); return; }
  saveDraft();
  pending = multi ? buildData2() : buildData();
  $('summaryView').innerHTML = summaryHtml(pending);
  $('formView').hidden = true; $('summaryView').hidden = false;
  window.scrollTo(0, 0);
}
function showShared(data) {
  $('formView').hidden = true; $('summaryView').hidden = true;
  $('updatePopup')?.remove();
  document.querySelector('.tagline').textContent = 'Ringkasan tagihan · tampilan hanya-lihat';
  $('sharedView').innerHTML = summaryHtml(data, true); $('sharedView').hidden = false;
  $('shareBillBtn')?.addEventListener('click', () => shareBillMessage(data.r || 'restoran', location.href));
}
function shareText(restaurantName, url) {
  return `Halo!\n\nIni rincian patungan kamu di ${restaurantName}.\n\nCek dulu ya, siapa tahu ada pesanan atau nominal yang perlu dikoreksi.\n\nLihat tagihannya di sini:\n${url}\n\nMakasih udah Nebeng Bayar!`;
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    const textarea = document.createElement('textarea');
    textarea.value = text; textarea.style.position = 'fixed'; textarea.style.opacity = '0';
    document.body.appendChild(textarea); textarea.focus(); textarea.select();
    let copied = false;
    try { copied = document.execCommand('copy'); } catch { copied = false; }
    textarea.remove(); return copied;
  }
}
async function shareBillMessage(restaurantName, url) {
  const text = shareText(restaurantName, url);
  if (navigator.share) {
    try { await navigator.share({ text }); return; }
    catch (error) { if (error.name === 'AbortError') return; console.warn('Native share gagal:', error); }
  }
  alert(await copyText(text) ? 'Pesan tagihan berhasil disalin!' : 'Gagal menyalin pesan. Silakan salin secara manual.');
}
async function showModal(url, billData = pending) {
  const overlay = document.createElement('div');
  overlay.className = 'share-overlay';
  overlay.innerHTML = `<div class="share-box">
    <div class="section-label">Link Siap Dibagikan</div>
    <p class="field-hint">Scan QR Code atau bagikan rincian tagihan.</p>
    <div class="qr-container"><canvas id="billQRCode"></canvas></div>
    <div class="share-link-row"><input id="shareUrlInput" type="text" readonly><button type="button" class="btn btn-copy" id="copyLinkBtn">Bagikan</button></div>
    <div class="share-actions">
      <button type="button" class="btn btn-add" id="downloadQRBtn">Download QR Code</button>
      <button type="button" class="btn btn-add" id="previewLinkBtn">Buka Pratinjau</button>
      <button type="button" class="btn btn-add" id="closeShareBtn">Tutup</button>
    </div></div>`;
  document.body.append(overlay);
  const canvas = overlay.querySelector('#billQRCode');
  const input = overlay.querySelector('#shareUrlInput');
  const shareBtn = overlay.querySelector('#copyLinkBtn');
  const downloadBtn = overlay.querySelector('#downloadQRBtn');
  input.value = url;
  try {
    await QRCode.toCanvas(canvas, url, { width: 240, margin: 2, errorCorrectionLevel: 'M', color: { dark: '#1C1C1A', light: '#FFFFFF' } });
  } catch (error) {
    console.error('Gagal membuat QR Code:', error);
    overlay.querySelector('.qr-container').textContent = 'QR Code gagal dibuat. Gunakan link di bawah.';
    downloadBtn.disabled = true;
  }
  shareBtn.addEventListener('click', async () => {
    const text = shareText(billData?.r || 'restoran', url);
    const isMobile = window.matchMedia('(pointer: coarse)').matches;
    if (isMobile && navigator.share) {
      try { await navigator.share({ text }); return; }
      catch (error) { if (error.name === 'AbortError') return; console.warn('Native share gagal:', error); }
    }
    shareBtn.textContent = await copyText(text) ? 'Pesan berhasil disalin!' : 'Gagal menyalin';
    setTimeout(() => { if (shareBtn.isConnected) shareBtn.textContent = 'Bagikan'; }, 2000);
  });
  downloadBtn.addEventListener('click', () => {
    const link = document.createElement('a');
    link.download = 'NebengBayar-QR.png'; link.href = canvas.toDataURL('image/png'); link.click();
  });
  overlay.querySelector('#previewLinkBtn').addEventListener('click', () => window.open(url, '_blank', 'noopener'));
  overlay.querySelector('#closeShareBtn').addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
}
async function publish() {
  if (!pending) return;
  const btn = $('publishBtn'); btn.disabled = true; btn.textContent = 'Menyimpan...';
  try {
    const id = await publishToSheets(pending);
    addHistory(id, pending);
    await showModal(`${location.origin}${location.pathname}?bill=${encodeURIComponent(id)}`, pending);
  } catch (error) {
    console.warn('Gagal menyimpan tagihan, menggunakan fallback:', error);
    await showModal(`${location.origin}${location.pathname}${SHARE_PREFIX}${encodeShareData(pending)}`, pending);
  } finally { btn.disabled = false; btn.textContent = 'Buat Link Bagikan'; }
}
function popup() {
  const el = $('updatePopup'), closeBtn = $('closeUpdatePopup');
  if (!el || !closeBtn) return;
  let countdown = $('popupCountdown');
  if (!countdown) {
    closeBtn.textContent = 'Tutup (';
    countdown = document.createElement('span'); countdown.id = 'popupCountdown';
    closeBtn.append(countdown, document.createTextNode(')'));
  }
  let seconds = 8;
  el.classList.add('is-visible'); el.setAttribute('aria-hidden', 'false');
  document.body.classList.add('update-popup-open');
  countdown.textContent = String(seconds);
  let timer;
  const close = () => {
    clearInterval(timer); el.classList.remove('is-visible'); el.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('update-popup-open');
  };
  closeBtn.addEventListener('click', close, { once: true });
  timer = setInterval(() => { seconds--; countdown.textContent = String(seconds); if (seconds <= 0) close(); }, 1000);
}
document.addEventListener('click', async e => {
  const btn = e.target.closest('[data-copy-account]');
  if (!btn) return;
  const account = btn.dataset.copyAccount;
  if (!account) return;
  btn.textContent = await copyText(account) ? 'Tersalin!' : 'Gagal menyalin';
  setTimeout(() => { if (btn.isConnected) btn.textContent = 'Salin'; }, 1500);
});
function events() {
  enhanceMethodSelect($('method'));
  document.addEventListener('click', event => {
    if (event.target.closest('.method-select')) return;
    document.querySelectorAll('.method-select.is-open').forEach(closeMethodSelect);
  });
  // CUSTOM RESET POPUP
const resetOverlay = $('resetOverlay');
const clearDraftBtn = $('clearDraftBtn');
const cancelResetBtn = $('cancelResetBtn');
const confirmResetBtn = $('confirmResetBtn');

let previousFocus = null;

const closeResetPopup = () => {
  resetOverlay.hidden = true;
  document.body.classList.remove('reset-popup-open');

  previousFocus?.focus();
};

[clearDraftBtn, $('clearDraftBtn2')].forEach(b => b?.addEventListener('click', () => {
  previousFocus = document.activeElement;

  resetOverlay.hidden = false;
  document.body.classList.add('reset-popup-open');

  cancelResetBtn.focus();
}));

// BATAL
cancelResetBtn?.addEventListener('click', closeResetPopup);

// KONFIRMASI HAPUS
confirmResetBtn?.addEventListener('click', () => {
  clearingDraft = true;

  localStorage.removeItem(DRAFT_KEY);
  try { sessionStorage.setItem('nb_scroll_top', '1'); history.scrollRestoration = 'manual'; } catch {}
  window.scrollTo(0, 0);

  location.reload();
});

// KLIK AREA GELAP
resetOverlay?.addEventListener('click', e => {
  if (e.target === resetOverlay) {
    closeResetPopup();
  }
});

// TOMBOL ESC
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !resetOverlay.hidden) {
    closeResetPopup();
  }
});
  $('restaurant').addEventListener('input', calculate);
  $('addOrderBtn').addEventListener('click', () => addOrder());
  $('addPersonBtn').addEventListener('click', () => addPerson());
  $('saveBtn').addEventListener('click', showSummary);
  $('stickySaveBtn').addEventListener('click', () => $(billType() === 'multi' ? 'saveBtn2' : 'saveBtn').click());
  let stickyFrame = 0;
  const scheduleStickyUpdate = () => {
    if (stickyFrame) return;
    stickyFrame = requestAnimationFrame(() => {
      stickyFrame = 0;
      updateStickyBar();
    });
  };
  window.addEventListener('scroll', scheduleStickyUpdate, { passive: true });
  window.addEventListener('resize', scheduleStickyUpdate);
  ['discount', 'shipping', 'otherFee', 'tax'].forEach(id => attachRupiahFormatting($(id), calculate));
  $('method').addEventListener('change', calculate);
  document.querySelectorAll('input[name="billType"]').forEach(r => r.addEventListener('change', calculate));
  $('addPlaceBtn').addEventListener('click', () => addPlace());
  $('netToggle').addEventListener('change', calculate);
  $('eventName').addEventListener('input', calculate);
  $('saveBtn2').addEventListener('click', showSummary);
  document.addEventListener('input', e => { if (e.target.closest('.place')) calculate(); });
  document.addEventListener('change', e => { if (e.target.matches('.place .f-method, .place .pay-mode input')) calculate(); });
  document.querySelectorAll('input[name="payMode"]').forEach(r => r.addEventListener('change', calculate));
  document.addEventListener('input', e => {
    const c = e.target.closest?.('.payee-card'); if (!c) return;
    const info = { a: c.querySelector('.payee-acc').value.trim(), b: c.querySelector('.payee-bank').value.trim() }, pc = c.closest('.place');
    if (pc) (pc._pi || (pc._pi = {}))[c.dataset.key] = info; else payeeInfo[c.dataset.key] = info;
  });
  document.addEventListener('click', e => {
    const shareButton = e.target.closest('[data-share-one], [data-portion-step]');
    if (shareButton) {
      e.preventDefault();
      const d = shareButton.closest('.order-select');
      const root = rootOf(d);
      const id = shareButton.dataset.orderId;
      const order = getOrders(root).find(item => item.id === id);
      const participants = personRows(root)
        .map(row => row.querySelector('.order-select'))
        .filter(select => selected(select).includes(id));
      if (order && participants.length) {
        const total = shareButton.hasAttribute('data-share-one')
          ? 1
          : Math.max(1, Math.round(order.qty) + Number(shareButton.dataset.portionStep));
        const each = total / participants.length;
        participants.forEach(select => {
          const a = allocations(select);
          a[id] = each;
          select.dataset.allocations = JSON.stringify(a);
        });
        rebuild();
        calculate();
      }
      return;
    }
    const orderBtn = e.target.closest('[data-remove-order]');
    if (orderBtn) {
      const id = orderBtn.closest('tr').dataset.orderId;
      orderBtn.closest('tr').remove();
      document.querySelectorAll('.order-select').forEach(d => {
        d.dataset.selected = selected(d).filter(x => x !== id).join(',');
        const a = allocations(d); delete a[id]; d.dataset.allocations = JSON.stringify(a);
      });
      rebuild(); calculate();
    }
    const personBtn = e.target.closest('[data-remove-person]');
    if (personBtn) { personBtn.closest('tr').remove(); rebuild(); calculate(); }
    const hc = e.target.closest('[data-h-copy]'), ho = e.target.closest('[data-h-open]'), hd = e.target.closest('[data-h-del]');
    if (hc) copyText(billUrl(hc.dataset.hCopy)).then(ok => { hc.textContent = ok ? 'Tersalin!' : 'Gagal'; setTimeout(() => { if (hc.isConnected) hc.textContent = 'Salin link'; }, 1500); });
    if (ho) window.open(billUrl(ho.dataset.hOpen), '_blank', 'noopener');
    if (hd) { saveHistory(loadHistory().filter(h => h.id !== hd.dataset.hDel)); renderHistory(); }
    const pl = e.target.closest('.place');
    if (pl && e.target.closest('[data-add-order]')) addOrder(pl);
    if (pl && e.target.closest('[data-add-person]')) addPerson(pl);
    if (pl && e.target.closest('[data-remove-place]')) { pl.remove(); calculate(); }
    if (e.target.id === 'editBtn') { $('summaryView').hidden = true; $('formView').hidden = false; pending = null; updateStickyBar(); }
    if (e.target.id === 'publishBtn') publish();
    document.querySelectorAll('.order-select[open]').forEach(d => { if (!d.contains(e.target)) d.open = false; });
  });
  document.addEventListener('change', e => {
    const d = e.target.closest('.order-select');
    if (d && e.target.matches('input[type="checkbox"]')) {
      const a = allocations(d), id = e.target.value;
      if (e.target.checked) a[id] = a[id] || 1; else delete a[id];
      d.dataset.selected = [...d.querySelectorAll('input[type="checkbox"]:checked')].map(x => x.value).join(',');
      d.dataset.allocations = JSON.stringify(a); rebuild(); calculate();
    }
    if (d && e.target.matches('.allocation-input')) {
      const id = e.target.closest('.option-item').querySelector('[type="checkbox"]').value;
      const a = allocations(d); a[id] = parsePortion(e.target.value);
      d.dataset.allocations = JSON.stringify(a); rebuild(); calculate();
    }
  });
}
async function init() {
  try {
    if (sessionStorage.getItem('nb_scroll_top')) {
      sessionStorage.removeItem('nb_scroll_top'); history.scrollRestoration = 'auto';
      window.scrollTo(0, 0); requestAnimationFrame(() => window.scrollTo(0, 0));
    }
  } catch {}
  const billId = new URLSearchParams(location.search).get('bill');
  if (billId) {
    $('sharedView').hidden = false; $('formView').hidden = true;
    $('sharedView').innerHTML = '<section class="receipt loading-card"><div class="loading-spinner"></div><p>Memuat data tagihan...</p></section>';
    try { showShared(await fetchFromSheets(billId)); }
    catch (error) { console.warn(error); $('sharedView').innerHTML = '<div class="warning-note">Gagal memuat data tagihan. Link mungkin tidak valid atau server bermasalah.</div>'; }
    return;
  }
  if (location.hash.startsWith(SHARE_PREFIX)) {
    try { showShared(decodeShareData(location.hash.slice(SHARE_PREFIX.length))); return; }
    catch (error) { console.warn('Link tidak valid:', error); }
  }
  events();
  restoringDraft = true;
  const restored = restoreDraft();
  if (!restored) {
    $('ordersBody').replaceChildren();
    $('peopleBody').replaceChildren();
    addOrder(); addPerson();
  }
  restoringDraft = false;
  renderHistory();
  calculate();
  enableAutoSave();
  // popup();
}
// =====================================================
// LOCAL DRAFT: AUTO SAVE + RESTORE
// =====================================================
function saveDraft() {
  if (clearingDraft || restoringDraft || !$('formView') || $('formView').hidden) return;
  try {
    const data = {
      restaurant: $('restaurant').value,
      orders: getOrders().map(o => ({ id: o.id, name: o.name, price: o.price })),
      people: getPeople().map(p => ({ name: p.name, payTo: p.payTo, allocations: p.allocations })),
      fees: fees(), method: $('method').value,
      payToName: $('payToName').value,
      payToAccount: $('payToAccount').value,
      payToBank: $('payToBank').value,
      payMode: payMode(), payeeInfo,
      billType: billType(), eventName: $('eventName').value, net: $('netToggle').checked, places: packPlaces()
    };
    localStorage.setItem(DRAFT_KEY, JSON.stringify(data));
  } catch (error) { console.warn('Gagal menyimpan draft:', error); }
}
function restoreDraft() {
  let saved;
  try { saved = localStorage.getItem(DRAFT_KEY); } catch { return false; }
  if (!saved) return false;
  try {
    const data = JSON.parse(saved);
    if (!data || !Array.isArray(data.orders) || !Array.isArray(data.people)) return false;
    $('restaurant').value = data.restaurant || '';
    $('discount').value = fmt(data.fees?.discount || 0);
    $('shipping').value = fmt(data.fees?.shipping || 0);
    $('otherFee').value = fmt(data.fees?.other || 0);
    $('tax').value = fmt(data.fees?.tax || 0);
    $('method').value = ['Pro-rate', 'Average'].includes(data.method) ? data.method : 'Pro-rate';
    $('payToName').value = data.payToName || '';
    $('payToAccount').value = data.payToAccount || '';
    $('payToBank').value = data.payToBank || '';
    const pmRadio = document.querySelector(`input[name="payMode"][value="${data.payMode === 'multi' ? 'multi' : 'single'}"]`);
    if (pmRadio) pmRadio.checked = true;
    payeeInfo = data.payeeInfo && typeof data.payeeInfo === 'object' ? data.payeeInfo : {};
    $('ordersBody').replaceChildren();
    $('peopleBody').replaceChildren();
    nextOrderId = 0;
    // Rebuild original order IDs before restoring participant allocations.
    for (const order of data.orders) {
      addOrder();
      const tr = $('ordersBody').lastElementChild;
      const id = String(order.id);
      if (!/^\d+$/.test(id)) throw new Error('ID draft tidak valid');
      tr.dataset.orderId = id;
      tr.querySelector('.order-name').value = order.name || '';
      tr.querySelector('.order-price').value = fmt(Number(order.price) || 0);
      nextOrderId = Math.max(nextOrderId, Number(id));
    }
    for (const person of data.people) {
      addPerson();
      const tr = $('peopleBody').lastElementChild;
      tr.querySelector('.name').value = person.name || '';
      tr.querySelector('.payto').value = person.payTo || '';
      const d = tr.querySelector('.order-select');
      const a = person.allocations && typeof person.allocations === 'object' ? person.allocations : {};
      d.dataset.selected = Object.keys(a).join(',');
      d.dataset.allocations = JSON.stringify(a);
    }
    $('places').replaceChildren();
    (Array.isArray(data.places) ? data.places : []).forEach(restorePlace);
    $('eventName').value = data.eventName || ''; $('netToggle').checked = data.net !== false;
    const btRadio = document.querySelector(`input[name="billType"][value="${data.billType === 'multi' ? 'multi' : 'single'}"]`);
    if (btRadio) btRadio.checked = true;
    rebuild(); calculate();
    return true;
  } catch (error) {
    console.warn('Gagal memulihkan draft:', error);
    return false;
  }
}
function enableAutoSave() {
  let timer;
  const schedule = () => {
    if (clearingDraft || restoringDraft) return;
    clearTimeout(timer);
    timer = setTimeout(saveDraft, 300);
  };
  document.addEventListener('input', schedule);
  document.addEventListener('change', schedule);
  document.addEventListener('click', e => {
    if (e.target.closest('[data-remove-order], [data-remove-person], #addOrderBtn, #addPersonBtn')) schedule();
  });
  window.addEventListener('pagehide', () => { clearTimeout(timer); saveDraft(); });
}

// ===================== TIPE 2: BEBERAPA TEMPAT =====================
const billType = () => document.querySelector('input[name="billType"]:checked')?.value || 'single';
function applyType() {
  const m = billType() === 'multi';
  $('singleForm').classList.toggle('is-off', m);
  $('multiForm').classList.toggle('is-off', !m);
}
let placeSeq = 0;
function addPlace(empty = false) {
  const seq = ++placeSeq, div = document.createElement('section');
  div.className = 'place receipt';
  div.innerHTML = `<div class="place-head"><div class="section-label place-title">Tempat</div><button type="button" class="row-remove" data-remove-place aria-label="Hapus tempat"><span class="remove-icon">✕</span><span class="remove-text">Hapus Tempat</span></button></div>
    <div class="field"><label>Nama Tempat</label><input class="place-name" placeholder="mis. Kopi Kenangan"></div>
    <div class="section-label">Daftar Pesanan</div>
    <table class="responsive-table orders-table"><thead><tr><th>Pesanan</th><th style="text-align:right">Harga Satuan</th><th></th></tr></thead><tbody class="orders-body"></tbody></table>
    <button type="button" class="btn btn-add" data-add-order>+ Tambah Pesanan</button>
    <div class="section-label" style="margin-top:18px">Pemesan</div>
    <p class="field-hint">Pilih pesanan di baris tiap pemesan. Untuk satu porsi yang dibagi, pilih semua orangnya lalu tekan "Bagi 1 porsi rata"; tombol −/+ mengubah jumlah porsi total.</p>
    <table class="responsive-table people-table"><thead><tr><th>Nama</th><th>Pesanan</th><th class="payto-cell is-off">Bayar ke</th><th style="text-align:right">Final</th><th></th></tr></thead><tbody class="people-body"></tbody></table>
    <button type="button" class="btn btn-add" data-add-person>+ Tambah Pemesan</button>
    <div class="section-label" style="margin-top:18px">Biaya</div>
    <div class="field row-fields">
      <div><label>(-) Diskon</label><input type="text" inputmode="numeric" class="rupiah-input f-discount" value="0"></div>
      <div><label>(+) Ongkos Kirim</label><input type="text" inputmode="numeric" class="rupiah-input f-shipping" value="0"></div>
      <div><label>(+) Biaya Lain</label><input type="text" inputmode="numeric" class="rupiah-input f-other" value="0"></div>
      <div><label>(+) Pajak</label><input type="text" inputmode="numeric" class="rupiah-input f-tax" value="0"></div>
    </div>
    <div class="field"><label>Metode Pembagian</label><select class="f-method"><option>Pro-rate</option><option>Average</option></select></div>
    <div class="section-label" style="margin-top:18px">Bayar ke</div>
    <div class="pay-mode" role="radiogroup" aria-label="Jumlah penerima di tempat ini">
      <label class="pay-opt"><input type="radio" name="pm${seq}" value="single" checked> Bayar ke 1 orang</label>
      <label class="pay-opt"><input type="radio" name="pm${seq}" value="multi"> Bayar ke 2 orang atau lebih</label>
    </div>
    <div class="pt-single">
      <div class="field"><label>Nama penalang di tempat ini</label><input class="pt-name" list="peopleNames" placeholder="Nama penerima" autocomplete="off"></div>
      <div class="field row-fields-2"><div><label>No. Rekening <span class="opt">(opsional)</span></label><input class="pt-acc" inputmode="numeric" placeholder="mis. 1234567890"></div><div><label>Bank <span class="opt">(opsional)</span></label><input class="pt-bank" placeholder="mis. BCA"></div></div>
    </div>
    <div class="pt-multi is-off">
      <p class="field-hint">Penerima muncul otomatis dari kolom "Bayar ke" di Pemesan tempat ini.</p>
      <div class="payee-cards"></div>
    </div>
    <div class="place-warn" aria-live="polite"></div>
    <div class="summary-row total"><span>Total tempat ini</span><span class="value place-total">0</span></div>`;
  $('places').append(div);
  enhanceMethodSelect(div.querySelector('.f-method'));
  div.querySelectorAll('.rupiah-input').forEach(i => attachRupiahFormatting(i, calculate));
  if (!empty) { addOrder(div); addPerson(div); }
  return div;
}
function placeData(card) {
  const orders = getOrders(card), all = getPeople(card), f = fees(card), method = card.querySelector('.f-method').value;
  const people = all.filter(p => Object.keys(p.allocations).length);
  const v = c => card.querySelector(c).value.trim();
  const bill = calculateBill(orders, people, f, method), mode = card.querySelector('.pay-mode input:checked')?.value === 'multi' ? 'multi' : 'single';
  return { card, orders, all, people, f, method, mode, name: v('.place-name'), pt: { n: v('.pt-name'), a: v('.pt-acc'), b: v('.pt-bank') }, bill, payees: mode === 'multi' ? computePayees(people, bill.amounts) : [], pi: card._pi || {} };
}
function renderCardPayees(card, payees) {
  const sig = payees.map(e => e.k).join('|'), pi = card._pi || (card._pi = {});
  const totalText = e => e.from.length ? `Menerima Rp ${fmt(e.total)} dari ${e.from.length} orang` : 'Belum ada yang transfer ke sini';
  const box = card.querySelector('.payee-cards');
  if (sig !== card._sig) {
    card._sig = sig;
    box.innerHTML = payees.length ? payees.map(e => { const i = pi[e.k] || {}; return `<div class="payee-card" data-key="${esc(e.k)}"><strong>${esc(e.n)}</strong><div class="payee-total field-hint">${esc(totalText(e))}</div><div class="row-fields-2"><div><label>No. Rekening <span class="opt">(opsional)</span></label><input class="payee-acc" inputmode="numeric" placeholder="mis. 1234567890" value="${esc(i.a || '')}"></div><div><label>Bank <span class="opt">(opsional)</span></label><input class="payee-bank" placeholder="mis. BCA" value="${esc(i.b || '')}"></div></div></div>`; }).join('') : '<div class="option-empty">Isi kolom "Bayar ke" di Pemesan, penerimanya muncul di sini.</div>';
  } else payees.forEach(e => { const el = [...box.querySelectorAll('.payee-card')].find(c => c.dataset.key === e.k)?.querySelector('.payee-total'); if (el) el.textContent = totalText(e); });
}
function settle(places, net) {
  const people = new Map(), recv = new Map();
  places.forEach(pl => {
    const pn = pl.name || 'Tempat', multi = pl.mode === 'multi';
    const reg = (name, a, b) => { const k = keyOf(name); if (!k) return; const r = recv.get(k) || { n: name, a: '', b: '' }; r.a = r.a || a; r.b = r.b || b; recv.set(k, r); };
    if (multi) pl.payees.forEach(e => reg(e.n, pl.pi[e.k]?.a || '', pl.pi[e.k]?.b || '')); else reg(pl.pt.n, pl.pt.a, pl.pt.b);
    pl.people.forEach((p, i) => {
      const amt = pl.bill.amounts[i] || 0, k = keyOf(p.name), payTo = multi ? p.payTo : pl.pt.n, pk = keyOf(payTo);
      if (!people.has(k)) people.set(k, { k, n: p.name, tot: 0, debts: new Map(), self: [] });
      const e = people.get(k); e.tot += amt;
      if (pk && pk === k) { e.self.push({ pl: pn, amt }); return; }
      if (!e.debts.has(pk)) e.debts.set(pk, { n: payTo || '(belum diisi)', amt: 0, off: 0, parts: [] });
      const d = e.debts.get(pk); d.amt += amt; d.parts.push({ pl: pn, amt });
    });
  });
  // Saling kurangi: utang A→B dan B→A dipotong sebesar yang terkecil.
  if (net) people.forEach((a, ak) => a.debts.forEach((da, bk) => {
    const db = people.get(bk)?.debts.get(ak); if (!db) return;
    const m = Math.min(da.amt, db.amt); da.amt -= m; da.off += m; db.amt -= m; db.off += m;
  }));
  return { people, recv };
}
function packSettle(st) {
  const rc = new Map([...st.recv].map(([k, v]) => [k, { n: v.n, a: v.a, b: v.b, got: 0, c: 0 }]));
  const pp = [...st.people.values()].map(e => {
    e.debts.forEach((d, k) => { const r = rc.get(k); if (r && d.amt > 0) { r.got += d.amt; r.c++; } });
    return { n: e.n, tot: e.tot, tr: [...e.debts.values()].map(d => ({ to: d.n, amt: d.amt, off: d.off, parts: d.parts })), self: e.self };
  });
  return { pp, rc: [...rc.values()] };
}
function multiPeopleHtml(pp, rc) {
  const acc = new Map((rc || []).map(r => [keyOf(r.n), r]));
  return pp.map(e => {
    const lines = e.tr.map(t => {
      const nm = t.to ?? t.n ?? '', r = acc.get(keyOf(nm)) || {};
      const parts = t.parts.map(x => `${esc(x.pl)} Rp ${fmt(x.amt)}`).join(' + ');
      return `<div class="p-transfer"><div class="p-transfer-main"><span>${t.amt ? 'Transfer ke' : 'Impas dengan'} ${esc(nm)}</span><strong>${t.amt ? 'Rp ' + fmt(t.amt) : '—'}</strong></div>
        <small class="p-parts">${parts}${t.off ? ` − Rp ${fmt(t.off)} (utang ${esc(nm)} ke kamu)` : ''}</small>
        ${t.amt && r.a ? `<div class="account-row"><span class="account-number">${esc(r.b ? r.b + ' ' : '')}${esc(r.a)}</span><button type="button" class="btn btn-copy-account" data-copy-account="${esc(r.a)}">Salin</button></div>` : ''}</div>`;
    }).join('');
    const own = e.self.filter(x => x.amt > 0).map(x => `<small class="p-parts">Bayar sendiri di ${esc(x.pl)}: Rp ${fmt(x.amt)}</small>`).join('');
    return `<div class="bill-person-card"><div class="share-person-row"><div class="share-person-main"><span class="p-name">${esc(e.n)}</span></div><span class="p-amount">Rp ${fmt(e.tot)}</span></div>${lines}${own}</div>`;
  }).join('') || '<div class="option-empty">Belum ada pemesan.</div>';
}
let namesSig = null;
function calcPlaces() {
  if (!$('places').children.length && !restoringDraft) { addPlace(); return; }
  const places = [...document.querySelectorAll('#places .place')].map(placeData);
  const evName = $('eventName').value.trim();
  $('eventName').setAttribute('aria-invalid', String(!evName));
  let invalid = false; const problems = [];
  places.forEach((pl, i) => {
    const w = [], names = pl.all.map(p => p.name);
    if (!pl.name) w.push('Isi nama tempat.');
    if (!pl.orders.length) w.push('Tambahkan minimal satu pesanan.');
    const un = pl.orders.filter(o => !o.qty);
    if (un.length) w.push('Pilih pemesan untuk pesanan ini: ' + un.map(o => o.name || 'Pesanan tanpa nama').join('; '));
    if (!pl.all.length) w.push('Tambahkan minimal satu pemesan.');
    if (names.some(n => !n)) w.push('Isi nama untuk setiap pemesan.');
    if (new Set(names.map(keyOf)).size !== names.length) w.push('Nama pemesan harus unik.');
    if (pl.mode === 'multi' ? pl.all.some(p => !p.payTo) : !pl.pt.n) w.push(pl.mode === 'multi' ? 'Isi "Bayar ke" untuk setiap pemesan.' : 'Isi "Bayar ke" untuk tempat ini.');
    if (pl.f.discount > pl.bill.totalOrder) w.push('Diskon tidak boleh melebihi total pesanan.');
    if (w.length) { invalid = true; problems.push(`${pl.name || 'Tempat ' + (i + 1)}: ${w[0]}`); }
    const c = pl.card;
    c.querySelector('.place-title').textContent = `Tempat ${i + 1}`;
    c.querySelector('.place-warn').innerHTML = w.map(s => `<div class="warning-note">${esc(s)}</div>`).join('');
    c.querySelector('.place-total').textContent = fmt(pl.bill.grandTotal);
    c.querySelector('[data-remove-place]').classList.toggle('is-off', places.length < 2);
    const mu = pl.mode === 'multi'; c.dataset.payMode = pl.mode;
    c.querySelectorAll('.payto-cell').forEach(el => el.classList.toggle('is-off', !mu));
    c.querySelector('.pt-single').classList.toggle('is-off', mu); c.querySelector('.pt-multi').classList.toggle('is-off', !mu);
    if (mu) renderCardPayees(c, pl.payees);
    pl.all.forEach(p => { const k = pl.people.indexOf(p); p.tr.querySelector('.final').textContent = fmt(k >= 0 ? pl.bill.amounts[k] : 0); });
  });
  const names = [...new Map(places.flatMap(pl => [...pl.all.map(p => p.name), ...pl.all.map(p => p.payTo), pl.pt.n]).filter(Boolean).map(n => [keyOf(n), n])).values()];
  const ns = names.join('|');
  if (ns !== namesSig) { namesSig = ns; $('peopleNames').innerHTML = names.map(n => `<option value="${esc(n)}">`).join(''); }
  const st = packSettle(settle(places, $('netToggle').checked));
  $('multiPreview').innerHTML = multiPeopleHtml(st.pp, st.rc);
  $('grandTotal2').textContent = fmt(places.reduce((s, pl) => s + pl.bill.grandTotal, 0));
  formInvalid = invalid || !evName || !places.length;
  setSaveHint('saveHint2', evName ? problems : ['Isi nama acara.', ...problems]);
  updateStickyBar();
}
const orderText = (orders, person) => Object.entries(person.allocations).map(([id, qty]) => (orders.find(o => o.id === id)?.name || 'Pesanan tanpa nama') + (qty !== 1 ? ` ×${formatPortion(qty)}` : '')).join(', ');
function buildData2() {
  const places = [...document.querySelectorAll('#places .place')].map(placeData);
  const net = $('netToggle').checked, st = packSettle(settle(places, net)), now = new Date();
  return {
    bt: 'multi', r: $('eventName').value.trim(), net,
    pl: places.map(pl => {
      const bds = buildBillBreakdown(pl.orders, pl.people, pl.bill, pl.f, pl.method);
      return { n: pl.name, pm: pl.mode, pt: pl.pt, pts: pl.mode === 'multi' ? pl.payees.map(e => ({ n: e.n, a: pl.pi[e.k]?.a || '', b: pl.pi[e.k]?.b || '', t: e.total, c: e.from.length })) : undefined, m: pl.method, to: pl.bill.totalOrder, gt: pl.bill.grandTotal, disc: pl.f.discount, ship: pl.f.shipping, tax: pl.f.tax, other: pl.f.other,
        p: pl.people.map((p, i) => ({ n: p.name, o: orderText(pl.orders, p), f: pl.bill.amounts[i], breakdown: bds[i], py: pl.mode === 'multi' ? p.payTo : undefined })) };
    }),
    p: st.pp.map(e => ({ n: e.n, o: '', f: e.tot })),
    pp: st.pp, rc: st.rc, tp: `${st.pp.length} orang`,
    to: places.reduce((s, pl) => s + pl.bill.totalOrder, 0), gt: places.reduce((s, pl) => s + pl.bill.grandTotal, 0),
    dt: now.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }) + ' · ' + now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
  };
}
function summaryHtml2(d, readOnly) {
  const adj = p => [['Diskon', p.disc, '−'], ['Ongkos Kirim', p.ship, '+'], ['Pajak', p.tax, '+'], ['Biaya Lain', p.other, '+']].filter(([, n]) => n).map(([l, n, s]) => `<div class="summary-row"><span class="label">${l}</span><span class="value">${s} Rp ${fmt(n)}</span></div>`).join('');
  const recv = (d.rc || []).map(t => `<div class="payee-block"><strong>${esc(t.n)}</strong><div class="bank-name">${t.c ? `Menerima Rp ${fmt(t.got)} dari ${t.c} orang` : 'Tidak ada transfer masuk'}</div>${t.b ? `<div class="bank-name">${esc(t.b)}</div>` : ''}${t.a ? `<div class="account-row"><span class="account-number">${esc(t.a)}</span><button type="button" class="btn btn-copy-account" data-copy-account="${esc(t.a)}">Salin</button></div>` : ''}</div>`).join('');
  const places = (d.pl || []).map(pl => `<section class="receipt"><div class="section-label">${esc(pl.n)}</div><p class="field-hint">Bayar ke ${pl.pm === 'multi' ? (pl.pts || []).map(x => esc(x.n)).join(', ') : esc(pl.pt?.n || '-')} · dibagi ${pl.m === 'Pro-rate' ? 'pro-rate' : 'rata'}</p>${pl.p.map(person => `<div class="bill-person-card"><div class="share-person-row"><div class="share-person-main"><span class="p-name">${esc(person.n)}</span>${person.o ? `<span class="p-order">${esc(person.o)}</span>` : ''}${person.py ? `<span class="p-payto">Transfer ke ${esc(person.py)}</span>` : ''}</div><span class="p-amount">Rp ${fmt(Math.round(person.f))}</span></div>${breakdownHtml(person)}</div>`).join('')}${adj(pl)}<div class="summary-row total"><span>Total ${esc(pl.n)}</span><span class="value">Rp ${fmt(pl.gt)}</span></div></section>`).join('');
  const actions = readOnly ? `<div class="summary-panel-actions"><button type="button" class="btn btn-save" id="shareBillBtn">Bagikan Tagihan</button></div><p class="footer">Dibuat dengan Nebeng Bayar</p>`
    : `<div class="summary-panel-actions"><button type="button" class="btn btn-secondary" id="editBtn">← Edit</button><button type="button" class="btn btn-save" id="publishBtn">Buat Link Bagikan</button></div>`;
  return `<section class="receipt"><div class="section-label">${esc(d.r)}</div><p class="field-hint">${esc(d.dt || '')} · ${(d.pl || []).length} tempat${d.net ? ' · utang saling dikurangi' : ''}</p>${multiPeopleHtml(d.pp || [], d.rc)}</section>
    ${recv ? `<section class="receipt"><div class="section-label">Penerima Transfer</div>${recv}</section>` : ''}${places}
    <section class="receipt"><div class="summary-row"><span class="label">Jumlah Pemesan</span><span class="value">${esc(d.tp)}</span></div><div class="summary-row total"><span>Grand Total</span><span class="value">Rp ${fmt(d.gt)}</span></div></section>${actions}`;
}
const packPlaces = () => [...document.querySelectorAll('#places .place')].map(card => {
  const v = c => card.querySelector(c).value;
  return { name: v('.place-name'), orders: getOrders(card).map(o => ({ id: o.id, name: o.name, price: o.price })),
    people: getPeople(card).map(p => ({ name: p.name, payTo: p.payTo, allocations: p.allocations })),
    mode: card.querySelector('.pay-mode input:checked')?.value, pi: card._pi || {},
    fees: fees(card), method: v('.f-method'), pt: { n: v('.pt-name'), a: v('.pt-acc'), b: v('.pt-bank') } };
});
function restorePlace(pd) {
  const card = addPlace(true), set = (c, val) => { card.querySelector(c).value = val ?? ''; }, idMap = {};
  set('.place-name', pd.name);
  (pd.orders || []).forEach(o => {
    addOrder(card); const tr = card.querySelector('.orders-body').lastElementChild;
    idMap[o.id] = tr.dataset.orderId; tr.querySelector('.order-name').value = o.name || ''; tr.querySelector('.order-price').value = fmt(Number(o.price) || 0);
  });
  (pd.people || []).forEach(p => {
    addPerson(card); const tr = card.querySelector('.people-body').lastElementChild, a = {};
    tr.querySelector('.name').value = p.name || ''; tr.querySelector('.payto').value = p.payTo || '';
    Object.entries(p.allocations || {}).forEach(([id, q]) => { if (idMap[id]) a[idMap[id]] = q; });
    const d = tr.querySelector('.order-select'); d.dataset.selected = Object.keys(a).join(','); d.dataset.allocations = JSON.stringify(a);
  });
  ['discount', 'shipping', 'other', 'tax'].forEach(k => set('.f-' + k, fmt(Number(pd.fees?.[k]) || 0)));
  set('.f-method', ['Pro-rate', 'Average'].includes(pd.method) ? pd.method : 'Pro-rate');
  const mr = card.querySelector(`.pay-mode input[value="${pd.mode === 'multi' ? 'multi' : 'single'}"]`); if (mr) mr.checked = true;
  card._pi = pd.pi && typeof pd.pi === 'object' ? pd.pi : {};
  set('.pt-name', pd.pt?.n); set('.pt-acc', pd.pt?.a); set('.pt-bank', pd.pt?.b);
}

// ===================== TOMBOL SIMPAN: TIDAK DI-DISABLE =====================
let formInvalid = false;
function setSaveHint(id, list) {
  const el = $(id); if (!el) return;
  el.textContent = list.length ? `Belum lengkap: ${list[0]}${list.length > 1 ? ` (+${list.length - 1} lagi)` : ''} Tap tombol untuk ke bagian itu.` : '';
}
function updateStickyBar() {
  const bar = $('stickyBar');
  const source = $(billType() === 'multi' ? 'saveBtn2' : 'saveBtn');
  if (!bar || !source) return;

  const total = $(billType() === 'multi' ? 'grandTotal2' : 'grandTotal');
  $('stickyTotal').textContent = total?.textContent || '0';

  const barHeight = bar.getBoundingClientRect().height;
  const show = !$('formView').hidden && source.getBoundingClientRect().top >= window.innerHeight - barHeight;
  bar.classList.toggle('is-active', show);
  bar.setAttribute('aria-hidden', String(!show));
  bar.inert = !show;
}
function jumpToProblem(multi) {
  const root = multi ? $('multiForm') : MAIN();
  const empty = [...root.querySelectorAll('.place-name, .name, .payto, .pt-name')].find(el => el.offsetParent && !el.value.trim());
  const warn = root.querySelector(multi ? '.place-warn .warning-note' : '#warningArea .warning-note');
  const target = empty || warn; if (!target) return;
  target.scrollIntoView({ block: 'center', behavior: 'smooth' });
  if (empty) empty.focus({ preventScroll: true });
}
// ===================== RIWAYAT LINK (localStorage) =====================
const HISTORY_KEY = 'nebengbayar_history_v1', HISTORY_MAX = 5, HISTORY_TTL = 30 * 24 * 3600 * 1000;
const billUrl = id => `${location.origin}${location.pathname}?bill=${encodeURIComponent(id)}`;
function loadHistory() {
  try {
    const a = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(a) ? a.filter(h => h && h.id && Date.now() - h.t < HISTORY_TTL).slice(0, HISTORY_MAX) : [];
  } catch { return []; }
}
function saveHistory(list) { try { localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, HISTORY_MAX))); } catch {} }
function addHistory(id, d) {
  saveHistory([{ id, r: d.r, gt: d.gt, tp: d.tp, t: Date.now() }, ...loadHistory().filter(h => h.id !== id)]);
  renderHistory();
}
function renderHistory() {
  const box = $('historyBox'); if (!box) return;
  const list = loadHistory();
  box.hidden = !list.length;
  $('historyList').innerHTML = list.map(h => `<div class="history-item"><div class="history-main"><strong>${esc(h.r || 'Tagihan')}</strong><small>Rp ${fmt(h.gt || 0)} · ${esc(new Date(h.t).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }))}${h.tp ? ' · ' + esc(h.tp) : ''}</small></div><div class="history-actions"><button type="button" class="btn btn-add" data-h-copy="${esc(h.id)}">Salin link</button><button type="button" class="btn btn-add" data-h-open="${esc(h.id)}">Buka</button><button type="button" class="history-del" data-h-del="${esc(h.id)}" aria-label="Hapus dari riwayat">✕</button></div></div>`).join('');
}

init();
