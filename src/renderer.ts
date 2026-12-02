// Headless-ish renderer for the National Day Calendar app.
// The app loads renderer.html in a WebView, sends it the day's National Days,
// shows the animated preview, and asks it to build the file for the badge.
// Day names arrive at runtime from the app; nothing is bundled here.
import './polyfill'
import '@fontsource/bebas-neue/latin-400.css'
import '@fontsource/playfair-display/latin-700-italic.css'
import { SIZE, canvasToJpeg, framesToAvi, MAX_GIF_BYTES } from './media'
import { loadFonts, loadArt, renderToday, THEMES } from './today'
import { buildShow, SHOW_FPS, type Screen } from './show'

type InScreen =
  | { kind: 'intro' }
  | { kind: 'day'; name: string; category?: string }
  | { kind: 'name'; name: string; title?: string }
  | { kind: 'text'; text: string }
  | { kind: 'finale'; url?: string }

interface ShowCmd { cmd: 'show'; date: string; screens: InScreen[]; seconds?: number }
interface CardCmd { cmd: 'card'; date: string; days: { name: string; category?: string }[] }
interface BuildCmd { cmd: 'build'; id: string }
type Cmd = ShowCmd | CardCmd | BuildCmd

declare global {
  interface Window {
    ReactNativeWebView?: { postMessage: (s: string) => void }
    badge: { handle: (json: string) => void }
  }
}

const post = (msg: unknown) => {
  const s = JSON.stringify(msg)
  if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(s)
  else console.log('[badge]', s.slice(0, 200))
}

const canvas = document.getElementById('preview') as HTMLCanvasElement
canvas.width = canvas.height = SIZE
const ctx = canvas.getContext('2d')!

let mode: 'show' | 'card' = 'show'
let frames: HTMLCanvasElement[] = []
let card: HTMLCanvasElement | null = null
let timer: number | null = null
let ready: Promise<void> = Promise.all([loadFonts(), loadArt()]).then(() => undefined)

const parseDate = (s: string) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}

function toScreens(list: InScreen[]): Screen[] {
  return list.map((s) => {
    switch (s.kind) {
      case 'day': return { kind: 'day', name: s.name, category: s.category ?? '' }
      case 'name': return { kind: 'name', name: s.name, title: s.title ?? '' }
      case 'text': return { kind: 'text', text: s.text }
      case 'finale': return { kind: 'finale', url: s.url ?? '' }
      default: return { kind: 'intro' }
    }
  })
}

function play(): void {
  if (timer) clearTimeout(timer)
  if (mode === 'card' && card) { ctx.drawImage(card, 0, 0); return }
  let i = 0
  const tick = () => {
    if (!frames.length) return
    ctx.drawImage(frames[i], 0, 0)
    i = (i + 1) % frames.length
    timer = window.setTimeout(tick, 1000 / SHOW_FPS)
  }
  tick()
}

async function handle(cmd: Cmd): Promise<void> {
  await ready
  if (cmd.cmd === 'show') {
    mode = 'show'
    const screens = toScreens(cmd.screens)
    const date = parseDate(cmd.date)
    frames = buildShow(screens, cmd.seconds ?? 3, { date, dayCount: screens.filter((s) => s.kind === 'day').length })
    play()
    post({ type: 'preview', frames: frames.length, seconds: Math.round(frames.length / SHOW_FPS) })
  } else if (cmd.cmd === 'card') {
    mode = 'card'
    card = renderToday(parseDate(cmd.date), cmd.days.slice(0, 3).map((d) => ({ name: d.name, category: d.category ?? '' })), THEMES[0])
    play()
    post({ type: 'preview', frames: 1, seconds: 0 })
  } else if (cmd.cmd === 'build') {
    let bytes: Uint8Array
    let kind: 'image' | 'video'
    if (mode === 'card' && card) {
      bytes = canvasToJpeg(card, 0.9)
      kind = 'image'
    } else {
      const { avi } = await framesToAvi(frames, SHOW_FPS, (m) => post({ type: 'progress', id: cmd.id, message: m }), MAX_GIF_BYTES)
      bytes = avi
      kind = 'video'
    }
    // Send back as base64 in pieces; very long bridge messages can stall on older Androids.
    let bin = ''
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    const b64 = btoa(bin)
    const PART = 256 * 1024
    const parts = Math.ceil(b64.length / PART)
    for (let p = 0; p < parts; p++) post({ type: 'file', id: cmd.id, kind, part: p, parts, data: b64.slice(p * PART, (p + 1) * PART), bytes: bytes.length })
  }
}

window.badge = {
  handle: (json: string) => {
    let cmd: Cmd
    try { cmd = JSON.parse(json) } catch { return }
    handle(cmd).catch((e) => post({ type: 'error', id: (cmd as BuildCmd).id, message: String((e as Error)?.message ?? e) }))
  },
}
ready.then(() => post({ type: 'ready' }))
