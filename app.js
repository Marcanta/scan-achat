// Scan'achat — scan grocery barcodes and keep a running basket total.
// Static app: no backend. Data lives in localStorage on the phone.

const BASKET_KEY = 'scanachat.basket.v1';
const MEMORY_KEY = 'scanachat.products.v1';
const OFF_URL = 'https://world.openfoodfacts.org/api/v2/product/';
const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];

const $ = (sel) => document.querySelector(sel);
const euro = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const fmt = (cents) => euro.format((cents || 0) / 100);
const dateFmt = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit' });

// ---------- storage ----------
function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { toast('Stockage plein : panier non sauvegardé'); }
}
let basket = load(BASKET_KEY, []);           // [{id, code, name, priceCents, qty, image}]
const memory = load(MEMORY_KEY, {});         // {code: {name, brand, quantity, image, priceCents, priceAt}}
const saveBasket = () => save(BASKET_KEY, basket);
const saveMemory = () => save(MEMORY_KEY, memory);

// ---------- helpers ----------
export function parsePrice(text) {
  const s = String(text ?? '').replace(/\s|€/g, '').replace(',', '.');
  if (s === '') return null;
  if (!/^\d{1,5}(\.\d{0,2})?$/.test(s)) return NaN;
  return Math.round(parseFloat(s) * 100);
}
const priceToInput = (cents) => (cents == null ? '' : (cents / 100).toFixed(2).replace('.', ','));

// GTIN check digit (EAN-8, UPC-A, EAN-13, GTIN-14)
export function validGtin(code) {
  if (!/^\d+$/.test(code) || ![8, 12, 13, 14].includes(code.length)) return false;
  const digits = code.split('').map(Number);
  const check = digits.pop();
  const sum = digits.reverse().reduce((acc, d, i) => acc + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}
// UPC-E (8 digits starting with 0/1) → expand to UPC-A for lookups
function upcEtoA(e) {
  const [ns, d1, d2, d3, d4, d5, d6, cd] = e;
  let m;
  if ('012'.includes(d6)) m = `${d1}${d2}${d6}0000${d3}${d4}${d5}`;
  else if (d6 === '3') m = `${d1}${d2}${d3}00000${d4}${d5}`;
  else if (d6 === '4') m = `${d1}${d2}${d3}${d4}00000${d5}`;
  else m = `${d1}${d2}${d3}${d4}${d5}0000${d6}`;
  return `${ns}${m}${cd}`;
}
function normalizeCode(raw, format) {
  let code = String(raw).trim();
  if (format === 'upc_e' && code.length === 8) code = upcEtoA(code);
  if (code.length === 12) code = '0' + code; // UPC-A → EAN-13
  return code;
}

let toastTimer;
function toast(message, action) {
  const el = $('#toast');
  el.replaceChildren(document.createTextNode(message));
  if (action) {
    const b = document.createElement('button');
    b.className = 'btn ghost';
    b.style.cssText = 'min-height:auto;padding:4px 10px;margin-left:10px';
    b.textContent = action.label;
    b.onclick = () => { action.run(); el.hidden = true; };
    el.append(b);
  }
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, action ? 5000 : 2500);
}

