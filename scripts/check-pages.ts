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
import { pagesOf, findings, numberFindings, report, fingerprint, type CheckedEntry, type CheckedLine, type Seen } from './page-check-helpers.js'

const here = import.meta.dirname ?? '.'
const CATALOGUE = resolve(here, '../src/data/entitlements.json')
const HELPLINES = resolve(here, '../src/data/helplines.json')
const PUBLIC_FUNDS = resolve(here, '../src/data/public-funds.json')
const BASELINE = resolve(here, 'page-checks.json')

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

  const pages = Object.keys(pagesOf(entries)).filter((url) => !accept || all || named.includes(url))
  for (const url of pages) {
    let page: Page | undefined
    try {
      page = await fetchPage(url)
    } catch (err) {
      broken[url] = (err as Error).message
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

  const found = findings(entries, baseline, now, broken, new Date().toISOString().slice(0, 10))

  // Each help line's number must still be on the page it was read from
  const words: Record<string, string> = {}
  const unread: Record<string, string> = {}
  for (const source of new Set(lines.map((l) => l.source).filter((s): s is string => Boolean(s)))) {
    try {
      words[source] = await fetchAllWords(source)
    } catch (err) {
      unread[source] = (err as Error).message
    }
  }
  found.push(...numberFindings(lines, words, unread))

  const text = report(found)
  console.log(text)
  if (process.env.PAGES_REPORT_PATH) writeFileSync(process.env.PAGES_REPORT_PATH, text + '\n', 'utf-8')
  if (found.length > 0) process.exit(3)
}

main()
