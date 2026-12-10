# GoBiz + QRIS Neo-Brutalist API & Web UI (v1.5.0)

Proyek **Node.js + Express** yang menyediakan REST API dan Web UI bergaya **Neo-Brutalist Minimalis** untuk autentikasi GoBiz, pengambilan riwayat transaksi (JSON maupun Next.js RSC stream), serta konversi QRIS statis ke QRIS dinamis bernominal berbasis standar **EMVCo TLV** dan checksum **CRC16-CCITT**.

## Fitur Utama v1.5
- **Default Config GoBiz**: `client_id: "go-biz-web-new"`, `app_version: "platform-v3.131.0-93e290ae"`, `https://api.gobiz.co.id`, dan `https://portal.gofoodmerchant.co.id`.
- **Timeout & Normalisasi**: Request menggunakan `AbortController`, normalisasi nomor HP + `country_code` (default `62`), serta inspeksi token JWT/opaque.
- **Parser Transaksi Fleksibel**: Mendukung respons JSON maupun Next.js RSC stream (`text/x-component`) lengkap dengan ringkasan `total_transactions`, `total_gross_amount`, dan `total_merchant_share`.
- **Konverter QRIS EMVCo**: Mengubah tag `01` menjadi `12` (dinamis), menyisipkan nominal tag `54` serta opsional fee (`55`/`56`/`57`), dan menghitung ulang checksum `CRC16-CCITT` (`6304`).
- **Web UI Neo-Brutalist Minimalis**: Border hitam tebal, bayangan offset solid, palet kuning/mint/putih/hitam, penyimpanan token otomatis di `localStorage`, tombol reset token, pratinjau QR code, serta konsol JSON dengan tombol salin.

## Endpoint REST API
- `GET /api/health`
- `POST /api/auth/otp/request`
- `POST /api/auth/otp/verify`
- `POST /api/auth/check-token`
- `POST /api/auth/refresh`
- `GET` & `POST /api/transactions/history`
- `GET` & `POST /api/qris/nominal`

## Menjalankan Secara Lokal
```bash
npm install
npm run dev
```
Buka `http://localhost:3000` di browser.

## Deploy ke Vercel
1. Push seluruh folder proyek ke repository GitHub/GitLab/Bitbucket.
2. Import repository ke **Vercel** (framework preset: **Other** atau **Node.js**).
3. Pastikan `vercel.json` mengarahkan `/api/(.*)` ke `/api/index.js` dan rute lain ke `/public/index.html`.
4. Klik **Deploy**—proyek siap diakses di domain Vercel Anda.
