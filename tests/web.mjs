/* ทดสอบเว็บรู้ดินบนจอมือถือจำลอง: node tests/web.mjs  (ต้องมี playwright กับ Chromium)
   แต่ละข้อเปิดเบราว์เซอร์ใหม่ที่ไม่มีข้อมูลเดิม จึงไม่ขึ้นต่อกันและรันพร้อมกันได้ */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join } from 'node:path';
import assert from 'node:assert/strict';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const ROOT = new URL('..', import.meta.url).pathname;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
let fresh = ''; /* เนื้อหน้าแทน index.html ไว้ทดสอบการอัปเดต */
let net = 'ok'; /* ok | slow | down | error */
const serve = mode => createServer(async (q, r) => {
  const m = mode(); if (m == 'slow') await new Promise(x => setTimeout(x, 9000)); if (m == 'down') return q.socket.destroy();
  if (m == 'error') { r.writeHead(503, { 'content-type': 'text/html' }); return r.end('<h1>503</h1>'); }
  const p = new URL(q.url, 'http://x').pathname, f = join(ROOT, p.endsWith('/') ? p + 'index.html' : p);
  try { const b = fresh && f.endsWith('index.html') ? fresh : await readFile(f); r.writeHead(200, { 'content-type': MIME[extname(f)] || 'application/octet-stream' }); r.end(b); } catch { r.writeHead(404); r.end(); }
});
const port = s => new Promise(ok => s.listen(0, () => ok(s.address().port)));
const A = serve(() => 'ok'), B = serve(() => net), base = `http://localhost:${await port(A)}/`, flaky = `http://localhost:${await port(B)}/`;
const browser = await chromium.launch();

