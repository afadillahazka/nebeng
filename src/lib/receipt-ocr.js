// Adaptor OCR on-device: PaddleOCR (PP-OCRv6 tiny, multibahasa) lewat ppu-paddle-ocr + onnxruntime-web.
// Library & model dimuat malas (lazy) saat scan pertama; model (~6 MB) diunduh sekali lalu di-cache browser.
const MAX_SIDE = 1600;
let servicePromise = null;

async function getService(onStatus) {
  if (!servicePromise) {
    servicePromise = (async () => {
      onStatus?.('Memuat mesin OCR (sekali saja, sekitar 6 MB)…');
      const { PaddleOcrService } = await import('ppu-paddle-ocr/web');
      // Jalan di main thread; mainThreadYieldMs menjaga halaman tetap responsif selama membaca.
      const service = new PaddleOcrService({ recognition: { mainThreadYieldMs: 16 } });
      await service.initialize();
      return service;
    })().catch(err => { servicePromise = null; throw err; });
  }
  return servicePromise;
}

async function fileToCanvas(file) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch {
    const url = URL.createObjectURL(file);
    try {
      bmp = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    } finally { URL.revokeObjectURL(url); }
  }
  const w = bmp.width, h = bmp.height, k = Math.min(1, MAX_SIDE / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * k); canvas.height = Math.round(h * k);
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close?.();
  return canvas;
}

function extractLines(res) {
  if (Array.isArray(res?.lines)) {
    const out = res.lines
      .map(l => typeof l === 'string' ? l : Array.isArray(l) ? l.map(t => t?.text ?? t).join(' ') : l?.text ?? '')
      .filter(Boolean);
    if (out.length) return out;
  }
  return String(res?.text ?? '').split(/\r?\n/);
}

export async function scanReceipt(file, onStatus, _info) {
  const canvas = await fileToCanvas(file);
  const service = await getService(onStatus);
  onStatus?.('Membaca struk…');
  const res = await service.recognize(canvas);
  return { lines: extractLines(res) };
}
