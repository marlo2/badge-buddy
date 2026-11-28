# Visual check: real National Day cards (local copy of the API data), as the badge receives them.
import asyncio, json, sys, io, struct
from playwright.async_api import async_playwright
from PIL import Image
rows = json.load(open('/tmp/national-days.json'))
dates = sys.argv[1:] or ['2026-11-29','2026-11-30','2026-12-01']
extra = json.load(open('/home/claude/badge-app/tests/fixtures.local.json'))['extra']  # private, not in repo
def frames(avi):
    out=[]; i=avi.find(b'movi')+4; end=avi.find(b'idx1')
    while i < end:
        tag=avi[i:i+4]; ln=struct.unpack('<I',avi[i+4:i+8])[0]
        if tag==b'00dc': out.append(avi[i+8:i+8+ln])
        i+=8+ln+(ln&1)
    return out
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width':412,'height':915})
        await pg.add_init_script(path='fake-badge.js')
        data = {d:[{'name':r[0],'type':'National Day','category':r[3],'date':d} for r in rows if r[1]==d] + [{'name':n,'type':'National Day','category':c,'date':d} for n,c in extra.get(d,[])] for d in dates}
        await pg.add_init_script(script="localStorage.setItem('ndc-api-key','k'); const D=%s; window.fetch=async(u)=>{const d=String(u).split('/date/')[1]; return new Response(JSON.stringify({date:d,count:0,observances:D[d]||[]}),{status:200})};" % json.dumps(data))
        await pg.goto('file:///home/claude/badge-app/dist/index.html'); await pg.wait_for_timeout(1000)
        await pg.fill('#hold','2'); await pg.dispatch_event('#hold','input')
        tiles=[]
        for d in dates:
            await pg.fill('#today-date', d); await pg.dispatch_event('#today-date','change'); await pg.wait_for_timeout(300)
            for cb in await pg.locator('.day input').all():
                if not await cb.is_checked() and await pg.locator('.day input:checked').count() < 8: await cb.check()
            await pg.click('#send')
            await pg.wait_for_function("['ok','err'].includes(document.querySelector('#status').dataset.kind)", timeout=90000)
            raw = bytes(await pg.evaluate('Array.from(window.__badge.received)'))
            fs = frames(raw)[::2] if raw[:4]==b'RIFF' else [raw]
            print(d, len(fs), 'cards', len(raw)//1024, 'KB', await pg.text_content('#status'))
            full = [Image.open(io.BytesIO(f)).convert('RGB') for f in fs]
            for k, im in enumerate(full): im.save(f'/tmp/card-{d}-{k}.png')
            tiles += [Image.open(io.BytesIO(f)).convert('RGB').resize((230,230)) for f in fs]
            await pg.evaluate("window.__badge.received=null")
        cols=6; W=Image.new('RGB',(230*cols, 230*((len(tiles)+cols-1)//cols)),'gray')
        for i,t in enumerate(tiles): W.paste(t,((i%cols)*230,(i//cols)*230))
        W.save('/home/claude/badge-app/tests/cards.png'); await b.close()
asyncio.run(main())
