// "Today" card: date on top, a couple of National Days, Celebrate Every Day.
import { SIZE, newCanvas } from './media'
import type { NationalDay } from './days'
import { KEYWORDS, CATEGORY, DEFAULT_ART, SVGS } from './art'

export const ART = new Map<string, HTMLImageElement>()

/** Decode the bundled Twemoji SVGs once so cards can draw them synchronously. */
export async function loadArt(): Promise<void> {
  await Promise.all(
    Object.entries(SVGS).map(
      ([e, svg]) =>
        new Promise<void>((res) => {
          const img = new Image()
          img.onload = () => {
            ART.set(e, img)
            res()
          }
          img.onerror = () => res()
          img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
        }),
    ),
  )
}

/** Pick a graphic from the day's name, falling back to its category. */
export function artFor(d: NationalDay): string {
  const name = d.name.replace(/^(national|international|world)\s+/i, '')
  for (const [re, e] of KEYWORDS) if (re.test(name)) return e
  return CATEGORY[d.category] ?? DEFAULT_ART
}

// Confetti ring that follows the badge's round edge.
function confetti(ctx: CanvasRenderingContext2D, theme: Theme, seed: number): void {
  const colors = [theme.accent, theme.ink, theme.rule]
  const mid = SIZE / 2
  for (let i = 0; i < 46; i++) {
    const r = (k: number) => (Math.sin((i + 1) * 12.9898 + seed * 78.233 + k * 37.7) * 43758.5453) % 1
    const a = (i / 46) * Math.PI * 2 + Math.abs(r(1)) * 0.12
    const rad = 170 + Math.abs(r(2)) * 10
    const x = mid + Math.cos(a) * rad
    const y = mid + Math.sin(a) * rad
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(a + Math.abs(r(3)) * 3)
    ctx.globalAlpha = 0.85
    ctx.fillStyle = colors[i % 3]
    if (i % 3 === 0) {
      ctx.beginPath()
      ctx.arc(0, 0, 3.4, 0, Math.PI * 2)
      ctx.fill()
    } else ctx.fillRect(-5, -2, 10, 4)
    ctx.restore()
  }
}

/** One National Day per card: date, big graphic, name, Celebrate Every Day. */
export function renderDayCard(date: Date, day: NationalDay, theme: Theme, index = 0): HTMLCanvasElement {
  const c = newCanvas()
  const ctx = c.getContext('2d')!
  const mid = SIZE / 2
  ctx.fillStyle = theme.bg
  ctx.fillRect(0, 0, SIZE, SIZE)
  confetti(ctx, theme, index + date.getDate())
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'

  const wd = date.toLocaleDateString('en-US', { weekday: 'long' }).toUpperCase()
  const md = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).toUpperCase()
  ctx.fillStyle = theme.accent
  ctx.font = `30px ${DISPLAY}`
  ctx.fillText(`${wd} · ${md}`, mid, 64)

  // Graphic, with a soft disc behind it
  const art = ART.get(artFor(day))
  const gy = 132
  ctx.fillStyle = theme.id === 'white' ? 'rgba(215,38,47,.08)' : 'rgba(255,255,255,.14)'
  ctx.beginPath()
  ctx.arc(mid, gy, 58, 0, Math.PI * 2)
  ctx.fill()
  if (art) ctx.drawImage(art, mid - 43, gy - 43, 86, 86)

  // Name: up to 2 lines between graphic and footer
  ctx.fillStyle = theme.ink
  const f = fit(ctx, day.name.toUpperCase(), (px) => `${px}px ${DISPLAY}`, 44, 280, 2)
  ctx.font = `${f.px}px ${DISPLAY}`
  const lh = f.px * 0.95
  const blockTop = 198
  const blockH = lh * f.lines.length
  let y = blockTop + Math.max(0, (88 - blockH) / 2)
  for (const line of f.lines) {
    y += lh
    ctx.fillText(line, mid, y - lh * 0.1)
  }

  ctx.fillStyle = theme.accent
  const foot = fit(ctx, 'Celebrate Every Day', (px) => `italic 700 ${px}px ${SERIF}`, 25, 180, 1)
  ctx.font = `italic 700 ${foot.px}px ${SERIF}`
  ctx.fillText(foot.lines[0], mid, 314)
  return c
}

export interface Theme {
  id: string
  label: string
  bg: string
  ink: string
  accent: string
  rule: string
}

export const THEMES: Theme[] = [
  { id: 'red', label: 'NDC red', bg: '#d7262f', ink: '#ffffff', accent: '#ffe08a', rule: 'rgba(255,255,255,.55)' },
  { id: 'white', label: 'White', bg: '#ffffff', ink: '#1b1b1b', accent: '#d7262f', rule: 'rgba(215,38,47,.6)' },
  { id: 'night', label: 'Night', bg: '#111827', ink: '#ffffff', accent: '#ff5a62', rule: 'rgba(255,255,255,.35)' },
]

export const DISPLAY = "'Bebas Neue', Impact, 'Arial Narrow', sans-serif"
export const SERIF = "'Playfair Display', Georgia, serif"

