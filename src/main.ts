import './polyfill'
import '@fontsource/bebas-neue/latin-400.css'
import '@fontsource/playfair-display/latin-700-italic.css'
import {
  connectE87,
  disconnectE87,
  writeFileE87,
  setBrightnessE87,
  type E87Connection,
} from './lib/e87-protocol'
import {
  SIZE,
  type View,
  newCanvas,
  drawCover,
  canvasToJpeg,
  framesToAvi,
  MAX_GIF_BYTES,
  decodeGif,
  fpsFor,
  renderStillText,
  renderScrollFrames,
  type GifFrames,
} from './media'
import { fetchNationalDays, pickDays, FeedBlocked, type NationalDay } from './days'
import { renderToday, loadFonts, loadArt, THEMES } from './today'
import { buildShow, fittedSeconds, SHOW_FPS, type Screen } from './show'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

// ── State ─────────────────────────────────────────────────

type Mode = 'today' | 'show' | 'photo' | 'gif' | 'text'
let mode: Mode = 'today'
let conn: E87Connection | null = null
let knownDevice: BluetoothDevice | undefined
let busy = false
let cancel = false

let photo: ImageBitmap | null = null
let gif: GifFrames | null = null
let gifSpeed = 1 // playback multiplier for the GIF tab
const view: View = { zoom: 1, panX: 0, panY: 0, bg: '#000000' }

let textFrames: HTMLCanvasElement[] = []

// Today card state
let todayDate = new Date()
let todayAll: NationalDay[] = []
let todayChosen: string[] = []
let todaySeed = 0
let todayTheme = THEMES[0]
let todayCard: HTMLCanvasElement | null = null
// Show builder state
let show: Screen[] = [{ kind: 'intro' }, { kind: 'finale', url: 'NationalDayCalendar.com' }]
let showSeconds = 3
let showFrames: HTMLCanvasElement[] = []
let showTimer: number | null = null

// Today: an animated show (date, a screen per National Day, optional name
// screen, Celebrate Every Day) or a single still card. Choices are remembered.
const pref = (k: string, v?: string): string => {
  try {
    if (v !== undefined) localStorage.setItem(`today.${k}`, v)
    return localStorage.getItem(`today.${k}`) ?? ''
  } catch {
    return ''
  }
}
let todayStyle: 'show' | 'card' = pref('style') === 'card' ? 'card' : 'show'
let todaySecs = Number(pref('secs')) || 3
let todayNameOn = pref('nameOn') === '1'
let todayName = pref('name')
let todayTitle = pref('title')
const maxChosen = () => (todayStyle === 'show' ? 8 : 3)
const defaultPick = () => pickDays(todayAll, todayStyle === 'show' ? 4 : 2, todaySeed).map((x) => x.name)

function todayScreens(): Screen[] {
  const chosen = todayAll.filter((d) => todayChosen.includes(d.name))
  const list: Screen[] = [{ kind: 'intro' }, ...chosen.map((d) => ({ kind: 'day' as const, name: d.name, category: d.category }))]
  if (todayNameOn && todayName.trim()) list.push({ kind: 'name', name: todayName.trim(), title: todayTitle.trim() })
  list.push({ kind: 'finale', url: 'NationalDayCalendar.com' })
  return list
}

function todayCards(): HTMLCanvasElement[] {
  const chosen = todayAll.filter((d) => todayChosen.includes(d.name))
  if (todayStyle === 'show') {
    const screens = todayScreens()
    const frames = buildShow(screens, todaySecs, { date: todayDate, dayCount: chosen.length })
    const fit = fittedSeconds(screens.length, todaySecs)
    $('today-info').textContent =
      `${screens.length} screens · ${Math.round(frames.length / SHOW_FPS)} second loop` +
      (fit < todaySecs ? ` · shortened to ${fit} s per screen to fit the badge` : '')
    return frames
  }
  $('today-info').textContent = ''
  return [renderToday(todayDate, chosen, todayTheme)]
}
let animTimer: number | null = null

