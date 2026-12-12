# GoBiz REST API — Developer Console

REST API Node.js/Express untuk tiga kebutuhan: refresh access token, mengambil riwayat transaksi terbaru, dan merender string QRIS menjadi gambar QR.

## Fitur
- Tidak ada halaman login, pendaftaran, nomor HP, atau OTP.
- Refresh token: cukup kirim `refresh_token` untuk memperoleh access token baru.
- History: cukup kirim `access_token` dan `limit` (default 20, maksimum 100). Data diminta dengan urutan waktu terbaru.
- QRIS: cukup kirim `qr_string`; API mengembalikan PNG sebagai `data:image/png;base64,...`. Fitur ini hanya merender string menjadi QR, bukan membuat nominal dinamis atau mengecek pembayaran.
- Dashboard modern responsif, tester interaktif, dokumentasi endpoint, dan OpenAPI JSON.

## Konfigurasi default
Server otomatis menggunakan:
- `client_id`: `go-biz-web-new`
- `app_version`: `platform-v3.132.0-f584dad1`

Pengguna API tidak perlu mengirim kedua nilai tersebut.

## Menjalankan lokal
Memerlukan Node.js 18 atau lebih baru.

```bash
npm install
npm start
```

Buka `http://localhost:3000`.

## Deploy Vercel
1. Upload project ke repository GitHub.
2. Import repository di Vercel.
3. Framework preset: Other.
4. Build command dapat dikosongkan; install menggunakan `npm install`.
5. Deploy. `vercel.json` sudah mengarahkan `/api/*` ke Express handler.

## Endpoint

### `POST /api/token`
```json
{ "refresh_token": "YOUR_REFRESH_TOKEN" }
```

### `POST /api/transactions/history`
```json
{ "access_token": "YOUR_ACCESS_TOKEN", "limit": 20 }
```
Alternatif access token: header `Authorization: Bearer YOUR_ACCESS_TOKEN`.

### `POST /api/qris/generate`
```json
{ "qr_string": "000201010211..." }
```

### `GET /api/health`
Tidak memerlukan parameter.

Dokumentasi OpenAPI: `/openapi.json`.

## Keamanan
Refresh token dan access token adalah kredensial sensitif. Hindari membagikan token atau memasukkannya ke URL/log. Dashboard memanggil endpoint same-origin dan tidak menyimpan token ke localStorage.
