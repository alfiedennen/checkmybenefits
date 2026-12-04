/** The pure part of the page check, kept apart so it can be tested without a network */
import { HOW_TO_READ_THEM, bySite } from './refused-sites.js'
import { createHash } from 'node:crypto'

export interface CheckedEntry {
  id: string
  application_url?: string | null
  /** Other pages the entry's facts were checked on */
  verified_on?: string[]
  nations?: Record<string, { application_url?: string }>
  available_until?: string
  /** A date by which someone must look again, for changes announced but not yet made */
  review_by?: string
}

export interface Seen {
  updated: string | null
  /** A fingerprint of the words, because most sites give no date and GOV.UK's often stays put */
  hash?: string
  withdrawn?: boolean
}

/** The same words give the same fingerprint however they are spaced */
export const fingerprint = (text: string): string =>
  createHash('sha256').update(text.toLowerCase().replace(/\s+/g, ' ').trim()).digest('hex').slice(0, 16)

export interface Finding {
  kind: 'gone' | 'changed' | 'new' | 'closing' | 'review' | 'number' | 'newer'
  detail: string
  entries: string[]
}

/**
 * A page named for a year ("...-2026-to-2027") goes on loading, and saying what
 * it always said, after the next year's page is published at a new address. So
 * nothing that reads it would ever notice. Anything resting on one must carry a
 * date to look again, and the weekly check tries next year's address itself.
 */
const NAMED_FROM = 2025
/** Acts and regulations are named for the year they were made, and stay in force */
const NAMED_FOR_GOOD = /^https:\/\/www\.legislation\.gov\.uk\//
/** "/2026/10/20/" is the day a page was published, not what it covers */
const A_DATE_IN_THE_PATH = /^\/20\d\d\/\d\d\/\d\d\//
const YEAR = /(?<!\d)(20\d\d)(?:(-to-|-|)(20\d\d|\d\d)(?!\d))?/g

interface NamedYear { at: number; text: string; next: string | undefined }

function yearsNamed(url: string): NamedYear[] {
  if (NAMED_FOR_GOOD.test(url)) return []
  const found: NamedYear[] = []
  for (const m of url.matchAll(YEAR)) {
    if (A_DATE_IN_THE_PATH.test(url.slice(m.index - 1))) continue
    const from = Number(m[1])
    // "2026-27" and "2026-2027" are one year's span. "2026-to-31-march" is not
    const short = m[3]?.length === 2
    const second = m[3] === undefined ? undefined : short ? (Number(m[3]) === (from + 1) % 100 ? from + 1 : undefined) : Number(m[3])
    const spans = second !== undefined && second > from
    const to = spans ? second : from
    if (to < NAMED_FROM) continue
    const next = !spans ? String(from + 1)
      : to === from + 1 ? `${from + 1}${m[2]}${short ? String((to + 1) % 100).padStart(2, '0') : to + 1}`
      // "2027-2033" is a plan's whole life: there is no telling what follows it
      : undefined
    found.push({ at: m.index, text: spans ? m[0] : m[1], next })
  }
  return found
}

/** True if the address names a recent year, so a later one will replace it */
export const namedForYear = (url: string): boolean => yearsNamed(url).length > 0

/** The same address with each year moved on by one, where that can be worked out */
export function nextYearAddress(url: string): string | undefined {
  const years = yearsNamed(url)
  if (years.length === 0 || years.some((y) => y.next === undefined)) return undefined
  // From the end, so that earlier places in the address stay where they were
  return years.reduceRight((address, y) => address.slice(0, y.at) + y.next + address.slice(y.at + y.text.length), url)
}

/** A figure's source, as far as the page check needs it */
export interface CheckedSource {
  url: string
  /** A date by which someone must look for the page that replaces this one */
  review_by?: string
}

/** Figures read from a page whose date to look again has come */
export function sourceFindings(sources: Record<string, CheckedSource>, today: string): Finding[] {
  const due: Record<string, string[]> = {}
  for (const [key, source] of Object.entries(sources)) {
    if (source.review_by && source.review_by <= today) (due[`${source.url} (due ${source.review_by}: look for the page that replaces it, then set the new address and date in scripts/rate-sources.json)`] ??= []).push(key)
  }
  return Object.entries(due).map(([detail, keys]) => ({ kind: 'review' as const, detail, entries: [`figures ${keys.join(', ')}`] }))
}

/** Something no job can re-read, listed in scripts/hand-checks.json */
export interface HandCheck {
  id: string
  what: string
  /** The file to correct */
  where: string
  review_by: string
  source?: string
  /** Figures in benefit-rates.json that are worked out by hand */
  figures?: string[]
}

/** Hand-kept things whose date to look again has come */
export function handFindings(items: HandCheck[], today: string): Finding[] {
  return items.filter((i) => i.review_by <= today).map((i) => ({
    kind: 'review' as const,
    detail: `due ${i.review_by}: ${i.what} (${i.where}${i.source ? `, against ${i.source}` : ''}). Then move its date on in scripts/hand-checks.json`,
    entries: [`by hand: ${i.id}`],
  }))
}