const preview = $<HTMLCanvasElement>('preview')
preview.width = SIZE
preview.height = SIZE
const pctx = preview.getContext('2d')!

// ── Logging & status ─────────────────────────────────────

const logEl = $<HTMLPreElement>('log')
function log(msg: string): void {
  const t = new Date().toLocaleTimeString()
  logEl.textContent += `[${t}] ${msg}\n`
  const lines = logEl.textContent!.split('\n')
  if (lines.length > 400) logEl.textContent = lines.slice(-400).join('\n')
}

function setStatus(msg: string, kind: 'idle' | 'work' | 'ok' | 'err' = 'idle'): void {
  const el = $('status')
  el.textContent = msg
  el.dataset.kind = kind
}

function setConnected(on: boolean): void {
  const pill = $('conn-pill')
  pill.textContent = on ? 'Connected' : knownDevice ? 'Badge remembered' : 'Not connected'
  pill.dataset.on = on ? '1' : '0'
}

function setBusy(on: boolean): void {
  busy = on
  $<HTMLButtonElement>('send').disabled = on
  $<HTMLButtonElement>('send').textContent = on ? 'Sending…' : 'Send to badge'
  $('cancel').hidden = !on
  document.body.classList.toggle('busy', on)
}

function setProgress(pct: number | null): void {
  const bar = $('progress')
  bar.hidden = pct === null
  ;($('progress-fill') as HTMLElement).style.width = `${pct ?? 0}%`
}

// ── Bluetooth ─────────────────────────────────────────────

async function ensureConnected(): Promise<E87Connection> {
  if (conn?.server?.connected) return conn
  if (!('bluetooth' in navigator)) {
    throw new Error('This browser has no Bluetooth access. Open this page in Chrome on Android.')
  }
  setStatus(knownDevice ? 'Reconnecting to your badge…' : 'Pick your badge (E87) from the list…', 'work')
  let c: E87Connection
  try {
    c = await connectE87(log, knownDevice)
  } catch (e) {
    // A remembered badge may have gone to sleep: fall back to the picker once.
    if (!knownDevice) throw e
    log(`Reconnect failed (${(e as Error).message}); showing the picker.`)
    knownDevice = undefined
    c = await connectE87(log)
  }
  knownDevice = c.device
  conn = c
  c.device.addEventListener(
    'gattserverdisconnected',
    () => {
      if (conn === c) {
        conn = null
        setConnected(false)
      }
    },
    { once: true },
  )
  setConnected(true)
  const bat = c.batteryLevel
  $('battery').textContent = bat != null ? `🔋 ${bat}%` : ''
  return c
}

async function hangUp(): Promise<void> {
  if (!conn) return
  const c = conn
  conn = null
  try {
    await disconnectE87(c, log)
  } catch {
    /* already gone */
  }
  setConnected(false)
}

// ── Preview rendering ─────────────────────────────────────

function stopAnim(): void {
  if (animTimer !== null) {
    clearTimeout(animTimer)
    animTimer = null
  }
}

function drawPlaceholder(msg: string): void {
  pctx.fillStyle = '#111'
  pctx.fillRect(0, 0, SIZE, SIZE)
  pctx.fillStyle = '#8a8f98'
  pctx.font = '600 22px system-ui, sans-serif'
  pctx.textAlign = 'center'
  pctx.textBaseline = 'middle'
  pctx.fillText(msg, SIZE / 2, SIZE / 2)
}

function playFrames(draw: (i: number) => void, count: number, delays: (i: number) => number): void {
  stopAnim()
  let i = 0
  const tick = () => {
    draw(i)
    const d = delays(i)
    i = (i + 1) % count
    animTimer = window.setTimeout(tick, d)
  }
  tick()
}