// ---------- rendering ----------
function render() {
  const list = $('#list');
  list.replaceChildren();
  let total = 0, units = 0, missing = 0;
  for (const item of basket) {
    units += item.qty;
    if (item.priceCents == null) missing++; else total += item.priceCents * item.qty;

    const li = document.createElement('li');
    li.className = 'item';
    li.onclick = (e) => { if (!e.target.closest('button')) openEditor({ id: item.id }); };

    let thumb;
    if (item.image) { thumb = document.createElement('img'); thumb.src = item.image; thumb.alt = ''; thumb.loading = 'lazy'; }
    else { thumb = document.createElement('div'); thumb.className = 'ph'; thumb.textContent = item.code ? '🛒' : '🥕'; }

    const mid = document.createElement('div');
    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = item.name || (item.code ? `Article ${item.code}` : 'Article');
    const sub = document.createElement('div');
    sub.className = 'sub' + (item.priceCents == null ? ' warn' : '');
    sub.textContent = item.priceCents == null ? `${item.qty} × prix à saisir` : `${item.qty} × ${fmt(item.priceCents)}`;
    mid.append(name, sub);

    const right = document.createElement('div');
    const amount = document.createElement('div');
    amount.className = 'amount';
    amount.textContent = item.priceCents == null ? '—' : fmt(item.priceCents * item.qty);
    const btns = document.createElement('div');
    btns.className = 'qtybtns';
    const minus = document.createElement('button');
    minus.type = 'button'; minus.textContent = '−'; minus.setAttribute('aria-label', 'Retirer un');
    minus.onclick = () => changeQty(item.id, -1);
    const plus = document.createElement('button');
    plus.type = 'button'; plus.textContent = '+'; plus.setAttribute('aria-label', 'Ajouter un');
    plus.onclick = () => changeQty(item.id, +1);
    btns.append(minus, plus);
    right.append(amount, btns);

    li.append(thumb, mid, right);
    list.append(li);
  }
  $('#total').textContent = fmt(total);
  $('#count').textContent = `${units} article${units > 1 ? 's' : ''}` + (missing ? ` · ${missing} sans prix` : '');
  $('#empty').hidden = basket.length > 0;
  $('#clear-btn').hidden = basket.length === 0;
}

function changeQty(id, delta) {
  const item = basket.find((i) => i.id === id);
  if (!item) return;
  if (item.qty + delta <= 0) return removeItem(id);
  item.qty = Math.min(99, item.qty + delta);
  saveBasket(); render();
}

function removeItem(id) {
  const index = basket.findIndex((i) => i.id === id);
  if (index < 0) return;
  const [removed] = basket.splice(index, 1);
  saveBasket(); render();
  toast(`« ${removed.name || 'Article'} » retiré`, {
    label: 'Annuler',
    run: () => { basket.splice(index, 0, removed); saveBasket(); render(); },
  });
}

// ---------- Open Food Facts ----------
const pending = new Map();
async function lookupProduct(code) {
  if (pending.has(code)) return pending.get(code);
  const p = (async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 7000);
    try {
      const fields = 'product_name_fr,product_name,generic_name_fr,brands,quantity,image_front_small_url';
      const res = await fetch(`${OFF_URL}${encodeURIComponent(code)}.json?fields=${fields}&lc=fr`, { signal: ctrl.signal });
      if (res.status === 404) return { found: false };
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      if (data.status !== 1 || !data.product) return { found: false };
      const pr = data.product;
      const name = (pr.product_name_fr || pr.product_name || pr.generic_name_fr || '').trim();
      const brand = (pr.brands || '').split(',')[0].trim();
      return { found: true, name, brand, quantity: (pr.quantity || '').trim(), image: pr.image_front_small_url || '' };
    } finally {
      clearTimeout(timer);
      pending.delete(code);
    }
  })();
  pending.set(code, p);
  return p;
}
function displayName(info) {
  if (!info?.name) return '';
  const brand = info.brand && !info.name.toLowerCase().includes(info.brand.toLowerCase()) ? ` – ${info.brand}` : '';
  return info.name + brand;
}

// ---------- item editor ----------
const itemDialog = $('#item-dialog');
let editing = null; // {id?, code}
let nameTouched = false;

function openEditor({ id, code }) {
  const existing = id ? basket.find((i) => i.id === id) : code ? basket.find((i) => i.code === code) : null;
  const known = code || existing?.code ? memory[code || existing.code] : null;
  editing = { id: existing?.id, code: code ?? existing?.code ?? null };
  nameTouched = false;

  const img = $('#item-img');
  const image = existing?.image || known?.image;
  img.hidden = !image; if (image) img.src = image;

  $('#item-code').textContent = editing.code ? `Code : ${editing.code}` : 'Article sans code-barres';
  $('#item-info').textContent = [known?.brand, known?.quantity].filter(Boolean).join(' · ');
  $('#item-status').textContent = '';
  $('#item-name').value = existing?.name || displayName(known) || known?.name || '';

  // Re-scanning something already in the basket means "one more".
  const qty = existing ? (id ? existing.qty : Math.min(99, existing.qty + 1)) : 1;
  $('#item-qty').value = qty;
  const price = existing?.priceCents ?? known?.priceCents ?? null;
  $('#item-price').value = priceToInput(price);
  $('#item-price-hint').textContent =
    !existing && known?.priceCents != null
      ? `Dernier prix noté : ${fmt(known.priceCents)}${known.priceAt ? ` (le ${dateFmt.format(new Date(known.priceAt))})` : ''}`
      : existing && !id ? `Déjà dans le panier (×${existing.qty})` : '';
  $('#item-error').hidden = true;
  $('#item-delete').hidden = !existing;
  $('#item-save').textContent = existing ? 'Mettre à jour' : 'Ajouter';
  updateLineTotal();
  itemDialog.showModal();
  if (price == null) setTimeout(() => $('#item-price').focus(), 50);

  if (editing.code && !existing?.name && !known?.name) fetchName(editing.code);
}