/**
 * Pages whose next year's address already answers. `known` are the addresses
 * already in use, which need no telling; `live` says whether an address loads a
 * real page for that year.
 */
export async function newerFindings(pages: Record<string, string[]>, live: (url: string) => Promise<boolean>): Promise<Finding[]> {
  const found: Finding[] = []
  for (const [url, users] of Object.entries(pages)) {
    const next = nextYearAddress(url)
    if (!next || next in pages) continue
    if (await live(next)) found.push({ kind: 'newer', detail: `${next} is now published, in place of ${url}`, entries: users })
  }
  return found
}

/** A phone line the app gives out, with the page its number was read from */
export interface CheckedLine {
  id: string
  phone?: string
  sms?: string
  source?: string
}

/** True if the number is on the page, however its digits are spaced there */
export function hasNumber(text: string, number: string): boolean {
  const digits = number.replace(/\D/g, '').split('')
  return new RegExp(`(?<!\\d)${digits.join('[\\s().-]*')}(?!\\d)`).test(text)
}

/**
 * Help lines whose number is no longer on the page it came from. These pages are
 * rewritten often, so it is the number that is watched and not every word.
 */
export function numberFindings(lines: CheckedLine[], text: Record<string, string>, broken: Record<string, string>): Finding[] {
  const found: Finding[] = []
  for (const line of lines) {
    const number = line.phone ?? line.sms
    if (!line.source || !number) continue
    if (broken[line.source]) found.push({ kind: 'gone', detail: `${line.source} (${broken[line.source]})`, entries: [`help line ${line.id}`] })
    else if (text[line.source] !== undefined && !hasNumber(text[line.source], number))
      found.push({ kind: 'number', detail: `${number} is no longer on ${line.source}`, entries: [`help line ${line.id}`] })
  }
  return found
}

/** Every page the catalogue rests on, with the entries that rest on it */
export function pagesOf(entries: CheckedEntry[]): Record<string, string[]> {
  const pages: Record<string, string[]> = {}
  for (const e of entries) {
    const urls = [e.application_url, ...(e.verified_on ?? []), ...Object.values(e.nations ?? {}).map((n) => n.application_url)]
    for (const url of new Set(urls)) {
      if (url?.startsWith('http')) (pages[url] ??= []).push(e.id)
    }
  }
  return pages
}

const SOON_DAYS = 30
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)

export function findings(
  entries: CheckedEntry[],
  baseline: Record<string, Seen>,
  now: Record<string, Seen>,
  broken: Record<string, string>,
  today: string,
): Finding[] {
  const found: Finding[] = []
  for (const [url, ids] of Object.entries(pagesOf(entries))) {
    if (broken[url]) found.push({ kind: 'gone', detail: `${url} (${broken[url]})`, entries: ids })
    else if (!baseline[url]) found.push({ kind: 'new', detail: url, entries: ids })
    else if (now[url]?.withdrawn) found.push({ kind: 'gone', detail: `${url} (withdrawn)`, entries: ids })
    else if (now[url] && (now[url].updated !== baseline[url].updated || now[url].hash !== baseline[url].hash))
      found.push({ kind: 'changed', detail: `${url}${now[url].updated !== baseline[url].updated && now[url].updated ? ` (dated ${now[url].updated.slice(0, 10)})` : ''}`, entries: ids })
  }
  for (const e of entries) {
    if (e.available_until && daysBetween(today, e.available_until) <= SOON_DAYS)
      found.push({ kind: 'closing', detail: `${e.available_until}${e.available_until < today ? ' (passed: it no longer shows, so remove it)' : ''}`, entries: [e.id] })
    if (e.review_by && e.review_by <= today) found.push({ kind: 'review', detail: `due ${e.review_by}`, entries: [e.id] })
  }
  return found
}

const TITLES: Record<Finding['kind'], string> = {
  gone: 'Pages that could not be read',
  changed: 'Pages that have changed since they were last checked',
  new: 'Pages never recorded as checked',
  closing: 'Entries closing',
  review: 'Entries and figures due for review',
  newer: 'Pages with a newer year now published',
  number: 'Help line numbers to check in src/data/helplines.json',
}

/** `refused` are pages on sites that refuse GitHub: named, but nothing anyone must do this week */
export function report(found: Finding[], refused: string[] = []): string {
  const notRead = refused.length
    ? ['', `### Not read here (${refused.length})`, `These sites refuse GitHub's machines, so changes to these pages are only seen when [the check is run from home](${HOW_TO_READ_THEM}): ${bySite(refused)}.`]
    : []
  if (found.length === 0) return [refused.length ? 'Every page that could be read is as it was when last checked.' : 'Every page is as it was when last checked.', ...notRead].join('\n')
  const lines = ['Check these entries against their pages and correct them. Then record each page you checked with `npx tsx scripts/check-pages.ts --accept <url>`.']
  for (const kind of Object.keys(TITLES) as Array<Finding['kind']>) {
    const of = found.filter((f) => f.kind === kind)
    if (of.length === 0) continue
    lines.push('', `### ${TITLES[kind]} (${of.length})`, ...of.map((f) => `- ${f.entries.join(', ')}: ${f.detail}`))
  }
  return [...lines, ...notRead].join('\n')
}