function render(): void {
  stopAnim()
  if (mode === 'show') {
    showFrames = buildShow(show, showSeconds, { date: todayDate, dayCount: show.filter((x) => x.kind === 'day').length })
    const f = showFrames
    if (!f.length) return drawPlaceholder('Add a screen')
    playFrames((i) => pctx.drawImage(f[i], 0, 0), f.length, () => 1000 / SHOW_FPS)
    showInfo()
    return
  }
  if (mode === 'today') {
    const cards = todayCards()
    todayCard = cards[0]
    if (cards.length === 1) pctx.drawImage(cards[0], 0, 0)
    else playFrames((i) => pctx.drawImage(cards[i], 0, 0), cards.length, () => 1000 / SHOW_FPS)
    return
  }
  if (mode === 'photo') {
    if (!photo) return drawPlaceholder('Choose a photo')
    drawCover(pctx, photo, photo.width, photo.height, view)
  } else if (mode === 'gif') {
    if (!gif) return drawPlaceholder('Choose a GIF')
    const g = gif
    playFrames(
      (i) => drawCover(pctx, g.frames[i].image, g.width, g.height, view),
      g.frames.length,
      (i) => g.frames[i].durationMs / gifSpeed,
    )
  } else {
    const opts = textOpts()
    if (!opts.text.trim()) {
      textFrames = []
      return drawPlaceholder('Type something')
    }
    if (textStyle() === 'still') {
      textFrames = [renderStillText(opts)]
      pctx.drawImage(textFrames[0], 0, 0)
    } else {
      textFrames = renderScrollFrames(opts)
      const f = textFrames
      playFrames((i) => pctx.drawImage(f[i], 0, 0), f.length, () => 1000 / 12)
    }
  }
}

// ── Inputs ────────────────────────────────────────────────

function textOpts() {
  return {
    text: $<HTMLTextAreaElement>('text').value,
    color: $<HTMLInputElement>('text-color').value,
    bg: $<HTMLInputElement>('text-bg').value,
    font: $<HTMLSelectElement>('font').value,
  }
}
function textStyle(): 'still' | 'scroll' {
  return ($<HTMLInputElement>('style-scroll').checked ? 'scroll' : 'still')
}

function resetView(): void {
  view.zoom = 1
  view.panX = 0
  view.panY = 0
  $<HTMLInputElement>('zoom').value = '1'
}

function setMode(m: Mode): void {
  mode = m
  document.querySelectorAll<HTMLButtonElement>('.tab').forEach((b) => {
    b.setAttribute('aria-selected', String(b.dataset.mode === m))
  })
  document.querySelectorAll<HTMLElement>('.panel').forEach((p) => {
    p.hidden = p.dataset.mode !== m
  })
  $('framing').hidden = m === 'text' || m === 'today' || m === 'show'
  if (m === 'show') drawShowList()
  render()
}

document.querySelectorAll<HTMLButtonElement>('.tab').forEach((b) => {
  b.addEventListener('click', () => setMode(b.dataset.mode as Mode))
})

$<HTMLInputElement>('photo-file').addEventListener('change', async (e) => {
  const f = (e.target as HTMLInputElement).files?.[0]
  if (!f) return
  try {
    photo?.close()
    photo = await createImageBitmap(f)
    resetView()
    render()
    setStatus('Drag to position, then tap Send.', 'idle')
  } catch {
    setStatus('Could not open that photo. Try a JPG or PNG.', 'err')
  }
})

$<HTMLInputElement>('gif-file').addEventListener('change', async (e) => {
  const f = (e.target as HTMLInputElement).files?.[0]
  if (!f) return
  setStatus('Reading GIF…', 'work')
  try {
    gif = await decodeGif(f)
    resetView()
    render()
    setStatus(`GIF ready: ${gif.frames.length} frames. Tap Send.`, 'idle')
  } catch (err) {
    setStatus((err as Error).message || 'Could not read that GIF.', 'err')
  }
})

$<HTMLInputElement>('zoom').addEventListener('input', (e) => {
  view.zoom = Number((e.target as HTMLInputElement).value)
  if (mode === 'photo') render()
})
$<HTMLInputElement>('bg').addEventListener('input', (e) => {
  view.bg = (e.target as HTMLInputElement).value
  if (mode === 'photo') render()
})
$('reset').addEventListener('click', () => {
  resetView()
  render()
})

for (const id of ['text', 'text-color', 'text-bg', 'font', 'style-still', 'style-scroll']) {
  $(id).addEventListener('input', () => mode === 'text' && render())
}

