// Show builder: a sequence of animated screens with crossfades, sent as one AVI.
import { SIZE, newCanvas } from './media'
import { ART, artFor, DISPLAY, SERIF, fit } from './today'

export type Screen =
  | { kind: 'intro' }
  | { kind: 'day'; name: string; category: string }
  | { kind: 'name'; name: string; title: string }
  | { kind: 'photo'; image: ImageBitmap | null; caption: string }
  | { kind: 'text'; text: string }
  | { kind: 'finale'; url: string }

export interface ShowCtx {
  date: Date
  dayCount: number
}

export const SHOW_FPS = 3
const FADE = 2

const MID = SIZE / 2
const RED = '#d7262f', DEEP = '#9e121a', GOLD = '#ffd34d', CREAM = '#fff7e8', INK = '#1d1d1f', WHITE = '#ffffff', PINK = '#ff9aa0'

interface Look { bg: string | 'deep'; rays: string; title: string; ink: string; accent: string; disc: string; confetti: string[] }
const LOOKS: Record<string, Look> = {
  red: { bg: RED, rays: 'rgba(255,255,255,.07)', title: WHITE, ink: WHITE, accent: GOLD, disc: 'rgba(255,255,255,.14)', confetti: [GOLD, WHITE, PINK] },
  cream: { bg: CREAM, rays: 'rgba(215,38,47,.06)', title: RED, ink: INK, accent: RED, disc: 'rgba(215,38,47,.10)', confetti: [RED, GOLD, PINK] },
  gold: { bg: GOLD, rays: 'rgba(255,255,255,.2)', title: INK, ink: DEEP, accent: DEEP, disc: 'rgba(255,255,255,.35)', confetti: [RED, WHITE, DEEP] },
  deep: { bg: 'deep', rays: 'rgba(255,255,255,.07)', title: WHITE, ink: WHITE, accent: GOLD, disc: 'rgba(255,255,255,.14)', confetti: [GOLD, WHITE, PINK] },
}
const CYCLE = ['cream', 'gold']

function lookFor(screens: Screen[], i: number): Look {
  const s = screens[i]
  if (s.kind === 'intro') return LOOKS.red
  if (s.kind === 'finale') return LOOKS.deep
  // Middle screens alternate cream and gold; red is kept for the opener and finale.
  let k = 0
  for (let j = 0; j < i; j++) if (!['intro', 'finale'].includes(screens[j].kind)) k++
  return LOOKS[CYCLE[k % CYCLE.length]]
}

// ── Drawing helpers ───────────────────────────────────────

const clamp = (x: number) => Math.max(0, Math.min(1, x))
const seg = (p: number, a: number, b: number) => clamp((p - a) / (b - a))
const ease = (t: number) => 1 - Math.pow(1 - t, 3)
const back = (t: number) => { const c = 2.2; return t <= 0 ? 0 : 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2) }
const bounce = (t: number) => { const n = 7.5625, d = 2.75; if (t < 1 / d) return n * t * t; if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75; if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375; return n * (t -= 2.625 / d) * t + 0.984375 }
const rnd = (i: number, k: number) => Math.abs((Math.sin((i + 1) * 12.9898 + k * 78.233) * 43758.5453) % 1)
type C = CanvasRenderingContext2D

