/** The pure part of the page check, kept apart so it can be tested without a network */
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
  kind: 'gone' | 'changed' | 'new' | 'closing' | 'review' | 'number'
  detail: string
  entries: string[]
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
  review: 'Entries due for review',
  number: 'Help line numbers to check in src/data/helplines.json',
}

export function report(found: Finding[]): string {
  if (found.length === 0) return 'Every page is as it was when last checked.'
  const lines = ['Check these entries against their pages and correct them. Then record each page you checked with `npx tsx scripts/check-pages.ts --accept <url>`.']
  for (const kind of Object.keys(TITLES) as Array<Finding['kind']>) {
    const of = found.filter((f) => f.kind === kind)
    if (of.length === 0) continue
    lines.push('', `### ${TITLES[kind]} (${of.length})`, ...of.map((f) => `- ${f.entries.join(', ')}: ${f.detail}`))
  }
  return lines.join('\n')
}
