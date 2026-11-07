/**
 * ============================================================================
 * KASIR WARUNG - GOOGLE APPS SCRIPT BACKEND (V3.2)
 * Backend API untuk sinkronisasi Google Sheets & Aplikasi Kasir Android Tablet
 * ============================================================================
 * Fitur:
 * 1. Otomatis inisialisasi sheet (Barang, Penjualan, Detail_Penjualan, Users, Pengaturan)
 * 2. Login & autentikasi multi-kasir
 * 3. Sinkronisasi antrean transaksi (Outbox Queue) anti-duplikat
 * 4. Otomatis potong stok barang saat penjualan tercatat
 * 5. Kompatibel dengan mode Offline-First tablet
 */

function doGet(e) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  checkAndInitSheets(ss);
  return jsonResponse({
    ok: true,
    service: "Kasir Warung API",
    version: "3.2",
    spreadsheetName: ss.getName(),
    message: "API aktif. Gunakan POST dari aplikasi kasir."
  });
}

function doPost(e) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  checkAndInitSheets(ss);

  var payload = {};
  try {
    if (e && e.postData && e.postData.contents) {
      payload = JSON.parse(e.postData.contents);
    }
  } catch (err) {
    return jsonResponse({ ok: false, error: "Format request bukan JSON valid: " + err.message });
  }

  var action = payload.action;

  try {
    // 1. LOGIN
    if (action === "login") {
      return handleLogin(ss, payload);
    }

    // 2. GET DATA (PULL DARI CLOUD KE TABLET)
    if (action === "getData") {
      return handleGetData(ss, payload);
    }

    // 3. SINKRONISASI TRANSAKSI BARU (OUTBOX QUEUE - RINGAN & CEPAT)
    if (action === "syncSales") {
      return handleSyncSales(ss, payload);
    }

    // 4. FALLBACK SNAPSHOT SAVE
    if (action === "saveData") {
      return handleSaveData(ss, payload);
    }

    // 5. UPDATE PRODUK
    if (action === "saveProducts") {
      return handleSaveProducts(ss, payload);
    }

    // 6. KELOLA USER (ADMIN)
    if (action === "usersList") {
      return handleUsersList(ss, payload);
    }
    if (action === "userCreate") {
      return handleUserCreate(ss, payload);
    }
    if (action === "userSetActive") {
      return handleUserSetActive(ss, payload);
    }

    return jsonResponse({ ok: false, error: "Aksi tidak dikenal: " + action });

  } catch (err) {
    return jsonResponse({ ok: false, error: "Terjadi kesalahan server: " + err.message });
  }
}

// ----------------------------------------------------------------------------
// HANDLERS
// ----------------------------------------------------------------------------

function handleLogin(ss, data) {
  var id = String(data.id || "").trim().toLowerCase();
  var pass = String(data.password || "").trim();

  if (!id || !pass) {
    return jsonResponse({ ok: false, error: "User ID dan Password wajib diisi" });
  }

  var sheet = ss.getSheetByName("Users");
  var rows = sheet.getDataRange().getValues();

  for (var i = 1; i < rows.length; i++) {
    var uId = String(rows[i][0]).toLowerCase().trim();
    var uName = String(rows[i][1] || uId);
    var uPass = String(rows[i][2]);
    var uRole = String(rows[i][3] || "kasir").toLowerCase();
    var uAktif = rows[i][4] !== false && String(rows[i][4]).toLowerCase() !== "false";

    if (uId === id) {
      if (!uAktif) {
        return jsonResponse({ ok: false, error: "Akun ini telah dinonaktifkan." });
      }
      if (uPass === pass) {
        var token = Utilities.base64Encode(id + ":" + Date.now() + ":" + Utilities.getUuid());
        return jsonResponse({
          ok: true,
          token: token,
          user: { id: uId, nama: uName, name: uName, role: uRole }
        });
      } else {
        return jsonResponse({ ok: false, error: "Password salah." });
      }
    }
  }

  return jsonResponse({ ok: false, error: "User ID tidak ditemukan." });
}

function handleGetData(ss, data) {
  var pSheet = ss.getSheetByName("Barang");
  var pRows = pSheet.getDataRange().getValues();
  var products = [];

  for (var i = 1; i < pRows.length; i++) {
    var r = pRows[i];
    if (!r[0] && !r[1]) continue;
    products.push({
      code: String(r[0]),
      name: String(r[1]),
      price: Number(r[2]) || 0,
      cost: Number(r[3]) || 0,
      stock: Number(r[4]) || 0,
      unit: String(r[5] || "PCS"),
      min: Number(r[6]) || 2
    });
  }

  var sSheet = ss.getSheetByName("Penjualan");
  var sRows = sSheet.getDataRange().getValues();
  var sales = [];

  // Ambil 100 penjualan terakhir
  var startIdx = Math.max(1, sRows.length - 100);
  for (var j = startIdx; j < sRows.length; j++) {
    var s = sRows[j];
    if (!s[0]) continue;
    sales.push({
      id: String(s[0]),
      date: String(s[1]),
      datetime: String(s[2]),
      cashier: String(s[3]),
      cashierName: String(s[3]),
      amount: Number(s[4]) || 0,
      cashReceived: Number(s[5]) || 0,
      change: Number(s[6]) || 0,
      payment: String(s[7] || "Tunai"),
      itemCount: Number(s[8]) || 0,
      synced: true
    });
  }

  return jsonResponse({
    ok: true,
    products: products,
    sales: sales
  });
}