function background(ctx: C, look: Look, spin: number): void {
  if (look.bg === 'deep') {
    const g = ctx.createRadialGradient(MID, MID, 10, MID, MID, MID)
    g.addColorStop(0, '#e8343d')
    g.addColorStop(1, DEEP)
    ctx.fillStyle = g
  } else ctx.fillStyle = look.bg
  ctx.fillRect(0, 0, SIZE, SIZE)
  ctx.save(); ctx.translate(MID, MID); ctx.rotate(spin); ctx.fillStyle = look.rays
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2, w = (Math.PI / 16) * 0.55; ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, SIZE, a - w, a + w); ctx.closePath(); ctx.fill() }
  ctx.restore()
}
function ring(ctx: C, colors: string[], seed: number, t: number): void {
  for (let i = 0; i < 50; i++) {
    const a = (i / 50) * Math.PI * 2 + rnd(i, seed) * 0.1 + t * 0.25
    const rad = 160 + rnd(i, seed + 1) * 18
    ctx.save(); ctx.translate(MID + Math.cos(a) * rad, MID + Math.sin(a) * rad); ctx.rotate(a + rnd(i, seed + 2) * 3 + t * 2)
    ctx.fillStyle = colors[i % colors.length]
    if (i % 3 === 0) { ctx.beginPath(); ctx.arc(0, 0, 3.6, 0, Math.PI * 2); ctx.fill() } else ctx.fillRect(-6, -2.2, 12, 4.4)
    ctx.restore()
  }
}
function falling(ctx: C, colors: string[], seed: number, t: number): void {
  for (let i = 0; i < 24; i++) {
    const x = rnd(i, seed) * SIZE, speed = 0.6 + rnd(i, seed + 3) * 0.6
    const y = ((rnd(i, seed + 1) + t * speed) % 1.15) * SIZE - 20
    ctx.save(); ctx.translate(x + Math.sin(t * 6 + i) * 8, y); ctx.rotate(t * 8 * (rnd(i, seed + 2) - 0.5) + i)
    ctx.fillStyle = colors[i % colors.length]; ctx.fillRect(-5, -2, 10, 4); ctx.restore()
  }
}
function burst(ctx: C, colors: string[], seed: number, cx: number, cy: number, t: number): void {
  if (t <= 0) return
  for (let i = 0; i < 46; i++) {
    const a = -Math.PI / 2 + (rnd(i, seed) - 0.5) * Math.PI * 1.7
    const v = 120 + rnd(i, seed + 1) * 120
    ctx.save(); ctx.globalAlpha = 1 - Math.max(0, (t - 0.7) / 0.3) * 0.6
    ctx.translate(cx + Math.cos(a) * v * ease(t), cy + Math.sin(a) * v * ease(t) + 90 * t * t)
    ctx.rotate(t * 10 * (rnd(i, seed + 2) - 0.5) + i)
    ctx.fillStyle = colors[i % colors.length]
    if (i % 4 === 0) { ctx.beginPath(); ctx.arc(0, 0, 3.5, 0, Math.PI * 2); ctx.fill() } else ctx.fillRect(-6, -2.2, 12, 4.4)
    ctx.restore()
  }
}
function sparkle(ctx: C, x: number, y: number, s: number, color: string, alpha: number): void {
  ctx.save(); ctx.globalAlpha = alpha; ctx.fillStyle = color; ctx.translate(x, y); ctx.scale(s, s)
  ctx.beginPath()
  for (let k = 0; k < 8; k++) { const r = k % 2 ? 2.2 : 8; const a = (k / 8) * Math.PI * 2; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r) }
  ctx.closePath(); ctx.fill(); ctx.restore()
}
function line(ctx: C, s: string, font: string, color: string, y: number, maxW?: number, alpha = 1): void {
  ctx.save(); ctx.globalAlpha *= alpha
  ctx.font = font; ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'
  let px = parseFloat(font.match(/(\d+)px/)![1])
  while (maxW && ctx.measureText(s).width > maxW && px > 10) { px -= 1; ctx.font = font.replace(/\d+px/, `${px}px`) }
  ctx.fillText(s, MID, y)
  ctx.restore()
}
function around(ctx: C, cx: number, cy: number, sc: number, rot: number, fn: () => void): void {
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot); ctx.scale(sc, sc); ctx.translate(-cx, -cy); fn(); ctx.restore()
}
function disc(ctx: C, color: string, cy: number, r: number): void {
  ctx.fillStyle = color; ctx.beginPath(); ctx.arc(MID, cy, r, 0, Math.PI * 2); ctx.fill()
}
function drawArt(ctx: C, emoji: string, x: number, y: number, size: number): void {
  const img = ART.get(emoji)
  if (img) ctx.drawImage(img, x - size / 2, y - size / 2, size, size)
}
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']

// ── Screens ───────────────────────────────────────────────

