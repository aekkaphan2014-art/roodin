/* หุ่นยนต์กดสุ่มทั้งแอป: node tests/monkey.mjs [จำนวนรอบ] [เลขเริ่ม] [จำนวนแตะต่อรอบ]
   ทุกครั้งที่แตะ ตรวจว่าไม่มีข้อผิดพลาด ไม่มีข้อความเพี้ยน จอไม่ล้น และทุกหน้ามีทางไปต่อหรือย้อนกลับ
   เลขเริ่มเดิมได้ลำดับการแตะเดิม ใช้ทำซ้ำเมื่อพบปัญหา */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join } from 'node:path';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const ROOT = new URL('..', import.meta.url).pathname, MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const srv = createServer(async (q, r) => { const p = new URL(q.url, 'http://x').pathname, f = join(ROOT, p.endsWith('/') ? p + 'index.html' : p); try { const b = await readFile(f); r.writeHead(200, { 'content-type': MIME[extname(f)] || 'application/octet-stream' }); r.end(b); } catch { r.writeHead(404); r.end(); } });
const base = `http://localhost:${await new Promise(ok => srv.listen(0, () => ok(srv.address().port)))}/`;
const [N = 24, S0 = 1, STEPS = 150] = process.argv.slice(2).map(Number), b = await chromium.launch(), found = new Map(), seen = new Map();
const rng = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const WORDS = ['', '0', '0.8', '5.1', '6', '9.4', '14', '15', '-3', '1e9', '999999', '4', '35', '120', '2.4', '8', '2.75', '๕.๕', 'นา', 'แปลงยาวมากๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆ', '<b>x</b>', '16.65', '103.3'];
const SIZES = [['iPhone 13'], ['iPhone SE'], ['Pixel 7'], ['Galaxy S9+']];

