# GoBiz REST API — v9.3.0

## Menjalankan lokal
1. Gunakan Node.js 18 atau lebih baru.
2. Jalankan `npm install`.
3. Jalankan `npm start`.
4. Buka `http://localhost:3000`.

## Deploy ke Vercel
1. Upload seluruh isi folder project ke repository.
2. Import repository ke Vercel.
3. Framework preset: Other.
4. Build command: kosongkan (atau default).
5. Deploy. `vercel.json` mengarahkan `/api/*` ke `api/index.js` dan halaman lain ke `public/index.html`.

## Halaman
- `/` — dokumentasi dan API Playground.
- `/openapi.json` — spesifikasi OpenAPI 3.0.

## Endpoint
- `GET /api/health`
- `GET|POST /api/auth/otp/request`
- `GET|POST /api/auth/otp/verify`
- `GET|POST /api/token`
- `GET|POST /api/transactions/history`
- `GET|POST /api/qris/generate`

## Catatan
- Endpoint GET tetap tersedia untuk kompatibilitas dengan versi sebelumnya. Untuk data sensitif seperti OTP dan token, gunakan POST.
- Simpan OTP, access token, dan refresh token secara privat.
- QRIS generator membentuk QRIS dinamis dan gambar QR; tidak melakukan verifikasi pembayaran.
- Upload gambar QRIS memakai layanan pihak ketiga yang tercantum pada dokumentasi. Perhatikan kebijakan retensi dan privasi masing-masing provider.
- Integrasi GoBiz pada source ini tidak resmi. Gunakan hanya akun yang berhak kamu akses.