function intro(ctx: C, p: number, look: Look, info: ShowCtx): void {
  background(ctx, look, p * 0.6)
  falling(ctx, look.confetti, 3, p)
  const wd = info.date.toLocaleDateString('en-US', { weekday: 'long' }).toUpperCase()
  const md = info.date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).toUpperCase()
  const a = ease(seg(p, 0, 0.2))
  ctx.globalAlpha = a
  line(ctx, 'TODAY IS', `26px ${DISPLAY}`, look.accent, 104 - 14 * (1 - a))
  line(ctx, wd, `48px ${DISPLAY}`, look.title, 152 - 14 * (1 - a))
  ctx.globalAlpha = 1
  const s = seg(p, 0.12, 0.42)
  if (s > 0) {
    const shake = s > 0.55 && s < 0.8 ? Math.sin(s * 90) * 3 : 0
    ctx.save(); ctx.globalAlpha = Math.min(1, s * 3)
    around(ctx, MID + shake, 246, 2.4 - 1.4 * back(s), 0, () => line(ctx, md, `112px ${DISPLAY}`, look.title, 246, 300))
    ctx.restore()
  }
  const n = info.dayCount
  const msg = n === 0 ? 'let’s celebrate' : `${WORDS[n] ?? n} reason${n === 1 ? '' : 's'} to celebrate`
  const k = Math.round(msg.length * seg(p, 0.45, 0.8))
  ctx.font = `italic 700 20px ${SERIF}`
  const full = ctx.measureText(msg).width
  ctx.textAlign = 'left'; ctx.fillStyle = look.accent
  ctx.fillText(msg.slice(0, k), MID - full / 2, 288)
  ring(ctx, look.confetti, 3, p)
}

function day(ctx: C, p: number, look: Look, s: Extract<Screen, { kind: 'day' }>, i: number): void {
  background(ctx, look, 0.3 + p * 0.6)
  const emoji = artFor({ name: s.name, category: s.category })
  const d = seg(p, 0, 0.32)
  disc(ctx, look.disc, 126, 64 * (0.6 + 0.4 * ease(d)))
  if (i % 2 === 0) {
    // fly in from the left with sparkles
    const f = ease(seg(p, 0, 0.3))
    for (let k = 0; k < 6; k++) {
      const h = seg(p, 0.3 + k * 0.09, 0.75 + k * 0.09)
      if (h > 0 && h < 1) sparkle(ctx, MID + (rnd(k, i + 5) - 0.5) * 120 + Math.sin(h * 7 + k) * 8, 120 - h * 90, 0.8 + rnd(k, 6) * 0.6, k % 2 ? look.accent : PINK, 1 - h)
    }
    const x = MID - 260 * (1 - f), y = 126 - 60 * Math.sin(f * Math.PI) * (1 - f)
    const wiggle = p > 0.3 ? Math.sin(p * 40) * 0.06 * (1 - seg(p, 0.3, 0.7)) : -0.5 * (1 - f)
    around(ctx, x, y, 0.6 + 0.4 * f, wiggle, () => drawArt(ctx, emoji, x, y, 100))
  } else {
    // drop in, bounce, swing
    const y = -60 + (126 + 60) * bounce(d)
    const swing = d >= 1 ? Math.sin(p * 18) * 0.18 * Math.exp(-p * 3) : 0
    ctx.save(); ctx.translate(MID, y - 50); ctx.rotate(swing); drawArt(ctx, emoji, 0, 50, 100); ctx.restore()
  }
  const t = ease(seg(p, 0.15, 0.45))
  ctx.globalAlpha = t
  const m = s.name.match(/^(National|International|World)\s+(.*)$/i)
  if (m) {
    line(ctx, m[1].toUpperCase(), `30px ${DISPLAY}`, look.accent, 224 + 18 * (1 - t))
    const f = fit(ctx, m[2].toUpperCase(), (px) => `${px}px ${DISPLAY}`, 46, 290, 2)
    ctx.font = `${f.px}px ${DISPLAY}`
    f.lines.forEach((l, k) => line(ctx, l, `${f.px}px ${DISPLAY}`, look.title, 266 + k * f.px * 0.95 + 18 * (1 - t)))
  } else {
    const f = fit(ctx, s.name.toUpperCase(), (px) => `${px}px ${DISPLAY}`, 46, 290, 2)
    const top = f.lines.length === 1 ? 262 : 242
    f.lines.forEach((l, k) => line(ctx, l, `${f.px}px ${DISPLAY}`, look.title, top + k * f.px * 0.95 + 18 * (1 - t)))
  }
  ctx.globalAlpha = 1
  ring(ctx, look.confetti, 7 + i, p)
}

