#!/usr/bin/env npx tsx
/**
 * Keeps src/data/rent-limits.json in step with the Local Housing Allowance rates
 * GOV.UK publishes for the current tax year (England, Scotland and Wales).
 * Northern Ireland's are figures like any other, in scripts/rate-sources.json.
 *
 *   npx tsx scripts/update-rent-limits.ts
 *
 * Exit codes: 0 up to date or updated, 3 a person has to look (nothing written).
 * What happened is added to RATES_SUMMARY_PATH if set.
 */
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { NATIONS, decodeCsv, parseRentCsv, publicationUrl, updateRentLimits, type RentArea, type RentLimits } from './rent-limit-helpers.js'
import { taxYearFor } from '../src/utils/tax-year.js'

const PATH = resolve(import.meta.dirname ?? '.', '../src/data/rent-limits.json')
const SHOWN = 30

interface Publication {
  details?: { attachments?: Array<{ title: string; url: string; content_type?: string }> }
}

async function get(url: string): Promise<Response> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${res.status} from ${url}`)
  return res
}

async function published(taxYear: string): Promise<RentArea[]> {
  const page = publicationUrl(taxYear).replace('https://www.gov.uk/', 'https://www.gov.uk/api/content/')
  const files = ((await (await get(page)).json()) as Publication).details?.attachments?.filter((a) => a.content_type === 'text/csv') ?? []
  const areas: RentArea[] = []
  for (const nation of NATIONS) {
    const file = files.filter((a) => a.title.startsWith(`${nation}:`) && a.title.includes('monthly'))
    if (file.length !== 1) throw new Error(`expected one monthly spreadsheet for ${nation}, found ${file.length}`)
    areas.push(...parseRentCsv(decodeCsv(new Uint8Array(await (await get(file[0].url)).arrayBuffer()))))
  }
  return areas
}

function tell(lines: string[]) {
  console.log(lines.join('\n'))
  const path = process.env.RATES_SUMMARY_PATH
  if (path) appendFileSync(path, `\n${lines.join('\n')}\n`, 'utf-8')
}

async function main() {
  const current = JSON.parse(readFileSync(PATH, 'utf-8')) as RentLimits
  const taxYear = taxYearFor(new Date())
  let update
  try {
    update = updateRentLimits(current, await published(taxYear), taxYear)
  } catch (err) {
    tell(['### Rent limits could not be read', `The rates for ${taxYear} were looked for at ${publicationUrl(taxYear)}: ${(err as Error).message}`, `The app still uses those for ${current.tax_year}.`])
    process.exit(3)
  }
  const list = (items: string[]) => [...items.slice(0, SHOWN).map((i) => `- ${i}`), ...(items.length > SHOWN ? [`- and ${items.length - SHOWN} more`] : [])]
  if (!update.next) {
    tell(['### Rent limits need a person', `Nothing was changed. Compare ${publicationUrl(taxYear)} with src/data/rent-limits.json:`, ...list(update.problems)])
    process.exit(3)
  }
  if (update.changes.length === 0 && update.next.tax_year === current.tax_year) {
    console.log(`Rent limits are those published for ${taxYear}.`)
    return
  }
  writeFileSync(PATH, JSON.stringify(update.next, null, 1) + '\n', 'utf-8')
  tell([`### Rent limits (${update.changes.length} changed, now for ${taxYear})`, `From ${update.next.source}`, ...(update.changes.length ? list(update.changes) : ['- the figures are the same as last year’s'])])
}

main()