async function fetchName(code) {
  $('#item-status').textContent = 'Recherche du produit…';
  try {
    const info = await lookupProduct(code);
    if (editing?.code !== code) return;
    if (!info.found || !info.name) {
      $('#item-status').textContent = 'Produit inconnu d’Open Food Facts : saisissez son nom.';
      return;
    }
    memory[code] = { ...memory[code], name: displayName(info), brand: info.brand, quantity: info.quantity, image: info.image };
    saveMemory();
    $('#item-status').textContent = '';
    $('#item-info').textContent = [info.brand, info.quantity].filter(Boolean).join(' · ');
    if (!nameTouched) $('#item-name').value = displayName(info);
    if (info.image) { $('#item-img').src = info.image; $('#item-img').hidden = false; }
  } catch {
    if (editing?.code === code) $('#item-status').textContent = 'Pas de connexion : saisissez le nom (facultatif).';
  }
}

function readQty() {
  const n = parseInt($('#item-qty').value, 10);
  return Number.isFinite(n) && n > 0 ? Math.min(99, n) : 1;
}
function updateLineTotal() {
  const cents = parsePrice($('#item-price').value);
  const qty = readQty();
  $('#item-line').textContent = Number.isFinite(cents) && cents != null ? `Sous-total : ${fmt(cents * qty)}` : '';
}

$('#item-name').addEventListener('input', () => { nameTouched = true; });
$('#item-price').addEventListener('input', updateLineTotal);
$('#item-qty').addEventListener('input', updateLineTotal);
$('#qty-minus').onclick = () => { $('#item-qty').value = Math.max(1, readQty() - 1); updateLineTotal(); };
$('#qty-plus').onclick = () => { $('#item-qty').value = Math.min(99, readQty() + 1); updateLineTotal(); };

$('#item-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const cents = parsePrice($('#item-price').value);
  if (Number.isNaN(cents)) {
    $('#item-error').textContent = 'Prix invalide (ex. 2,49)';
    $('#item-error').hidden = false;
    return;
  }
  const name = $('#item-name').value.trim();
  const qty = readQty();
  const img = $('#item-img');
  const image = img.hidden ? '' : img.src;

  if (editing.id) {
    const item = basket.find((i) => i.id === editing.id);
    Object.assign(item, { name, qty, priceCents: cents, image: item.image || image });
  } else {
    basket.unshift({ id: crypto.randomUUID?.() ?? String(Date.now() + Math.random()), code: editing.code, name, priceCents: cents, qty, image });
  }
  if (editing.code) {
    const m = (memory[editing.code] = { ...memory[editing.code] });
    if (name) m.name = name;
    if (image) m.image = image;
    if (cents != null && cents !== m.priceCents) { m.priceCents = cents; m.priceAt = Date.now(); }
    saveMemory();
  }
  saveBasket(); render();
  itemDialog.close();
  if (cents == null) toast('Ajouté sans prix : touchez l’article pour le compléter');
});

$('#item-delete').onclick = () => { const id = editing.id; itemDialog.close(); removeItem(id); };

// ---------- code entry ----------
const codeDialog = $('#code-dialog');
$('#manual-btn').onclick = () => {
  $('#code-input').value = '';
  $('#code-error').hidden = true;
  codeDialog.showModal();
  setTimeout(() => $('#code-input').focus(), 50);
};
$('#code-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const raw = $('#code-input').value.replace(/\D/g, '');
  const code = normalizeCode(raw, raw.length === 8 && raw[0] === '0' && !validGtin(raw) ? 'upc_e' : '');
  if (!validGtin(code)) {
    $('#code-error').textContent = 'Code invalide : vérifiez les chiffres (8 ou 13 chiffres en général).';
    $('#code-error').hidden = false;
    return;
  }
  codeDialog.close();
  openEditor({ code });
});