function nameCard(ctx: C, p: number, look: Look, s: Extract<Screen, { kind: 'name' }>): void {
  background(ctx, look, 0.4 + p * 0.6)
  const pop = back(seg(p, 0, 0.28))
  disc(ctx, look.disc, 92, 46 * (0.6 + 0.4 * ease(seg(p, 0, 0.28))))
  const wave = Math.sin(p * 26) * 0.35 * (1 - seg(p, 0.55, 0.9))
  around(ctx, MID + 12, 112, Math.max(0.01, pop), wave, () => drawArt(ctx, '👋', MID, 92, 68))
  const t = ease(seg(p, 0.15, 0.45))
  line(ctx, 'HELLO, I’M', `26px ${DISPLAY}`, look.accent, 160 + 12 * (1 - t), undefined, t)
  const nm = (s.name || 'Your Name').toUpperCase()
  const f = fit(ctx, nm, (px) => `${px}px ${DISPLAY}`, 70, 270, 2)
  const px = f.lines.length > 1 ? Math.min(f.px, 58) : f.px
  const lh = px * 0.92
  const first = 162 + px * 0.92
  const sc = seg(p, 0.25, 0.5)
  ctx.save(); ctx.globalAlpha = Math.min(1, sc * 2)
  around(ctx, MID, first, 0.6 + 0.4 * back(sc), 0, () => {
    f.lines.forEach((l, k) => line(ctx, l, `${px}px ${DISPLAY}`, look.title, first + k * lh, 270))
  })
  ctx.restore()
  const ty = Math.min(312, first + (f.lines.length - 1) * lh + 32)
  if (s.title) line(ctx, s.title, `italic 700 16px ${SERIF}`, look.ink, ty, 220, ease(seg(p, 0.5, 0.7)))
  ring(ctx, look.confetti, 23, p)
}

function photoCard(ctx: C, p: number, look: Look, s: Extract<Screen, { kind: 'photo' }>): void {
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, SIZE, SIZE)
  if (s.image) {
    const z = 1 + 0.08 * p
    const sc = Math.max(SIZE / s.image.width, SIZE / s.image.height) * z
    const w = s.image.width * sc, h = s.image.height * sc
    ctx.drawImage(s.image, MID - w / 2, MID - h / 2, w, h)
  } else line(ctx, 'Choose a photo', `26px ${DISPLAY}`, '#888', MID)
  if (s.caption) {
    const t = ease(seg(p, 0.2, 0.5))
    const g = ctx.createLinearGradient(0, 230, 0, SIZE)
    g.addColorStop(0, 'rgba(0,0,0,0)')
    g.addColorStop(1, 'rgba(0,0,0,.75)')
    ctx.fillStyle = g
    ctx.fillRect(0, 230, SIZE, SIZE - 230)
    line(ctx, s.caption.toUpperCase(), `36px ${DISPLAY}`, WHITE, 296 + 16 * (1 - t), 250, t)
  }
  void look
}

function textCard(ctx: C, p: number, look: Look, s: Extract<Screen, { kind: 'text' }>): void {
  background(ctx, look, 0.2 + p * 0.6)
  const words = (s.text || 'Your text').toUpperCase()
  const f = fit(ctx, words, (px) => `${px}px ${DISPLAY}`, 72, 270, 4)
  const sc = seg(p, 0, 0.35)
  const lh = f.px * 0.95
  const top = MID - (lh * f.lines.length) / 2 + lh * 0.8
  ctx.save(); ctx.globalAlpha = Math.min(1, sc * 2)
  around(ctx, MID, MID, 0.6 + 0.4 * back(sc), 0, () => f.lines.forEach((l, k) => line(ctx, l, `${f.px}px ${DISPLAY}`, look.title, top + k * lh)))
  ctx.restore()
  ring(ctx, look.confetti, 31, p)
}