// Drag to pan (pointer events cover touch and mouse).
let drag: { x: number; y: number; px: number; py: number } | null = null
preview.addEventListener('pointerdown', (e) => {
  if (mode === 'text') return
  preview.setPointerCapture(e.pointerId)
  drag = { x: e.clientX, y: e.clientY, px: view.panX, py: view.panY }
})
preview.addEventListener('pointermove', (e) => {
  if (!drag) return
  const k = SIZE / preview.getBoundingClientRect().width
  view.panX = drag.px + (e.clientX - drag.x) * k
  view.panY = drag.py + (e.clientY - drag.y) * k
  if (mode === 'photo') render()
})
const endDrag = () => {
  if (drag && mode === 'gif') render()
  drag = null
}
preview.addEventListener('pointerup', endDrag)
preview.addEventListener('pointercancel', endDrag)

// ── Build payload ─────────────────────────────────────────

async function buildPayload(): Promise<{ bytes: Uint8Array; kind: 'image' | 'video'; label: string }> {
  if (mode === 'show') {
    if (!show.length) throw new Error('Add at least one screen.')
    const frames = buildShow(show, showSeconds, { date: todayDate, dayCount: show.filter((x) => x.kind === 'day').length })
    const { avi } = await framesToAvi(frames, SHOW_FPS, (m) => setStatus(m, 'work'), MAX_GIF_BYTES)
    return { bytes: avi, kind: 'video', label: `show (${show.length} screens)` }
  }
  if (mode === 'today') {
    if (!todayChosen.length) throw new Error('Pick at least one National Day.')
    const cards = todayCards()
    if (cards.length === 1) return { bytes: canvasToJpeg(cards[0], 0.9), kind: 'image', label: 'today’s card' }
    const { avi } = await framesToAvi(cards, SHOW_FPS, (m) => setStatus(m, 'work'), MAX_GIF_BYTES)
    return { bytes: avi, kind: 'video', label: `today’s show (${todayChosen.length} National Day${todayChosen.length === 1 ? '' : 's'})` }
  }
  if (mode === 'photo') {
    if (!photo) throw new Error('Choose a photo first.')
    const c = newCanvas()
    drawCover(c.getContext('2d')!, photo, photo.width, photo.height, view)
    return { bytes: canvasToJpeg(c, 0.88), kind: 'image', label: 'photo' }
  }
  if (mode === 'gif') {
    if (!gif) throw new Error('Choose a GIF first.')
    const baseFps = fpsFor(gif.frames)
    const fps = baseFps
    // Repeat slow frames so each stays up as long as the GIF says (the AVI runs at one fixed rate).
    const frames = gif.frames.flatMap((f) => {
      const c = newCanvas()
      drawCover(c.getContext('2d')!, f.image, gif!.width, gif!.height, view)
      const hold = Math.max(1, Math.round((f.durationMs * fps) / 1000))
      return Array(hold).fill(c) as HTMLCanvasElement[]
    })
    // Speed only changes the playback rate, so the file size stays the same.
    const outFps = Math.max(1, Math.round(baseFps * gifSpeed))
    log(`GIF: ${frames.length} frames at ${outFps} fps (${(frames.length / outFps).toFixed(1)} s loop)`)
    const { avi } = await framesToAvi(frames, outFps, (m) => setStatus(m, 'work'), MAX_GIF_BYTES)
    return { bytes: avi, kind: 'video', label: 'GIF' }
  }
  if (!textFrames.length) throw new Error('Type something first.')
  if (textFrames.length === 1) return { bytes: canvasToJpeg(textFrames[0], 0.9), kind: 'image', label: 'text' }
  const { avi } = await framesToAvi(textFrames, 12, (m) => setStatus(m, 'work'))
  return { bytes: avi, kind: 'video', label: 'scrolling text' }
}

const kb = (n: number) => `${Math.round(n / 1024)} KB`

