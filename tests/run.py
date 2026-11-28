import asyncio, json, sys, io, struct
from playwright.async_api import async_playwright
from PIL import Image
APP='file:///home/claude/badge-app/dist/index.html'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width':412,'height':915}, device_scale_factor=2)
        errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.add_init_script(path='/home/claude/badge-app/tests/fake-badge.js')
        # Stand-in NDC API with made-up observances (no real data in this repo).
        await pg.add_init_script(script='''
          localStorage.setItem('ndc-api-key','test-key'); window.__apiCalls=[];
          const realFetch = window.fetch;
          window.fetch = async (url, opts) => {
            if (String(url).includes('/date/')) {
              window.__apiCalls.push({url:String(url), key:(opts&&opts.headers||{})['X-API-Key']});
              const day = String(url).split('/date/')[1];
              const obs = [
                {name:'Test Day One', type:'National Day', category:'Food & Drink', date:day},
                {name:'Test Day Two', type:'National Day', category:'Pop Culture & Lifestyle', date:day},
                {name:'Test Day Three', type:'National Day', category:'Awareness', date:day},
                {name:'Test Month', type:'National Month', category:'General', date:null},
              ];
              return new Response(JSON.stringify({date:day,count:obs.length,observances:obs}),{status:200,headers:{'content-type':'application/json'}});
            }
            return realFetch(url, opts);
          };''')
        await pg.goto(APP)
        await pg.screenshot(path='/home/claude/badge-app/tests/shot-empty.png')
        async def send(label):
            await pg.click('#send')
            await pg.wait_for_function("document.querySelector('#status').dataset.kind==='ok' || document.querySelector('#status').dataset.kind==='err'", timeout=60000)
            st = await pg.text_content('#status'); S = await pg.evaluate('({...window.__badge, received: window.__badge.received ? Array.from(window.__badge.received) : null})')
            data = bytes(S['received'] or [])
            print(f"[{label}] status={st!r} size={len(data)} meta={S['meta']} path={S['pathResp']!r} closeAcked={S['closeAcked']} crcFails={S['chunkCrcFails']} errors={S['errors']} pickerCalls={S['pickerCalls']} connected={S['connected']} uploads={S['uploads']}")
            return st, data, S
        # Today card (default tab)
        await pg.wait_for_timeout(500)
        print('api calls:', await pg.evaluate('window.__apiCalls'))
        print('today list:', await pg.locator('.day').count(), 'checked:', await pg.locator('.day input:checked').count())
        await pg.screenshot(path='/home/claude/badge-app/tests/shot-today.png')
        st, data, S = await send('today')
        assert data[:2]==b'\xff\xd8' and not S['errors']
        Image.open(io.BytesIO(data)).save('/home/claude/badge-app/tests/recv-today.png')
        for theme in ['white','night']:
            await pg.click(f'label:has(input[value={theme}])'); await pg.wait_for_timeout(100)
            await pg.locator('#preview').screenshot(path=f'/home/claude/badge-app/tests/today-{theme}.png')
        await pg.fill('#today-date','2026-11-27'); await pg.dispatch_event('#today-date','change'); await pg.wait_for_timeout(200)
        await pg.click('label:has(input[value=red])')
        await pg.locator('#preview').screenshot(path='/home/claude/badge-app/tests/today-1127.png')
        await pg.click('#today-shuffle'); await pg.wait_for_timeout(100)
        await pg.locator('#preview').screenshot(path='/home/claude/badge-app/tests/today-1127b.png')
        # Photo
        await pg.click('.tab[data-mode=photo]')
        await pg.set_input_files('#photo-file', 'photo.jpg'); await pg.wait_for_timeout(300)
        await pg.screenshot(path='/home/claude/badge-app/tests/shot-photo.png')
        st, data, S = await send('photo')
        im = Image.open(io.BytesIO(data)); print('  jpeg decodes:', im.size, im.mode, 'starts', data[:2].hex())
        assert data[:2]==b'\xff\xd8' and im.size==(368,368) and S['pathResp'].endswith('.jpg') and S['closeAcked'] and not S['errors'] and not S['connected']
        # second photo send reuses badge
        await pg.evaluate("window.__badge.closeAcked=false")
        st, data, S = await send('photo again'); assert S['pickerCalls']==1 and S['uploads']==3
        # GIF
        await pg.click('.tab[data-mode=gif]'); await pg.set_input_files('#gif-file', 'anim.gif'); await pg.wait_for_timeout(800)
        await pg.screenshot(path='/home/claude/badge-app/tests/shot-gif.png')
        st, data, S = await send('gif')
        assert data[:4]==b'RIFF' and data[8:12]==b'AVI ' and S['pathResp'].endswith('.avi') and not S['errors']
        n = data.count(b'00dc'); print('  avi frames(chunk tags ~):', n)
        # decode first frame
        i = data.find(b'00dc', data.find(b'movi')); ln = struct.unpack('<I', data[i+4:i+8])[0]; fr = Image.open(io.BytesIO(data[i+8:i+8+ln])); print('  first frame', fr.size)
        # Text still
        await pg.click('.tab[data-mode=text]'); await pg.wait_for_timeout(200)
        await pg.screenshot(path='/home/claude/badge-app/tests/shot-text.png')
        st, data, S = await send('text still'); assert data[:2]==b'\xff\xd8' and not S['errors']
        Image.open(io.BytesIO(data)).save('/home/claude/badge-app/tests/recv-text.png')
        # Text scroll
        await pg.click('label:has(#style-scroll)'); await pg.wait_for_timeout(200)
        st, data, S = await send('text scroll'); assert data[:4]==b'RIFF' and not S['errors']
        # Brightness
        await pg.click('summary:has-text("Badge settings")')
        await pg.fill('#brightness', '40'); await pg.dispatch_event('#brightness','input')
        await pg.wait_for_function("document.querySelector('#status').textContent.includes('Brightness')", timeout=15000)
        print('[brightness]', await pg.text_content('#status'), await pg.evaluate('window.__badge.brightness'))
        print('page errors:', errs)
        await b.close()
asyncio.run(main())