function finale(ctx: C, p: number, look: Look, s: Extract<Screen, { kind: 'finale' }>): void {
  background(ctx, look, 0.7 + p * 0.6)
  const pop = back(seg(p, 0, 0.25))
  around(ctx, MID, 108, 0.4 + 0.6 * pop, -0.3 * (1 - seg(p, 0, 0.25)), () => drawArt(ctx, '🎉', MID, 108, 88))
  burst(ctx, [GOLD, WHITE, PINK, '#7ad3ff'], 19, MID + 20, 80, seg(p, 0.2, 0.95))
  const c = ease(seg(p, 0.22, 0.45))
  line(ctx, 'Celebrate', `italic 700 50px ${SERIF}`, look.accent, 206 + 14 * (1 - c), undefined, c)
  const e = seg(p, 0.35, 0.6)
  if (e > 0) {
    ctx.save(); ctx.globalAlpha = Math.min(1, e * 2)
    around(ctx, MID, 250, 0.5 + 0.5 * back(e), 0, () => line(ctx, 'EVERY DAY', `66px ${DISPLAY}`, look.title, 266))
    ctx.restore()
  }
  if (s.url) line(ctx, s.url.toUpperCase(), `17px ${DISPLAY}`, 'rgba(255,255,255,.88)', 300, 230, ease(seg(p, 0.6, 0.8)))
  ring(ctx, look.confetti, 19, p)
}

export function drawScreen(screens: Screen[], i: number, p: number, info: ShowCtx): HTMLCanvasElement {
  const c = newCanvas()
  const ctx = c.getContext('2d')!
  const s = screens[i]
  const look = lookFor(screens, i)
  ctx.textAlign = 'center'
  if (s.kind === 'intro') intro(ctx, p, look, info)
  else if (s.kind === 'day') day(ctx, p, look, s, i)
  else if (s.kind === 'name') nameCard(ctx, p, look, s)
  else if (s.kind === 'photo') photoCard(ctx, p, look, s)
  else if (s.kind === 'text') textCard(ctx, p, look, s)
  else finale(ctx, p, look, s)
  return c
}

// About this many frames still fit the badge's ~900 KB per-file limit at good quality.
export const MAX_SHOW_FRAMES = 66

/** Seconds per screen actually used: shortened (not below 2 s) so long shows fit the badge. */
export function fittedSeconds(screenCount: number, wanted: number): number {
  let s = wanted
  while (s > 2 && screenCount * Math.round(s * SHOW_FPS) + SHOW_FPS > MAX_SHOW_FRAMES) s -= 0.5
  return s
}

/** Every frame of the show, crossfading into each screen (and back to the start). */
export function buildShow(screens: Screen[], secondsEach: number, info: ShowCtx): HTMLCanvasElement[] {
  const out: HTMLCanvasElement[] = []
  if (!screens.length) return out
  const n = Math.max(FADE + 2, Math.round(fittedSeconds(screens.length, secondsEach) * SHOW_FPS))
  for (let i = 0; i < screens.length; i++) {
    const last = screens[i].kind === 'finale' ? n + SHOW_FPS : n // the finale lingers a second longer
    const prev = screens.length > 1 ? drawScreen(screens, (i + screens.length - 1) % screens.length, 1, info) : null
    for (let f = 0; f < last; f++) {
      let c = drawScreen(screens, i, f / (last - 1), info)
      if (prev && f < FADE) {
        const m = newCanvas()
        const ctx = m.getContext('2d')!
        ctx.drawImage(prev, 0, 0)
        ctx.globalAlpha = (f + 1) / (FADE + 1)
        ctx.drawImage(c, 0, 0)
        c = m
      }
      out.push(c)
    }
  }
  return out
}