$('send').addEventListener('click', async () => {
  if (busy) return
  cancel = false
  setBusy(true)
  setProgress(null)
  try {
    setStatus('Preparing…', 'work')
    const { bytes, kind, label } = await buildPayload()
    log(`Payload: ${label}, ${kb(bytes.length)}`)
    const c = await ensureConnected()
    setStatus(`Sending ${label} (${kb(bytes.length)})…`, 'work')
    setProgress(0)
    const started = Date.now()
    await writeFileE87({
      conn: c,
      payload: bytes,
      uploadMode: kind,
      deviceLanguage: 'en',
      interChunkDelayMs: 0,
      cancelRequested: () => cancel,
      log,
      onProgress: (sent, total) => {
        const pct = Math.min(100, Math.round((sent / total) * 100))
        setProgress(pct)
        setStatus(`Sending ${label}… ${pct}%`, 'work')
      },
    })
    setProgress(100)
    log(`Upload took ${((Date.now() - started) / 1000).toFixed(1)} s`)
    // The badge only switches to the new picture once the link drops.
    await hangUp()
    setStatus('Done! Press the badge’s Bluetooth button once to show it.', 'ok')
  } catch (err) {
    const msg = (err as Error).message || String(err)
    log(`Error: ${msg}`)
    if (/TOO_BIG/.test(msg)) setStatus('That’s too long for the badge’s memory. Turn off a screen or two, or shorten each screen, then try again.', 'err')
    else if (/User cancelled|chooser/i.test(msg)) setStatus('No badge picked. Press the badge’s Bluetooth button and try again.', 'err')
    else if (/cancelled/i.test(msg)) setStatus('Cancelled.', 'idle')
    else if (/BADGE_REFUSED|error status|upload error/i.test(msg)) setStatus('The badge turned the file down. Its memory is probably full: delete a few old pictures in ZRun, then try again.', 'err')
    else if (/initial window ACK/i.test(msg)) setStatus('The badge connected but didn’t start the transfer. Turn the badge off and on, and if it happens again, delete a few old pictures in ZRun (its memory may be full).', 'err')
    else setStatus(`Didn’t work: ${msg}. Make sure ZRun is closed and the badge is in pairing mode, then try again.`, 'err')
    await hangUp()
  } finally {
    setBusy(false)
    setTimeout(() => setProgress(null), 1500)
  }
})

$('cancel').addEventListener('click', () => {
  cancel = true
})

// Brightness: connect, apply, then let go so the badge leaves its BT screen.
let brightTimer: number | null = null
$<HTMLInputElement>('brightness').addEventListener('input', (e) => {
  const level = Number((e.target as HTMLInputElement).value)
  $('brightness-val').textContent = `${level}%`
  if (brightTimer) clearTimeout(brightTimer)
  brightTimer = window.setTimeout(async () => {
    if (busy) return
    setBusy(true)
    try {
      const c = await ensureConnected()
      await setBrightnessE87(c, level, log)
      await hangUp()
      setStatus(`Brightness set to ${level}%.`, 'ok')
    } catch (err) {
      setStatus(`Couldn’t set brightness: ${(err as Error).message}`, 'err')
      await hangUp()
    } finally {
      setBusy(false)
    }
  }, 600)
})

// ── Today panel ───────────────────────────────────────────

const dateInput = $<HTMLInputElement>('today-date')
const localIso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

let loadToken = 0
async function loadDay(d: Date): Promise<void> {
  const token = ++loadToken
  todayDate = d
  dateInput.value = localIso(d)
  todaySeed = 0
  todayAll = []
  todayChosen = []
  listMessage('Loading National Days…')
  if (mode === 'today') render()
  try {
    const days = await fetchNationalDays(d)
    if (token !== loadToken) return
    todayAll = days
    todayChosen = defaultPick()
    drawDayList()
    drawAddRow()
  } catch (err) {
    if (token !== loadToken) return
    if (err instanceof FeedBlocked && err.message === 'blocked')
      listMessage('Today’s National Days can’t load here yet: the National Day Calendar API hasn’t allowed this site. Type the day’s National Days below in the meantime.')
    else listMessage((err as Error).message)
  }
  drawAddRow()
  if (mode === 'today') render()
}

