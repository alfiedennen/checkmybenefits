/**
 * Figures that are read straight off one page each. `rate-sources.json` says where
 * every one lives and how to find it, so adding a figure needs no new parser.
 */
import * as cheerio from 'cheerio'
import { createPacer } from './polite.js'
import { expectedRefusal, onGitHub } from './refused-sites.js'

export interface RateSource {
  /** The page the figure is published on */
  url: string
  /** A regular expression run over the page's text; its first group is the figure */
  match: string
  /** The pattern also fits other figures further down, and the first is the one meant */
  first?: boolean
  /** The page writes the figure in other units: "£50k" is read as 50 and held as 50,000 */
  times?: number
  /**
   * For a page named for a year: the date to look for the page that replaces it.
   * The weekly page check reports it once the date has come.
   */
  review_by?: string
}

export type RateSources = Record<string, RateSource>

const GOV_UK = 'https://www.gov.uk/'

/** The words of a page, with one line per heading, paragraph, list item or table row */
export function textOf(html: string): string {
  const $ = cheerio.load(html)
  $('script,style,noscript,nav,header,footer').remove()
  // Feedback forms ask a new sum, or name their trap field afresh, on every visit
  $('form[class*="webform-submission"],[id^="webform-submission-"],fieldset.captcha').remove()
  $('tr,p,li,h1,h2,h3,h4,br').append('\n')
  $('td,th').append(' ')
  // Banners and menus outside the main part change on their own
  const main = $('main')
  const all = main.length === 1 && main.text().trim() ? main.text() : $.root().text()
  // legislation.gov.uk dates its "up to date with all changes" line afresh as days pass
  const words = all.replace(/(known to be in force on or before) \d{1,2} [A-Z][a-z]+ \d{4}/g, '$1')
  return words.replace(/[ \t ]+/g, ' ').replace(/ ?\n[\s]*/g, '\n').trim()
}

export interface Page {
  text: string
  /** When GOV.UK says the page last changed; other sites don't say */
  updated?: string
  /** GOV.UK has withdrawn the page, though it still loads */
  withdrawn?: boolean
}

interface GovUkContent {
  public_updated_at?: string
  withdrawn_notice?: { explanation?: string; withdrawn_at?: string }
  details?: {
    body?: string | Array<{ content_type: string; content: string }>
    parts?: Array<{ title: string; body: string }>
    /** Pages that send you on to a service keep their words in these */
    introductory_paragraph?: unknown
    more_information?: unknown
    will_continue_on?: string
  }
}

const words = (field: unknown): string =>
  typeof field === 'string' ? field
  : Array.isArray(field) ? (field as Array<{ content_type?: string; content?: string }>).find((f) => f.content_type === 'text/html')?.content ?? ''
  : ''

const TIMEOUT_MS = 30_000
const turn = createPacer()

