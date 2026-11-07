# Panduan Menghubungkan Kasir Warung ke Google Sheets

Aplikasi ini menggunakan konsep **Offline-First**. Transaksi kasir dan cetak struk Bluetooth di tablet selalu berjalan cepat tanpa perlu internet. Data penjualan otomatis dikirim ke Google Sheets saat tablet tersambung WiFi/Hotspot.

---

## Langkah 1: Buat Google Spreadsheet Baru
1. Buka browser di PC/Laptop dan buka [Google Sheets](https://sheets.new).
2. Beri nama file Spreadsheet Anda, misalnya: `Database Kasir Warung`.

---

## Langkah 2: Pasang Google Apps Script
1. Di Google Sheets, klik menu **Ekstensi** > **Apps Script** (*Extensions > Apps Script*).
2. Hapus semua kode default di dalam editor Apps Script.
3. Buka file [`Code.gs`](file:///d:/PROJECT-PRIBADI/apk-kasir/Kasir-Warung-Android-Project-Online/google-apps-script/Code.gs), salin semua isinya, dan tempel ke editor Apps Script.
4. Klik tombol **Simpan** (ikon disket / `Ctrl + S`).

---

## Langkah 3: Deploy sebagai Web App
1. Klik tombol biru **Terapkan** (*Deploy*) di pojok kanan atas > pilih **Penerapan Baru** (*New deployment*).
2. Pada jenis penerapan (ikon gerigi), pilih **Aplikasi Web** (*Web app*).
3. Isi konfigurasinya:
   * **Deskripsi**: `API Kasir Warung V3`
   * **Jalankan sebagai**: `Saya (emailanda@gmail.com)`
   * **Yang memiliki akses**: `Siapa saja` (*Anyone*) **<- PENTING! Agar tablet kasir bisa mengirim data.**
4. Klik tombol **Terapkan** (*Deploy*).
5. Berikan izin akses Google (*Authorize access*) saat diminta > pilih akun Google Anda > klik *Advanced / Lanjutan* > klik *Buka (tidak aman) / Go to project*.
6. Salin **URL Aplikasi Web** yang muncul (bentuknya mirip: `https://script.google.com/macros/s/AKfycb.../exec`).

---

## Langkah 4: Masukkan URL ke Aplikasi Tablet
1. Buka aplikasi Kasir di Tablet.
2. Masuk ke tab **Backup & Cloud**.
3. Tempel URL yang Anda salin tadi ke kolom **Google Web App URL**.
4. Klik tombol **Simpan URL**, lalu klik **☁️ Sinkronkan ke Google Sheets**.
5. Spreadsheet Anda akan otomatis terisi tab:
   * `Barang` : Master produk, harga modal, harga jual, dan stok.
   * `Penjualan` : Riwayat setiap struk transaksi.
   * `Detail_Penjualan` : Rincian item barang yang terjual dan perhitungan laba per item.
   * `Users` : Akun kasir dan admin.

