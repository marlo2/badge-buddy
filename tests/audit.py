# Feature audit: drives every tab and setting against the simulated badge.
# Real National Day names come from a private local file (never committed).
import asyncio, json, struct, io, sys
from playwright.async_api import async_playwright
from PIL import Image

APP = 'file:///home/claude/badge-app/dist/index.html'
FIX = json.load(open('/home/claude/badge-app/tests/fixtures.local.json'))
results = []

def check(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(('PASS ' if ok else 'FAIL ') + name + (f'  [{detail}]' if detail else ''))

def avi_info(raw):
    i = raw.find(b'avih'); us = struct.unpack('<I', raw[i+8:i+12])[0]; n = struct.unpack('<I', raw[i+24:i+28])[0]
    return round(1e6/us, 2), n

async def page(p, opts=None, feed=True, width=412):
    b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = await b.new_page(viewport={'width': width, 'height': 900})
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.add_init_script(script=f'window.__badgeOpts = {json.dumps(opts or {})};')
    await pg.add_init_script(path='/home/claude/badge-app/tests/fake-badge.js')
    # Stand-in for the public celebrations-for-date feed (real names from the private fixture),
    # including the "Birthdays & Events" entry the app must skip. feed=False simulates the
    # browser blocking the request (site not on the API's allowed list).
    days = [{'name': n, 'category': c, 'url': '/celebrations/x', 'hashtags': [], 'notes': None} for n, c in FIX['names']]
    days.append({'name': 'December 2 | Birthdays & Events', 'category': 'Birthdays and Events', 'url': '/celebrations/december-2-birthdays-events', 'hashtags': [], 'notes': None})
    await pg.add_init_script(script=
        "const D=%s; const FEED=%s; window.__apiCalls=0; window.fetch=async(u,o)=>{window.__apiCalls++; if(!FEED) throw new TypeError('Failed to fetch'); const d=new URL(String(u)).searchParams.get('date'); return new Response(JSON.stringify({date:d,days:D,source:'celebrations'}),{status:200})};" % (json.dumps(days), 'true' if feed else 'false'))
    await pg.goto(APP)
    await pg.wait_for_timeout(700)
    return b, pg, errs

async def send(pg, timeout=240000):
    await pg.evaluate("document.querySelector('#status').dataset.kind='idle'")
    await pg.click('#send')
    await pg.wait_for_function("['ok','err'].includes(document.querySelector('#status').dataset.kind) || document.querySelector('#status').textContent==='Cancelled.'", timeout=timeout)
    st = await pg.text_content('#status')
    raw = await pg.evaluate('window.__badge.received ? Array.from(window.__badge.received) : null')
    await pg.evaluate('window.__badge.received = null')
    return st, bytes(raw) if raw else None

async def main():
    async with async_playwright() as p:
        # ── Today ──
        b, pg, errs = await page(p)
        n_days = await pg.locator('.day').count()
        names = await pg.locator('.day span').all_text_contents()
        check('Today: loads National Days from the public feed', n_days == len(FIX['names']), f'{n_days} listed')
        check('Today: skips the Birthdays & Events entry', not any('Birthdays' in x for x in names))
        check('Today: days are picked by default', await pg.locator('.day input:checked').count() >= 2)
        st, raw = await send(pg)
        fps, n = avi_info(raw)
        check('Today: animated show is the default', raw[:4] == b'RIFF' and fps == 3.0, f'{n} frames @ {fps} fps, {len(raw)//1024} KB')
        await pg.fill('#today-secs', '5'); await pg.dispatch_event('#today-secs', 'input')
        st, raw = await send(pg); fps, n2 = avi_info(raw)
        info1 = await pg.inner_text('#today-info')
        check('Today: "Each screen" slider lengthens the show', n2 > n, f'{n} -> {n2} frames')
        await pg.check('#today-name-on'); await pg.fill('#today-name', 'Marlo Anderson'); await pg.fill('#today-title', 'Founder, National Day Calendar')
        await pg.wait_for_timeout(500)
        st, raw = await send(pg); fps, n3 = avi_info(raw)
        info2 = await pg.inner_text('#today-info')
        sc = lambda t: int(t.split(' screens')[0])
        check('Today: "Hello, I’m…" screen adds to the show and still fits', sc(info2) == sc(info1) + 1 and len(raw) <= 900_000 and 'shortened' in info2, f'{info1} → {info2}; {n3} frames, {len(raw)//1024} KB')
        await pg.reload(); await pg.wait_for_timeout(800)
        check('Today: name and settings are remembered', await pg.input_value('#today-name') == 'Marlo Anderson' and await pg.is_checked('#today-name-on'))
        await pg.click('label:has(input[name=tstyle][value=card])')
        st, raw = await send(pg)
        check('Today: "Single card" sends a still card', raw[:2] == b'\xff\xd8', f'{len(raw)//1024} KB')
        for t in ['white', 'night', 'red']:
            await pg.click(f'label:has(input[value={t}])')
        check('Today: single-card looks switch without errors', not errs)
        await pg.click('label:has(input[name=tstyle][value=show])')
        await pg.click('#today-shuffle')
        check('Today: Shuffle works', await pg.locator('.day input:checked').count() >= 1)
        await pg.fill('#today-date', '2027-03-14'); await pg.dispatch_event('#today-date', 'change'); await pg.wait_for_timeout(300)
        calls = await pg.evaluate('window.__apiCalls')
        check('Today: changing date refetches', calls >= 2, f'{calls} API calls')
        await pg.click('#today-reset'); await pg.wait_for_timeout(200)
        import datetime
        check('Today: "Today" button resets date', await pg.input_value('#today-date') == datetime.date.today().isoformat())
        check('Connection: reuses badge without picker (until page reload)', await pg.evaluate('window.__badge.pickerCalls') <= 2, f"picker shown {await pg.evaluate('window.__badge.pickerCalls')}x across one reload")
        # ── Show ──
        await pg.click('.tab[data-mode=show]')
        check('Show: starts with Today + Celebrate', await pg.locator('.scr').count() == 2)
        await pg.click('#show-days'); await pg.wait_for_timeout(300)
        nd = await pg.locator('.scr:has-text("National Day")').count()
        check('Show: pulls picked days from Today tab', nd >= 1, f'{nd} day screens')
        for k in ['name', 'text', 'photo']:
            await pg.click(f'[data-add={k}]')
        await pg.locator('#show-list input[placeholder="Name"]').fill('Marlo Anderson')
        await pg.locator('#show-list input[placeholder="Your text"]').fill('Happy Sunday')
        await pg.locator('.scr input[type=file]').set_input_files('/home/claude/badge-app/tests/photo.jpg')
        await pg.locator('#show-list input[placeholder^="Caption"]').fill('Mandan, ND')
        kinds = lambda: pg.evaluate("[...document.querySelectorAll('.scr b')].map(b=>b.textContent.replace(/^\\d+\\. /,''))")
        before = await kinds()
        last_mid = len(before) - 2  # the Photo screen, just above the finale
        await pg.locator('.scr').nth(last_mid).locator('button[aria-label="Move up"]').click()
        after = await kinds()
        check('Show: reorder works', before != after)
        await pg.locator('.scr').nth(1).locator('button[aria-label="Remove"]').click()
        check('Show: remove works', await pg.locator('.scr').count() == len(before) - 1)
        await pg.wait_for_timeout(600)
        info = await pg.text_content('#show-info')
        st, raw = await send(pg); fps, n = avi_info(raw)
        check('Show: sends under badge limit', raw[:4] == b'RIFF' and len(raw) <= 900_000, f'{info}; {n} frames @ {fps} fps, {len(raw)//1024} KB')
        # ── Photo ──
        await pg.click('.tab[data-mode=photo]')
        await pg.set_input_files('#photo-file', '/home/claude/badge-app/tests/photo.jpg')
        await pg.fill('#zoom', '1.6'); await pg.dispatch_event('#zoom', 'input')
        box = await pg.locator('#preview').bounding_box()
        await pg.mouse.move(box['x'] + 100, box['y'] + 100); await pg.mouse.down(); await pg.mouse.move(box['x'] + 160, box['y'] + 130); await pg.mouse.up()
        st, raw = await send(pg)
        im = Image.open(io.BytesIO(raw))
        check('Photo: zoom/drag then send', im.size == (368, 368), f'{len(raw)//1024} KB')
        await pg.click('#reset')
        check('Photo: reset position', await pg.input_value('#zoom') == '1')
        # ── GIF ──
        await pg.click('.tab[data-mode=gif]')
        await pg.set_input_files('#gif-file', '/home/claude/badge-app/tests/anim.gif'); await pg.wait_for_timeout(600)
        speeds = {}
        for lab in ['Slower', 'Normal', 'Fast']:
            await pg.click(f'label:has(input[name=gspeed]):has-text("{lab}")')
            st, raw = await send(pg); speeds[lab] = avi_info(raw)[0]
        check('GIF: speed setting changes playback rate', speeds['Slower'] < speeds['Normal'] < speeds['Fast'], str(speeds))
        # ── Text ──
        await pg.click('.tab[data-mode=text]')
        st, raw = await send(pg)
        check('Text: still', raw[:2] == b'\xff\xd8')
        await pg.click('label:has(#style-scroll)')
        st, raw = await send(pg)
        check('Text: scrolling', raw[:4] == b'RIFF', f'{len(raw)//1024} KB')
        # ── Settings ──
        await pg.click('summary:has-text("Badge settings")')
        await pg.fill('#brightness', '50'); await pg.dispatch_event('#brightness', 'input')
        await pg.wait_for_function("document.querySelector('#status').textContent.includes('Brightness')", timeout=15000)
        check('Settings: brightness', await pg.evaluate('window.__badge.brightness') == 50)
        log = await pg.text_content('#log')
        check('Activity log records sends', 'Upload took' in log)
        check('No script errors in main run', not errs, '; '.join(errs)[:200])
        await b.close()

        # ── Feed blocked (site not yet allowed by the API) ──
        b, pg, errs = await page(p, feed=False)
        msg = await pg.text_content('#today-list')
        check('Feed blocked: explains it plainly', 'allowed this site' in msg, msg[:90])
        await pg.fill('#today-list .addrow input', FIX['names'][0][0]); await pg.click('#today-list .addrow button')
        await pg.fill('#today-list .addrow input', FIX['names'][1][0]); await pg.click('#today-list .addrow button')
        check('Feed blocked: days can be typed in', await pg.locator('.day input:checked').count() == 2)
        await pg.wait_for_timeout(400)
        st, raw = await send(pg)
        check('Feed blocked: typed days still send as a show', raw is not None and raw[:4] == b'RIFF', st)
        await b.close()

        # ── Failure paths ──
        b, pg, errs = await page(p, {'cancelPicker': True})
        await pg.click('.tab[data-mode=text]'); st, raw = await send(pg)
        check('Error: picker cancelled gives friendly message', 'No badge picked' in st, st)
        await b.close()
        b, pg, errs = await page(p, {'refuse': True})
        await pg.click('.tab[data-mode=text]'); st, raw = await send(pg, 60000)
        check('Error: badge refuses file (memory full)', 'memory' in st.lower() or 'refused' in st.lower(), st)
        await b.close()
        b, pg, errs = await page(p, {'slow': True})
        await pg.click('.tab[data-mode=gif]'); await pg.set_input_files('#gif-file', '/home/claude/badge-app/tests/anim.gif'); await pg.wait_for_timeout(500)
        await pg.click('#send')
        await pg.wait_for_function("document.querySelector('#status').textContent.includes('%')", timeout=60000)
        await pg.click('#cancel')
        await pg.wait_for_function("!document.querySelector('#send').disabled", timeout=60000)
        st = await pg.text_content('#status')
        check('Cancel mid-send', 'Cancel' in st, st)
        await pg.evaluate('window.__badgeOpts = {}'); await pg.click('.tab[data-mode=text]')
        st, raw = await send(pg)
        check('Send works again after cancel', raw is not None and 'Done' in st, st)
        await b.close()
        b, pg, errs = await page(p, {'noBluetooth': True})
        check('No-Bluetooth browser shows warning', await pg.is_visible('#nobt'))
        await b.close()
        # ── Small screen ──
        for w in (360, 320):
            b, pg, errs = await page(p, width=w)
            for tab in ['today', 'show', 'photo', 'gif', 'text']:
                await pg.click(f'.tab[data-mode={tab}]')
                sw = await pg.evaluate('document.documentElement.scrollWidth')
                if sw > w: check(f'Layout {w}px: {tab} tab fits', False, f'scrollWidth {sw}'); break
            else: check(f'Layout {w}px: all tabs fit without sideways scroll', True)
            await pg.click('.tab[data-mode=show]')
            await pg.screenshot(path=f'/home/claude/badge-app/tests/audit-{w}.png', full_page=True)
            await b.close()
    fails = [r for r in results if not r[1]]
    print(f'\n{len(results) - len(fails)}/{len(results)} passed')

asyncio.run(main())