/** One more try for a dropped connection or a server error, so a blip doesn't read as a lost page */
async function fetchOnce(url: string, get: typeof fetch): Promise<Response> {
  const attempt = async () => {
    // Real requests wait their turn; the time limit starts once it comes
    if (get === globalThis.fetch) await turn(url)
    return get(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  }
  try {
    const res = await attempt()
    if (res.status < 500) return res
  } catch {
    // Tried again below
  }
  return attempt()
}

const SAAS = 'https://www.saas.gov.uk/'
const sitemaps = new WeakMap<typeof fetch, Promise<string>>()

/**
 * The student funding agency for Scotland draws its pages in the browser, so a
 * script gets no words from them. Its sitemap does say when each page changed.
 */
async function saasPage(url: string, get: typeof fetch): Promise<Page> {
  let map = sitemaps.get(get)
  if (!map) {
    map = fetchOnce(`${SAAS}sitemap.xml`, get).then((res) => {
      if (!res.ok) throw new Error(`sitemap ${res.status}`)
      return res.text()
    })
    sitemaps.set(get, map)
    map.catch(() => sitemaps.delete(get))
  }
  const $ = cheerio.load(await map, { xml: true })
  const entry = $('url').filter((_, el) => $(el).children('loc').text().trim() === url.split('#')[0])
  if (entry.length === 0) throw new Error('not in the sitemap')
  return { text: '', updated: entry.children('lastmod').first().text().trim() || undefined }
}

/**
 * Some sites answer a script with a page that says "checking your browser" or
 * "access denied", and call it a success. Recorded as the page, it would hide
 * every later change, so it is treated as a page that could not be read.
 */
const BLOCK_WORDS = /just a moment|checking your browser|verify(?:ing)? (?:that )?you are (?:a )?human|access denied|attention required|unusual traffic|are you a robot|enable javascript and cookies/i
export function looksBlocked(text: string): boolean {
  // Some real pages are only a heading and a line, so shortness alone is not enough
  return text.length < 20 || (text.length < 1500 && BLOCK_WORDS.test(text))
}

export async function fetchPage(url: string, get: typeof fetch = fetch): Promise<Page> {
  if (url.startsWith(SAAS)) return saasPage(url, get)
  const govUk = url.startsWith(GOV_UK)
  const res = await fetchOnce(govUk ? `${GOV_UK}api/content/${url.slice(GOV_UK.length).split('#')[0]}` : url, get)
  if (!res.ok) throw new Error(`${res.status}`)
  if (!govUk) {
    const text = textOf(await res.text())
    if (looksBlocked(text)) throw new Error('the site sent a block page or no words')
    return { text }
  }
  const data = (await res.json()) as GovUkContent
  const details = data.details
  const html = [
    words(details?.introductory_paragraph),
    words(details?.body),
    ...(details?.parts ?? []).map((p) => `<h2>${p.title}</h2>${p.body}`),
    words(details?.more_information),
    details?.will_continue_on ? `<p>${details.will_continue_on}</p>` : '',
  ].join('\n')
  return { text: textOf(html), updated: data.public_updated_at, withdrawn: Boolean(data.withdrawn_notice?.withdrawn_at) }
}

/**
 * Every word on a page, with the headers and footers that `fetchPage` leaves out:
 * a contact number is often kept in one.
 */
export async function fetchAllWords(url: string, get: typeof fetch = fetch): Promise<string> {
  if (url.startsWith(GOV_UK)) return (await fetchPage(url, get)).text
  const res = await fetchOnce(url, get)
  if (!res.ok) throw new Error(`${res.status}`)
  const $ = cheerio.load(await res.text())
  $('script,style,noscript').remove()
  return $.root().text()
}

const asFigure = (found: string): number | undefined => {
  const value = Number(found.replace(/,/g, ''))
  return Number.isFinite(value) ? value : undefined
}

export function readFigure(text: string, pattern: string): number | undefined {
  const found = new RegExp(pattern, 'i').exec(text)?.[1]
  return found === undefined ? undefined : asFigure(found)
}

/** Every different figure the pattern fits on the page */
export function figuresFor(text: string, pattern: string): number[] {
  const all = [...text.matchAll(new RegExp(pattern, 'gi'))].map((m) => (m[1] === undefined ? undefined : asFigure(m[1])))
  return [...new Set(all.filter((v): v is number => v !== undefined))]
}

export interface SourcedResult {
  /** "group.key" to the figure now on the page */
  found: Record<string, number>
  /** Keys whose page or pattern no longer gives a figure, with the reason */
  missing: string[]
  /** For a key that takes the first of several figures: the ones passed over */
  alsoFits: Record<string, number[]>
  /** Keys on a site that refuses GitHub, when that is where this is running, with the page */
  refused: Record<string, string>
}

export async function readSources(sources: RateSources, load: (url: string) => Promise<Page> = fetchPage, github: boolean = onGitHub()): Promise<SourcedResult> {
  const pages = new Map<string, Promise<Page>>()
  const result: SourcedResult = { found: {}, missing: [], alsoFits: {}, refused: {} }
  for (const [key, source] of Object.entries(sources)) {
    if (!pages.has(source.url)) pages.set(source.url, load(source.url))
    try {
      const page = await pages.get(source.url)!
      const values = figuresFor(page.text, source.match).map((v) => v * (source.times ?? 1))
      if (page.withdrawn) result.missing.push(`${key}: ${source.url} has been withdrawn`)
      else if (values.length === 0) result.missing.push(`${key}: not found on ${source.url}`)
      else if (values.length > 1 && !source.first) result.missing.push(`${key}: the pattern fits ${values.join(' and ')} on ${source.url}`)
      else {
        result.found[key] = values[0]
        if (values.length > 1) result.alsoFits[key] = values.slice(1)
      }
    } catch (err) {
      const why = (err as Error).message
      if (expectedRefusal(source.url, why, github)) result.refused[key] = source.url
      else result.missing.push(`${key}: could not read ${source.url} (${why})`)
    }
  }
  return result
}

/** Put "group.key" figures into a copy of the rates, reporting what changed */
export function applyFigures(rates: Record<string, unknown>, found: Record<string, number>): { rates: Record<string, unknown>; changes: string[] } {
  const next = structuredClone(rates)
  const changes: string[] = []
  for (const [path, value] of Object.entries(found)) {
    const keys = path.split('.')
    const last = keys.pop()!
    let node: Record<string, unknown> | undefined = next
    for (const key of keys) node = node?.[key] as Record<string, unknown> | undefined
    if (!node || typeof node[last] !== 'number') {
      changes.push(`${path}: has a source but no figure in benefit-rates.json`)
      continue
    }
    if (node[last] !== value) {
      changes.push(`${path}: ${node[last] as number} → ${value}`)
      node[last] = value
    }
  }
  return { rates: next, changes }
}