export async function loadFonts(): Promise<void> {
  try {
    await Promise.all([
      document.fonts.load(`40px 'Bebas Neue'`),
      document.fonts.load(`italic 700 30px 'Playfair Display'`),
    ])
  } catch {
    /* offline: fallback fonts are fine */
  }
}

/** Break text into at most `maxLines` lines that fit `maxW`, shrinking the font as needed. */
export function fit(ctx: CanvasRenderingContext2D, text: string, font: (px: number) => string, start: number, maxW: number, maxLines: number) {
  const words = text.split(/\s+/)
  for (let px = start; px >= 14; px -= 1) {
    ctx.font = font(px)
    const lines: string[] = []
    let cur = ''
    for (const w of words) {
      const next = cur ? `${cur} ${w}` : w
      if (ctx.measureText(next).width <= maxW || !cur) cur = next
      else {
        lines.push(cur)
        cur = w
      }
    }
    if (cur) lines.push(cur)
    if (lines.length <= maxLines && lines.every((l) => ctx.measureText(l).width <= maxW)) {
      if (lines.length === 2) {
        // Balance two lines so a lone word doesn't dangle on the second.
        let best = lines
        let bestW = Math.max(...lines.map((l) => ctx.measureText(l).width))
        for (let i = 1; i < words.length; i++) {
          const cand = [words.slice(0, i).join(' '), words.slice(i).join(' ')]
          const w = Math.max(...cand.map((l) => ctx.measureText(l).width))
          if (w < bestW) { best = cand; bestW = w }
        }
        return { px, lines: best }
      }
      return { px, lines }
    }
  }
  ctx.font = font(14)
  return { px: 14, lines: [text] }
}

export function renderToday(date: Date, days: NationalDay[], theme: Theme): HTMLCanvasElement {
  const c = newCanvas()
  const ctx = c.getContext('2d')!
  const mid = SIZE / 2
  ctx.fillStyle = theme.bg
  ctx.fillRect(0, 0, SIZE, SIZE)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'

  // Date
  const weekday = date.toLocaleDateString('en-US', { weekday: 'long' }).toUpperCase()
  const md = date.toLocaleDateString('en-US', { month: 'long', day: 'numeric' }).toUpperCase()
  ctx.fillStyle = theme.accent
  ctx.font = `24px ${DISPLAY}`
  ctx.fillText(weekday.split('').join(String.fromCharCode(8202)), mid, 62)
  ctx.fillStyle = theme.ink
  const head = fit(ctx, md, (px) => `${px}px ${DISPLAY}`, 54, 230, 1)
  ctx.font = `${head.px}px ${DISPLAY}`
  ctx.fillText(head.lines[0], mid, 62 + head.px * 0.9)

  // Divider
  const divY = 62 + head.px * 0.9 + 12
  ctx.strokeStyle = theme.rule
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(mid - 70, divY)
  ctx.lineTo(mid + 70, divY)
  ctx.stroke()

  // National Days block, vertically centered between divider and footer
  const footerY = SIZE - 46
  const top = divY + 10
  const bottom = footerY - 34
  const gap = 22
  const n = Math.min(3, days.length)
  let start = n === 1 ? 56 : n === 2 ? 46 : 34
  let blocks: { px: number; lines: string[]; lh: number }[] = []
  let totalH = 0
  // Shrink everything together until the block fits above the footer.
  for (; start >= 16; start -= 2) {
    blocks = days.slice(0, 3).map((d) => {
      const f = fit(ctx, d.name.toUpperCase(), (px) => `${px}px ${DISPLAY}`, start, 290, n === 1 ? 3 : 2)
      return { ...f, lh: f.px * 0.95 }
    })
    totalH = blocks.reduce((s, b) => s + b.lh * b.lines.length, 0) + gap * Math.max(0, n - 1)
    if (totalH <= bottom - top) break
  }
  let y = top + Math.max(0, (bottom - top - totalH) / 2)
  blocks.forEach((b, i) => {
    ctx.fillStyle = theme.ink
    ctx.font = `${b.px}px ${DISPLAY}`
    for (const line of b.lines) {
      y += b.lh
      ctx.fillText(line, mid, y - b.lh * 0.1)
    }
    if (i < blocks.length - 1) {
      ctx.fillStyle = theme.accent
      ctx.font = `16px ${SERIF}`
      ctx.textBaseline = 'middle'
      ctx.fillText('★', mid, y + gap / 2)
      ctx.textBaseline = 'alphabetic'
      y += gap
    }
  })
  if (!days.length) {
    ctx.font = `30px ${DISPLAY}`
    ctx.fillText('PICK A NATIONAL DAY', mid, (top + bottom) / 2)
  }

  // Footer
  ctx.fillStyle = theme.accent
  const foot = fit(ctx, 'Celebrate Every Day', (px) => `italic 700 ${px}px ${SERIF}`, 30, 220, 1)
  ctx.font = `italic 700 ${foot.px}px ${SERIF}`
  ctx.fillText(foot.lines[0], mid, footerY)
  return c
}