function handleSyncSales(ss, data) {
  var newSales = data.newSales || [];
  if (!Array.isArray(newSales) || newSales.length === 0) {
    return jsonResponse({ ok: true, syncedCount: 0, message: "Tidak ada transaksi baru." });
  }

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(25000); // Mencegah bentrokan transaksi bersamaan
  } catch (e) {
    return jsonResponse({ ok: false, error: "Server sibuk. Coba lagi dalam beberapa saat." });
  }

  try {
    var sSheet = ss.getSheetByName("Penjualan");
    var dSheet = ss.getSheetByName("Detail_Penjualan");
    var pSheet = ss.getSheetByName("Barang");

    // Ambil semua ID transaksi yang sudah ada untuk cegah duplikasi
    var existingIds = {};
    var sData = sSheet.getDataRange().getValues();
    for (var i = 1; i < sData.length; i++) {
      if (sData[i][0]) existingIds[String(sData[i][0])] = true;
    }

    // Map stok barang untuk update langsung
    var pData = pSheet.getDataRange().getValues();
    var productRowMap = {}; // code -> rowIndex (1-based for sheet)
    for (var p = 1; p < pData.length; p++) {
      var code = String(pData[p][0]).trim();
      if (code) productRowMap[code] = p + 1;
    }

    var salesRowsToAppend = [];
    var detailRowsToAppend = [];
    var syncedIds = [];

    newSales.forEach(function(trx) {
      var trxId = String(trx.id);
      if (existingIds[trxId]) {
        // Sudah pernah masuk, catat sebagai synced agar outbox lokal dibersihkan
        syncedIds.push(trxId);
        return;
      }

      var date = trx.date || "";
      var datetime = trx.datetime || "";
      var cashier = trx.cashierName || trx.cashier || "kasir";
      var amount = Number(trx.amount) || 0;
      var cash = Number(trx.cashReceived) || 0;
      var change = Number(trx.change) || 0;
      var payment = trx.payment || "Tunai";
      var items = trx.items || [];
      var itemCount = items.reduce(function(sum, it) { return sum + (Number(it.qty) || 0); }, 0);

      salesRowsToAppend.push([
        trxId, date, datetime, cashier, amount, cash, change, payment, itemCount, "OK"
      ]);

      items.forEach(function(it) {
        var pCode = String(it.code || "").trim();
        var pName = it.name || "";
        var qty = Number(it.qty) || 0;
        var unit = it.unit || "PCS";
        var price = Number(it.price) || 0;
        var cost = Number(it.cost) || 0;
        var subtotal = price * qty;
        var profit = (price - cost) * qty;

        detailRowsToAppend.push([
          trxId, datetime, pCode, pName, qty, unit, price, subtotal, profit
        ]);

        // Kurangi stok di Google Sheets jika kode ditemukan
        if (pCode && productRowMap[pCode]) {
          var rowNum = productRowMap[pCode];
          var currentStock = Number(pSheet.getRange(rowNum, 5).getValue()) || 0;
          var newStock = Math.max(0, Number((currentStock - qty).toFixed(2)));
          pSheet.getRange(rowNum, 5).setValue(newStock);
        }
      });

      syncedIds.push(trxId);
      existingIds[trxId] = true;
    });

    if (salesRowsToAppend.length > 0) {
      sSheet.getRange(sSheet.getLastRow() + 1, 1, salesRowsToAppend.length, salesRowsToAppend[0].length).setValues(salesRowsToAppend);
    }
    if (detailRowsToAppend.length > 0) {
      dSheet.getRange(dSheet.getLastRow() + 1, 1, detailRowsToAppend.length, detailRowsToAppend[0].length).setValues(detailRowsToAppend);
    }

    lock.releaseLock();
    return jsonResponse({
      ok: true,
      syncedIds: syncedIds,
      syncedCount: syncedIds.length,
      message: syncedIds.length + " transaksi berhasil dicatat di Google Sheets."
    });

  } catch (err) {
    lock.releaseLock();
    return jsonResponse({ ok: false, error: err.message });
  }
}

function handleSaveData(ss, data) {
  // Snapshot compatibility
  if (Array.isArray(data.products)) {
    handleSaveProducts(ss, { products: data.products });
  }
  return jsonResponse({ ok: true, message: "Data tersimpan." });
}