async function open({ url = base, device = 'iPhone 13', sw = 'block', geo = true, init, ...o } = {}) {
  const c = await browser.newContext({ ...devices[device], locale: 'th-TH', timezoneId: 'Asia/Bangkok', serviceWorkers: sw, geolocation: { latitude: 16.65, longitude: 103.3, accuracy: 9 }, permissions: geo ? ['geolocation'] : [], ...o });
  const p = await c.newPage(), errors = []; p.on('pageerror', e => errors.push(e.message)); p.setDefaultTimeout(6000);
  if (init) await p.addInitScript(init);
  await p.goto(url); await p.waitForSelector('#tabs button');
  /* แอปไม่รับการแตะแถบล่าง 0.6 วินาทีหลังบันทึกฟอร์ม กันแตะรัว */
  let sent = 0;
  const tap = async s => { if (/#tabs/.test(s)) await p.waitForTimeout(Math.max(0, sent + 700 - Date.now())); await p.locator(s).first().click(); if (/#(man|add)f .btn/.test(s)) sent = Date.now(); await p.waitForTimeout(60); };
  const state = () => p.evaluate(() => JSON.parse(localStorage.roodin));
  const text = () => p.locator('#view').innerText();
  const plot = async (name = 'นาทดสอบ', rai = '8', ngan = '0', crop = 'rice') => { await tap('#tabs [data-v=plots]'); await tap('[data-a=add]'); await p.fill('#pn', name); await p.fill('#pr', rai); await p.selectOption('#pg', ngan); await p.selectOption('#pc', crop); await tap('#addf .btn'); };
  const soil = async (v = { ph: '5.1', om: '0.8', p: '4', k: '35' }, tex = 'sandyloam') => { await tap('.btn[data-a=manual]'); for (const k in v) await p.fill('#m-' + k, v[k]); await tap(`[data-a=mtex][data-v=${tex}]`); await tap('#manf .btn.g'); };
  return { c, p, tap, state, text, plot, soil, errors };
}
const day = 864e5, seeded = o => `if(!localStorage.roodin)localStorage.roodin=${JSON.stringify(JSON.stringify(o))}`;
const T = {
  async 'จากหน้าแรกถึงสูตรปุ๋ยโดยไม่มีทางตัน'() {
    const t = await open(); await t.tap('[data-a=first]');
    await t.p.fill('#pn', 'นาหลังวัด'); await t.p.fill('#pr', '8'); await t.p.selectOption('#pg', '1'); await t.p.selectOption('#pc', 'rice'); await t.tap('#addf .btn');
    assert.match(await t.text(), /8 ไร่ 1 งาน/); await t.soil(); await t.tap('.btn[data-a=seg][data-v=fert]');
    const x = await t.text(); assert.match(x, /N 9 P₂O₅ 6 K₂O 6/); assert.match(x, /107\.6 กก\./);
    assert.equal((await t.state()).plots[0].rai, 8.25); return t;
  },
  async 'แก้แปลงแล้วสูตรคิดตามขนาดใหม่ และลบผลตรวจได้'() {
    const t = await open(); await t.plot(); await t.soil(); await t.tap('#tabs [data-v=plots]'); await t.tap('.plot'); await t.tap('[data-a=edit]');
    await t.p.fill('#pr', '2'); await t.p.selectOption('#pg', '2'); await t.p.selectOption('#pc', 'cassava'); await t.tap('#editf .btn');
    let s = await t.state(); assert.equal(s.plots[0].rai, 2.5); assert.equal(s.plots[0].crop, 'cassava'); assert.equal(s.plots[0].tests.length, 1);
    await t.tap('.goal[data-a=result]'); await t.p.locator('[data-a=delt]').dblclick(); await t.p.waitForTimeout(700); assert.equal((await t.state()).plots[0].tests.length, 1); if (!await t.p.locator('#ask').count()) { await t.tap('[data-a=delt]'); await t.p.waitForTimeout(700); } await t.tap('[data-a=delt][data-v="1"]');
    assert.equal((await t.state()).plots[0].tests.length, 0); assert.match(await t.text(), /ขั้นต่อไป ใส่ค่าดิน/); return t;
  },
  async 'พิกัดมาถึงตอนกำลังพิมพ์ สิ่งที่พิมพ์ต้องไม่หาย'() {
    const t = await open({ init: () => { navigator.geolocation.getCurrentPosition = ok => { window.__gps = () => ok({ coords: { latitude: 16.7, longitude: 103.2, accuracy: 8 } }); }; } });
    await t.plot(); await t.tap('[data-a=here]'); await t.tap('[data-a=edit]'); await t.p.fill('#pn', 'ชื่อที่กำลังพิมพ์'); await t.p.evaluate(() => window.__gps()); await t.p.waitForTimeout(100);
    assert.equal(await t.p.inputValue('#pn'), 'ชื่อที่กำลังพิมพ์'); assert.equal(await t.p.evaluate(() => document.activeElement.id), 'pn');
    assert.equal((await t.state()).plots[0].lat, 16.7); return t;
  },
  async 'ใส่ราคาปุ๋ยสามช่องต่อกันได้โดยช่องถัดไปไม่หลุด'() {
    const t = await open(); await t.plot(); await t.soil(); await t.tap('.btn[data-a=seg][data-v=fert]');
    for (const [i, v] of [['d', '1100'], ['u', '850'], ['m', '900']]) { await t.p.locator('#pr-' + i).tap(); await t.p.waitForTimeout(60); assert.equal(await t.p.evaluate(() => document.activeElement.id), 'pr-' + i); await t.p.keyboard.type(v); }
    await t.p.locator('#pr-m').blur(); assert.match(await t.p.locator('#cost').innerText(), /บาท/); return t;
  },
  async 'ย้อนกลับได้ทุกหน้า ทั้งปุ่มในแอปและของเบราว์เซอร์'() {
    const t = await open(); await t.plot(); await t.soil(); const cur = () => t.p.evaluate(() => document.querySelector('#tabs [aria-current]')?.dataset.v || 'test');
    for (const v of ['refs', 'device', 'lab', 'install']) { await t.tap('#tabs [data-v=more]'); await t.tap(`#view [data-v=${v}]`); await t.tap('[data-a=back]'); await t.p.waitForTimeout(80); assert.match(await t.text(), /^ย้อนกลับ\s+เพิ่มเติม/); }
    await t.tap('#tabs [data-v=guide]'); await t.p.goBack(); await t.p.waitForTimeout(80); assert.equal(await cur(), 'more');
    for (const h of ['refs', 'device', 'more', 'guide', 'plots']) { const q = await t.c.newPage(); await q.goto(base + '#' + h); await q.waitForSelector('#tabs button'); await q.locator('[data-a=back]').click(); await q.waitForTimeout(80); assert.ok(await q.locator('#tabs [aria-current]').count(), h); await q.close(); }
    return t;
  },
  async 'เครื่องจำลองใช้ได้กับแปลงตัวอย่างเท่านั้น ค่าสุ่มไม่เข้าแปลงจริง'() {
    const t = await open(); await t.plot('แปลงจริง'); await t.soil(); await t.tap('#tabs [data-a=test]'); await t.tap('[data-a=demo]'); assert.ok(await t.p.locator('#demo').isVisible()); await t.tap('.btn[data-a=step]');
    for (let i = 0; i < 3; i++) { await t.tap('[data-a=read]'); await t.p.waitForFunction(n => /^pH/.test(document.querySelectorAll('.reps b')[n]?.innerText), i); }
    await t.tap('.btn[data-a=step]'); await t.p.waitForTimeout(300); await t.tap('[data-a=analyse]'); await t.p.waitForSelector('[data-a=seg]'); assert.match(await t.text(), /ค่าจำลอง/);
    let s = await t.state(); assert.equal(s.plots.length, 1); assert.equal(s.plots[0].tests.length, 1); await t.tap('#demo button'); s = await t.state(); assert.equal(s.plots[0].tests.length, 1); assert.match(await t.text(), /แปลงจริง/); return t;
  },
  async 'ผลแล็บชนะค่าหัววัด แต่ค่าที่กรอกในครั้งนั้นชนะผลแล็บเก่า'() {
    const now = Date.now(), seed = { v: 1, m2: 1, sel: 'x', plots: [{ id: 'x', name: 'ไร่', rai: 5, crop: 'cassava', tex: 'loam', lab: { om: 2.4, p: 35, k: 120, t: now - 900 * day }, tests: [{ t: now - 2 * day, v: { ph: 5.8, n: 20, p: 4, k: 30, ec: 240, m: 30, c: 28 }, tex: 'loam', reps: 3 }] }] };
    const t = await open({ init: `if(!localStorage.roodin)localStorage.roodin=${JSON.stringify(JSON.stringify(seed))}` });
    assert.doesNotMatch(await t.text(), /ขาด/); await t.tap('.btn[data-a=result]'); let x = await t.text(); assert.match(x, /N 4 P₂O₅ 2 K₂O 4/); assert.match(x, /เกิน 2 ปี/);
    await t.tap('[data-a=labin]'); assert.equal(await t.p.inputValue('#m-ph'), '5.8'); assert.equal(await t.p.inputValue('#m-om'), '2.4'); await t.p.fill('#m-om', ''); await t.p.fill('#m-p', '4'); await t.p.fill('#m-k', '25'); await t.tap('#manf .btn.g'); assert.match(await t.text(), /ขาด P K/);
    await t.tap('.btn[data-a=seg][data-v=fert]'); x = await t.text(); assert.match(x, /N 4 P₂O₅ 8 K₂O 16/); assert.match(x, /บางค่าใช้ผลแล็บวันที่/); return t;
  },
  async 'ความเค็ม แปลงหน่วยและใช้ตารางตามวิธีวัด'() {
    const t = await open(); await t.plot('ไร่เค็ม', '5', '0', 'corn'); const go = async (ec, u, m) => { await t.tap('#tabs [data-v=plots]'); await t.tap('.plot'); await t.tap('#tabs [data-a=test]'); await t.tap('.btn[data-a=manual]'); for (const [k, v] of Object.entries({ ph: '6.5', om: '2.5', p: '30', k: '120' })) await t.p.fill('#m-' + k, v); await t.tap('[data-a=mtex][data-v=loam]'); if (!await t.p.locator('#m-ec').isVisible()) await t.p.click('#ecd summary'); await t.p.fill('#m-ec', ec); await t.p.selectOption('#m-ecu', u); await t.p.selectOption('#m-ecm', m); const note = await t.p.locator('#ecs').innerText(); await t.tap('#manf .btn.g'); return [note, await t.text()]; };
    let [n, x] = await go('1.2', 'd', '5'); assert.match(n, /เค็มจัดมาก/); assert.match(x, /ดินเค็มจัดมาก/); assert.match(x, /1\.2 dS\/m/);
    await t.tap('[data-a=seg][data-v=crop]'); assert.match(await t.text(), /ไม่ผ่าน ความเค็ม 1\.2 dS\/m แบบ 1:5 เทียบได้ราว ECe 9\.3/); await t.tap('[data-a=seg][data-v=fert]'); assert.match(await t.text(), /ล้างเกลือ/);
    [n, x] = await go('1200', 'u', '1'); assert.match(n, /เท่ากับ 1\.2 dS\/m จัดว่าไม่เค็ม/); assert.doesNotMatch(x, /ดินเค็ม/);
    [n, x] = await go('1.2', 'd', '2'); assert.match(n, /ยังบอกระดับไม่ได้/); assert.match(x, /ดูแนวโน้ม/); assert.match(x, /ถ้าวัดแบบ 1:5 จัดว่าเค็มจัดมาก ถ้าเป็น ECe จัดว่าไม่เค็ม/);
    [n, x] = await go('250', 'd', '1'); assert.match(n, /µS\/cm/); assert.ok(await t.p.locator('#manf').count()); return t;
  },
  async 'ตารางปุ๋ยตรงหมายเหตุของกรมวิชาการเกษตร'() {
    const t = await open(); await t.plot('ไร่อ้อย', '10', '0', 'cane'); await t.soil({ ph: '6.2', om: '0.6', p: '5', k: '50' }); await t.tap('.btn[data-a=seg][data-v=fert]'); let x = await t.text();
    assert.match(x, /N 27 P₂O₅ 9 K₂O 18/); assert.match(x, /อายุ 5-6 เดือน/); assert.match(x, /1,000 กก\.\/ไร่/); await t.tap('#op-org'); assert.match(await t.text(), /N 21 P₂O₅ 9 K₂O 18/); await t.tap('#op-wet'); assert.match(await t.text(), /N 31\.5 /);
    await t.tap('[data-a=fert][data-v=corn]'); x = await t.text(); assert.match(x, /แปลงนี้ปลูกอ้อยปลูก/); await t.tap('#op-wet'); x = await t.text(); assert.match(x, /N 15 P₂O₅ 10 K₂O 15/); assert.match(x, /46-0-0 7\.8 กก\./); assert.match(x, /46-0-0 16\.3 กก\. ต่อไร่/); return t;
  },
  async 'ชุดตรวจดินที่ไม่มีอินทรียวัตถุ ยังได้อัตราส่วนที่รู้ และระดับกว้างไม่ถูกนับว่าผ่าน'() {
    const t = await open(); await t.plot('ไร่ข้าวโพด', '4', '0', 'corn'); await t.tap('.btn[data-a=manual]'); await t.p.fill('#m-ph', '6'); await t.tap('[data-a=lev][data-k=p][data-v="0"]'); await t.tap('[data-a=lev][data-k=k][data-v="0"]'); await t.tap('[data-a=mtex][data-v=loam]'); await t.tap('#manf .btn.g'); await t.tap('.btn[data-a=seg][data-v=fert]');
    const x = await t.text(); assert.match(x, /ส่วนที่บอกได้แล้ว/); assert.match(x, /21\.7 กก\. ต่อไร่/); assert.match(x, /2\.4-24\.1 กก\. ต่อไร่/); assert.match(x, /25 กก\. ต่อไร่/); await t.tap('[data-a=seg][data-v=crop]'); assert.match(await t.text(), /ไม่ผ่าน P ต่ำกว่า 10/); return t;
  },
  async 'ข้าวที่ยังไม่เคยตรวจดินได้อัตราทั่วไป และดินด่างใช้ 21-0-0'() {
    const t = await open(); await t.plot('นา', '10', '0', 'rice'); await t.tap('.btn[data-a=gen]'); await t.tap('[data-a=gtex][data-v=clay]'); let x = await t.text(); assert.match(x, /16-20-0 อัตรา 20-25/); assert.match(x, /ทั้งแปลง 200-250 กก\./); assert.equal((await t.state()).plots[0].tests.length, 0);
    await t.tap('.btn[data-a=manual]'); await t.p.fill('#m-ph', '7.8'); await t.tap('#manf .btn.g'); await t.tap('.btn[data-a=seg][data-v=fert]'); x = await t.text(); assert.match(x, /21-0-0 อัตรา 10-20/); assert.doesNotMatch(x, /46-0-0 อัตรา/); return t;
  },
  async 'สองแท็บไม่เขียนทับกัน'() {
    const t = await open(); await t.plot('นาเก่า'); const q = await t.c.newPage(); await q.goto(base); await q.waitForSelector('#tabs button'); await q.click('#tabs [data-v=plots]'); await q.click('[data-a=add]'); await q.fill('#pn', 'สวนใหม่'); await q.fill('#pr', '3'); await q.selectOption('#pc', 'veg'); await q.click('#addf .btn'); await q.waitForTimeout(150);
    await t.tap('#tabs [data-v=plots]'); assert.match(await t.text(), /สวนใหม่/); await t.tap('.plot'); assert.deepEqual((await t.state()).plots.map(p => p.name), ['นาเก่า', 'สวนใหม่']);
    /* แท็บที่ถูกแช่แข็ง ไม่ได้รับเหตุการณ์ แล้วบันทึกทันที */
    await t.p.evaluate(() => { const d = JSON.parse(localStorage.roodin); d.plots.push({ id: 'z9', name: 'จากอีกแท็บ', rai: 1, crop: 'rice', tests: [], mt: Date.now() }); localStorage.roodin = JSON.stringify(d); localStorage.roodin_rev = 'other'; }); await t.tap('#tabs [data-v=home]'); await t.tap('.plot'); assert.equal((await t.state()).plots.length, 3); return t;
  },
  async 'หน้าถูกปิดระหว่างกรอก ค่าที่พิมพ์กลับมา และไม่ปนกับแปลงอื่น'() {
    const t = await open(); await t.plot('แปลง ก'); await t.tap('.btn[data-a=manual]'); await t.p.fill('#m-ph', '5.45'); await t.p.fill('#m-om', '0.96'); await t.p.reload(); await t.p.waitForSelector('#manf'); assert.equal(await t.p.inputValue('#m-ph'), '5.45'); assert.equal(await t.p.inputValue('#m-om'), '0.96');
    await t.tap('[data-a=back]'); await t.p.waitForTimeout(80); await t.plot('แปลง ข'); await t.tap('.btn[data-a=manual]'); assert.equal(await t.p.inputValue('#m-ph'), ''); await t.tap('#tabs [data-v=plots]').catch(() => {}); await t.tap('[data-a=back]'); return t;
  },
  async 'ค่าที่พิมพ์แสดงตามใบผล ไม่ปัด และวันที่เก็บดินย้อนหลังได้'() {
    const t = await open(); await t.plot(); await t.tap('.btn[data-a=manual]'); for (const [k, v] of Object.entries({ ph: '5.45', om: '0.96', p: '9.7', k: '59.6', d: '2024-05-10' })) await t.p.fill('#m-' + k, v); await t.tap('[data-a=mtex][data-v=loam]'); await t.tap('#manf .btn.g');
    const x = await t.text(); for (const v of ['5.45', '0.96', '9.7', '59.6']) assert.ok(x.includes(v), v); assert.match(x, /10 พ\.ค\. 67/); await t.tap('.btn[data-a=seg][data-v=fert]'); assert.match(await t.text(), /เกิน 2 ปี/); return t;
  },
  async 'เก็บลงเครื่องไม่ได้ต้องบอกค้างไว้ ไม่ใช่บอกว่าบันทึกแล้ว'() {
    const t = await open({ init: () => { Storage.prototype.setItem = () => { throw new DOMException('q', 'QuotaExceededError'); }; const o = {}; Object.defineProperty(window, 'localStorage', { value: new Proxy(o, { get: (a, k) => k == 'getItem' ? () => null : a[k], set: () => { throw new DOMException('q', 'QuotaExceededError'); } }) }); } });
    await t.plot(); assert.ok(await t.p.locator('#full').isVisible()); assert.match(await t.p.locator('#toast').innerText(), /ยังบันทึกลงเครื่องไม่ได้/); return t;
  },
  async 'รวมข้อมูลจากอีกเครื่อง ผลแล็บและสิ่งที่มีฝั่งเดียวต้องไม่หาย'() {
    const now = Date.now(), mk = (o, tt) => ({ v: 1, m2: 1, sel: 'x', plots: [{ id: 'x', name: 'นา', rai: 5, crop: 'rice', tex: 'loam', tests: tt.map(t => ({ t, v: { ph: 5 }, tex: 'loam', manual: 1 })), ...o }] });
    const son = await open({ init: `if(!localStorage.roodin)localStorage.roodin=${JSON.stringify(JSON.stringify(mk({ mt: now }, [now - 9e5, now - 5e5])))}` }); await son.tap('#tabs [data-v=more]'); await son.tap('[data-a=move]'); await son.tap('[data-a=mklink]'); await son.p.waitForSelector('#lk'); const h = (await son.p.inputValue('#lk')).split('#d=')[1]; await son.c.close();
    const t = await open({ url: base + '#d=' + h, init: `if(!localStorage.roodin)localStorage.roodin=${JSON.stringify(JSON.stringify(mk({ mt: now - 1e6, spent: 900, lab: { om: .8, p: 4, k: 40, t: now - 2e6 } }, [now - 9e5])))}` }); await t.tap('[data-a=take]');
    const p = (await t.state()).plots[0]; assert.equal(p.tests.length, 2); assert.equal(p.lab?.om, .8); assert.equal(p.spent, 900); return t;
  },
  async 'เปิดต่อจากรุ่นก่อน ผลแล็บที่เคยใส่ยังเห็นและใช้ได้ ค่าจำลองไม่ถูกใช้'() {
    const now = Date.now(), old = { v: 1, m2: 1, sel: 'x', price: {}, plots: [{ id: 'x', name: 'นาผลแล็บ', rai: 8, crop: 'rice', lab: { om: .8, p: 4, k: 35, t: now - 5 * day }, tests: [] }, { id: 'y', name: 'ไร่จำลอง', rai: 5, crop: 'cane', tex: 'loam', tests: [{ t: now - day, v: { ph: 5.4, n: 20, p: 9, k: 52, ec: 260, m: 28, c: 27 }, tex: 'loam', demo: true, reps: 3 }] }] };
    const t = await open({ init: seeded(old) }); assert.match(await t.text(), /มีผลแล็บแล้ว เหลือ pH กับเนื้อดิน/); await t.tap('.hero [data-a=manual]'); assert.equal(await t.p.inputValue('#m-om'), '0.8'); assert.equal(await t.p.inputValue('#m-k'), '35');
    await t.p.fill('#m-ph', '5.6'); await t.tap('[data-a=mtex][data-v=loam]'); await t.tap('#manf .btn.g'); await t.tap('.btn[data-a=seg][data-v=fert]'); assert.match(await t.text(), /N 9 P₂O₅ 6 K₂O 6/); let p = (await t.state()).plots[0]; assert.equal(p.lab, undefined); assert.equal(p.tests[0].v.om, .8);
    await t.tap('#tabs [data-v=plots]'); assert.match(await t.text(), /ไร่จำลอง[\s\S]*ยังไม่มีค่าดิน/); await t.tap('.plot[data-v=y]'); await t.tap('[data-a=result][data-i="0"]'); const x = await t.text(); assert.match(x, /ค่าจำลอง ไม่ใช่ดินจริง/); assert.doesNotMatch(x, /โดโลไมท์|สูตรปุ๋ย\n/); await t.tap('.btn[data-a=manual]'); assert.equal(await t.p.inputValue('#m-ph'), ''); return t;
  },
  async 'ผลแล็บที่ใหม่กว่าในข้อมูลรุ่นก่อน กดแก้ค่าแล้วเห็นตัวเลขเดียวกับที่ใช้'() {
    const now = Date.now(), old = { v: 1, m2: 1, sel: 'x', price: {}, plots: [{ id: 'x', name: 'ไร่', rai: 5, crop: 'cassava', tex: 'loam', lab: { om: 2.4, p: 35, k: 120, t: now - day }, tests: [{ t: now - 9 * day, v: { ph: 5.8, om: .8, p: 4, k: 25 }, tex: 'loam', manual: 1 }] }] };
    const t = await open({ init: seeded(old) }); await t.tap('.btn[data-a=result]'); assert.match(await t.text(), /N 4 P₂O₅ 2 K₂O 4/); await t.tap('[data-a=refill]'); assert.equal(await t.p.inputValue('#m-om'), '2.4'); await t.p.fill('#m-ph', '6'); await t.tap('#manf .btn.g'); await t.tap('.btn[data-a=seg][data-v=fert]'); assert.match(await t.text(), /N 4 P₂O₅ 2 K₂O 4/);
    await t.tap('#tabs [data-a=test]'); await t.tap('[data-a=manual]'); await t.p.fill('#m-ph', '5.8'); for (const [k, v] of Object.entries({ om: '0.8', p: '4', k: '25', d: new Date(now - 40 * day).toLocaleDateString('sv') })) await t.p.fill('#m-' + k, v); await t.tap('#manf .btn.g'); await t.tap('.btn[data-a=seg][data-v=fert]'); assert.match(await t.text(), /N 16 P₂O₅ 8 K₂O 16/); return t;
  },
  async 'ผลแล็บที่เก็บดินก่อนชุดตรวจ ตัวเลขยังชนะระดับที่เลือก'() {
    const t = await open(); await t.plot('ไร่มัน', '5', '0', 'cassava'); await t.tap('.btn[data-a=manual]'); await t.p.fill('#m-ph', '5.8'); for (const k of ['om', 'p', 'k']) await t.tap(`[data-a=lev][data-k=${k}][data-v="0"]`); await t.tap('[data-a=mtex][data-v=loam]'); await t.p.fill('#m-d', new Date(Date.now() - 30 * day).toLocaleDateString('sv')); await t.tap('#manf .btn.g');
    await t.tap('.btn[data-a=seg][data-v=fert]'); assert.match(await t.text(), /อัตราจริงอาจเป็น N 16 P₂O₅ 4-8 K₂O 8-16/); await t.tap('#tabs [data-a=test]'); await t.tap('[data-a=manual]'); for (const [k, v] of Object.entries({ ph: '5.8', om: '2.4', p: '35', k: '120', d: new Date(Date.now() - 45 * day).toLocaleDateString('sv') })) await t.p.fill('#m-' + k, v); await t.tap('#manf .btn.g');
    await t.tap('#tabs [data-v=home]'); await t.tap('.btn[data-a=result]'); assert.match(await t.text(), /N 4 P₂O₅ 2 K₂O 4/); return t;
  },
  async 'ค่าที่กรอกของแปลงหนึ่งไม่ไปอยู่ในอีกแปลง'() {
    const t = await open(); await t.plot('นา ก'); await t.tap('#tabs [data-v=plots]'); await t.plot('ไร่ ข', '5', '0', 'cassava', 1); await t.tap('#tabs [data-v=plots]'); await t.tap('.plot'); await t.tap('.btn[data-a=manual]'); await t.p.fill('#m-ph', '5.1'); await t.p.fill('#m-om', '0.8'); await t.tap('.lnk[data-a=gen]'); await t.tap('#tabs [data-v=plots]'); await t.p.locator('.plot').nth(1).click(); await t.p.waitForTimeout(60);
    for (let i = 0; i < 3; i++) { await t.p.goBack(); await t.p.waitForTimeout(80); } assert.match(await t.text(), /นา ก/); assert.equal(await t.p.inputValue('#m-ph'), '5.1'); await t.tap('[data-a=mtex][data-v=loam]'); await t.tap('#manf .btn.g'); const s = await t.state(); assert.deepEqual(s.plots.map(p => p.tests.length), [1, 0]); return t;
  },
  async 'รวมข้อมูลสองเครื่อง ค่าที่แก้แล้วไม่ย้อนกลับ และของที่ลบถามก่อนเอากลับ'() {
    const now = Date.now(), one = (o, v, e) => ({ v: 1, m2: 1, sel: 'x', price: {}, plots: [{ id: 'x', name: 'ไร่', rai: 5, crop: 'cassava', tex: 'loam', mt: now - 9e6, tests: [{ t: now - 9 * day, v: { ph: 5.8, om: .8, k: 25, p: 40, ...v }, tex: 'loam', manual: 1, ...(e ? { e } : {}) }], ...o }] }), link = async t => { await t.tap('#tabs [data-v=more]'); await t.tap('[data-a=move]'); await t.tap('[data-a=mklink]'); await t.p.waitForSelector('#lk'); return (await t.p.inputValue('#lk')).split('#d=')[1]; };
    const b = await open({ init: seeded(one({ rai: 5, spent: 500, at: { spent: now - 1000 }, mt: now - 1000 })) }), h = await link(b); await b.c.close();
    const t = await open({ url: base + '#d=' + h, init: seeded(one({ rai: 8, at: { rai: now - 5e6 }, mt: now - 5e6 }, { p: 4 }, now - 5e6)) }); await t.tap('[data-a=take]'); let p = (await t.state()).plots[0]; assert.equal(p.tests[0].v.p, 4); assert.equal(p.rai, 8); assert.equal(p.spent, 500);
    await t.tap('.plot'); await t.tap('[data-a=delp]'); await t.p.waitForTimeout(700); await t.tap('[data-a=delp][data-v="1"]'); assert.equal((await t.state()).plots.length, 0);
    await t.tap('#tabs [data-v=more]'); await t.tap('[data-a=move]'); await t.p.fill('#inl', base + '#d=' + h); await t.p.locator('#inf button').click(); await t.p.waitForSelector('[data-a=take]'); assert.match(await t.text(), /แปลง 1 แปลงที่คุณเคยลบ/); await t.tap('[data-a=take][data-v="1"]'); assert.equal((await t.state()).plots.length, 1); return t;
  },
  async 'หน้าของรุ่นก่อนที่เปิดค้างอยู่ลบของใหม่ไม่ได้'() {
    const t = await open(); await t.plot('แปลงแรก'); const stale = await t.p.evaluate(() => localStorage.roodin); await t.soil(); await t.tap('#tabs [data-v=plots]'); await t.plot('แปลงใหม่', '3', '0', 'veg', 1);
    /* เปิดอยู่ทั้งสองหน้า */
    const q = await t.c.newPage(); await q.goto(base + 'manifest.webmanifest'); await q.evaluate(s => { localStorage.roodin = s; }, stale); await t.p.waitForTimeout(400); let s = await t.state(); assert.deepEqual(s.plots.map(p => p.tests.length).sort(), [0, 1]);
    /* หน้าใหม่ปิดไปแล้ว */
    await t.p.goto('about:blank'); await q.evaluate(s => { localStorage.roodin = s; }, stale); await t.p.goto(base); await t.p.waitForSelector('#tabs button'); s = await t.state(); assert.deepEqual(s.plots.map(p => p.tests.length).sort(), [0, 1]); return t;
  },
  async 'ค่าที่วัดไว้ยังอยู่เมื่อหน้าถูกโหลดใหม่ และออกจากตัวอย่างกลางคันไม่มีค่าสุ่มในแปลงจริง'() {
    const t = await open(); await t.plot('แปลงจริง'); await t.soil(); await t.tap('#tabs [data-a=test]'); await t.tap('[data-a=demo]'); await t.tap('.btn[data-a=step]'); for (let i = 0; i < 3; i++) { await t.tap('[data-a=read]'); await t.p.waitForFunction(n => /^pH/.test(document.querySelectorAll('.reps b')[n]?.innerText), i); }
    await t.tap('.btn[data-a=step]'); await t.p.reload(); await t.p.waitForSelector('[data-a=analyse]'); await t.p.waitForTimeout(300); await t.tap('[data-a=analyse]'); await t.p.waitForTimeout(150); await t.tap('#demo button'); await t.p.waitForTimeout(1600); assert.equal((await t.state()).plots[0].tests.length, 1); assert.equal(await t.p.locator('#demo').isVisible(), false); return t;
  },
  async 'แตะปุ่มบันทึกรัวสองครั้งยังอยู่ที่หน้าผล และเปลี่ยนวันที่เป็นวันนี้ได้'() {
    const t = await open(); await t.plot(); await t.tap('.btn[data-a=manual]'); await t.p.fill('#m-ph', '6'); await t.p.fill('#m-d', new Date(Date.now() - 4 * day).toLocaleDateString('sv')); await t.tap('[data-a=mtex][data-v=loam]'); await t.p.locator('#manf .btn.g').dblclick(); await t.p.waitForTimeout(100); assert.ok(await t.p.locator('[data-a=seg]').count()); assert.equal((await t.state()).plots[0].tests.length, 1);
    await t.p.waitForTimeout(700); await t.tap('[data-a=refill]'); await t.p.fill('#m-d', await t.p.evaluate(() => new Date().toLocaleDateString('sv'))); await t.tap('#manf .btn.g'); assert.ok(Date.now() - (await t.state()).plots[0].tests[0].t < day); return t;
  },
  async 'ข้อความและเสียงบอกเงื่อนไขของสูตรครบ'() {
    const t = await open({ init: () => { navigator.share = async o => { window.__sent = o.text; }; const y = { getVoices: () => [{ lang: 'th-TH' }], cancel() {}, speak: u => { window.__said = u.text; } }; Object.defineProperty(window, 'speechSynthesis', { value: y }); window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } }; } });
    await t.plot('ไร่อ้อย', '10', '0', 'cane'); await t.soil({ ph: '6.2', om: '0.6', p: '8', k: '50' }); await t.tap('.btn[data-a=seg][data-v=fert]'); await t.tap('#op-org'); await t.tap('#op-wet'); await t.tap('[data-a=send]'); await t.tap('[data-a=say]'); let [a, b] = await t.p.evaluate(() => [window.__sent, window.__said]);
    for (const x of [a, b]) { assert.match(x, /ให้น้ำชลประทาน/); assert.match(x, /ใส่อินทรียวัตถุ 1,000/); } assert.match(b, /สูตร 0 0 60 จำนวน 10 กิโลกรัมต่อไร่/);
    await t.tap('[data-a=fert][data-v=corn]'); await t.tap('[data-a=send]'); a = await t.p.evaluate(() => window.__sent); assert.match(a, /แปลงนี้ปลูกอ้อยปลูก แต่สูตรนี้สำหรับข้าวโพดเลี้ยงสัตว์/); return t;
  },
  async 'ลิงก์ #gen ในเครื่องที่ยังไม่มีแปลงเปิดหน้าแรก'() {
    const t = await open({ url: base + '#gen' }); assert.match(await t.text(), /เพิ่มแปลงแรก/); await t.p.goto('about:blank'); await t.p.goto(base + '#manual'); await t.p.waitForSelector('#tabs button'); assert.match(await t.text(), /เพิ่มแปลงแรก/); return t;
  },
  async 'ล้างค่าที่วัดแล้วกดไปข้างหน้า ต้องไม่ได้ผลตรวจว่าง'() {
    const t = await open(); await t.tap('#tabs [data-v=more]'); await t.tap('[data-a=reseed]'); await t.tap('#tabs [data-a=test]'); await t.tap('[data-a=demo]'); await t.tap('.btn[data-a=step]'); for (let i = 0; i < 3; i++) { await t.tap('[data-a=read]'); await t.p.waitForFunction(n => /^pH/.test(document.querySelectorAll('.reps b')[n]?.innerText), i); }
    await t.tap('.btn[data-a=step]'); await t.p.goBack(); await t.p.waitForTimeout(80); await t.tap('[data-a=redo]'); await t.p.goForward(); await t.p.waitForTimeout(120); assert.equal(await t.p.locator('[data-a=analyse]').count(), 0); assert.match(await t.text(), /จุดที่ 1\s+รอวัด/); return t;
  },
  async 'รวมข้อมูลจากเครื่องที่ยังเป็นรุ่นก่อน ขนาดและพืชที่แก้แล้วไม่ย้อนกลับ'() {
    const now = Date.now(), at = (o, tests) => ({ v: 1, m2: 1, sel: 'x', price: {}, plots: [{ id: 'x', name: 'ไร่', rai: 5, crop: 'cassava', tex: 'loam', tests, ...o }] }), T1 = { t: now - 9e5, v: { ph: 6, om: 1, p: 9, k: 60 }, tex: 'loam', manual: 1 };
    const b = await open({ init: seeded(at({ mt: now - 1e4 }, [T1])) }); await b.tap('#tabs [data-v=more]'); await b.tap('[data-a=move]'); await b.tap('[data-a=mklink]'); await b.p.waitForSelector('#lk'); const h = (await b.p.inputValue('#lk')).split('#d=')[1]; await b.c.close();
    const t = await open({ url: base + '#d=' + h, init: seeded(at({ rai: 8, crop: 'cane', mt: now - 6e5, at: { rai: now - 6e5, crop: now - 6e5 } }, [])) }); await t.tap('[data-a=take]'); const p = (await t.state()).plots[0]; assert.deepEqual([p.rai, p.crop, p.tests.length], [8, 'cane', 1]); return t;
  },
  async 'กรอกใบผลเก่ากว่า ผลแล็บใหม่กว่าของรุ่นก่อนยังอยู่'() {
    const now = Date.now(), old = { v: 1, m2: 1, sel: 'x', price: {}, plots: [{ id: 'x', name: 'ไร่', rai: 5, crop: 'cassava', tex: 'loam', lab: { om: .8, p: 4, k: 25, t: now - 9e5 }, tests: [{ t: now - 1e6, v: { ph: 5.8 }, tex: 'loam', manual: 1 }] }] };
    const t = await open({ init: seeded(old) }); await t.tap('#tabs [data-a=test]'); await t.tap('.btn[data-a=manual]'); for (const [k, v] of Object.entries({ ph: '6', om: '2.4', p: '35', k: '120', d: '2024-01-15' })) await t.p.fill('#m-' + k, v); await t.tap('#manf .btn.g'); assert.equal((await t.state()).plots[0].lab.om, .8); await t.tap('#tabs [data-v=home]'); await t.tap('.btn[data-a=result]'); assert.match(await t.text(), /N 16 P₂O₅ 8 K₂O 16/); return t;
  },
  async 'เปลี่ยนวันที่แล้วเปลี่ยนกลับ และผลที่เอากลับมา ไม่หายตอนรวมข้อมูล'() {
    const t = await open(); await t.plot(); await t.soil(); const d0 = await t.p.evaluate(() => new Date().toLocaleDateString('sv')), link = async () => { await t.tap('#tabs [data-v=more]'); await t.tap('[data-a=move]'); await t.tap('[data-a=mklink]'); await t.p.waitForSelector('#lk'); return t.p.inputValue('#lk'); }, take = async (l, v = '') => { await t.tap('#tabs [data-v=more]'); await t.tap('[data-a=move]'); await t.p.fill('#inl', l); await t.p.locator('#inf button').click(); await t.p.waitForSelector('[data-a=take]'); await t.tap(`[data-a=take]${v}`); };
    const l0 = await link(); for (const d of [new Date(Date.now() - 14 * day).toLocaleDateString('sv'), d0]) { await t.tap('#tabs [data-v=home]'); await t.tap('.btn[data-a=result]'); await t.tap('.seg [data-v=soil]'); await t.tap('[data-a=refill]'); await t.p.fill('#m-d', d); await t.tap('#manf .btn.g'); }
    await take(l0); let p = (await t.state()).plots[0]; assert.equal(p.tests.length, 1); assert.equal(new Date(p.tests[0].t).toDateString(), new Date().toDateString());
    const l1 = await link(); await t.tap('#tabs [data-v=home]'); await t.tap('.btn[data-a=result]'); await t.tap('.seg [data-v=soil]'); await t.tap('[data-a=delt]'); await t.p.waitForTimeout(700); await t.tap('[data-a=delt][data-v="1"]'); const gone = (await t.state()).plots[0]; assert.equal(gone.tests.length, 0);
    /* อีกเครื่องยังจำว่าลบแล้ว */
    const other = await open({ init: seeded({ v: 1, m2: 1, sel: gone.id, price: {}, plots: [gone] }) }); await other.tap('#tabs [data-v=more]'); await other.tap('[data-a=move]'); await other.tap('[data-a=mklink]'); await other.p.waitForSelector('#lk'); const l2 = await other.p.inputValue('#lk'); await other.c.close();
    await take(l1, '[data-v="1"]'); assert.equal((await t.state()).plots[0].tests.length, 1); await take(l2); assert.equal((await t.state()).plots[0].tests.length, 1); return t;
  },
  async 'ลบแปลงหรือล้างข้อมูลแล้ว หน้าของรุ่นก่อนเอากลับมาไม่ได้'() {
    const now = Date.now(), old = { v: 1, m2: 1, sel: 'x', price: {}, plots: ['x', 'y'].map(id => ({ id, name: 'แปลง ' + id, rai: 5, crop: 'cassava', tex: 'loam', mt: now - 1e6, tests: [] })) }, t = await open({ init: seeded(old) }), stale = JSON.stringify(old);
    await t.tap('#tabs [data-v=plots]'); await t.tap('.plot[data-v=x]'); await t.tap('[data-a=delp]'); await t.p.waitForTimeout(700); await t.tap('[data-a=delp][data-v="1"]'); const again = async () => { await t.p.goto(base + 'manifest.webmanifest'); await t.p.evaluate(s => { localStorage.roodin = s; }, stale); await t.p.goto(base); await t.p.waitForSelector('#tabs button'); return (await t.state()).plots.map(p => p.id); };
    assert.deepEqual(await again(), ['y']); await t.tap('#tabs [data-v=more]'); await t.tap('[data-a=wipe]'); await t.p.waitForTimeout(700); await t.tap('[data-a=wipe][data-v="1"]'); assert.deepEqual(await again(), []); return t;
  },
  async 'ราคาที่เพิ่งพิมพ์นับเมื่อติ๊กตัวเลือกต่อทันที'() {
    const t = await open(); await t.plot('ไร่อ้อย', '10', '0', 'cane'); await t.soil({ ph: '6.2', om: '1', p: '8', k: '50' }); await t.tap('.btn[data-a=seg][data-v=fert]'); for (const [k, v] of Object.entries({ d: '1100', u: '850', m: '900' })) await t.p.fill('#pr-' + k, v);
    /* iPhone ไม่ย้ายโฟกัสเมื่อแตะช่องติ๊ก */
    await t.p.evaluate(() => { const c = document.querySelector('#op-wet'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); }); assert.match(await t.text(), /10 ไร่\s+[\d,]+ บาท/); assert.match(await t.text(), /ถ้าซื้อเต็มกระสอบ [\d +]+ กระสอบ ใช้เงิน [\d,]+ บาท/); return t;
  },
  async 'ตัวเลขจากแล็บมาก่อนระดับที่ใหม่กว่า และแปลงเล็กไม่บอก 0 กระสอบ'() {
    const now = Date.now(), T1 = (d, v, est) => ({ t: now - d * day, v: { ph: 5.8, ...v }, tex: 'loam', manual: 1, ...(est ? { est } : {}) }), old = { v: 1, m2: 1, sel: 'x', price: {}, plots: [{ id: 'x', name: 'ไร่', rai: 5, crop: 'cassava', tex: 'loam', tests: [T1(60, { om: 2.4, p: 35, k: 120 }), T1(30, { om: .9, p: 9, k: 59 }, { om: 0, p: 0, k: 0 }), T1(0, { p: 9, k: 59 }, { p: 0, k: 0 })] }, { id: 'y', name: 'แปลงเล็ก', rai: .25, crop: 'cassava', tex: 'sandyloam', tests: [T1(0, { p: 9, k: 59 }, { p: 0, k: 0 })] }] };
    const t = await open({ init: seeded(old) }); await t.tap('.btn[data-a=result]'); assert.match(await t.text(), /N 4 P₂O₅ 2 K₂O 4/); await t.tap('#tabs [data-v=plots]'); await t.tap('.plot[data-v=y]'); await t.tap('.btn[data-a=result]'); const x = await t.text(); assert.match(x, /ไม่ถึง 1 กระสอบ/); assert.doesNotMatch(x, /(^|\s)0 กระสอบ|0\.1-0\.1 กระ/m); return t;
  },
  async 'แก้ค่าแล้วยังไม่บันทึก กลับมาแก้ต่อได้ และไม่ลบค่าที่กรอกค้างของผลใหม่'() {
    const t = await open(); await t.plot(); await t.soil(); await t.tap('#tabs [data-a=test]'); await t.tap('.btn[data-a=manual]'); await t.p.fill('#m-ph', '6.6'); await t.p.goBack(); await t.p.waitForTimeout(80); await t.p.goBack(); await t.p.waitForTimeout(80); await t.tap('[data-a=refill]'); await t.p.fill('#m-k', '28'); await t.tap('.head [data-a=back]'); await t.p.waitForTimeout(80); assert.match(await t.p.locator('#toast').innerText(), /ยังไม่ได้บันทึกค่าที่แก้/);
    await t.tap('[data-a=refill]'); assert.equal(await t.p.inputValue('#m-k'), '28'); await t.tap('[data-a=mclr]'); assert.equal(await t.p.inputValue('#m-k'), '35'); await t.p.fill('#m-k', '29'); await t.tap('#manf .btn.g'); let s = await t.state(); assert.deepEqual(s.plots[0].tests.map(x => x.v.k), [29]); await t.tap('#tabs [data-a=test]'); await t.tap('.btn[data-a=manual]'); assert.equal(await t.p.inputValue('#m-ph'), '6.6'); return t;
  },
  async 'ฟอร์มเพิ่มแปลงไม่ถูกปุ่มแถบล่างบัง และค่าที่กรอกไม่หายเมื่อออกไปหน้าอื่น'() {
    const t = await open({ viewport: { width: 320, height: 568 } }); await t.tap('[data-a=first]'); assert.equal(await t.p.locator('#tabs').isVisible(), false); await t.p.fill('#pn', 'นาข้างบ้าน'); await t.p.fill('#pr', '8'); await t.p.selectOption('#pc', 'rice'); await t.p.reload(); await t.p.waitForSelector('#tabs button', { state: 'attached' }); await t.tap('[data-a=first],[data-a=add]'); assert.deepEqual([await t.p.inputValue('#pn'), await t.p.inputValue('#pr'), await t.p.inputValue('#pc')], ['นาข้างบ้าน', '8', 'rice']); await t.tap('#addf .btn'); assert.equal((await t.state()).plots.length, 1); return t;
  },
  async 'คัดลอกอัตโนมัติไม่ได้ ต้องเปิดข้อความให้คัดลอกเอง'() {
    const t = await open({ init: () => { Object.defineProperty(navigator, 'share', { value: undefined }); Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('x')) } }); document.execCommand = () => false; } }); await t.plot(); await t.soil(); await t.tap('[data-a=send]'); assert.match(await t.p.inputValue('#paper textarea'), /ผลตรวจดิน นาทดสอบ/); await t.tap('[data-a=shut]'); assert.equal(await t.p.locator('#paper').isVisible(), false); return t;
  },
  async 'ที่เก็บเต็มแล้วยังได้รุ่นใหม่จากเน็ต'() {
    const t = await open({ sw: 'allow' }); await t.p.waitForFunction(() => navigator.serviceWorker.controller); const cd = await t.c.newCDPSession(t.p); await cd.send('Storage.overrideQuotaForOrigin', { origin: base.slice(0, -1), quotaSize: 1000 });
    fresh = '<meta charset=utf-8><title>รุ่นใหม่</title>'; try { await t.p.reload(); assert.equal(await t.p.title(), 'รุ่นใหม่'); } finally { fresh = ''; } return t;
  },
  async 'ข้อความที่ส่งต่อมีสูตรปุ๋ย แต่ไม่มีพิกัด'() {
    const t = await open({ init: () => { navigator.share = async o => { window.__shared = o; }; } }); await t.plot(); await t.tap('[data-a=here]'); await t.p.waitForFunction(() => JSON.parse(localStorage.roodin).plots[0].lat);
    await t.soil(); await t.tap('[data-a=send]'); const m = (await t.p.evaluate(() => window.__shared)).text; assert.match(m, /18-46-0 13 กก\.\/ไร่ รวม 104\.3 กก\./); assert.match(m, /openExternalBrowser=1/); assert.doesNotMatch(m, /16\.65|103\.3/); return t;
  },
  async 'ย้ายข้อมูลข้ามเครื่องด้วยลิงก์'() {
    const t = await open(); await t.plot('นาย้ายเครื่อง'); await t.soil(); await t.tap('#tabs [data-v=more]'); await t.tap('[data-a=move]'); await t.tap('[data-a=mklink]'); await t.p.waitForSelector('#lk');
    const u = await open({ url: base + '#d=' + (await t.p.inputValue('#lk')).split('#d=')[1], device: 'Pixel 7' }); await u.tap('[data-a=take]'); const s = await u.state(); assert.equal(s.plots[0].name, 'นาย้ายเครื่อง'); assert.equal(s.plots[0].tests[0].v.om, 0.8); await u.c.close(); return t;
  },
  async 'ดูตัวอย่างแล้วออก ข้อมูลจริงยังอยู่'() {
    const t = await open(); await t.plot('แปลงจริง'); await t.tap('#tabs [data-v=more]'); await t.tap('[data-a=reseed]'); assert.ok(await t.p.locator('#demo').isVisible()); await t.p.reload(); await t.p.waitForSelector('#tabs button');
    await t.tap('#demo button'); const s = await t.state(); assert.deepEqual(s.plots.map(p => p.name), ['แปลงจริง']); assert.ok(!(await t.p.locator('#demo').isVisible())); return t;
  },
  async 'เบราว์เซอร์ที่ไม่รู้จัก light-dark() ยังมีสีครบ และโหมดมืดอ่านได้'() {
    const css = await readFile(join(ROOT, 'index.html'), 'utf8'); assert.doesNotMatch(css.replace(/\/\*.*?\*\//gs, ''), /light-dark\(/);
    const t = await open({ colorScheme: 'dark' }); assert.equal(await t.p.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(20, 32, 26)'); return t;
  },
  async 'หน้างานวิจัยมีครบ 14 เรื่อง เปิดจากหน้าแรกได้ และแสดงตรงกับพืช'() {
    const t = await open(); await t.tap('#view [data-a=papers]'); const L = t.p.locator('#view a.rs'); assert.equal(await L.count(), 14);
    for (const a of await L.all()) { assert.match(await a.getAttribute('href'), /^https:\/\//); assert.equal(await a.getAttribute('target'), '_blank'); }
    assert.ok(await t.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await t.tap('[data-a=rtab][data-v=doc]'); assert.equal(await L.count(), 0); await t.tap('[data-a=rtab][data-v=rs]'); assert.equal(await L.count(), 14);
    for (const [crop, n] of [['rice', 1], ['rice2', 3], ['cassava', 1], ['corn', 2], ['cane', 0]]) { const u = await open(); await u.plot('แปลงวิจัย', '8', '0', crop); await u.soil(); await u.tap('.btn[data-a=seg][data-v=fert]'); assert.equal(await u.p.locator('#view a.rs').count(), n, crop); assert.deepEqual(u.errors, []); await u.c.close(); }
    return t;
  },
  async 'เทียบรอบก่อน บอกดีขึ้น แย่ลง หรือยังไม่ชัด ทีละค่า'() {
    const now = Date.now(), R = (d, v, o = {}) => ({ t: now - d * day, v, tex: 'loam', manual: 1, ...o }), one = (tests, o = {}) => ({ v: 1, m2: 1, sel: 'x', price: {}, plots: [{ id: 'x', name: 'ไร่เทียบ', rai: 5, crop: 'cassava', tex: 'loam', tests, ...o }] });
    const row = async (t, n) => (await t.p.locator('.dif', { hasText: n }).innerText()).replace(/\s+/g, ' ');
    const look = async (tests, o) => { const t = await open({ init: seeded(one(tests, o)) }); await t.tap('.hero [data-a=cmp]'); return t; };
    let t = await look([R(365, { ph: 4.6, om: .9, p: 4, k: 70 }), R(0, { ph: 5.2, om: 1, p: 9, k: 40 })]);
    assert.match(await t.text(), /ดีขึ้นบางค่า แย่ลงบางค่า/); assert.match(await row(t, 'กรด-ด่าง'), /ดีขึ้น จาก 4\.6 เป็น 5\.2/); assert.match(await row(t, 'อินทรียวัตถุ'), /ยังไม่ชัด/); assert.match(await row(t, 'ฟอสฟอรัส'), /ดีขึ้น/); assert.match(await row(t, 'โพแทส'), /แย่ลง/); await t.c.close();
    /* pH ที่สูงขึ้นจนพ้นช่วงเหมาะไม่ใช่ดีขึ้น และธาตุที่สูงอยู่แล้วลดลงไม่ใช่แย่ลง */
    t = await look([R(365, { ph: 6, p: 60, k: 200 }), R(0, { ph: 7.4, p: 40, k: 120 })]); assert.match(await row(t, 'กรด-ด่าง'), /แย่ลง/); assert.match(await row(t, 'ฟอสฟอรัส'), /ดีอยู่แล้ว/); assert.match(await row(t, 'โพแทส'), /ดีอยู่แล้ว/); await t.c.close();
    /* ต่างกันพอดี 0.3 ยังไม่นับ และรอบที่ห่างไม่ถึงเดือนไม่ตัดสิน */
    t = await look([R(365, { ph: 4.4 }), R(0, { ph: 4.7 })]); assert.match(await row(t, 'กรด-ด่าง'), /ยังไม่ชัด/); await t.c.close();
    t = await look([R(9, { ph: 4.4 }), R(0, { ph: 5.4 })]); assert.match(await row(t, 'กรด-ด่าง'), /ยังไม่ชัด.*9 วัน/); await t.c.close();
    /* คนละวิธีวัดไม่เทียบ และความเค็มคนละวิธีไม่เทียบ */
    t = await look([{ t: now - 200 * day, v: { ph: 5, n: 9, p: 30, k: 90, ec: 300, m: 20, c: 28 }, tex: 'loam', reps: 3 }, R(0, { ph: 6, p: 5, k: 30 })]); assert.match(await t.text(), /ยังเทียบไม่ได้/); assert.match(await row(t, 'ฟอสฟอรัส'), /เทียบไม่ได้/); await t.c.close();
    t = await look([R(365, { ph: 6, ec: 900, em: 1 }), R(0, { ph: 6, ec: 400, em: 5 })]); assert.match(await row(t, 'ความเค็ม'), /คนละวิธี/); await t.c.close();
    t = await look([R(365, { ph: 6, ec: 300, em: 5 }), R(0, { ph: 6, ec: 700, em: 5 })]); assert.match(await row(t, 'ความเค็ม'), /แย่ลง/); await t.c.close();
    /* รู้แค่ระดับ */
    t = await look([R(365, { ph: 6, p: 9, k: 59 }, { est: { p: 0, k: 0 } }), R(0, { ph: 6, p: 11, k: 110 }, { est: { k: 2 } })]); assert.match(await row(t, 'ฟอสฟอรัส'), /ยังไม่ชัด/); assert.match(await row(t, 'โพแทส'), /ดีขึ้น จาก ระดับต่ำ เป็น ระดับสูง/);
    return t;
  },
  async 'ผลหัววัดคั่นกลางไม่บังผลแล็บรอบก่อน เลือกรอบเทียบเองได้ และย้อนกลับได้'() {
    const now = Date.now(), R = (d, v) => ({ t: now - d * day, v, tex: 'loam', manual: 1 }), t = await open({ init: seeded({ v: 1, m2: 1, sel: 'x', price: {}, plots: [{ id: 'x', name: 'ไร่', rai: 5, crop: 'cassava', tex: 'loam', tests: [R(700, { ph: 6.4, k: 95 }), R(365, { ph: 4.4, k: 30 }), { t: now - 60 * day, v: { ph: 5, n: 9, p: 30, k: 90, ec: 300, m: 20, c: 28 }, tex: 'loam', reps: 3 }, R(0, { ph: 5.6, k: 60 })] }] }) });
    await t.tap('.hero [data-a=cmp]'); assert.match(await t.text(), /ดินดีขึ้น/); await t.p.selectOption('#cmpw', String(now - 700 * day)); assert.match(await t.text(), /แย่ลงบางค่า/); await t.p.goBack(); await t.p.waitForTimeout(80); assert.match(await t.text(), /แปลงของฉัน/);
    await t.tap('.plot'); assert.match(await t.p.locator('#hleg').innerText(), /หัววัด/); await t.tap('[data-a=hist][data-v=k]'); assert.equal(await t.p.locator('#hist polyline').count(), 2); assert.equal(await t.p.locator('#hist rect[width="12"]').count(), 1); return t;
  },
  async 'รอบแรกบอกว่าเก็บเป็นค่าตั้งต้น รอบสองที่กรอกจริงขึ้นผลเทียบ'() {
    const t = await open(); await t.plot('ไร่', '5', '0', 'cassava'); await t.tap('.btn[data-a=manual]'); for (const [k, v] of Object.entries({ ph: '4.5', om: '0.5', p: '4', k: '30', d: new Date(Date.now() - 300 * day).toLocaleDateString('sv') })) await t.p.fill('#m-' + k, v); await t.tap('[data-a=mtex][data-v=loam]'); await t.tap('#manf .btn.g'); assert.match(await t.text(), /เก็บเป็นรอบแรก/); assert.equal(await t.p.locator('.seg [data-v=cmp]').count(), 0);
    await t.tap('#tabs [data-a=test]'); await t.tap('.btn[data-a=manual]'); for (const [k, v] of Object.entries({ ph: '5.5', om: '0.9', p: '12', k: '70' })) await t.p.fill('#m-' + k, v); await t.tap('#manf .btn.g'); assert.match(await t.text(), /ดินดีขึ้น/); await t.tap('.seg [data-v=cmp]'); assert.equal(await t.p.locator('.dif').count(), 4); assert.equal((await t.state()).plots[0].tests[1].crop, 'cassava');
    await t.tap('[data-a=tolog]'); await t.p.selectOption('#lg-k', 'lime'); await t.p.fill('#lg-q', '100'); await t.p.fill('#lg-x', '<b>โดโลไมท์</b>'); await t.p.fill('#lg-d', new Date(Date.now() - 100 * day).toLocaleDateString('sv')); await t.tap('#logf .btn'); await t.tap('[data-a=cmp]'); assert.match(await t.text(), /ใส่ปูน <b>โดโลไมท์<\/b> 100 กก\.\/ไร่/); return t;
  },
  async 'บันทึกในแปลงไปอีกเครื่องได้ และที่ลบแล้วไม่กลับมา'() {
    const now = Date.now(), one = o => ({ v: 1, m2: 1, sel: 'x', price: {}, plots: [{ id: 'x', name: 'ไร่', rai: 5, crop: 'cassava', tex: 'loam', mt: now - 1e6, tests: [{ t: now - day, v: { ph: 5 }, tex: 'loam', manual: 1, crop: 'corn' }], ...o }] }), L = i => ({ i, t: now - 5 * day, k: 'fert', q: 10, x: i });
    const b = await open({ init: seeded(one({ log: [L('l1'), L('l2')] })) }); await b.tap('#tabs [data-v=more]'); await b.tap('[data-a=move]'); await b.tap('[data-a=mklink]'); await b.p.waitForSelector('#lk'); const h = (await b.p.inputValue('#lk')).split('#d=')[1]; await b.c.close();
    const t = await open({ url: base + '#d=' + h, init: seeded(one({ log: [L('l1'), L('l3')] })) }); await t.tap('.plot,[data-a=take]'); let p = (await t.state()).plots[0]; assert.deepEqual(p.log.map(l => l.i).sort(), ['l1', 'l2', 'l3']); assert.equal(p.tests[0].crop, 'corn');
    await t.tap('.plot'); await t.tap('[data-a=dellog][data-i=l1]'); await t.p.waitForTimeout(700); await t.tap('[data-a=dellog][data-v="1"]'); await t.p.goto(base + 'manifest.webmanifest'); await t.p.goto(base + '#d=' + h); await t.tap('[data-a=take]'); p = (await t.state()).plots[0]; assert.deepEqual(p.log.map(l => l.i).sort(), ['l2', 'l3']); return t;
  },
  async 'วัดรอบใหม่ไม่ย้ายหมุดแปลงเดิม และเตือนเมื่ออยู่ไกลหมุด'() {
    const t = await open({ init: `if(!localStorage.roodin)localStorage.roodin=${JSON.stringify(JSON.stringify({ v: 1, m2: 1, sel: 'x', price: {}, plots: [{ id: 'x', name: 'ไร่', rai: 5, crop: 'cassava', tex: 'loam', lat: 16.7, lng: 103.3, gsrc: 'ใส่พิกัดเอง', tests: [] }] }))};
      const dv=new DataView(new ArrayBuffer(14));[300,280,250,55,20,9,50].forEach((x,i)=>dv.setUint16(i*2,x,true));Object.defineProperty(navigator,'bluetooth',{value:{requestDevice:async()=>({name:'RooDin-1',addEventListener(){},gatt:{connect:async()=>({getPrimaryService:async()=>({getCharacteristic:async()=>({readValue:async()=>dv})})}),disconnect(){}}})}})` });
    await t.tap('#tabs [data-a=test]'); await t.tap('[data-a=ble]'); await t.tap('.btn[data-a=step]'); for (let i = 0; i < 3; i++) await t.tap('[data-a=read]'); await t.tap('.btn[data-a=step]'); await t.p.waitForFunction(() => /ห่างจากหมุดของแปลงราว 5\.6 กม\. ตรวจว่าเลือกแปลงถูก/.test(document.querySelector('#gpsr').innerText));
    await t.tap('[data-a=analyse]'); await t.p.waitForSelector('[data-a=seg]'); const p = (await t.state()).plots[0]; assert.equal(p.lat, 16.7); assert.equal(p.tests[0].gps.lat, 16.65); assert.equal(p.tests[0].crop, 'cassava'); return t;
  },
  async 'เปิดได้ตอนเน็ตช้า เน็ตหลุด และเซิร์ฟเวอร์มีปัญหา'() {
    const t = await open({ url: flaky, sw: 'allow' }); await t.p.waitForFunction(() => navigator.serviceWorker.controller); await t.p.waitForTimeout(300);
    for (const m of ['down', 'error', 'slow']) { net = m; const s = Date.now(); await t.p.reload(); await t.p.waitForSelector('#tabs button', { timeout: 6000 }); assert.ok(Date.now() - s < 5500, m); assert.ok(await t.p.evaluate(() => document.fonts.load('600 16px Anuphan', 'ดิน').then(x => x.length > 0)), m); }
    /* เปิดรูปตรง ๆ แล้วหน้าแอปที่เก็บไว้ต้องไม่ถูกรูปทับ */
    net = 'ok'; await t.p.goto(flaky + 'og.png'); await t.p.waitForTimeout(300); net = 'down'; await t.p.goto(flaky); await t.p.waitForSelector('#tabs button'); net = 'ok'; return t;
  },
};
const only = process.argv.slice(2), run = Object.entries(T).filter(([n]) => !only.length || only.some(o => n.includes(o)));
let bad = 0;
await Promise.all([0, 1, 2, 3].map(async k => { for (let i = k; i < run.length; i += 4) { const [n, fn] = run[i]; try { const t = await fn(); assert.deepEqual(t.errors, []); await t.c.close(); console.log('ผ่าน  ' + n); } catch (e) { bad++; console.log('ไม่ผ่าน ' + n + '\n   ' + (e.stack || e).split('\n').slice(0, 6).join('\n   ')); } } }));
await browser.close(); A.close(); B.close(); A.closeAllConnections(); B.closeAllConnections();
console.log(`${run.length - bad} จาก ${run.length} ข้อผ่าน`); process.exit(bad ? 1 : 0);