$('#free-btn').onclick = () => openEditor({});

for (const b of document.querySelectorAll('[data-close]')) b.onclick = () => b.closest('dialog').close();
for (const d of [itemDialog, codeDialog]) {
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); }); // tap on backdrop
}

$('#clear-btn').onclick = () => {
  const previous = basket;
  basket = [];
  saveBasket(); render();
  toast('Panier vidé', { label: 'Annuler', run: () => { basket = previous; saveBasket(); render(); } });
};

// ---------- scanner ----------
let detectorPromise;
function getDetector() {
  detectorPromise ??= (async () => {
    if ('BarcodeDetector' in window) {
      try {
        const supported = await window.BarcodeDetector.getSupportedFormats();
        if (supported.includes('ean_13')) return new window.BarcodeDetector({ formats: FORMATS.filter((f) => supported.includes(f)) });
      } catch { /* fall back to wasm */ }
    }
    const mod = await import('./vendor/barcode-detector.js');
    const wasmUrl = new URL('vendor/zxing_reader.wasm', document.baseURI).href;
    mod.prepareZXingModule({
      overrides: { locateFile: (path, prefix) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) },
    });
    return new mod.BarcodeDetector({ formats: FORMATS });
  })();
  return detectorPromise;
}

const video = $('#video');
let stream = null;
let scanTimer = null;
let scanning = false;

async function startScanner() {
  if (!navigator.mediaDevices?.getUserMedia) {
    toast(location.protocol === 'https:' ? 'Caméra non disponible sur ce navigateur' : 'La caméra nécessite HTTPS');
    return;
  }
  $('#scanner').hidden = false;
  $('#scanner').classList.remove('found');
  $('#scan-btn').hidden = true;
  $('#scan-hint').textContent = 'Démarrage de la caméra…';
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
    });
  } catch (err) {
    stopScanner();
    toast(err.name === 'NotAllowedError' ? 'Accès caméra refusé : autorisez-le dans le navigateur' : 'Impossible d’ouvrir la caméra');
    return;
  }
  video.srcObject = stream;
  await video.play().catch(() => {});
  setupTorch();
  $('#scan-hint').textContent = 'Visez le code-barres';
  $('#scanner').scrollIntoView({ behavior: 'smooth', block: 'start' });

  let detector;
  try { detector = await getDetector(); } catch {
    stopScanner();
    toast('Lecteur de code-barres indisponible : saisissez le code');
    return;
  }
  scanning = true;
  const tick = async () => {
    if (!scanning) return;
    try {
      if (video.readyState >= 2) {
        const results = await detector.detect(video);
        for (const r of results) {
          const code = normalizeCode(r.rawValue, r.format);
          if (validGtin(code)) return onDetected(code);
        }
      }
    } catch { /* frame not ready, try again */ }
    if (scanning) scanTimer = setTimeout(tick, 120);
  };
  tick();
}

function onDetected(code) {
  $('#scanner').classList.add('found');
  navigator.vibrate?.(80);
  stopScanner();
  openEditor({ code });
}

function stopScanner() {
  scanning = false;
  clearTimeout(scanTimer);
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  video.srcObject = null;
  $('#scanner').hidden = true;
  $('#scan-btn').hidden = false;
  $('#torch-btn').hidden = true;
}

function setupTorch() {
  const track = stream?.getVideoTracks()[0];
  const caps = track?.getCapabilities?.() || {};
  const btn = $('#torch-btn');
  btn.hidden = !caps.torch;
  let on = false;
  btn.onclick = async () => {
    on = !on;
    try { await track.applyConstraints({ advanced: [{ torch: on }] }); } catch { on = false; }
  };
}

$('#scan-btn').onclick = startScanner;
$('#stop-btn').onclick = stopScanner;
document.addEventListener('visibilitychange', () => { if (document.hidden && scanning) stopScanner(); });

// Warm up the wasm decoder in the background so the first scan is quick.
if ('requestIdleCallback' in window) requestIdleCallback(() => getDetector().catch(() => {}));

// ---------- PWA ----------
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

render();
