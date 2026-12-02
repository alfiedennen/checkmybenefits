#!/usr/bin/env npx tsx
/**
 * DWP rates watch
 *
 * Runs daily. Decides whether the rate update workflow needs to run now,
 * rather than waiting for its weekly schedule, and reports the state of the
 * DWP "Benefit and pension rates" publications.
 *
 * An update is needed when our rates file is labelled with an older tax year
 * than the one we are in — that is, new rates took effect on 6 April and we
 * have not picked them up yet.
 *
 * Note: DWP publishes next year's rates around November, months before they
 * take effect, and the GOV.UK benefit pages only change in April. So a new
 * publication on its own is logged but does not trigger an update. (The
 * previous version of this script searched a general DWP feed for the
 * publication, never found it among unrelated news, and never triggered.)
 *
 * Usage: npx tsx scripts/check-dwp-feed.ts
 */

import { readFileSync, appendFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { taxYearFor, compareTaxYears, sourceUrlFor } from './rate-update-helpers.js'

const RATES_PATH = resolve(import.meta.dirname ?? '.', '../src/data/benefit-rates.json')

/** Look up a DWP annual rates publication via the GOV.UK Content API. */
async function publicationInfo(taxYear: string): Promise<{ published: string, updated: string } | null> {
  const url = sourceUrlFor(taxYear).replace('https://www.gov.uk/', 'https://www.gov.uk/api/content/')
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    const data = await res.json() as { first_published_at?: string, public_updated_at?: string }
    return { published: data.first_published_at ?? '', updated: data.public_updated_at ?? '' }
  } catch {
    return null
  }
}

function nextTaxYear(taxYear: string): string {
  const start = Number(taxYear.slice(0, 4)) + 1
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`
}

async function main() {
  const ratesFile = JSON.parse(readFileSync(RATES_PATH, 'utf-8'))
  const currentTaxYear = taxYearFor(new Date())
  console.log(`Rates file: tax year ${ratesFile.tax_year}, last updated ${ratesFile.last_updated}`)
  console.log(`Current tax year: ${currentTaxYear}`)

  for (const year of [currentTaxYear, nextTaxYear(currentTaxYear)]) {
    const info = await publicationInfo(year)
    console.log(info
      ? `DWP rates publication for ${year}: published ${info.published.slice(0, 10)}, last updated ${info.updated.slice(0, 10)}`
      : `DWP rates publication for ${year}: not published yet`)
  }

  const behind = compareTaxYears(ratesFile.tax_year, currentTaxYear) < 0

  if (behind) {
    console.log(`\n⚠ Rates are from ${ratesFile.tax_year} but we are in ${currentTaxYear} — update needed`)
  } else {
    console.log('\n✓ Rates are for the current tax year')
  }

  setOutput('update_needed', behind ? 'true' : 'false')
}

/** Set a GitHub Actions output variable */
function setOutput(name: string, value: string) {
  const outputFile = process.env.GITHUB_OUTPUT
  if (outputFile) appendFileSync(outputFile, `${name}=${value}\n`)
}

main()
