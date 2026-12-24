/* เปลี่ยนเลขรุ่นเมื่อแก้รายการไฟล์ข้างล่าง ส่วน index.html อัปเดตเองทุกครั้งที่มีเน็ต */
const C = "roodin-2", PAGE = "./";
const CORE = [PAGE, "manifest.webmanifest", "icon-192.png", "icon-512.png", "icon-maskable.png", "fonts/fonts.css",
  ...["anuphan-var", "ibm-400", "ibm-500", "ibm-600"].flatMap(f => [`fonts/${f}-thai.woff2`, `fonts/${f}-latin.woff2`])];

self.addEventListener("install", e => e.waitUntil(
  caches.open(C).then(c => c.addAll(CORE.map(u => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting())));

self.addEventListener("activate", e => e.waitUntil(
  caches.keys().then(k => Promise.all(k.filter(x => x.startsWith("roodin-") && x != C).map(x => caches.delete(x)))).then(() => self.clients.claim())));

/* เก็บเฉพาะคำตอบที่สมบูรณ์ หน้า error จากเซิร์ฟเวอร์หรือ Wi-Fi ที่ให้ล็อกอินต้องไม่ทับแอปที่ใช้ได้อยู่ */
const keep = async (key, r) => {
  if (r.ok && !r.redirected && r.type == "basic") {
    const copy = r.clone();
    /* ที่เก็บเต็ม: ยังต้องเปิดรุ่นใหม่จากเน็ตได้ */
    try { await (await caches.open(C)).put(key, copy); } catch {}
  }
  return r;
};

self.addEventListener("fetch", e => {
  const q = e.request, u = new URL(q.url);
  if (q.method != "GET" || u.origin != location.origin) return;

  if (q.mode == "navigate") {
    /* เปิดไฟล์อื่นตรง ๆ เช่น og.png ต้องไม่ถูกเก็บทับหน้าแอป */
    if (!/\/(index\.html)?$/.test(u.pathname)) return;
    /* เปิดแอป: ขอรุ่นใหม่ก่อน แต่ถ้าเน็ตช้าเกิน 3 วินาทีหรือเซิร์ฟเวอร์มีปัญหา เปิดจากที่เก็บไว้ทันที */
    const net = fetch(q).then(r => /html/.test(r.headers.get("content-type")) ? keep(PAGE, r) : r);
    e.waitUntil(net.catch(() => {}));
    e.respondWith((async () => {
      const old = await caches.match(PAGE);
      if (!old) return net;
      const slow = new Promise(r => setTimeout(r, 3000, old));
      return Promise.race([net.then(r => r.ok ? r : old, () => old), slow]);
    })());
    return;
  }
  /* ฟอนต์และไอคอน: ใช้ที่เก็บไว้ก่อน จะได้ไม่เปลืองเน็ต */
  e.respondWith(caches.match(q, { ignoreSearch: true }).then(old => old || fetch(q).then(r => keep(q, r))));
});
