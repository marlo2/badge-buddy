// National Days from National Day Calendar's public first-party feed (the one
// National Day Radio uses). No key; floating days are already resolved.
// Nothing is stored in this repo: names arrive at runtime.

export const FEED = 'https://api.nationaldaycalendar.com/api/radio/celebrations-for-date'

export interface NationalDay {
  name: string
  category: string
  manual?: boolean
}

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const cache = new Map<string, NationalDay[]>()

/** Thrown when the browser blocks the request (the site isn't on the API's allowed list yet) or we're offline. */
export class FeedBlocked extends Error {}

export async function fetchNationalDays(date: Date): Promise<NationalDay[]> {
  const day = iso(date)
  if (cache.has(day)) return cache.get(day)!
  let res: Response
  try {
    res = await fetch(`${FEED}?date=${day}`, { headers: { Accept: 'application/json' } })
  } catch {
    throw new FeedBlocked(navigator.onLine === false ? 'You’re offline.' : 'blocked')
  }
  if (!res.ok) throw new Error(`The National Days feed answered with an error (${res.status}).`)
  const body = (await res.json()) as { days?: { name: string | null; category?: string; url?: string | null }[] }
  const seen = new Set<string>()
  const out: NationalDay[] = []
  for (const d of body.days ?? []) {
    const name = (d.name ?? '').trim()
    // The feed also lists the day's "Birthdays & Events" page; that isn't a celebration.
    if (!name || /birthdays/i.test(d.category ?? '') || /birthdays-events/.test(d.url ?? '') || seen.has(name)) continue
    seen.add(name)
    out.push({ name, category: d.category ?? '' })
  }
  cache.set(day, out)
  return out
}

// Serious observances read oddly under "Celebrate Every Day", so they're
// listed but never auto-picked.
const SOMBER = /awareness|remembrance|memorial|prevention|meth|suicide|cancer|abuse|disease|victims|pearl harbor|day without/i
const FUN_FIRST = ['Food & Drink', 'Pop Culture & Lifestyle', 'Animals', 'Fashion', 'Sports', 'Home & Garden', 'Music & Arts', 'Arts']

export function isSomber(d: NationalDay): boolean {
  return SOMBER.test(d.name) || d.category === 'Awareness'
}

/** Pick `count` upbeat days, varied by `seed` so Shuffle gives a new combo. */
export function pickDays(days: NationalDay[], count: number, seed: number): NationalDay[] {
  const ok = days.filter((d) => !isSomber(d))
  const pool = ok.length >= count ? ok : days
  const score = (d: NationalDay, i: number) => {
    const fun = FUN_FIRST.includes(d.category) ? 0 : 1
    const jitter = ((Math.sin((i + 1) * 9301 + seed * 49297) + 1) / 2)
    return fun * 0.6 + jitter
  }
  return pool
    .map((d, i) => ({ d, s: score(d, i) }))
    .sort((a, b) => a.s - b.s)
    .slice(0, count)
    .map((x) => x.d)
}
