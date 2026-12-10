# GoBiz Merchant REST API & QRIS Dynamic Generator (Vercel Ready)

Proyek REST API siap deploy ke **Vercel** tanpa mekanisme login/daftar akun web terpisah. API langsung melayani:
1. Login melalui Nomor HP (OTP) maupun Email + Password dengan `client_id` default `go-biz-web-new`.
2. Refresh `access_token` menggunakan `refresh_token`.
3. Pengecekan apakah `access_token` masih dapat digunakan.
4. Pengecekan history keuangan / transaksi merchant menggunakan `access_token`.
5. Konversi QRIS statis menjadi QRIS dinamis bernominal beserta perhitungan ulang CRC16-CCITT.

## Cara Deploy ke Vercel
1. Ekstrak file ZIP ini ke folder proyek Anda.
2. Jalankan `npm install` secara lokal jika ingin menguji (`npm start` lalu buka `http://localhost:3000`).
3. Deploy ke Vercel menggunakan Vercel CLI (`vercel --prod`) atau hubungkan repository ke dashboard Vercel.
