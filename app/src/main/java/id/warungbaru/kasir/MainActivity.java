package id.warungbaru.kasir;

import android.Manifest;
import android.app.Activity;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothSocket;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Kasir Warung — WebView + Bluetooth printer (RPP02N / SPP) + bridge ke Google Apps Script.
 * Tampilan 100% dari assets/index.html (Kasir Warung V3).
 */
public class MainActivity extends Activity {

    private static final String PREF = "kasir_prefs";
    private static final String KEY_TOKEN = "session_token";
    private static final String KEY_API = "api_url";
    private static final String DEFAULT_API =
            "https://script.google.com/macros/s/AKfycbxEDbRkGeQdvg-OD9cduzQM-ZnhtGDpZe64s92-GY4nRu3SCo3Rr_W5TpjVMNQvnH1z/exec";

    private WebView web;
    private BluetoothSocket socket;
    private BluetoothDevice connected;
    private final ExecutorService net = Executors.newFixedThreadPool(2);

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);

        if (Build.VERSION.SDK_INT >= 31) {
            if (checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED
                    || checkSelfPermission(Manifest.permission.BLUETOOTH_SCAN) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{
                        Manifest.permission.BLUETOOTH_CONNECT,
                        Manifest.permission.BLUETOOTH_SCAN
                }, 91);
            }
        }

        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        s.setDatabaseEnabled(true);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        if (Build.VERSION.SDK_INT >= 21) {
            s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        }
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient());
        web.addJavascriptInterface(new PrinterBridge(), "AndroidPrinter");
        web.addJavascriptInterface(new CloudBridge(), "AndroidCloud");
        setContentView(web);
        web.loadUrl("file:///android_asset/index.html");
    }

    public class CloudBridge {

        @JavascriptInterface
        public String getApiUrl() {
            return getPrefs().getString(KEY_API, DEFAULT_API);
        }

        @JavascriptInterface
        public void setApiUrl(String url) {
            if (url == null) return;
            getPrefs().edit().putString(KEY_API, url.trim()).apply();
        }

        @JavascriptInterface
        public String getToken() {
            return getPrefs().getString(KEY_TOKEN, "");
        }

        @JavascriptInterface
        public void setToken(String token) {
            SharedPreferences.Editor e = getPrefs().edit();
            if (token == null || token.isEmpty()) e.remove(KEY_TOKEN);
            else e.putString(KEY_TOKEN, token);
            e.apply();
        }

        @JavascriptInterface
        public boolean isNetworkAvailable() {
            try {
                android.net.ConnectivityManager cm = (android.net.ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
                if (cm == null) return false;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    android.net.Network net = cm.getActiveNetwork();
                    if (net == null) return false;
                    android.net.NetworkCapabilities act = cm.getNetworkCapabilities(net);
                    return act != null && (act.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI)
                            || act.hasTransport(android.net.NetworkCapabilities.TRANSPORT_CELLULAR)
                            || act.hasTransport(android.net.NetworkCapabilities.TRANSPORT_ETHERNET));
                } else {
                    android.net.NetworkInfo info = cm.getActiveNetworkInfo();
                    return info != null && info.isConnected();
                }
            } catch (Exception e) {
                return false;
            }
        }

        /**
         * POST JSON ke Apps Script. Mengikuti redirect 302 (wajib untuk Web App).
         * JS: window.__cloudCb(callbackId, responseText)
         */
        @JavascriptInterface
        public void postJson(final String bodyJson, final String callbackId) {
            net.execute(new Runnable() {
                @Override
                public void run() {
                    String result;
                    try {
                        result = httpPost(getApiUrl(), bodyJson == null ? "{}" : bodyJson);
                    } catch (Exception e) {
                        result = "{\"ok\":false,\"error\":\"" + jsonEsc(e.getMessage()) + "\"}";
                    }
                    final String payload = result;
                    runOnUiThread(new Runnable() {
                        @Override
                        public void run() {
                            String safe = payload
                                    .replace("\\", "\\\\")
                                    .replace("'", "\\'")
                                    .replace("\n", "\\n")
                                    .replace("\r", "\\r")
                                    .replace("\u2028", "\\u2028")
                                    .replace("\u2029", "\\u2029");
                            web.evaluateJavascript(
                                    "try{if(window.__cloudCb)window.__cloudCb('" + callbackId + "','" + safe + "')}catch(e){}",
                                    null);
                        }
                    });
                }
            });
        }

        @JavascriptInterface
        public void ping(final String callbackId) {
            net.execute(new Runnable() {
                @Override
                public void run() {
                    String result;
                    try {
                        result = httpGet(getApiUrl());
                    } catch (Exception e) {
                        result = "{\"ok\":false,\"error\":\"" + jsonEsc(e.getMessage()) + "\"}";
                    }
                    final String payload = result;
                    runOnUiThread(new Runnable() {
                        @Override
                        public void run() {
                            String safe = payload
                                    .replace("\\", "\\\\")
                                    .replace("'", "\\'")
                                    .replace("\n", "\\n")
                                    .replace("\r", "\\r");
                            web.evaluateJavascript(
                                    "try{if(window.__cloudCb)window.__cloudCb('" + callbackId + "','" + safe + "')}catch(e){}",
                                    null);
                        }
                    });
                }
            });
        }
    }

    private SharedPreferences getPrefs() {
        return getSharedPreferences(PREF, MODE_PRIVATE);
    }

    private static String jsonEsc(String s) {
        if (s == null) return "";
        return s.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", " ").replace("\r", " ");
    }

    private String httpPost(String urlStr, String body) throws Exception {
        URL url = new URL(urlStr);
        int redirects = 0;
        String method = "POST";
        while (redirects < 6) {
            HttpURLConnection c = (HttpURLConnection) url.openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(20000);
            c.setReadTimeout(45000);
            c.setRequestMethod(method);
            c.setRequestProperty("Accept", "application/json");

            if ("POST".equals(method)) {
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
                byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
                c.setRequestProperty("Content-Length", String.valueOf(bytes.length));
                OutputStream os = c.getOutputStream();
                os.write(bytes);
                os.flush();
                os.close();
            }

            int code = c.getResponseCode();
            if (code == HttpURLConnection.HTTP_MOVED_PERM
                    || code == HttpURLConnection.HTTP_MOVED_TEMP
                    || code == HttpURLConnection.HTTP_SEE_OTHER
                    || code == 307 || code == 308) {
                String loc = c.getHeaderField("Location");
                c.disconnect();
                if (loc == null || loc.isEmpty()) throw new Exception("Redirect tanpa Location");
                url = new URL(url, loc);
                redirects++;
                // Mengikuti spesifikasi Google Apps Script: 302/303 redirect harus diambil via GET
                if (code == HttpURLConnection.HTTP_MOVED_TEMP || code == HttpURLConnection.HTTP_SEE_OTHER) {
                    method = "GET";
                }
                continue;
            }

            InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
            if (in == null) {
                c.disconnect();
                throw new Exception("Respons kosong (HTTP " + code + ")");
            }
            String text = readAll(in);
            c.disconnect();
            if (text == null || text.trim().isEmpty()) {
                throw new Exception("Respons server kosong (HTTP " + code + ")");
            }
            return text;
        }
        throw new Exception("Terlalu banyak redirect");
    }

    private String httpGet(String urlStr) throws Exception {
        URL url = new URL(urlStr);
        int redirects = 0;
        while (redirects < 6) {
            HttpURLConnection c = (HttpURLConnection) url.openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(15000);
            c.setReadTimeout(20000);
            c.setRequestMethod("GET");
            c.setRequestProperty("Accept", "application/json");
            int code = c.getResponseCode();
            if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                String loc = c.getHeaderField("Location");
                c.disconnect();
                if (loc == null) throw new Exception("Redirect tanpa Location");
                url = new URL(url, loc);
                redirects++;
                continue;
            }
            InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
            if (in == null) {
                c.disconnect();
                throw new Exception("Respons kosong");
            }
            String text = readAll(in);
            c.disconnect();
            return text == null ? "" : text;
        }
        throw new Exception("Terlalu banyak redirect");
    }

    private static String readAll(InputStream in) throws Exception {
        BufferedReader br = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8));
        StringBuilder sb = new StringBuilder();
        String line;
        while ((line = br.readLine()) != null) sb.append(line);
        br.close();
        return sb.toString();
    }

    public class PrinterBridge {
        @JavascriptInterface
        public String pairedDevices() {
            try {
                BluetoothAdapter a = BluetoothAdapter.getDefaultAdapter();
                if (a == null) return "[]";
                if (Build.VERSION.SDK_INT >= 31
                        && checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED) {
                    return "[]";
                }
                StringBuilder s = new StringBuilder("[");
                boolean first = true;
                for (BluetoothDevice d : a.getBondedDevices()) {
                    if (!first) s.append(",");
                    first = false;
                    s.append("{\"name\":\"").append(esc(d.getName()))
                            .append("\",\"address\":\"").append(esc(d.getAddress())).append("\"}");
                }
                return s.append("]").toString();
            } catch (Exception e) {
                return "[]";
            }
        }

        @JavascriptInterface
        public String connect(String address) {
            try {
                if (Build.VERSION.SDK_INT >= 31
                        && checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED) {
                    return "Izin Bluetooth belum diberikan";
                }
                BluetoothAdapter a = BluetoothAdapter.getDefaultAdapter();
                if (a == null) return "Bluetooth tidak tersedia di perangkat ini";
                BluetoothDevice d = a.getRemoteDevice(address);
                if (socket != null) {
                    try { socket.close(); } catch (Exception ignored) {}
                }
                try { a.cancelDiscovery(); } catch (Throwable ignored) {}
                try {
                    socket = d.createRfcommSocketToServiceRecord(
                            UUID.fromString("00001101-0000-1000-8000-00805F9B34FB"));
                    socket.connect();
                } catch (Exception e1) {
                    // Fallback port 1 untuk printer thermal tertentu
                    try {
                        socket = (BluetoothSocket) d.getClass().getMethod("createRfcommSocket", new Class[]{int.class}).invoke(d, 1);
                        socket.connect();
                    } catch (Exception e2) {
                        socket = null;
                        connected = null;
                        return "Gagal: " + e1.getMessage();
                    }
                }
                connected = d;
                return "OK";
            } catch (Exception e) {
                socket = null;
                connected = null;
                return "Gagal: " + e.getMessage();
            }
        }

        @JavascriptInterface
        public String isConnected() {
            return socket != null && socket.isConnected() ? "true" : "false";
        }

        @JavascriptInterface
        public void disconnect() {
            try {
                if (socket != null) socket.close();
            } catch (Exception ignored) {}
            socket = null;
            connected = null;
        }

        @JavascriptInterface
        public String printBase64(String data) {
            try {
                if (socket == null || !socket.isConnected()) return "Printer belum terhubung";
                byte[] bytes = Base64.decode(data, Base64.DEFAULT);
                OutputStream out = socket.getOutputStream();
                out.write(new byte[]{0x1B, 0x40});
                out.write(bytes);
                out.flush();
                return "OK";
            } catch (Exception e) {
                return "Gagal mencetak: " + e.getMessage();
            }
        }
    }

    private String esc(String s) {
        return s == null ? "" : s.replace("\\", "\\\\").replace("\"", "\\\"");
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        try { net.shutdownNow(); } catch (Exception ignored) {}
        try {
            if (socket != null) socket.close();
        } catch (Exception ignored) {}
        super.onDestroy();
    }
}
