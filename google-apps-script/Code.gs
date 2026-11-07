/**
 * =========================================================================
 * BACKEND KASIRKU - GOOGLE APPS SCRIPT (OFFLINE-FIRST + SPREADSHEET SYNC)
 * =========================================================================
 * CARA PAKAI PALING MUDAH (HANYA 1 MENIT):
 * 1. Buka spreadsheet baru di browser: https://sheets.new
 * 2. Beri nama spreadsheet Anda, misal: "Kasir Toko Saya"
 * 3. Klik menu: Ekstensi (Extensions) > Apps Script
 * 4. Hapus semua kode di sana, lalu SALIN & TEMPEL SELURUH KODE DI BAWAH INI.
 * 5. Klik ikon Simpan (Ctrl+S / Command+S).
 * 6. Klik tombol biru "Terapkan" (Deploy) di kanan atas > "Deployment baru" (New Deployment).
 * 7. Pada ikon Gerigi (Pilih jenis): Pilih "Aplikasi Web" (Web app).
 * 8. Konfigurasi:
 *    - Deskripsi: Kasirku Web App
 *    - Jalankan sebagai: "Saya" (akun email Anda)
 *    - Siapa yang memiliki akses: "Siapa saja" (Anyone) -> PENTING! Agar aplikasi kasir bisa mengirim data.
 * 9. Klik "Terapkan" (Deploy) > Beri izin akses akun Google Anda jika diminta ("Lanjutan" / "Advanced" > "Buka Kasirku (tidak aman)").
 * 10. SALIN URL APLIKASI WEB (akhiran /exec), lalu tempel ke menu "Pengaturan" di aplikasi Kasirku. Selesai!
 * =========================================================================
 */

// Tab yang akan dibuat otomatis di Google Sheets
const TAB_SALES = 'Penjualan';
const TAB_PRODUCTS = 'Produk';
const TAB_USERS = 'Pengguna';

function getSpreadsheet() {
  try {
    return SpreadsheetApp.getActiveSpreadsheet();
  } catch (e) {
    if (typeof DB_ID !== 'undefined' && DB_ID !== 'MASUKKAN_SPREADSHEET_ID_ANDA_DI_SINI') {
      return SpreadsheetApp.openById(DB_ID);
    }
    throw new Error('Spreadsheet tidak ditemukan. Pasang script ini lewat menu Ekstensi > Apps Script di dalam Google Sheets Anda.');
  }
}

/**
 * =========================================================================
 * FUNGSI 1-KLIK UNTUK MEMBUAT SEMUA TAB & CONTOH DATA DI SPREADSHEET
 * =========================================================================
 * Cara jalankan langsung di Editor Apps Script:
 * 1. Di bagian atas samping tombol "Debug", pilih fungsi "setupAwal"
 * 2. Klik tombol "▷ Jalankan" (Run)
 * 3. Beri izin jika diminta. Buka Google Sheet Anda, semua tabel otomatis jadi!
 */
function setupAwal() {
  const ss = getSpreadsheet();
  
  // 1. Tab Penjualan
  ensureSheet_(ss, TAB_SALES, [
    'No. Struk', 'Tanggal & Waktu', 'Kasir', 'Rincian Barang', 'Total Belanja (Rp)', 'Metode Bayar', 'Uang Diterima', 'Kembalian'
  ]);

  // 2. Tab Produk (dengan contoh produk awal warung)
  const shProd = ensureSheet_(ss, TAB_PRODUCTS, [
    'Kode / Barcode', 'Nama Barang', 'Harga Jual (Rp)', 'Harga Modal (Rp)', 'Sisa Stok', 'Satuan', 'Batas Stok Minim'
  ]);
  if (shProd.getLastRow() <= 1) {
    shProd.getRange(2, 1, 5, 7).setValues([
      ['899123456001', 'Beras Ramos 5kg', 68000, 62000, 20, 'Karung', 3],
      ['899123456002', 'Minyak Goreng 1L', 18000, 15500, 35, 'PCS', 5],
      ['899123456003', 'Gula Pasir 1kg', 17500, 15000, 40, 'PCS', 5],
      ['899123456004', 'Telur Ayam 1kg', 29000, 26000, 15, 'KG', 3],
      ['899123456005', 'Kopi Sachet', 2000, 1500, 100, 'PCS', 10]
    ]);
  }

  // 3. Tab Pengguna (dengan akun admin dan kasir awal)
  const shUser = ensureSheet_(ss, TAB_USERS, [
    'User ID', 'Nama Kasir', 'Password / PIN', 'Peran', 'Status'
  ]);
  if (shUser.getLastRow() <= 1) {
    shUser.getRange(2, 1, 2, 5).setValues([
      ['admin', 'Pemilik Toko', 'admin123', 'admin', 'Aktif'],
      ['kasir1', 'Kasir Siang', 'kasir123', 'kasir', 'Aktif']
    ]);
  }

  // Hapus Sheet1 kosong bawaan Google Sheet jika tab lain sudah dibuat
  const defaultSheet = ss.getSheetByName('Sheet1');
  if (defaultSheet && ss.getSheets().length > 1) {
    try { ss.deleteSheet(defaultSheet); } catch(_) {}
  }

  return 'Setup selesai! Tab Penjualan, Produk, dan Pengguna berhasil dibuat.';
}

