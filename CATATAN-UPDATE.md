# Catatan update Nebeng Bayar

## Sebelum push
1. `npm install`  (menambah `ppu-paddle-ocr` dan `onnxruntime-web`, lalu commit `package-lock.json` yang baru)
2. `npm test`      (20 tes: parser struk + fitur on/off)
3. `npm run dev` / Preview Deployment Vercel: cek Scan struk (butuh internet untuk unduh model ±6 MB saat scan pertama).
   Kalau build error soal WASM, hapus baris `vite.optimizeDeps` di `astro.config.mjs`.

## Fitur on/off (halaman /admin, tab "Fitur")
- Pengaturan disimpan di tabel `public.app_settings` (key `features`). Tabel dibuat otomatis;
  kalau user DB tidak punya hak CREATE, jalankan `sql/app_settings.sql` sekali.
- Kalau DB bermasalah, semua fitur memakai nilai bawaan (aktif), halaman tidak error.
- Fitur "Buat link bagikan" juga dicek di server (`POST /api/bills` membalas 503 saat dimatikan).

## Yang berubah
Tipe tagihan "Beberapa tempat", opsi bayar ke 2+ orang, scan struk/screenshot (PaddleOCR on-device),
parser group order ShopeeFood, riwayat link, tema terang, redesign UI, sticky bar total, admin fitur on/off.
