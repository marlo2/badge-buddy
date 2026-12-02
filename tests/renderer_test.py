import asyncio, json, base64, struct, io
from playwright.async_api import async_playwright
from PIL import Image
FIX = json.load(open('/home/claude/badge-app/tests/fixtures.local.json'))
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 360, 'height': 360}); errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.add_init_script("window.__msgs=[]; window.ReactNativeWebView={postMessage:(s)=>window.__msgs.push(JSON.parse(s))}")
        await pg.goto('file:///home/claude/badge-app/dist-renderer/renderer.html')
        await pg.wait_for_function("window.__msgs.some(m=>m.type==='ready')", timeout=15000)
        days = [{'name': n, 'category': c} for n, c in FIX['extra']['2026-11-29']] + [{'name': FIX['names'][1][0], 'category': FIX['names'][1][1]}]
        show = {'cmd':'show','date':'2026-11-29','seconds':3,'screens':[{'kind':'intro'}]+[{'kind':'day',**d} for d in days]+[{'kind':'name','name':'Marlo Anderson','title':'Founder, National Day Calendar'},{'kind':'finale','url':'NationalDayCalendar.com'}]}
        await pg.evaluate("j=>window.badge.handle(JSON.stringify(j))", show)
        await pg.wait_for_function("window.__msgs.some(m=>m.type==='preview')")
        print('preview:', await pg.evaluate("window.__msgs.filter(m=>m.type==='preview').pop()"))
        await pg.wait_for_timeout(1200); await pg.screenshot(path='/home/claude/badge-app/tests/renderer-preview.png')
        await pg.evaluate("window.badge.handle(JSON.stringify({cmd:'build',id:'b1'}))")
        await pg.wait_for_function("(()=>{const f=window.__msgs.filter(m=>m.type==='file'&&m.id==='b1'); return f.length && f.length===f[0].parts})()", timeout=120000)
        parts = await pg.evaluate("window.__msgs.filter(m=>m.type==='file'&&m.id==='b1').sort((a,b)=>a.part-b.part)")
        raw = base64.b64decode(''.join(x['data'] for x in parts))
        i=raw.find(b'avih'); us=struct.unpack('<I',raw[i+8:i+12])[0]; n=struct.unpack('<I',raw[i+24:i+28])[0]
        print('build:', parts[0]['kind'], len(raw)//1024, 'KB', 'parts', len(parts), 'frames', n, 'fps', round(1e6/us,1), 'bytes field ok', parts[0]['bytes']==len(raw))
        await pg.evaluate("j=>window.badge.handle(JSON.stringify(j))", {'cmd':'card','date':'2026-11-29','days':days[:2]})
        await pg.wait_for_timeout(300)
        await pg.evaluate("window.badge.handle(JSON.stringify({cmd:'build',id:'c1'}))")
        await pg.wait_for_function("window.__msgs.some(m=>m.type==='file'&&m.id==='c1')", timeout=30000)
        c = await pg.evaluate("window.__msgs.find(m=>m.type==='file'&&m.id==='c1')")
        img = Image.open(io.BytesIO(base64.b64decode(c['data']))); img.save('/home/claude/badge-app/tests/renderer-card.png')
        print('card:', c['kind'], img.size, c['bytes']//1024, 'KB', '| errors:', errs, [m for m in await pg.evaluate('window.__msgs') if m['type']=='error'])
        await b.close()
asyncio.run(main())
