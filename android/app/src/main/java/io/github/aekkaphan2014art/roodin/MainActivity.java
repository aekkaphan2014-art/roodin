package io.github.aekkaphan2014art.roodin;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Insets;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;
import android.widget.Toast;

import androidx.core.content.FileProvider;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.function.Consumer;

public class MainActivity extends Activity {
    /* ใช้ที่อยู่เดียวกับเว็บสาธารณะ ลิงก์ย้ายข้อมูลที่สร้างจากแอปจึงเปิดบนเว็บได้ แต่ไฟล์ทั้งหมดอ่านจากในแอป */
    static final String HOST = "aekkaphan2014-art.github.io", BASE = "/roodin/";
    /* หน้าเว็บใช้ light-dark() ซึ่งมีตั้งแต่ WebView 123 */
    static final int MIN_WEBVIEW = 123;
    private static final int REQ_FILE = 1, REQ_SAVE = 2, REQ_BT = 3, PERM_GEO = 10, PERM_BLE = 11;

    WebView web;
    private Ble ble;
    private TextToSpeech tts;
    private volatile int thai = -1;
    private ValueCallback<Uri[]> fileCb;
    private Uri shot;
    private int saveId;
    private String saveText;
    private Runnable geoDone;
    private Consumer<Boolean> blePerm, btOn;
    private boolean askedLocation;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.bg));
        layout();

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setGeolocationEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        web.addJavascriptInterface(new Bridge(), "RooDinNative");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());

        ble = new Ble(this, () -> js("window.__rdDrop&&__rdDrop()"));
        tts = new TextToSpeech(this, st -> {
            if (st != TextToSpeech.SUCCESS || tts == null) { thai = 0; return; }
            Locale th = new Locale("th", "TH");
            boolean ok = tts.isLanguageAvailable(th) >= TextToSpeech.LANG_AVAILABLE;
            if (ok) tts.setLanguage(th);
            thai = ok ? 1 : 0;
        });
        if (Build.VERSION.SDK_INT >= 33)
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0, this::back);

        File[] old = shots().listFiles();
        if (old != null) for (File f : old) //noinspection ResultOfMethodCallIgnored
            f.delete();
        web.loadUrl("https://" + HOST + BASE);
        checkWebView();
    }

    /* ---------- หน้าจอ ---------- */
    private void layout() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(getColor(R.color.bg));
        View top = new View(this), bottom = new View(this);
        top.setBackgroundColor(getColor(R.color.brand));
        int w = ViewGroup.LayoutParams.MATCH_PARENT;
        root.addView(top, new LinearLayout.LayoutParams(w, 0));
        root.addView(web, new LinearLayout.LayoutParams(w, 0, 1));
        root.addView(bottom, new LinearLayout.LayoutParams(w, 0));
        setContentView(root);
        if (Build.VERSION.SDK_INT < 30) return;
        root.setOnApplyWindowInsetsListener((v, in) -> {
            Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            v.setPadding(i.left, 0, i.right, 0);
            height(top, i.top);
            height(bottom, i.bottom);
            return WindowInsets.CONSUMED;
        });
        WindowInsetsController c = getWindow().getInsetsController();
        boolean night = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        int nav = WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS, st = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS;
        if (c != null) c.setSystemBarsAppearance(Build.VERSION.SDK_INT >= 35 && !night ? nav : 0, nav | st);
    }

    private static void height(View v, int h) {
        ViewGroup.LayoutParams p = v.getLayoutParams();
        if (p.height != h) { p.height = h; v.setLayoutParams(p); }
    }

    private void checkWebView() {
        PackageInfo p = WebView.getCurrentWebViewPackage();
        int v = 0;
        try { if (p != null) v = Integer.parseInt(p.versionName.split("\\.")[0]); } catch (RuntimeException ignored) { }
        if (v >= MIN_WEBVIEW) return;
        String id = p == null ? "com.google.android.webview" : p.packageName;
        new AlertDialog.Builder(this).setTitle("ต้องอัปเดตตัวแสดงผลก่อน")
            .setMessage("อัปเดต Android System WebView หรือ Chrome ใน Play Store แล้วเปิดแอปใหม่ ไม่อย่างนั้นสีและหน้าจออาจผิดเพี้ยน")
            .setPositiveButton("ไปอัปเดต", (d, x) -> open(new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=" + id))))
            .setNegativeButton("ไว้ก่อน", null).show();
    }

    private void back() {
        web.evaluateJavascript("!!(window.__rdBack&&__rdBack())", r -> { if (!"true".equals(r)) finish(); });
    }

    @SuppressLint("GestureBackNavigation")
    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() { back(); }

    private void open(Intent i) {
        try { startActivity(i); } catch (ActivityNotFoundException e) { toast("ไม่พบแอปสำหรับเปิดรายการนี้"); }
    }

    void toast(String s) { Toast.makeText(this, s, Toast.LENGTH_LONG).show(); }

    private void js(String s) { if (web != null) web.evaluateJavascript(s, null); }

    /* ---------- สะพานจากหน้าเว็บ ---------- */
    /** val ต้องเป็น JSON ที่ใช้เป็นนิพจน์ JavaScript ได้ */
    void reply(int id, String err, String val) {
        runOnUiThread(() -> js("window.__rdReply&&__rdReply(" + id + "," + (err == null ? "null" : JSONObject.quote(err)) + "," + (val == null ? "null" : val) + ")"));
    }

    private class Bridge {
        @JavascriptInterface public void call(int id, String op, String arg) { runOnUiThread(() -> handle(id, op, arg)); }
        @JavascriptInterface public int thaiVoice() { return thai; }
        @JavascriptInterface public void speak(String t, double rate) {
            if (tts == null) return;
            tts.setSpeechRate((float) rate);
            tts.speak(t, TextToSpeech.QUEUE_FLUSH, null, "say");
        }
        @JavascriptInterface public void hush() { if (tts != null) tts.stop(); }
    }

    private void handle(int id, String op, String arg) {
        if (isFinishing() || isDestroyed()) return;
        try {
            JSONObject o = new JSONObject(arg);
            Ble.Reply r = (err, val) -> reply(id, err, val);
            switch (op) {
                case "ble.request": ble.request(o.getString("prefix"), r); break;
                case "ble.connect": ble.connect(o.getString("id"), r); break;
                case "ble.has": ble.has(o.getString("svc"), o.getString("chr"), r); break;
                case "ble.read": ble.read(o.getString("svc"), o.getString("chr"), r); break;
                case "ble.disconnect": ble.disconnect(); reply(id, null, null); break;
                case "copy":
                    getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("รู้ดิน", o.getString("text")));
                    reply(id, null, null); break;
                case "share":
                    open(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain")
                        .putExtra(Intent.EXTRA_SUBJECT, o.getString("title")).putExtra(Intent.EXTRA_TEXT, o.getString("url")), null));
                    reply(id, null, null); break;
                case "save": save(id, o.getString("name"), o.getString("text")); break;
                case "settings":
                    open(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getPackageName(), null)));
                    reply(id, null, null); break;
                default: reply(id, "NotSupportedError", null);
            }
        } catch (JSONException e) { reply(id, "DataError", null); }
        catch (RuntimeException e) { reply(id, "OperationError", null); }
    }

    /* ---------- ไฟล์สำรอง ---------- */
    @SuppressWarnings("deprecation")
    private void save(int id, String name, String text) {
        if (saveText != null) { reply(id, "AbortError", null); return; }
        saveId = id; saveText = text;
        try {
            startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType("text/plain").putExtra(Intent.EXTRA_TITLE, name), REQ_SAVE);
        } catch (ActivityNotFoundException e) { saveText = null; toast("เครื่องนี้ไม่มีแอปจัดการไฟล์"); reply(id, "AbortError", null); }
    }

    private void saved(int code, Intent data) {
        String text = saveText;
        saveText = null;
        if (text == null) return;
        if (code != RESULT_OK || data == null || data.getData() == null) { reply(saveId, "AbortError", null); return; }
        Uri u = data.getData();
        int id = saveId;
        new Thread(() -> {
            boolean ok = false;
            try (OutputStream out = getContentResolver().openOutputStream(u, "wt")) {
                if (out != null) { out.write(text.getBytes(StandardCharsets.UTF_8)); ok = true; }
            } catch (IOException | RuntimeException ignored) { }
            boolean done = ok;
            runOnUiThread(() -> toast(done ? "บันทึกไฟล์สำรองแล้ว" : "บันทึกไฟล์ไม่สำเร็จ ลองเลือกที่เก็บอื่น"));
            reply(id, done ? null : "AbortError", null);
        }).start();
    }

    /* ---------- กล้องและไฟล์ ---------- */
    private File shots() {
        File d = new File(getCacheDir(), "shots");
        //noinspection ResultOfMethodCallIgnored
        d.mkdirs();
        return d;
    }

    @SuppressWarnings("deprecation")
    private boolean choose(ValueCallback<Uri[]> cb, WebChromeClient.FileChooserParams p) {
        if (fileCb != null) fileCb.onReceiveValue(null);
        fileCb = cb;
        shot = null;
        if (p.isCaptureEnabled()) {
            Uri u = FileProvider.getUriForFile(this, getPackageName() + ".files", new File(shots(), System.currentTimeMillis() + ".jpg"));
            Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, u)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            i.setClipData(ClipData.newRawUri("", u));
            try { startActivityForResult(i, REQ_FILE); shot = u; return true; } catch (ActivityNotFoundException | SecurityException ignored) { }
        }
        String[] t = p.getAcceptTypes();
        boolean img = t != null && t.length > 0 && t[0] != null && t[0].startsWith("image");
        /* ตัวเลือกเอกสารของระบบคงพิกัดในรูปไว้ได้มากกว่าตัวเลือกรูปแบบใหม่ */
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(img ? "image/*" : "*/*");
        try { startActivityForResult(i, REQ_FILE); return true; }
        catch (ActivityNotFoundException e) { fileCb = null; toast("เครื่องนี้ไม่มีแอปเลือกไฟล์"); return false; }
    }

    @Override
    @SuppressWarnings("deprecation")
    protected void onActivityResult(int req, int code, Intent data) {
        super.onActivityResult(req, code, data);
        if (req == REQ_SAVE) saved(code, data);
        else if (req == REQ_BT && btOn != null) { Consumer<Boolean> c = btOn; btOn = null; c.accept(code == RESULT_OK); }
        else if (req == REQ_FILE && fileCb != null) {
            Uri u = code != RESULT_OK ? null : shot != null ? shot : data == null ? null : data.getData();
            ValueCallback<Uri[]> c = fileCb;
            fileCb = null; shot = null;
            c.onReceiveValue(u == null ? null : new Uri[]{u});
        }
    }

    /* ---------- สิทธิ์ ---------- */
    boolean has(String p) { return checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED; }

    @Override
    public void onRequestPermissionsResult(int req, String[] p, int[] g) {
        super.onRequestPermissionsResult(req, p, g);
        if (req == PERM_GEO && geoDone != null) { Runnable r = geoDone; geoDone = null; r.run(); }
        if (req == PERM_BLE && blePerm != null) {
            Consumer<Boolean> c = blePerm;
            blePerm = null;
            boolean ok = g.length > 0;
            for (int x : g) ok &= x == PackageManager.PERMISSION_GRANTED;
            c.accept(ok);
        }
    }

    void blePermission(Consumer<Boolean> done) {
        String[] p = Build.VERSION.SDK_INT >= 31 ? new String[]{Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT}
            : new String[]{Manifest.permission.ACCESS_FINE_LOCATION};
        boolean all = true;
        for (String x : p) all &= has(x);
        if (all) { done.accept(true); return; }
        blePerm = done;
        requestPermissions(p, PERM_BLE);
    }

    @SuppressLint("MissingPermission")
    @SuppressWarnings("deprecation")
    void enableBluetooth(Consumer<Boolean> done) {
        btOn = done;
        try { startActivityForResult(new Intent(android.bluetooth.BluetoothAdapter.ACTION_REQUEST_ENABLE), REQ_BT); }
        catch (ActivityNotFoundException e) { btOn = null; done.accept(false); }
    }

    /** true ถ้าเปิดตำแหน่งของเครื่องอยู่ ถ้าปิดจะชวนให้เปิด */
    boolean locationOn() {
        LocationManager m = getSystemService(LocationManager.class);
        boolean on = m != null && (Build.VERSION.SDK_INT >= 28 ? m.isLocationEnabled()
            : m.isProviderEnabled(LocationManager.GPS_PROVIDER) || m.isProviderEnabled(LocationManager.NETWORK_PROVIDER));
        if (!on && !askedLocation) {
            askedLocation = true;
            new AlertDialog.Builder(this).setTitle("ตำแหน่งของเครื่องปิดอยู่").setMessage("เปิดตำแหน่งก่อน แล้วกลับมากดอีกครั้ง")
                .setPositiveButton("เปิดการตั้งค่า", (d, x) -> open(new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)))
                .setNegativeButton("ไว้ก่อน", null).setOnDismissListener(d -> askedLocation = false).show();
        }
        return on;
    }

    private class Chrome extends WebChromeClient {
        @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) { return choose(cb, p); }

        @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback cb) {
            Runnable done = () -> {
                boolean ok = has(Manifest.permission.ACCESS_FINE_LOCATION) || has(Manifest.permission.ACCESS_COARSE_LOCATION);
                if (ok) locationOn();
                cb.invoke(origin, ok, false);
            };
            if (has(Manifest.permission.ACCESS_FINE_LOCATION)) { done.run(); return; }
            geoDone = done;
            requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, PERM_GEO);
        }
    }

    /* ---------- หน้าเว็บที่อยู่ในแอป ---------- */
    private static final Map<String, String> MIME = new HashMap<>();
    static {
        MIME.put("html", "text/html"); MIME.put("js", "text/javascript"); MIME.put("css", "text/css");
        MIME.put("png", "image/png"); MIME.put("woff2", "font/woff2");
    }

    private byte[] asset(String name) throws IOException {
        try (InputStream in = getAssets().open("app/" + name)) {
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            for (int n; (n = in.read(buf)) > 0; ) o.write(buf, 0, n);
            return o.toByteArray();
        }
    }

    private class Client extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (!"https".equals(u.getScheme()) && !"http".equals(u.getScheme())) return null;
            String path = u.getPath() == null ? "" : u.getPath(), name = null;
            if (HOST.equals(u.getHost()) && path.startsWith(BASE)) name = path.length() == BASE.length() ? "index.html" : path.substring(BASE.length());
            else if ("fonts.googleapis.com".equals(u.getHost())) name = "fonts/fonts.css";
            if (name != null) try {
                byte[] d = asset(name);
                if (name.equals("index.html"))
                    d = new String(d, StandardCharsets.UTF_8).replaceFirst("<head>", "<head><script src=\"native.js\"></script>").getBytes(StandardCharsets.UTF_8);
                String m = MIME.get(name.substring(name.lastIndexOf('.') + 1));
                return new WebResourceResponse(m, m != null && m.startsWith("text/") ? "utf-8" : null, 200, "OK",
                    Collections.singletonMap("Cache-Control", "no-store"), new ByteArrayInputStream(d));
            } catch (IOException ignored) { }
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
        }

        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (HOST.equals(u.getHost()) && u.getPath() != null && u.getPath().startsWith(BASE)) return false;
            if ("https".equals(u.getScheme()) || "http".equals(u.getScheme())) open(new Intent(Intent.ACTION_VIEW, u));
            return true;
        }

        @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            ((ViewGroup) v.getParent()).removeView(v);
            v.destroy();
            web = null;
            recreate();
            return true;
        }
    }

    @Override
    protected void onDestroy() {
        ble.close();
        if (tts != null) { tts.shutdown(); tts = null; }
        if (web != null) { web.destroy(); web = null; }
        super.onDestroy();
    }
}