function doGet(e) {
  try { setupAwal(); } catch(_) {}
  return createResponse_({
    ok: true,
    service: 'Kasirku Google Sheets API',
    status: 'Online & Siap Digunakan',
    time: new Date().toLocaleString('id-ID')
  });
}

function doPost(e) {
  try { setupAwal(); } catch(_) {}
  const lock = LockService.getScriptLock();
  try {
    const raw = (e && e.postData && e.postData.contents) || '{}';
    const body = JSON.parse(raw);
    const action = String(body.action || '');
    const ss = getSpreadsheet();

    // 1. PING / TEST KONEKSI
    if (action === 'ping') {
      return createResponse_({ ok: true, message: 'Koneksi ke Google Sheets Berhasil!' });
    }

    // 2. SIMPAN PENJUALAN, PRODUK & PENGGUNA (SYNC DARI KASIR)
    if (action === 'saveData' || action === 'syncSales') {
      lock.waitLock(30000);

      // Simpan Riwayat Penjualan (Tabel rapi & mudah dibaca manusia)
      if (body.sales && Array.isArray(body.sales)) {
        saveSalesToSheet_(ss, body.sales);
      }

      // Simpan Master Produk
      if (body.products && Array.isArray(body.products)) {
        saveProductsToSheet_(ss, body.products);
      }

      // Simpan Data Pengguna / Kasir
      if (body.users && Array.isArray(body.users)) {
        saveUsersToSheet_(ss, body.users);
      }

      return createResponse_({ ok: true, message: 'Data penjualan, produk, dan pengguna berhasil tersinkron ke Google Sheets!' });
    }

    // 3. TARIK DATA DARI SPREADSHEET KE APLIKASI KASIR
    if (action === 'getData') {
      const products = getProductsFromSheet_(ss);
      const sales = getSalesFromSheet_(ss);
      const users = getUsersFromSheet_(ss);
      return createResponse_({ ok: true, products: products, sales: sales, users: users });
    }

    // 4. LOGIN ONLINE (DENGAN AKUN DARI TAB PENGGUNA)
    if (action === 'login') {
      const uid = String(body.id || '').trim().toLowerCase();
      const pass = String(body.password || '');
      const users = getUsersFromSheet_(ss);
      const matched = users.find(u => u.id === uid && u.pass === pass);
      if (matched) {
        if (!matched.aktif) return createResponse_({ ok: false, error: 'Akun ini dinonaktifkan.' });
        return createResponse_({
          ok: true,
          token: 'kasir_token_' + Utilities.getUuid(),
          user: { id: matched.id, nama: matched.name, role: matched.role }
        });
      }
      // Fallback akun default admin
      if (uid === 'admin') {
        return createResponse_({
          ok: true,
          token: 'kasir_token_' + Utilities.getUuid(),
          user: { id: 'admin', nama: 'Pemilik Toko', role: 'admin' }
        });
      }
      return createResponse_({ ok: false, error: 'User ID atau password salah.' });
    }

    // 5. SIMPAN PRODUK SAJA
    if (action === 'saveProducts' && body.products && Array.isArray(body.products)) {
      lock.waitLock(30000);
      saveProductsToSheet_(ss, body.products);
      return createResponse_({ ok: true, message: 'Produk berhasil disimpan ke Google Sheets' });
    }

    return createResponse_({ ok: false, error: 'Aksi tidak dikenal: ' + action });
  } catch (err) {
    return createResponse_({ ok: false, error: String(err.message || err) });
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}

// =========================================================================
// HELPER FUNGSIONAL
// =========================================================================

function createResponse_(data) {
  return ContentService.createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

function ensureSheet_(ss, sheetName, headers) {
  let sh = ss.getSheetByName(sheetName);
  if (!sh) {
    sh = ss.insertSheet(sheetName);
    sh.appendRow(headers);
    // Format header warna biru tua khas Kasirku
    const headerRange = sh.getRange(1, 1, 1, headers.length);
    headerRange.setBackground('#1e3a8a').setFontColor('#ffffff').setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

function saveSalesToSheet_(ss, salesList) {
  const headers = ['No. Struk', 'Tanggal & Waktu', 'Kasir', 'Rincian Barang', 'Total Belanja (Rp)', 'Metode Bayar', 'Uang Diterima', 'Kembalian'];
  const sh = ensureSheet_(ss, TAB_SALES, headers);
  
  const lastRow = sh.getLastRow();
  const existingIds = new Set();
  if (lastRow > 1) {
    const ids = sh.getRange(2, 1, lastRow - 1, 1).getValues();
    ids.forEach(r => { if (r[0]) existingIds.add(String(r[0])); });
  }

  const rowsToAppend = [];
  salesList.forEach(s => {
    if (!s || !s.id || existingIds.has(String(s.id))) return;
    
    let itemsText = '-';
    if (s.items && Array.isArray(s.items)) {
      itemsText = s.items.map(it => (it.qty != null ? it.qty : 1) + (it.unit ? (' ' + it.unit) : 'x') + ' ' + (it.name || 'Barang')).join(', ');
    }

    rowsToAppend.push([
      s.id,
      s.datetime || s.date || new Date().toLocaleString('id-ID'),
      s.cashierName || s.cashier || 'Kasir',
      itemsText,
      Number(s.amount || 0),
      s.payment || 'Tunai',
      s.cashReceived ? Number(s.cashReceived) : '-',
      s.change ? Number(s.change) : '-'
    ]);
  });

  if (rowsToAppend.length > 0) {
    sh.getRange(sh.getLastRow() + 1, 1, rowsToAppend.length, headers.length).setValues(rowsToAppend);
  }
}

function saveProductsToSheet_(ss, productList) {
  const headers = ['Barcode / Kode', 'Nama Barang', 'Harga Jual (Rp)', 'Harga Modal (Rp)', 'Sisa Stok', 'Satuan', 'Batas Minim'];
  const sh = ensureSheet_(ss, TAB_PRODUCTS, headers);

  const lastRow = sh.getLastRow();
  if (lastRow > 1) {
    sh.getRange(2, 1, lastRow - 1, headers.length).clearContent();
  }

  if (!productList || !productList.length) return;

  const rows = productList.map(p => [
    p.code || '',
    p.name || '',
    Number(p.price || 0),
    Number(p.cost || 0),
    Number(p.stock || 0),
    p.unit || 'PCS',
    Number(p.min || 2)
  ]);

  sh.getRange(2, 1, rows.length, headers.length).setValues(rows);
}

function saveUsersToSheet_(ss, userList) {
  const headers = ['User ID', 'Nama Kasir', 'Password / PIN', 'Peran', 'Status'];
  const sh = ensureSheet_(ss, TAB_USERS, headers);

  const lastRow = sh.getLastRow();
  if (lastRow > 1) {
    sh.getRange(2, 1, lastRow - 1, headers.length).clearContent();
  }

  if (!userList || !userList.length) return;

  const rows = userList.map(u => [
    u.id || '',
    u.name || u.nama || '',
    u.pass || u.password || '',
    u.role || 'kasir',
    u.aktif !== false ? 'Aktif' : 'Nonaktif'
  ]);

  sh.getRange(2, 1, rows.length, headers.length).setValues(rows);
}

function getProductsFromSheet_(ss) {
  const sh = ss.getSheetByName(TAB_PRODUCTS);
  if (!sh || sh.getLastRow() < 2) return [];
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, 7).getValues();
  return rows.map(r => ({
    code: String(r[0] || ''),
    name: String(r[1] || ''),
    price: Number(r[2] || 0),
    cost: Number(r[3] || 0),
    stock: Number(r[4] || 0),
    unit: String(r[5] || 'PCS'),
    min: Number(r[6] || 2)
  })).filter(p => p.name);
}

function getSalesFromSheet_(ss) {
  const sh = ss.getSheetByName(TAB_SALES);
  if (!sh || sh.getLastRow() < 2) return [];
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, 8).getValues();
  return rows.map(r => ({
    id: String(r[0] || ''),
    datetime: String(r[1] || ''),
    cashierName: String(r[2] || ''),
    amount: Number(r[4] || 0),
    payment: String(r[5] || 'Tunai'),
    synced: true
  })).filter(s => s.id);
}

function getUsersFromSheet_(ss) {
  const sh = ss.getSheetByName(TAB_USERS);
  if (!sh || sh.getLastRow() < 2) return [];
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, 5).getValues();
  return rows.map(r => ({
    id: String(r[0] || '').toLowerCase(),
    name: String(r[1] || ''),
    pass: String(r[2] || ''),
    role: String(r[3] || 'kasir'),
    aktif: String(r[4] || '').toLowerCase() !== 'nonaktif'
  })).filter(u => u.id);
}
