/* ต่อหน้าเว็บรู้ดินเข้ากับความสามารถของ Android ที่ WebView ไม่มีให้: Bluetooth, แชร์, บันทึกไฟล์, อ่านออกเสียง */
(() => {
  const N = window.RooDinNative;
  if (!N) return;
  window.RooDinApp = true;
  let seq = 0;
  const wait = new Map();
  const call = (op, arg = {}) => new Promise((ok, no) => { const id = ++seq; wait.set(id, [ok, no]); N.call(id, op, JSON.stringify(arg)); });
  window.__rdReply = (id, err, val) => {
    const w = wait.get(id); if (!w) return; wait.delete(id);
    err ? w[1](new DOMException(val || err, err)) : w[0](val);
  };
  const set = (o, k, v) => Object.defineProperty(o, k, { value: v, configurable: true });

  /* หน้าเว็บอยู่ในตัวแอปแล้ว ไม่ต้องมี service worker */
  delete Navigator.prototype.serviceWorker;

  /* Web Bluetooth เท่าที่แอปใช้: requestDevice, connect, readValue */
  let cur = null;
  window.__rdDrop = () => { const d = cur; cur = null; d?.dispatchEvent(new Event('gattserverdisconnected')); };
  set(navigator, 'bluetooth', {
    async requestDevice(o) {
      const r = await call('ble.request', { prefix: o.filters[0].namePrefix });
      const d = new EventTarget();
      d.id = r.id; d.name = r.name;
      d.gatt = {
        async connect() {
          await call('ble.connect', { id: r.id }); cur = d;
          return { getPrimaryService: async svc => ({ getCharacteristic: async chr => {
            await call('ble.has', { svc, chr });
            return { async readValue() {
              const b = atob(await call('ble.read', { svc, chr }));
              return new DataView(Uint8Array.from(b, c => c.charCodeAt(0)).buffer);
            } };
          } }) };
        },
        disconnect() { cur = null; call('ble.disconnect'); }
      };
      return d;
    }
  });

  /* Android ไม่บอกว่าผู้ใช้เลือกแอปหรือกดยกเลิก: ถ้าแอปอื่นขึ้นมาบังหน้านี้ถือว่าส่ง ถ้ากลับมาเฉย ๆ ถือว่ายกเลิก
     หน้าเว็บใช้ผลนี้จำว่าสำรองข้อมูลแล้ว จึงต้องไม่ตอบว่าส่งทั้งที่ยกเลิก */
  const sent = () => new Promise((ok, no) => {
    const end = f => { document.removeEventListener('visibilitychange', hid); removeEventListener('focus', foc); f(); };
    const hid = () => { if (document.hidden) end(ok); };
    const foc = () => setTimeout(() => { if (!document.hidden) end(() => no(new DOMException('cancelled', 'AbortError'))); }, 800);
    document.addEventListener('visibilitychange', hid);
    addEventListener('focus', foc);
  });

  set(navigator, 'canShare', () => true);
  set(navigator, 'share', async o => {
    const f = o.files?.[0];
    if (f) return call('save', { name: f.name, text: await f.text() });
    const done = sent();
    await call('share', { title: o.title || '', url: [o.text, o.url].filter(Boolean).join(' ') });
    return done;
  });
  set(navigator, 'clipboard', { writeText: text => call('copy', { text }) });

  window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
  set(window, 'speechSynthesis', {
    getVoices: () => { const s = N.thaiVoice(); return s < 0 ? [] : [{ lang: s ? 'th-TH' : 'en-US' }]; },
    cancel: () => N.hush(),
    speak: u => N.speak(u.text, u.rate || 1)
  });
  window.__rdSettings = () => call('settings');

  /* ปุ่มย้อนกลับของเครื่อง: หน้าเว็บเก็บลำดับหน้าไว้ใน history.state.d ถ้าเป็น 0 คืออยู่หน้าแรกสุด ให้แอปปิด */
  window.__rdBack = () => { if (!(history.state?.d > 0)) return false; history.back(); return true; };
})();