async function round(seed) {
  const R = rng(seed), pick = a => a[Math.floor(R() * a.length)], c = await b.newContext({ ...devices[SIZES[seed % 4][0]], locale: 'th-TH', timezoneId: 'Asia/Bangkok', serviceWorkers: 'block', colorScheme: seed % 3 ? 'light' : 'dark', geolocation: { latitude: 16.65, longitude: 103.3, accuracy: 9 }, permissions: seed % 2 ? ['geolocation'] : [] });
  await c.addInitScript(() => { window.open = () => null; navigator.share = async () => {}; });
  const p = await c.newPage(), log = []; p.setDefaultTimeout(4000); p.on('dialog', d => d.dismiss()); p.on('filechooser', () => {}); p.on('popup', q => q.close());
  const bad = m => { const k = m.slice(0, 160); if (!found.has(k)) found.set(k, { seed, log: log.slice(-9), n: 0 }); found.get(k).n++; };
  p.on('pageerror', e => bad('ข้อผิดพลาด: ' + e.message + ' ' + (e.stack || '').split('\n')[1]));
  await p.goto(base); await p.waitForSelector('#tabs button');
  for (let i = 0; i < STEPS; i++) {
    const r = R();
    try {
      if (r < .07) { log.push('ย้อนกลับ'); await p.goBack({ timeout: 1500 }).catch(() => {}); if (!p.url().startsWith(base)) { await p.goto(base); } }
      else if (r < .09) { log.push('ไปข้างหน้า'); await p.goForward({ timeout: 1500 }).catch(() => {}); if (!p.url().startsWith(base)) await p.goto(base); }
      else if (r < .11) { log.push('โหลดใหม่'); await p.reload(); }
      else {
        /* กรอกช่องที่เห็น แล้วแตะสิ่งที่แตะได้หนึ่งอย่าง เฉพาะที่นิ้วแตะถึงจริง */
        const els = await p.evaluate(() => { const o = [...document.querySelectorAll('button,a[href],input,select,textarea,summary,[data-a]')].filter(e => e.getClientRects().length && !e.disabled); o.forEach((e, i) => e.dataset.mk = i); return o.map((e, i) => ({ i, t: e.tagName, ty: e.type, a: e.dataset.a, v: e.dataset.v, k: e.dataset.k, id: e.id, h: e.getAttribute('href'), x: (e.innerText || '').trim().slice(0, 24) })); });
        const ok = els.filter(e => !(e.t == 'A' && /^(https?|tel|mailto|line)/.test(e.h || '')) && e.ty != 'file' && !/^(photo|file|import|backup|lens)$/.test(e.a || '')); if (!ok.length) { bad('ไม่มีอะไรให้แตะเลย'); await p.goto(base); continue; }
        const inp = ok.filter(e => /INPUT|TEXTAREA/.test(e.t) && !/checkbox|radio|submit/.test(e.ty)), e = inp.length && R() < .45 ? pick(inp) : pick(ok), l = p.locator(`[data-mk="${e.i}"]`).first();
        if (/INPUT|TEXTAREA/.test(e.t) && !/checkbox|radio|submit/.test(e.ty)) { const w = e.ty == 'date' ? pick(['2026-12-01', '2030-01-01', '2020-05-05', '']) : pick(WORDS); log.push(`พิมพ์ ${e.id}=${w}`); await l.fill(w).catch(x => { if (!/Malformed|Cannot type/.test(x.message)) throw x; }); }
        else if (e.t == 'SELECT') { log.push('เลือก ' + e.id); await l.selectOption({ index: Math.floor(R() * await l.evaluate(x => x.options.length)) }); }
        else { log.push(`แตะ ${e.a || e.t}${e.v != null ? ':' + e.v : ''}${e.k ? '/' + e.k : ''} "${e.x.replace(/\s+/g, ' ')}"`); const n = (e.a || e.t) + ':' + (e.v ?? ''); seen.set(n, (seen.get(n) || 0) + 1); await l.tap({ timeout: 1500 }); if (R() < .08) await l.tap({ timeout: 300 }).catch(() => {}); }
      }
    } catch (x) { if (/intercepts pointer/.test(x.message)) bad('แตะไม่ถึง ' + log.at(-1) + ' ถูกบังด้วย ' + (x.message.match(/<[^>]{0,90}>[^\n]{0,40} intercepts/) || [''])[0]); else if (!/Timeout|detached|not visible|closed/.test(x.message)) bad('เครื่องมือ: ' + x.message.split('\n')[0]); }
    await p.waitForTimeout(R() < .1 ? 900 : 25);
    const m = await p.evaluate(() => {
      const v = document.querySelector('#view'), t = document.body.innerText, o = [], w = document.documentElement;
      const x = t.match(/.{0,30}(undefined|NaN|\bnull\b|\[object|Infinity|\$\{|<b>x).{0,30}/g)?.filter(s => !/<b>x<\/b>/.test(s)); if (x?.length) o.push('ข้อความเพี้ยน: ' + x[0]);
      if (document.querySelector('#view b b, #view h1 b, #view .plot b b')) o.push('โค้ดจากช่องกรอกหลุดออกมาเป็น HTML');
      if (w.scrollWidth > w.clientWidth + 1) o.push('จอล้น ' + (document.querySelector('h1')?.innerText || ''));
      if ((v?.innerText || '').trim().length < 30) o.push('หน้าว่าง');
      const tabs = document.querySelector('#tabs'), back = document.querySelector('[data-a=back]'); if (!(tabs?.getClientRects().length) && !(back?.getClientRects().length)) o.push('ไม่มีแถบล่างและไม่มีปุ่มกลับ: ' + (document.querySelector('h1')?.innerText || v?.innerText.slice(0, 40)));
      const s = JSON.parse(localStorage.roodin || 'null'); if (s) { for (const q of s.plots) { if (!q.name || !(q.rai > 0)) o.push('แปลงที่เก็บผิดรูป ' + JSON.stringify([q.name, q.rai])); if (!s.sample) for (const u of q.tests) if (u.demo) o.push('ค่าสุ่มเข้าแปลงจริง'); for (const u of q.tests) if (!(u.v.ph >= 0 && u.v.ph <= 14)) o.push('ค่า pH ที่เก็บผิด ' + u.v.ph); } }
      return o;
    }).catch(() => []);
    m.forEach(bad);
  }
  await c.close();
}
const Q = Array.from({ length: N }, (_, i) => S0 + i); await Promise.all(Array.from({ length: 8 }, async () => { while (Q.length) await round(Q.shift()).catch(e => { const k = 'รอบล้ม: ' + e.message.split('\n')[0]; found.set(k, found.get(k) || { n: 1, log: [] }); }); }));
await b.close(); srv.close();
for (const [k, v] of found) console.log(`พบ ${v.n} ครั้ง (รอบ ${v.seed}) ${k}\n     ${v.log.join(' > ')}`);
console.log(`${N} รอบ รอบละ ${STEPS} ครั้ง แตะปุ่มไป ${[...seen.values()].reduce((a, x) => a + x, 0)} ครั้ง ${seen.size} แบบ พบปัญหา ${found.size} แบบ`); if (process.env.SEEN) console.log([...seen].sort((a, z) => a[1] - z[1]).map(x => x.join('×')).join('  '));
process.exit(found.size ? 1 : 0);
