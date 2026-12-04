#!/usr/bin/env npx tsx
/**
 * Says which catalogue entries need a person to look at them again: a page they
 * rest on has changed or gone, or the entry is closing or due for review.
 *
 *   npx tsx scripts/check-pages.ts            report
 *   npx tsx scripts/check-pages.ts --accept <url>...   after reviewing those pages, record what they say now
 *   npx tsx scripts/check-pages.ts --accept --all      record every page; only after reviewing them all
 *
 * Set NODE_OPTIONS=--max-http-header-size=65536, or some sites read as broken.
 *
 * Exit codes: 0 nothing to do, 3 something to look at (the report is written to
 * PAGES_REPORT_PATH if set).
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { fetchPage, fetchAllWords, type Page } from './sourced-rates.js'
import { expectedRefusal } from './refused-sites.js'
import { pagesOf, findings, numberFindings, sourceFindings, handFindings, newerFindings, report, fingerprint, type CheckedEntry, type CheckedLine, type CheckedSource, type HandCheck, type Seen } from './page-check-helpers.js'

const here = import.meta.dirname ?? '.'
const CATALOGUE = resolve(here, '../src/data/entitlements.json')
const HELPLINES = resolve(here, '../src/data/helplines.json')
const PUBLIC_FUNDS = resolve(here, '../src/data/public-funds.json')
const BASELINE = resolve(here, 'page-checks.json')
const SOURCES = resolve(here, 'rate-sources.json')
const BY_HAND = resolve(here, 'hand-checks.json')

/** True if the address loads a real page that speaks of the latest year in it */
async function isPublished(url: string): Promise<boolean> {
  const year = Math.max(...[...url.matchAll(/20\d\d/g)].map((m) => Number(m[0])))
  try {
    const page = await fetchPage(url)
    return !page.withdrawn && page.text.includes(String(year))
  } catch {
    return false
  }
}

async function main() {
  const accept = process.argv.includes('--accept')
  const all = process.argv.includes('--all')
  const named = process.argv.slice(2).filter((a) => a.startsWith('http'))
  if (accept && !all && named.length === 0) {
    console.error('Name the pages you reviewed, or add --all if you reviewed every one.')
    process.exit(1)
  }
  const catalogue = (JSON.parse(readFileSync(CATALOGUE, 'utf-8')) as { entitlements: CheckedEntry[] }).entitlements
  // The Home Office list of what counts as public funds is watched like any entry's page
  const publicFunds = JSON.parse(readFileSync(PUBLIC_FUNDS, 'utf-8')) as { source: string }
  const entries: CheckedEntry[] = [...catalogue, { id: 'public funds list (src/data/public-funds.json)', verified_on: [publicFunds.source] }]
  const lines = (JSON.parse(readFileSync(HELPLINES, 'utf-8')) as { lines: CheckedLine[] }).lines
  const baseline: Record<string, Seen> = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf-8')) : {}
  const now: Record<string, Seen> = {}
  const broken: Record<string, string> = {}
  // On GitHub, pages on sites that refuse it
  const refused: string[] = []

  const pages = Object.keys(pagesOf(entries)).filter((url) => !accept || all || named.includes(url))
  for (const url of pages) {
    let page: Page | undefined
    try {
      page = await fetchPage(url)
    } catch (err) {
      const why = (err as Error).message
      if (expectedRefusal(url, why)) refused.push(url)
      else broken[url] = why
    }
    if (page) now[url] = { updated: page.updated ?? null, hash: fingerprint(page.text), ...(page.withdrawn ? { withdrawn: true } : {}) }
  }

  if (accept) {
    // A page that could not be read keeps what was last accepted
    writeFileSync(BASELINE, JSON.stringify({ ...baseline, ...now }, null, 2) + '\n', 'utf-8')
    console.log(`Recorded ${Object.keys(now).length} pages.`)
    for (const [url, why] of Object.entries(broken)) console.log(`Not recorded: ${url} (${why})`)
    return
  }

  const today = new Date().toISOString().slice(0, 10)
  const found = findings(entries, baseline, now, broken, today)

  // Figures read from a page named for a year, and any page whose next year is out
  const sources = JSON.parse(readFileSync(SOURCES, 'utf-8')) as Record<string, CheckedSource>
  found.push(...sourceFindings(sources, today))
  found.push(...handFindings((JSON.parse(readFileSync(BY_HAND, 'utf-8')) as { items: HandCheck[] }).items, today))
  const everyPage = pagesOf(entries)
  for (const [key, source] of Object.entries(sources)) (everyPage[source.url] ??= []).push(`figure ${key}`)
  found.push(...await newerFindings(everyPage, isPublished))

  // Each help line's number must still be on the page it was read from
  const words: Record<string, string> = {}
  const unread: Record<string, string> = {}
  for (const source of new Set(lines.map((l) => l.source).filter((s): s is string => Boolean(s)))) {
    try {
      words[source] = await fetchAllWords(source)
    } catch (err) {
      const why = (err as Error).message
      if (expectedRefusal(source, why)) refused.push(source)
      else unread[source] = why
    }
  }
  found.push(...numberFindings(lines, words, unread))

  const text = report(found, refused)
  console.log(text)
  if (process.env.PAGES_REPORT_PATH) writeFileSync(process.env.PAGES_REPORT_PATH, text + '\n', 'utf-8')
  if (found.length > 0) process.exit(3)
}

main()