function listMessage(msg: string): void {
  const list = $('today-list')
  list.innerHTML = ''
  const p = document.createElement('p')
  p.className = 'sub'
  p.textContent = msg
  list.append(p)
}

function drawDayList(): void {
  const list = $('today-list')
  list.innerHTML = ''
  if (!todayAll.length) {
    listMessage('No National Days found for this date.')
    return
  }
  for (const d of todayAll) {
    const row = document.createElement('label')
    row.className = 'day'
    const cb = document.createElement('input')
    cb.type = 'checkbox'
    cb.checked = todayChosen.includes(d.name)
    cb.addEventListener('change', () => {
      if (cb.checked) {
        if (todayChosen.length >= maxChosen()) {
          cb.checked = false
          setStatus(todayStyle === 'show' ? 'Up to 8 National Days in a show. Uncheck one first.' : 'Up to 3 fit on one card. Uncheck one first.', 'idle')
          return
        }
        todayChosen.push(d.name)
      } else todayChosen = todayChosen.filter((n) => n !== d.name)
      render()
    })
    const name = document.createElement('span')
    name.textContent = d.name
    row.append(cb, name)
    list.append(row)
  }
}

dateInput.addEventListener('change', () => {
  const [y, m, d] = dateInput.value.split('-').map(Number)
  if (y) loadDay(new Date(y, m - 1, d))
})
$('today-shuffle').addEventListener('click', () => {
  todaySeed++
  todayChosen = defaultPick()
  drawDayList()
  render()
})
$('today-reset').addEventListener('click', () => loadDay(new Date()))
document.querySelectorAll<HTMLInputElement>('input[name=theme]').forEach((r) => {
  r.addEventListener('change', () => {
    todayTheme = THEMES.find((t) => t.id === r.value) ?? THEMES[0]
    render()
  })
})

// Typing a National Day by hand (used while the feed is unavailable, or to add one).
function drawAddRow(): void {
  const list = $('today-list')
  const row = document.createElement('div')
  row.className = 'addrow'
  const inp = document.createElement('input')
  inp.type = 'text'
  inp.className = 'txt'
  inp.placeholder = 'Type a National Day'
  inp.maxLength = 60
  const btn = document.createElement('button')
  btn.className = 'mini wide'
  btn.textContent = 'Add'
  const add = () => {
    const name = inp.value.trim()
    if (!name || todayAll.some((d) => d.name === name)) return
    if (!todayAll.length) list.innerHTML = ''
    todayAll.push({ name, category: '', manual: true })
    if (todayChosen.length < maxChosen()) todayChosen.push(name)
    drawDayList()
    drawAddRow()
    render()
  }
  btn.addEventListener('click', add)
  inp.addEventListener('keydown', (e) => e.key === 'Enter' && add())
  row.append(inp, btn)
  list.append(row)
}

document.querySelectorAll<HTMLInputElement>('input[name=tstyle]').forEach((r) => {
  r.checked = r.value === todayStyle
  r.addEventListener('change', () => {
    todayStyle = r.value === 'card' ? 'card' : 'show'
    pref('style', todayStyle)
    syncTodayControls()
    todayChosen = defaultPick()
    drawDayList()
    drawAddRow()
    render()
  })
})
function syncTodayControls(): void {
  $('secs-row').hidden = todayStyle !== 'show'
  $('name-row').hidden = todayStyle !== 'show'
  $('name-fields').hidden = todayStyle !== 'show' || !todayNameOn
  $('look-row').hidden = todayStyle !== 'card'
}
const secsInput = $<HTMLInputElement>('today-secs')
secsInput.value = String(todaySecs)
$('today-secs-val').textContent = `${todaySecs} s`
secsInput.addEventListener('input', () => {
  todaySecs = Number(secsInput.value)
  pref('secs', String(todaySecs))
  $('today-secs-val').textContent = `${todaySecs} s`
  if (mode === 'today') render()
})
const nameOn = $<HTMLInputElement>('today-name-on')
nameOn.checked = todayNameOn
nameOn.addEventListener('change', () => {
  todayNameOn = nameOn.checked
  pref('nameOn', todayNameOn ? '1' : '0')
  syncTodayControls()
  if (mode === 'today') render()
})
let nameTimer: number | null = null
for (const [id, set] of [['today-name', (v: string) => { todayName = v; pref('name', v) }], ['today-title', (v: string) => { todayTitle = v; pref('title', v) }]] as const) {
  const el = $<HTMLInputElement>(id)
  el.value = id === 'today-name' ? todayName : todayTitle
  el.addEventListener('input', () => {
    set(el.value)
    if (nameTimer) clearTimeout(nameTimer)
    nameTimer = window.setTimeout(() => mode === 'today' && render(), 350)
  })
}
syncTodayControls()