function handleSaveProducts(ss, data) {
  var pSheet = ss.getSheetByName("Barang");
  var products = data.products || [];

  if (pSheet.getLastRow() > 1) {
    pSheet.getRange(2, 1, pSheet.getLastRow() - 1, 7).clearContent();
  }

  if (products.length > 0) {
    var rows = products.map(function(p) {
      return [
        p.code || "",
        p.name || "",
        Number(p.price) || 0,
        Number(p.cost) || 0,
        Number(p.stock) || 0,
        p.unit || "PCS",
        Number(p.min) || 2
      ];
    });
    pSheet.getRange(2, 1, rows.length, 7).setValues(rows);
  }

  return jsonResponse({ ok: true, count: products.length, message: "Daftar barang diperbarui." });
}

function handleUsersList(ss, data) {
  var uSheet = ss.getSheetByName("Users");
  var rows = uSheet.getDataRange().getValues();
  var users = [];

  for (var i = 1; i < rows.length; i++) {
    if (!rows[i][0]) continue;
    users.push({
      id: String(rows[i][0]),
      nama: String(rows[i][1] || rows[i][0]),
      role: String(rows[i][3] || "kasir"),
      aktif: rows[i][4] !== false && String(rows[i][4]).toLowerCase() !== "false"
    });
  }

  return jsonResponse({ ok: true, users: users });
}

function handleUserCreate(ss, data) {
  var uSheet = ss.getSheetByName("Users");
  var id = String(data.id || "").trim().toLowerCase();
  var nama = String(data.nama || id).trim();
  var pass = String(data.password || "").trim();
  var role = String(data.role || "kasir").trim();

  if (!id || !pass) return jsonResponse({ ok: false, error: "ID dan password wajib diisi." });

  var rows = uSheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).toLowerCase().trim() === id) {
      return jsonResponse({ ok: false, error: "User ID sudah ada." });
    }
  }

  uSheet.appendRow([id, nama, pass, role, true]);
  return jsonResponse({ ok: true, message: "User " + id + " berhasil ditambahkan." });
}

function handleUserSetActive(ss, data) {
  var uSheet = ss.getSheetByName("Users");
  var id = String(data.id || "").trim().toLowerCase();
  var aktif = data.aktif !== false;

  var rows = uSheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).toLowerCase().trim() === id) {
      uSheet.getRange(i + 1, 5).setValue(aktif);
      return jsonResponse({ ok: true, message: "Status user diperbarui." });
    }
  }

  return jsonResponse({ ok: false, error: "User tidak ditemukan." });
}

// ----------------------------------------------------------------------------
// INISIALISASI HEADER & SHEET OTOMATIS
// ----------------------------------------------------------------------------

function checkAndInitSheets(ss) {
  var sheets = [
    {
      name: "Barang",
      headers: ["Kode / Barcode", "Nama Barang", "Harga Jual", "Harga Modal", "Stok", "Satuan", "Stok Minimum"],
      defaultData: [
        ["899123456001", "Beras Ramos 5kg", 68000, 62000, 20, "Karung", 3],
        ["899123456002", "Minyak Goreng 1L", 18000, 15500, 35, "PCS", 5],
        ["899123456003", "Gula Pasir 1kg", 17500, 15000, 40, "PCS", 5],
        ["899123456004", "Telur Ayam 1kg", 29000, 26000, 15, "KG", 3],
        ["899123456005", "Kopi Sachet", 2000, 1500, 100, "PCS", 10]
      ]
    },
    {
      name: "Penjualan",
      headers: ["ID Transaksi", "Tanggal", "Waktu", "Kasir", "Total Belanja", "Tunai", "Kembalian", "Pembayaran", "Jumlah Item", "Status"],
      defaultData: []
    },
    {
      name: "Detail_Penjualan",
      headers: ["ID Transaksi", "Waktu", "Kode Barang", "Nama Barang", "Qty", "Satuan", "Harga", "Subtotal", "Laba"],
      defaultData: []
    },
    {
      name: "Users",
      headers: ["User ID", "Nama", "Password", "Role", "Aktif"],
      defaultData: [
        ["admin", "Pemilik Toko", "admin123", "admin", true],
        ["kasir1", "Kasir Siang", "kasir123", "kasir", true]
      ]
    }
  ];

  sheets.forEach(function(item) {
    var sh = ss.getSheetByName(item.name);
    if (!sh) {
      sh = ss.insertSheet(item.name);
    }
    if (sh.getLastRow() === 0) {
      sh.appendRow(item.headers);
      var headerRange = sh.getRange(1, 1, 1, item.headers.length);
      headerRange.setBackground("#1565C0").setFontColor("#FFFFFF").setFontWeight("bold");
      sh.setFrozenRows(1);

      if (item.defaultData.length > 0) {
        sh.getRange(2, 1, item.defaultData.length, item.headers.length).setValues(item.defaultData);
      }
    }
  });
}

function jsonResponse(data) {
  return ContentService.createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

