"""ลงแอปรุ่นเก่า ใส่ข้อมูลแปลง ลงรุ่นใหม่ทับ แล้วดูว่าข้อมูลยังอยู่และเทียบรอบได้"""
import asyncio, json, subprocess, sys, time, urllib.request
import websockets

APP = 'io.github.aekkaphan2014art.roodin'
def adb(*a): return subprocess.run(['adb', *a], check=True, capture_output=True, text=True).stdout.strip()

def start():
    adb('shell', 'am', 'start', '-W', '-n', APP + '/.MainActivity')
    for _ in range(60):
        try:
            pid = adb('shell', 'pidof', APP)
            adb('forward', 'tcp:9333', f'localabstract:webview_devtools_remote_{pid}')
            t = [x for x in json.load(urllib.request.urlopen('http://127.0.0.1:9333/json')) if x['type'] == 'page']
            if t: return t[0]['webSocketDebuggerUrl']
        except Exception as e: err = e
        time.sleep(1)
    raise SystemExit(f'ต่อ WebView ไม่ได้ {err}')

async def js(url, code):
    async with websockets.connect(url, max_size=None) as w:
        await w.send(json.dumps({'id': 1, 'method': 'Runtime.evaluate', 'params': {'expression': code, 'awaitPromise': True, 'returnByValue': True}}))
        while True:
            m = json.loads(await w.recv())
            if m.get('id') == 1:
                if 'exceptionDetails' in m['result']: raise SystemExit(json.dumps(m['result'], ensure_ascii=False))
                return m['result']['result'].get('value')

H = """const nap=t=>new Promise(r=>setTimeout(r,t)),q=s=>document.querySelector(s),
wait=async s=>{for(let i=0;i<60;i++){if(q(s))return q(s);await nap(250)}throw Error('ไม่พบ '+s+' '+document.body.innerText.slice(0,300))},
hit=async s=>{(await wait(s)).click();await nap(900)},
set=(s,v)=>{const e=q(s);e.value=v;for(const t of['input','change'])e.dispatchEvent(new Event(t,{bubbles:true}))},
soil=async(ph,om,p,k)=>{await hit('#view [data-a=manual]');await wait('#manf');set('#m-ph',ph);set('#m-om',om);set('#m-p',p);set('#m-k',k);await hit('[data-a=mtex][data-v=sandyloam]');q('#manf').requestSubmit();await nap(1200)};"""
ver = lambda: [x.strip() for x in adb('shell', 'dumpsys', 'package', APP).splitlines() if 'versionName' in x][0]

adb('install', sys.argv[1]); print('รุ่นเก่า', ver())
u = start()
old = asyncio.run(js(u, "(async()=>{" + H + "await hit('#view [data-a=first]');await wait('#addf');set('#pn','นาก่อนอัปเดต');set('#pr','8');set('#pc','rice');q('#addf').requestSubmit();await nap(1200);await soil('5.1','0.8','4','35');return localStorage.roodin})()"))
a = json.loads(old)['plots'][0]; assert a['name'] == 'นาก่อนอัปเดต' and a['tests'][0]['v']['ph'] == 5.1, a
time.sleep(8); adb('shell', 'input', 'keyevent', 'HOME'); time.sleep(3)
print('ลงทับ', adb('install', '-r', sys.argv[2]), ver())
u = start(); time.sleep(3)
b = json.loads(asyncio.run(js(u, 'localStorage.roodin')))['plots'][0]
assert (b['id'], b['name'], b['rai'], b['crop'], b['tests'][0]['v'], b['tests'][0]['t']) == (a['id'], a['name'], a['rai'], a['crop'], a['tests'][0]['v'], a['tests'][0]['t']), (a, b)
print('ข้อมูลยังอยู่ครบ')
t = asyncio.run(js(u, "(async()=>{" + H + "await hit('#tabs [data-v=plots]');await hit('#view .plot');await hit('#view [data-a=test]');await soil('6.0','1.6','20','120');await hit('#view [data-a=seg][data-v=cmp]');return q('#view').innerText.slice(0,300)})()"))
print('เทียบรอบ:', t.replace('\n', ' '))
adb('shell', 'screencap', '-p', '/sdcard/Download/roodin-upgrade.png')
