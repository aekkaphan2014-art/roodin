package io.github.aekkaphan2014art.roodin;

import android.annotation.SuppressLint;
import android.app.AlertDialog;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.widget.ArrayAdapter;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/** ต่อชุดตรวจดินผ่าน BLE: ค้นหา เชื่อมต่อ และอ่านค่า ทุกเมธอดเรียกจาก main thread */
@SuppressLint("MissingPermission") // ขอสิทธิ์ใน request() ก่อนทุกครั้ง
class Ble {
    interface Reply { void done(String err, String json); }

    private static final long SCAN_MS = 20000, CONNECT_MS = 15000, READ_MS = 8000;
    private final MainActivity act;
    private final Runnable onDrop;
    private final Handler main = new Handler(Looper.getMainLooper());
    private BluetoothGatt gatt;
    private boolean ready;
    private int tries;
    private Reply pending;
    private Runnable timeout;
    private Runnable stopScan;

    Ble(MainActivity a, Runnable drop) { act = a; onDrop = drop; }

    private BluetoothAdapter adapter() {
        BluetoothManager m = act.getSystemService(BluetoothManager.class);
        return m == null ? null : m.getAdapter();
    }

    /* ---------- ค้นหา ---------- */
    void request(String prefix, Reply r) {
        if (adapter() == null) { act.toast("เครื่องนี้ไม่มี Bluetooth"); r.done("NotFoundError", null); return; }
        act.blePermission(ok -> {
            if (!ok) { act.toast("เปิดสิทธิ์ Bluetooth ให้แอปรู้ดินก่อน"); r.done("NotAllowedError", null); return; }
            if (adapter().isEnabled()) { scan(prefix, r); return; }
            act.enableBluetooth(on -> { if (on) scan(prefix, r); else r.done("NotFoundError", null); });
        });
    }

    private void scan(String prefix, Reply r) {
        /* Android 11 ลงไปหา BLE ไม่เจอถ้าปิดตำแหน่งของเครื่อง */
        if (Build.VERSION.SDK_INT < 31 && !act.locationOn()) { r.done("NotFoundError", null); return; }
        BluetoothLeScanner sc = adapter().getBluetoothLeScanner();
        if (sc == null) { r.done("NetworkError", null); return; }
        if (stopScan != null) stopScan.run();
        List<BluetoothDevice> found = new ArrayList<>();
        ArrayAdapter<String> names = new ArrayAdapter<>(act, android.R.layout.simple_list_item_1);
        ScanCallback cb = new ScanCallback() {
            @Override public void onScanResult(int type, ScanResult s) {
                String n = s.getScanRecord() == null ? null : s.getScanRecord().getDeviceName();
                if (n == null) n = s.getDevice().getName();
                if (n == null || !n.startsWith(prefix) || found.contains(s.getDevice())) return;
                found.add(s.getDevice());
                names.add(n);
            }
            @Override public void onScanFailed(int code) { act.toast("ค้นหาเครื่องวัดไม่ได้ ปิดแล้วเปิด Bluetooth ใหม่"); }
        };
        boolean[] picked = {false};
        AlertDialog d = new AlertDialog.Builder(act).setTitle("กำลังค้นหาเครื่องวัด…")
            .setAdapter(names, (x, i) -> {
                picked[0] = true;
                try { r.done(null, new JSONObject().put("id", found.get(i).getAddress()).put("name", names.getItem(i)).toString()); }
                catch (JSONException e) { r.done("DataError", null); }
            }).setNegativeButton("ยกเลิก", null).create();
        Runnable end = () -> {
            stopScan = null;
            try { sc.stopScan(cb); } catch (RuntimeException ignored) { }
        };
        Runnable late = () -> { end.run(); d.setTitle(found.isEmpty() ? "ไม่พบเครื่องวัด เปิดเครื่องแล้วลองใหม่" : "เลือกเครื่องวัด"); };
        d.setOnDismissListener(x -> { main.removeCallbacks(late); end.run(); if (!picked[0]) r.done("NotFoundError", null); });
        stopScan = end;
        sc.startScan(null, new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(), cb);
        d.show();
        main.postDelayed(late, SCAN_MS);
    }

    /* ---------- เชื่อมต่อ ---------- */
    private void expect(Reply r, long ms) {
        finish("AbortError", null);
        pending = r;
        timeout = () -> { boolean was = ready; finish("NetworkError", null); if (!was) disconnect(); };
        main.postDelayed(timeout, ms);
    }

    private void finish(String err, String json) {
        if (timeout != null) main.removeCallbacks(timeout);
        timeout = null;
        Reply r = pending;
        pending = null;
        if (r != null) r.done(err, json);
    }

    void connect(String id, Reply r) {
        disconnect();
        expect(r, CONNECT_MS);
        tries = 0;
        open(id);
    }

    private void open(String id) {
        gatt = adapter().getRemoteDevice(id).connectGatt(act, false, new Callback(), BluetoothDevice.TRANSPORT_LE);
        if (gatt == null) finish("NetworkError", null);
    }

    void disconnect() {
        BluetoothGatt g = gatt;
        gatt = null;
        ready = false;
        if (g != null) { g.disconnect(); g.close(); }
        finish("AbortError", null);
    }

    void close() { if (stopScan != null) stopScan.run(); pending = null; disconnect(); }

    private BluetoothGattCharacteristic find(String svc, String chr) {
        BluetoothGattService s = ready && gatt != null ? gatt.getService(UUID.fromString(svc)) : null;
        return s == null ? null : s.getCharacteristic(UUID.fromString(chr));
    }

    void has(String svc, String chr, Reply r) { r.done(find(svc, chr) == null ? "NetworkError" : null, null); }

    void read(String svc, String chr, Reply r) {
        BluetoothGattCharacteristic c = find(svc, chr);
        if (c == null) { r.done("NetworkError", null); return; }
        expect(r, READ_MS);
        if (!gatt.readCharacteristic(c)) finish("NetworkError", null);
    }

    private class Callback extends BluetoothGattCallback {
        @Override public void onConnectionStateChange(BluetoothGatt g, int status, int state) {
            main.post(() -> {
                if (g != gatt) return;
                if (state == BluetoothProfile.STATE_CONNECTED) { if (!g.discoverServices()) disconnect(); return; }
                if (state != BluetoothProfile.STATE_DISCONNECTED) return;
                boolean was = ready;
                ready = false;
                gatt = null;
                g.close();
                /* การต่อครั้งแรกบน Android พลาดได้บ่อย ลองซ้ำหนึ่งครั้ง */
                if (!was && pending != null && tries++ == 0) { open(g.getDevice().getAddress()); return; }
                finish("NetworkError", null);
                if (was) onDrop.run();
            });
        }

        @Override public void onServicesDiscovered(BluetoothGatt g, int status) {
            main.post(() -> {
                if (g != gatt) return;
                if (status != BluetoothGatt.GATT_SUCCESS) { disconnect(); return; }
                ready = true;
                finish(null, null);
            });
        }

        @Override
        @SuppressWarnings("deprecation")
        public void onCharacteristicRead(BluetoothGatt g, BluetoothGattCharacteristic c, int status) {
            byte[] v = c.getValue();
            String s = v == null ? null : JSONObject.quote(Base64.encodeToString(v, Base64.NO_WRAP));
            main.post(() -> { if (g == gatt) finish(status == BluetoothGatt.GATT_SUCCESS && s != null ? null : "NetworkError", s); });
        }
    }
}
