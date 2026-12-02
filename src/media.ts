// Media helpers: everything the badge receives is built here.
// The badge's JPEG decoder chokes on browser-encoded JPEGs (optimised
// Huffman tables, ICC profiles), so every frame goes through jpeg-js.

import { encode as jpegEncode } from 'jpeg-js'
import { buildMjpgAvi, sanitizeJpegForBadge } from './avi-builder'

export const SIZE = 368 // badge picture size in pixels
export const MAX_ANIM_BYTES = 560_000 // keeps transfers reasonably quick
export const MAX_GIF_BYTES = 880_000 // GIF shows get more room; the badge takes ~900 KB per file
export const MAX_FRAMES = 90

export interface View {
  zoom: number // 1 = cover the circle
  panX: number // pixels in badge space
  panY: number
  bg: string
}

export function newCanvas(w = SIZE, h = SIZE): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

/** Draw a source so it covers the badge circle, with zoom and pan. */
export function drawCover(
  ctx: CanvasRenderingContext2D,
  src: CanvasImageSource,
  sw: number,
  sh: number,
  view: View,
  size = SIZE,
): void {
  ctx.fillStyle = view.bg
  ctx.fillRect(0, 0, size, size)
  const scale = (Math.max(size / sw, size / sh)) * view.zoom
  const dw = sw * scale
  const dh = sh * scale
  const k = size / SIZE
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(src, (size - dw) / 2 + view.panX * k, (size - dh) / 2 + view.panY * k, dw, dh)
}

export function canvasToJpeg(canvas: HTMLCanvasElement, quality: number): Uint8Array {
  const ctx = canvas.getContext('2d')!
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const out = jpegEncode(
    { width: canvas.width, height: canvas.height, data: img.data as unknown as Parameters<typeof jpegEncode>[0]["data"] },
    Math.round(quality * 100),
  )
  return sanitizeJpegForBadge(new Uint8Array(out.data.buffer, out.data.byteOffset, out.data.byteLength))
}

const yieldUi = () => new Promise((r) => setTimeout(r, 0))

/** Encode frames into an MJPG AVI, lowering quality until it fits the budget. */
export async function framesToAvi(
  frames: HTMLCanvasElement[],
  fps: number,
  onStep?: (msg: string) => void,
  budget = MAX_ANIM_BYTES,
): Promise<{ avi: Uint8Array; quality: number }> {
  const steps = [0.8, 0.68, 0.56, 0.45, 0.35, 0.26]
  let last: Uint8Array | null = null
  let lastQ = steps[0]
  for (const q of steps) {
    onStep?.(`Packing ${frames.length} frames…`)
    const jpegs: Uint8Array[] = []
    const seen = new Map<HTMLCanvasElement, Uint8Array>() // held frames repeat the same canvas
    for (const f of frames) {
      let j = seen.get(f)
      if (!j) {
        j = canvasToJpeg(f, q)
        seen.set(f, j)
        await yieldUi()
      }
      jpegs.push(j)
    }
    last = buildMjpgAvi(jpegs, { fps, width: SIZE, height: SIZE })
    lastQ = q
    if (last.length <= budget) break
  }
  if (last!.length > budget * 1.02) {
    throw new Error(`TOO_BIG: ${Math.round(last!.length / 1024)} KB`)
  }
  return { avi: last!, quality: lastQ }
}

export interface GifFrames {
  frames: { image: HTMLCanvasElement; durationMs: number }[]
  width: number
  height: number
}

