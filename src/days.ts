// National Days come live from the NDC API. The key is entered on the
// device and kept in that browser only, so no data or key lives in this repo.

export const DEFAULT_API = 'https://ndc-api-juz3nslm5a-uc.a.run.app'
const KEY_STORE = 'ndc-api-key'
const URL_STORE = 'ndc-api-url'

export interface NationalDay {
  name: string
  category: string
}

function store(k: string, v?: string): string {
  try {
    if (v !== undefined) {
      if (v) localStorage.setItem(k, v)
      else localStorage.removeItem(k)
    }
    return localStorage.getItem(k) ?? ''
  } catch {
    return ''
  }
}
export const apiKey = (v?: string) => store(KEY_STORE, v)
export const apiUrl = (v?: string) => store(URL_STORE, v) || DEFAULT_API

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const cache = new Map<string, NationalDay[]>()

/** National Days for a local date, from the NDC API (cached per session). */
export async function fetchNationalDays(date: Date): Promise<NationalDay[]> {
  const key = apiKey()
  if (!key) throw new Error('NO_KEY')
  const day = iso(date)
  if (cache.has(day)) return cache.get(day)!
  let res: Response
  try {
    res = await fetch(`${apiUrl().replace(/\/$/, '')}/date/${day}`, { headers: { 'X-API-Key': key } })
  } catch {
    throw new Error('Could not reach the NDC API (offline, or this site is not on its allowed list).')
  }
  if (res.status === 401) throw new Error('The NDC API did not accept that key.')
  if (res.status === 429) throw new Error('NDC API rate limit reached. Try again in a bit.')
  if (!res.ok) throw new Error(`NDC API error ${res.status}.`)
  const body = (await res.json()) as { observances: { name: string; type: string; category?: string; date?: string }[] }
  const seen = new Set<string>()
  const out: NationalDay[] = []
  for (const o of body.observances ?? []) {
    // Daily observances only (the endpoint also returns weeks and months).
    if (!/national day|international day/i.test(o.type) || o.date !== day || seen.has(o.name)) continue
    seen.add(o.name)
    out.push({ name: o.name, category: o.category ?? '' })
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
