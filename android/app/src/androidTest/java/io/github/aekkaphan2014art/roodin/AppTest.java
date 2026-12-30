package io.github.aekkaphan2014art.roodin;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

import android.graphics.Point;
import android.os.SystemClock;

import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.uiautomator.By;
import androidx.test.uiautomator.UiDevice;
import androidx.test.uiautomator.UiObject2;
import androidx.test.uiautomator.Until;

import org.json.JSONArray;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

/** เดินแอปจริงบนเครื่องจำลอง แตะหน้าจอเหมือนผู้ใช้ */
@RunWith(AndroidJUnit4.class)
public class AppTest {
    private final UiDevice dev = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation());
    private ActivityScenario<MainActivity> app;

    @Before public void open() throws Exception {
        app = ActivityScenario.launch(MainActivity.class);
        until("!!document.querySelector('#view .btn')", 40);
        js("localStorage.clear()");
        app.recreate();
        SystemClock.sleep(1500);
        until("!!document.querySelector('#view .btn')", 40);
    }

    @After public void close() { app.close(); }

    private String js(String code) throws Exception {
        String[] out = {null};
        CountDownLatch l = new CountDownLatch(1);
        app.onActivity(a -> a.web.evaluateJavascript(code, v -> { out[0] = v; l.countDown(); }));
        assertTrue("JS ไม่ตอบ: " + code, l.await(15, TimeUnit.SECONDS));
        return out[0];
    }

    private void until(String cond, int sec) throws Exception {
        long end = SystemClock.uptimeMillis() + sec * 1000L;
        while (SystemClock.uptimeMillis() < end) {
            if ("true".equals(js("(()=>{try{return !!(" + cond + ")}catch(e){return false}})()"))) return;
            SystemClock.sleep(250);
        }
        shot("FAIL");
        throw new AssertionError("รอไม่สำเร็จ: " + cond + " หน้าจอ: " + js("document.body.innerText.slice(0,600)"));
    }

    private void tap(String sel) throws Exception {
        until("document.querySelector(" + q(sel) + ")", 15);
        js("document.querySelector(" + q(sel) + ").scrollIntoView({block:'center'})");
        SystemClock.sleep(400);
        JSONArray p = new JSONArray(js("(()=>{const r=document.querySelector(" + q(sel) + ").getBoundingClientRect(),d=devicePixelRatio;return [(r.x+r.width/2)*d,(r.y+r.height/2)*d]})()"));
        int[] o = new int[2];
        app.onActivity(a -> a.web.getLocationOnScreen(o));
        Point c = new Point(o[0] + (int) p.getDouble(0), o[1] + (int) p.getDouble(1));
        dev.click(c.x, c.y);
        SystemClock.sleep(500);
    }

    private static String q(String s) { return "'" + s.replace("'", "\\'") + "'"; }

    private void allow() {
        for (int i = 0; i < 2; i++) {
            UiObject2 b = dev.wait(Until.findObject(By.res(Pattern.compile(".*:id/permission_allow(_foreground_only)?_button"))), i == 0 ? 6000 : 1500);
            if (b == null) return;
            b.click();
            SystemClock.sleep(700);
        }
    }

    private void shot(String n) throws Exception { dev.executeShellCommand("screencap -p /sdcard/Download/roodin-" + n + ".png"); }

    private void addPlot() throws Exception {
        tap("#view [data-a=first]");
        until("document.querySelector('#addf')", 10);
        js("(()=>{const s=(q,v)=>{const e=document.querySelector(q);e.value=v;for(const t of ['input','change'])e.dispatchEvent(new Event(t,{bubbles:true}))};s('#pn','นาทดสอบ');s('#pr','8');s('#pc','rice');document.querySelector('#addf').requestSubmit()})()");
        until("document.querySelector('[data-a=here]')", 10);
    }

    @Test public void a_opensOfflineWithOwnFonts() throws Exception {
        assertEquals("\"https://aekkaphan2014-art.github.io/roodin/\"", js("location.origin+location.pathname"));
        assertEquals("false", js("'serviceWorker' in navigator"));
        js("window.__f=0;Promise.all([document.fonts.load('600 16px Anuphan','ดิน'),document.fonts.load('400 16px \"IBM Plex Sans Thai Looped\"','ดิน')]).then(r=>window.__f=r.every(x=>x.length>0)?1:2,()=>window.__f=3)");
        until("window.__f==1", 10);
        shot("1-home");
    }

    @Test public void b_gpsAndDataSurvivesRestart() throws Exception {
        addPlot();
        tap("[data-a=here]");
        allow();
        until("JSON.parse(localStorage.roodin).plots[0].lat", 45);
        shot("2-gps");
        assertTrue(js("JSON.parse(localStorage.roodin).plots[0].lat").startsWith("16.65"));
        SystemClock.sleep(6000);
        app.recreate();
        SystemClock.sleep(1500);
        until("document.querySelector('#view').innerText.includes('นาทดสอบ')", 20);
    }

    @Test public void c_measureOverBluetoothTakePhotoAnalyse() throws Exception {
        addPlot();
        js("document.querySelector('#geo').value='16.66120, 103.29810';document.querySelector('#geof').requestSubmit()");
        until("JSON.parse(localStorage.roodin).plots[0].lat==16.6612", 10);
        tap("#view [data-a=test]");
        tap("[data-a=ble]");
        allow();
        UiObject2 kit = dev.wait(Until.findObject(By.text("RooDin-TEST")), 25000);
        if (kit == null) shot("FAIL-ble");
        assertNotNull("ไม่พบหัววัดจำลองผ่าน BLE", kit);
        kit.click();
        until("document.querySelector('#view').innerText.includes('พร้อมวัด')", 30);
        tap("[data-a=step][data-v='2']");
        for (int i = 1; i <= 3; i++) {
            tap("[data-a=read]");
            until("document.querySelectorAll('.reps b')[" + (i - 1) + "].innerText.startsWith('pH')", 15);
        }
        shot("3-bluetooth");
        assertEquals("[\"6.5\",\"42\",\"18\",\"65\"]", js("['ph','n','p','k'].map(k=>document.querySelector('#lv-'+k).textContent)"));
        tap("[data-a=step][data-v='3']");
        allow();
        until("/ห่างจากหมุดของแปลงราว 1\\.1 กม\\./.test(document.querySelector('#gpsr').innerText)", 40);
        tap("label[for=cam]");
        camera();
        until("document.querySelector('label[for=cam] img')", 30);
        shot("4-photo");
        tap("[data-a=tex][data-v=sandyloam]");
        tap("[data-a=analyse]");
        until("JSON.parse(localStorage.roodin).plots[0].tests.length==1", 20);
        until("document.querySelector('[data-a=seg]')", 10);
        SystemClock.sleep(2600);
        shot("5-result");
        assertEquals("[false,6.5,28.4,27.3,true]", js("(t=>[!!t.demo,t.v.ph,+t.raw.m.toFixed(1),+t.raw.c.toFixed(1),t.photo.length>1000])(JSON.parse(localStorage.roodin).plots[0].tests[0])"));
        assertEquals("หมุดเดิมต้องไม่ถูกทับ", "[16.6612,true]", js("(p=>[p.lat,p.tests[0].gps.lat<16.66])(JSON.parse(localStorage.roodin).plots[0])"));
        tap("#tabs [data-v=plots]");
        tap("#view .plot");
        backup("#view [data-a=backup]");
        until("JSON.parse(localStorage.roodin).bk>0", 10);
        /* หน้าเว็บเอาการ์ดเตือนออกเมื่อเปิดหน้าแปลงครั้งถัดไป */
        tap("#tabs [data-v=plots]");
        tap("#view .plot");
        until("!document.querySelector('#view [data-a=backup]')", 10);
        shot("8-plot");
    }

    private static final String ME = "io.github.aekkaphan2014art.roodin";

    private void leave() {
        long end = SystemClock.uptimeMillis() + 10000;
        while (ME.equals(dev.getCurrentPackageName()) && SystemClock.uptimeMillis() < end) SystemClock.sleep(200);
        assertFalse("หน้าเลือกแอปไม่ขึ้น", ME.equals(dev.getCurrentPackageName()));
        SystemClock.sleep(1000);
    }

    private void backup(String button) throws Exception {
        String file = "/sdcard/Download/roodin-" + js("new Date().toLocaleDateString('sv')").replace("\"", "") + ".txt";
        dev.executeShellCommand("rm -f " + file);
        tap(button);
        UiObject2 save = dev.wait(Until.findObject(By.text(Pattern.compile("(?i)save"))), 15000);
        if (save == null) shot("FAIL-save");
        assertNotNull(save);
        save.click();
        SystemClock.sleep(3000);
        String out = dev.executeShellCommand("cat " + file);
        assertTrue(out, out.contains("\"app\":\"roodin\"") && out.contains("นาทดสอบ"));
    }

    private void camera() throws Exception {
        long end = SystemClock.uptimeMillis() + 60000;
        while (SystemClock.uptimeMillis() < end) {
            UiObject2 done = dev.findObject(By.res(Pattern.compile(".*:id/(done_button|btn_done)")));
            UiObject2 go = done != null ? done : dev.findObject(By.res(Pattern.compile(".*:id/(shutter_button|permission_allow_foreground_only_button|confirm_button)")));
            if (go == null) go = dev.findObject(By.text(Pattern.compile("(?i)next|ok|got it")));
            if (go != null) { go.click(); SystemClock.sleep(done != null ? 1500 : 3000); if (done != null) return; }
            else SystemClock.sleep(700);
        }
        shot("FAIL-camera");
        java.io.ByteArrayOutputStream ui = new java.io.ByteArrayOutputStream();
        dev.dumpWindowHierarchy(ui);
        StringBuilder seen = new StringBuilder(dev.getCurrentPackageName());
        java.util.regex.Matcher m = Pattern.compile("(?:text|resource-id|content-desc)=\"([^\"]+)\"").matcher(ui.toString("UTF-8"));
        while (m.find()) seen.append(" | ").append(m.group(1));
        throw new AssertionError("ถ่ายภาพไม่สำเร็จ หน้าจอตอนนั้น: " + seen);
    }

    @Test public void d_backupFileAndBackButton() throws Exception {
        addPlot();
        /* คีย์บอร์ดจากช่องชื่อแปลงอาจยังปิดไม่เสร็จ และจะรับปุ่มย้อนกลับไปแทน */
        SystemClock.sleep(2500);
        dev.pressBack();
        until("document.querySelector('[data-a=move]')", 10);
        tap("[data-a=move]");
        tap("[data-a=mklink]");
        until("document.querySelector('#lk').value.startsWith('https://aekkaphan2014-art.github.io/roodin/?openExternalBrowser=1#d=')", 10);
        tap("[data-a=sharelink]");
        leave();
        dev.pressBack();
        until("document.hasFocus()", 10);
        SystemClock.sleep(1500);
        assertEquals("ยกเลิกการส่งแล้วต้องไม่จำว่าสำรองแล้ว", "false", js("!!JSON.parse(localStorage.roodin).bk"));
        tap("[data-a=sharelink]");
        leave();
        dev.executeShellCommand("am start -a android.settings.SETTINGS");
        SystemClock.sleep(3000);
        for (int i = 0; i < 4 && !ME.equals(dev.getCurrentPackageName()); i++) { dev.pressBack(); SystemClock.sleep(1500); }
        until("JSON.parse(localStorage.roodin).bk>0", 10);
        backup("#view [data-a=backup]");
        dev.pressBack();
        until("document.querySelector('[data-a=move]')", 10);
        dev.pressBack();
        until("document.querySelector('#tabs [data-v=home]').getAttribute('aria-current')=='page'", 10);
        assertFalse("-1".equals(js("window.RooDinNative.thaiVoice()")));
        dev.pressBack();
        assertTrue("ย้อนกลับจากหน้าแรกแล้วแอปต้องปิด", dev.wait(Until.gone(By.pkg("io.github.aekkaphan2014art.roodin").depth(0)), 8000));
    }

    @Test public void e_researchLinksOpenOutsideAndComeBack() throws Exception {
        tap("#view [data-a=papers]");
        until("document.querySelectorAll('#view a.rs').length==14", 10);
        SystemClock.sleep(1000);
        shot("6-research");
        tap("#view a.rs");
        long end = SystemClock.uptimeMillis() + 20000;
        String me = "io.github.aekkaphan2014art.roodin";
        while (me.equals(dev.getCurrentPackageName()) && SystemClock.uptimeMillis() < end) SystemClock.sleep(300);
        shot("7-link-outside");
        assertFalse("ลิงก์ต้องเปิดนอกแอป", me.equals(dev.getCurrentPackageName()));
        for (int i = 0; i < 4 && !me.equals(dev.getCurrentPackageName()); i++) { dev.pressBack(); SystemClock.sleep(2000); }
        assertEquals("กดย้อนกลับแล้วต้องกลับมาที่แอป", me, dev.getCurrentPackageName());
        until("document.querySelectorAll('#view a.rs').length==14", 10);
        dev.pressBack();
        until("document.querySelector('#tabs [data-v=home]').getAttribute('aria-current')=='page'", 10);
    }
}