document.querySelectorAll<HTMLInputElement>('input[name=gspeed]').forEach((r) => {
  r.addEventListener('change', () => {
    gifSpeed = Number(r.value)
    if (mode === 'gif') render()
  })
})

// ── Show builder ──────────────────────────────────────────

const LABELS: Record<Screen['kind'], string> = {
  intro: 'Today (date)', day: 'National Day', name: 'Name', photo: 'Photo', text: 'Text', finale: 'Celebrate Every Day',
}

function showInfo(): void {
  const secs = showFrames.length / SHOW_FPS
  $('show-info').textContent = `${show.length} screen${show.length === 1 ? '' : 's'} · ${secs.toFixed(0)} second loop · date from the Today tab (${todayDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })})`
}

let showRerender: number | null = null
function showChanged(): void {
  if (showRerender) clearTimeout(showRerender)
  showRerender = window.setTimeout(() => mode === 'show' && render(), 350)
}

function field(placeholder: string, value: string, onInput: (v: string) => void, max = 40): HTMLInputElement {
  const el = document.createElement('input')
  el.type = 'text'
  el.className = 'txt'
  el.placeholder = placeholder
  el.value = value
  el.maxLength = max
  el.addEventListener('input', () => {
    onInput(el.value)
    showChanged()
  })
  return el
}

function drawShowList(): void {
  const list = $('show-list')
  list.innerHTML = ''
  show.forEach((sc, i) => {
    const row = document.createElement('div')
    row.className = 'scr'
    const head = document.createElement('div')
    head.className = 'scr-head'
    const title = document.createElement('b')
    title.textContent = `${i + 1}. ${LABELS[sc.kind]}`
    head.append(title)
    const mkBtn = (label: string, aria: string, fn: () => void, disabled = false) => {
      const b = document.createElement('button')
      b.className = 'mini'
      b.textContent = label
      b.setAttribute('aria-label', aria)
      b.disabled = disabled
      b.addEventListener('click', () => {
        fn()
        drawShowList()
        render()
      })
      head.append(b)
    }
    mkBtn('↑', 'Move up', () => { [show[i - 1], show[i]] = [show[i], show[i - 1]] }, i === 0)
    mkBtn('↓', 'Move down', () => { [show[i + 1], show[i]] = [show[i], show[i + 1]] }, i === show.length - 1)
    mkBtn('✕', 'Remove', () => { show.splice(i, 1) })
    row.append(head)
    if (sc.kind === 'day') row.append(field('National Day name', sc.name, (v) => (sc.name = v), 60))
    if (sc.kind === 'name') {
      row.append(field('Name', sc.name, (v) => (sc.name = v), 30))
      row.append(field('Title or tagline (optional)', sc.title, (v) => (sc.title = v), 40))
    }
    if (sc.kind === 'text') row.append(field('Your text', sc.text, (v) => (sc.text = v), 50))
    if (sc.kind === 'finale') row.append(field('Website line (optional)', sc.url, (v) => (sc.url = v), 30))
    if (sc.kind === 'photo') {
      const lab = document.createElement('label')
      lab.className = 'file small'
      lab.textContent = sc.image ? '📷 Change photo' : '📷 Choose photo'
      const inp = document.createElement('input')
      inp.type = 'file'
      inp.accept = 'image/*'
      inp.addEventListener('change', async () => {
        const f = inp.files?.[0]
        if (!f) return
        try {
          sc.image = await createImageBitmap(f)
          lab.firstChild!.textContent = '📷 Change photo'
          render()
        } catch {
          setStatus('Could not open that photo.', 'err')
        }
      })
      lab.append(inp)
      row.append(lab, field('Caption (optional)', sc.caption, (v) => (sc.caption = v), 30))
    }
    list.append(row)
  })
}

