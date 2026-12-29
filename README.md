# X Downloader ⬇️

Web app untuk mengunduh **video & foto dari X (Twitter)** — gratis, tanpa login, tanpa iklan.
Dibuat dengan HTML/CSS/JS murni (tanpa build step), siap deploy ke **GitHub Pages**, dengan riwayat download yang bisa disinkronkan ke **Supabase**.

## ✨ Fitur

- Tempel link tweet (`x.com`, `twitter.com`, atau ID tweet) → langsung tampil media-nya
- Video dengan **pemilihan kualitas** (sampai 4K, MP4 asli dari CDN Twitter)
- Foto resolusi asli (mendukung tweet multi-foto)
- GIF dideteksi otomatis
- **Riwayat download** — tersimpan di browser (localStorage) + opsional sinkron ke Supabase
- UI gelap ala X, responsif di HP
- Tanpa backend — semua diproses langsung di browser via [FxTwitter API](https://api.fxtwitter.com) (CORS-friendly)

## 🚀 Coba secara lokal

```bash
# cara 1: Python
python -m http.server 8080

# cara 2: Node
npx serve .
```

Lalu buka `http://localhost:8080`.

## 📦 Deploy ke GitHub Pages

1. Buat repo baru di GitHub (jangan centang "Add README").
2. Push proyek ini:
   ```bash
   git remote add origin https://github.com/<username>/<nama-repo>.git
   git branch -M main
   git push -u origin main
   ```
3. Di GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main`, folder: `/ (root)` → Save**.
4. Tunggu ~1 menit, situs aktif di `https://<username>.github.io/<nama-repo>/`.

> 💡 Kalau repo **private**, GitHub Pages butuh paket berbayar. Gunakan repo **public** agar Pages gratis.

## ☁️ Sinkron riwayat ke Supabase (opsional)

Secara default riwayat hanya tersimpan di browser. Untuk sync ke cloud:

1. Buat project gratis di [supabase.com](https://supabase.com).
2. Buka **SQL Editor → New query**, tempel & jalankan isi [`supabase/schema.sql`](supabase/schema.sql).
3. Buka **Project Settings → API**, salin **Project URL** dan **anon public key**.
4. Edit [`js/config.js`](js/config.js):
   ```js
   window.APP_CONFIG = {
     SUPABASE_URL: "https://xxxx.supabase.co",
     SUPABASE_ANON_KEY: "eyJhbGciOi..."
   };
   ```
5. Commit & push. Badge di header berubah menjadi **DB: Supabase ☁️**.

> ⚠️ Skema default memakai kebijakan RLS publik (siapa pun dengan anon key bisa baca/hapus riwayat).
> Untuk aplikasi pribadi yang lebih aman, ganti policy dengan Supabase Auth (contoh ada di dalam `schema.sql`).

## 🗂 Struktur

```
├── index.html          # halaman utama
├── css/style.css       # styling
├── js/
│   ├── app.js          # logika utama (fetch, render, unduh)
│   ├── history.js      # riwayat: localStorage + Supabase
│   └── config.js       # konfigurasi Supabase (opsional)
└── supabase/schema.sql # skema tabel downloads
```

## ⚖️ Catatan

- Tidak berafiliasi dengan X Corp. Semua media adalah milik kreator aslinya — hormati hak cipta.
- Jika sebuah tweet tidak ditemukan, kemungkinan tweet dihapus, akun diprotect, atau link salah.