/** Decode every frame of an animated GIF (Chrome's ImageDecoder). */
export async function decodeGif(file: File): Promise<GifFrames> {
  if (!('ImageDecoder' in globalThis)) throw new Error('This browser cannot decode GIFs. Use Chrome.')
  // @ts-ignore ImageDecoder types are not in every TS lib
  const decoder = new ImageDecoder({ data: await file.arrayBuffer(), type: file.type || 'image/gif' })
  try {
    await decoder.tracks.ready
    const track = decoder.tracks.selectedTrack
    const total = Math.max(1, track?.frameCount ?? 1)
    // Keep at most MAX_FRAMES, sampling evenly through long GIFs.
    const stride = Math.max(1, Math.ceil(total / MAX_FRAMES))
    const frames: GifFrames['frames'] = []
    let width = 0
    let height = 0
    for (let i = 0; i < total; i += stride) {
      const { image } = await decoder.decode({ frameIndex: i })
      width = image.displayWidth
      height = image.displayHeight
      const c = newCanvas(width, height)
      c.getContext('2d')!.drawImage(image, 0, 0)
      const d = image.duration ? image.duration / 1000 : 100
      frames.push({ image: c, durationMs: d * stride })
      image.close()
    }
    return { frames, width, height }
  } finally {
    decoder.close()
  }
}

/**
 * Playback rate for a GIF. The AVI plays at one fixed rate, so we run at the
 * speed of the quickest frame and repeat slower frames (see the GIF sender),
 * backing off if that would mean too many frames for the badge.
 */
export function fpsFor(frames: { durationMs: number }[]): number {
  const minD = Math.max(40, Math.min(...frames.map((f) => f.durationMs)))
  let fps = Math.max(1, Math.min(25, Math.round(1000 / minD)))
  const total = (r: number) => frames.reduce((s, f) => s + Math.max(1, Math.round((f.durationMs * r) / 1000)), 0)
  while (fps > 1 && total(fps) > 150) fps--
  return fps
}

// ── Text ───────────────────────────────────────────────────

export interface TextOpts {
  text: string
  color: string
  bg: string
  font: string
}

function fitFontSize(ctx: CanvasRenderingContext2D, lines: string[], font: string, maxW: number, maxH: number): number {
  let size = 140
  while (size > 18) {
    ctx.font = `800 ${size}px ${font}`
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width))
    if (widest <= maxW && size * 1.1 * lines.length <= maxH) break
    size -= 4
  }
  return size
}

/** Still text, word-wrapped and sized to sit inside the circle. */
export function renderStillText(o: TextOpts): HTMLCanvasElement {
  const c = newCanvas()
  const ctx = c.getContext('2d')!
  ctx.fillStyle = o.bg
  ctx.fillRect(0, 0, SIZE, SIZE)
  const words = o.text.trim().split(/\s+/)
  // Try 1..4 lines, keep the layout that allows the largest font.
  let best = { size: 0, lines: [o.text.trim()] }
  for (let n = 1; n <= Math.min(4, words.length); n++) {
    const per = Math.ceil(words.length / n)
    const lines: string[] = []
    for (let i = 0; i < words.length; i += per) lines.push(words.slice(i, i + per).join(' '))
    const size = fitFontSize(ctx, lines, o.font, SIZE * 0.72, SIZE * 0.7)
    if (size > best.size) best = { size, lines }
  }
  ctx.font = `800 ${best.size}px ${o.font}`
  ctx.fillStyle = o.color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const lh = best.size * 1.1
  const top = SIZE / 2 - (lh * (best.lines.length - 1)) / 2
  best.lines.forEach((l, i) => ctx.fillText(l, SIZE / 2, top + i * lh))
  return c
}

/** Scrolling marquee frames, right to left. */
export function renderScrollFrames(o: TextOpts, fps = 12): HTMLCanvasElement[] {
  const probe = newCanvas().getContext('2d')!
  const size = 150
  probe.font = `800 ${size}px ${o.font}`
  const textW = probe.measureText(o.text.trim()).width
  const distance = SIZE + textW
  const pxPerFrame = 34
  const count = Math.min(60, Math.max(8, Math.ceil(distance / pxPerFrame)))
  const step = distance / count
  const frames: HTMLCanvasElement[] = []
  for (let i = 0; i < count; i++) {
    const c = newCanvas()
    const ctx = c.getContext('2d')!
    ctx.fillStyle = o.bg
    ctx.fillRect(0, 0, SIZE, SIZE)
    ctx.font = `800 ${size}px ${o.font}`
    ctx.fillStyle = o.color
    ctx.textBaseline = 'middle'
    ctx.fillText(o.text.trim(), SIZE - i * step, SIZE / 2)
    frames.push(c)
  }
  void fps
  return frames
}