function addScreen(sc: Screen): void {
  // New screens go before the finale, if there is one at the end.
  const at = show.length && show[show.length - 1].kind === 'finale' ? show.length - 1 : show.length
  show.splice(at, 0, sc)
  drawShowList()
  render()
}

document.querySelectorAll<HTMLButtonElement>('[data-add]').forEach((b) => {
  b.addEventListener('click', () => {
    const k = b.dataset.add as Screen['kind']
    if (k === 'intro') { show.unshift({ kind: 'intro' }); drawShowList(); render(); return }
    if (k === 'finale') { show.push({ kind: 'finale', url: 'NationalDayCalendar.com' }); drawShowList(); render(); return }
    if (k === 'day') addScreen({ kind: 'day', name: '', category: '' })
    if (k === 'name') addScreen({ kind: 'name', name: '', title: '' })
    if (k === 'photo') addScreen({ kind: 'photo', image: null, caption: '' })
    if (k === 'text') addScreen({ kind: 'text', text: '' })
  })
})

$('show-days').addEventListener('click', () => {
  const chosen = todayAll.filter((d) => todayChosen.includes(d.name))
  if (!chosen.length) {
    setStatus('Pick National Days on the Today tab first, or add them here by name.', 'idle')
    return
  }
  show = show.filter((x) => x.kind !== 'day')
  const firstMid = show.findIndex((x) => x.kind !== 'intro')
  const at = firstMid < 0 ? show.length : firstMid
  show.splice(at, 0, ...chosen.map((d) => ({ kind: 'day' as const, name: d.name, category: d.category })))
  drawShowList()
  render()
})

$<HTMLInputElement>('show-secs').addEventListener('input', (e) => {
  showSeconds = Number((e.target as HTMLInputElement).value)
  $('show-secs-val').textContent = `${showSeconds} s`
  showChanged()
})

// ── Boot ──────────────────────────────────────────────────

const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true
if (!('bluetooth' in navigator)) {
  $('nobt').hidden = false
  if (isIOS) {
    $('nobt-msg').innerHTML =
      'iPhone and iPad browsers can’t talk to Bluetooth badges (Apple blocks it). Open this page in the free <b>Bluefy</b> browser app to send from your iPhone, or use Chrome on Android.'
  }
}

// ── Install (home-screen app) ─────────────────────────────

let installEvent: (Event & { prompt: () => Promise<void>; userChoice: Promise<unknown> }) | null = null
const dismissed = () => { try { return localStorage.getItem('install-dismissed') === '1' } catch { return false } }
const dismiss = (id: string) => () => {
  $(id).hidden = true
  try { localStorage.setItem('install-dismissed', '1') } catch { /* private mode */ }
}
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  installEvent = e as typeof installEvent
  if (!dismissed()) $('install').hidden = false
})
window.addEventListener('appinstalled', () => {
  $('install').hidden = true
  setStatus('Installed! Badge Buddy is on your home screen.', 'ok')
})
$('install-btn').addEventListener('click', async () => {
  if (!installEvent) return
  await installEvent.prompt()
  await installEvent.userChoice
  installEvent = null
  $('install').hidden = true
})
$('install-x').addEventListener('click', dismiss('install'))
$('ios-x').addEventListener('click', dismiss('ios-install'))
if (isIOS && !standalone && !dismissed()) $('ios-install').hidden = false

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(() => { /* offline support is optional */ })
}
setConnected(false)
loadDay(new Date())
setMode('today')
setStatus('Pick what to show, then tap Send.', 'idle')
Promise.all([loadFonts(), loadArt()]).then(() => mode === 'today' && render())
