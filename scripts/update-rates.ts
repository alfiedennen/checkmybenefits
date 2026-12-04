#!/usr/bin/env npx tsx
/**
 * Benefit rate auto-updater
 *
 * Fetches current benefit rates from GOV.UK Content API,
 * validates against the existing rates, and writes updated
 * benefit-rates.json if values have changed.
 *
 * Usage: npx tsx scripts/update-rates.ts
 *
 * Exit codes:
 *   0 — success (updated or no changes), every expected value was found
 *   1 — the file as a whole fails validation (rates not written)
 *   2 — fetch/parse errors
 *   3 — rates written (or unchanged) but needs a human look: some expected
 *       values could not be read from GOV.UK, or the tax year label is behind
 *
 * A markdown summary is written to RATES_SUMMARY_PATH (if set) for use as a
 * pull request body.
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseAllRates } from './parse-gov-uk-rates.js'
import { validateRates } from './validate-rates.js'
import { readSources, applyFigures, type RateSources } from './sourced-rates.js'
import { HOW_TO_READ_THEM, bySite } from './refused-sites.js'
import { EXPECTED_KEYS, UPRATING_QUORUM, changedThisSeason, coreBenefitsIn, findMissingKeys, isUprating, nextTaxYear, notYetChanged, parserPageFor, taxYearFor, sourceUrlFor } from './rate-update-helpers.js'

const RATES_PATH = resolve(import.meta.dirname ?? '.', '../src/data/benefit-rates.json')
const SOURCES_PATH = resolve(import.meta.dirname ?? '.', 'rate-sources.json')

interface BenefitRatesFile {
  tax_year: string
  last_updated: string
  /** When the annual DWP rates last changed, which is what the tax year label rests on */
  core_rates_updated?: string
  /** The day each of the yearly benefits last had a figure change, by benefit */
  core_changed_on?: Record<string, string>
  source: string
  rates: Record<string, unknown>
}

function writeSummary(lines: string[]) {
  const path = process.env.RATES_SUMMARY_PATH
  if (path) writeFileSync(path, lines.join('\n') + '\n', 'utf-8')
}

async function main() {
  console.log('Fetching benefit rates from GOV.UK Content API...\n')

  // Load current rates
  const currentFile: BenefitRatesFile = JSON.parse(readFileSync(RATES_PATH, 'utf-8'))
  const currentRates = currentFile.rates

  // Fetch and parse new rates
  let parsed
  try {
    parsed = await parseAllRates()
  } catch (err) {
    console.error('Failed to fetch/parse rates:', err)
    process.exit(2)
  }

  // Merge parsed rates into the existing structure
  // We only update values we successfully parsed — missing values keep their old values
  let updatedRates = { ...currentRates } as Record<string, unknown>
  const changes: string[] = []

  let changedCount = 0
  let unchangedCount = 0

  for (const [benefit, parsedValues] of Object.entries(parsed)) {
    const existing = (currentRates as Record<string, Record<string, unknown>>)[benefit]

    if (existing && typeof existing === 'object') {
      // Nested benefit object (e.g., attendance_allowance: { lower_weekly: 73.9, ... })
      const updated = { ...existing }
      for (const [key, newVal] of Object.entries(parsedValues)) {
        if (typeof newVal !== 'number' || isNaN(newVal)) continue

        const oldVal = existing[key]
        if (typeof oldVal === 'number' && oldVal === newVal) {
          unchangedCount++
        } else if (typeof oldVal === 'number') {
          changes.push(`${benefit}.${key}: ${oldVal} → ${newVal}`)
          changedCount++
        } else {
          changes.push(`${benefit}.${key}: ${newVal} (new)`)
          changedCount++
        }
        updated[key] = newVal
      }

      updatedRates[benefit] = updated
    } else {
      // Flat keys in the rates object (e.g., state_pension parser returns
      // { state_pension_full_new_weekly: 230.25 } and the key lives at rates.state_pension_full_new_weekly)
      for (const [key, newVal] of Object.entries(parsedValues)) {
        if (typeof newVal !== 'number' || isNaN(newVal)) continue

        const oldVal = currentRates[key]
        if (typeof oldVal === 'number' && oldVal === newVal) {
          unchangedCount++
        } else if (typeof oldVal === 'number') {
          changes.push(`${key}: ${oldVal} → ${newVal}`)
          changedCount++
        } else {
          changes.push(`${key}: ${newVal} (new)`)
          changedCount++
        }
        updatedRates[key] = newVal
      }
    }
  }

  // The yearly DWP rates, which the year label rests on
  const coreChanges = [...changes]

  // Figures read one by one from the page each is published on
  const sources = JSON.parse(readFileSync(SOURCES_PATH, 'utf-8')) as RateSources
  const sourced = await readSources(sources)
  const applied = applyFigures(updatedRates, sourced.found)
  updatedRates = applied.rates
  changes.push(...applied.changes)
  changedCount += applied.changes.length

  /** Where a changed figure was read, and what else the pattern fitted there, for whoever reviews it */
  const withPage = (change: string): string => {
    const key = change.split(':')[0]
    const source = sources[key]
    if (!source) {
      const page = parserPageFor(key)
      return page ? `${change} ([page](${page}))` : change
    }
    const others = sourced.alsoFits[key]
    return `${change} ([page](${source.url}))${others ? `. The first of ${others.length + 1} figures the pattern fits: the others are ${others.join(', ')}` : ''}`
  }

  for (const c of changes) console.log(`  ✓ ${c}`)

  // Values the parser is responsible for but could not find. These keep their
  // old value, which is how rates went stale unnoticed before — so say so loudly.
  const missing = [...findMissingKeys(parsed as unknown as Record<string, Record<string, number>>, EXPECTED_KEYS), ...sourced.missing]

  console.log(`\nParsed: ${changedCount} changed, ${unchangedCount} unchanged, ${missing.length} expected values not found\n`)

  // Expected on GitHub and nowhere else, so said without failing the run
  const refused = Object.values(sourced.refused)
  if (refused.length > 0) console.log(`${refused.length} figures are on sites that refuse GitHub and were not read here: ${bySite(refused)}\n`)

  if (missing.length > 0) {
    console.log('Could not read these values from GOV.UK (old values kept — check the page wording):')
    for (const m of missing) console.log(`  ⚠ ${m}`)
    console.log()
  }

  // A figure that moved too far is probably a misread. Leave it as it was and take the rest
  const today = new Date()
  const first = validateRates(updatedRates, currentRates as Record<string, unknown>, taxYearFor(today))
  const leftOut = first.errors.filter((e) => first.rejected.some((key) => e.startsWith(`${key}: `)))
  if (first.rejected.length > 0) {
    const held: Record<string, number> = {}
    for (const key of first.rejected) {
      const old = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], currentRates)
      if (typeof old === 'number') held[key] = old
    }
    updatedRates = applyFigures(updatedRates, held).rates
    const kept = changes.filter((c) => !first.rejected.some((key) => c.startsWith(`${key}: `)))
    changedCount -= changes.length - kept.length
    changes.splice(0, changes.length, ...kept)
    console.log('Left out as too big a change to take unchecked:')
    for (const e of leftOut) console.log(`  ✗ ${e}`)
    console.log()
  }

  // How many of the yearly benefits moved, not counting figures that were left out
  const coreTaken = coreBenefitsIn(coreChanges.filter((c) => changes.includes(c)))
  const todayDate = today.toISOString().split('T')[0]
  const coreChangedOn = { ...currentFile.core_changed_on, ...Object.fromEntries(coreTaken.map((benefit) => [benefit, todayDate])) }
  const season = changedThisSeason(coreChangedOn, today)
  const uprating = coreTaken.length > 0 && isUprating(season.length)
  const coreUpdated = currentFile.core_rates_updated ?? currentFile.last_updated
  const { taxYear, bumped: bumpTaxYear, stuck: taxYearStuck } = nextTaxYear(currentFile.tax_year, coreUpdated, season.length, today)
  const currentTaxYear = taxYearFor(today)
  // The label can move while a page is still showing last year's figure
  const stillOld = bumpTaxYear ? notYetChanged(season) : []

  if (taxYearStuck) {
    console.log(`⚠ Rates are labelled ${currentFile.tax_year} but the current tax year is ${currentTaxYear}, and too few of the yearly rates have changed (this season: ${season.join(', ') || 'none'}).\n`)
  }
  if (stillOld.length > 0) {
    console.log(`⚠ The year label is moving to ${taxYear}, but these have not changed this season: ${stillOld.join(', ')}.\n`)
  }

  const needsAttention = missing.length > 0 || taxYearStuck || leftOut.length > 0 || stillOld.length > 0

  const summary = [
    `Automated benefit rate update from GOV.UK (${today.toISOString().split('T')[0]}).`,
    '',
    `**Tax year:** ${taxYear}${bumpTaxYear ? ` (was ${currentFile.tax_year})` : ''}`,
    '',
    ...(stillOld.length
      ? [`**Check before merging:** the year label moves to ${taxYear}, but these have not changed this season: ${stillOld.join(', ')}. Their pages may not be updated yet.`, '']
      : []),
    `### Changed (${changes.length})`,
    ...(changes.length ? changes.map(c => `- ${withPage(c)}`) : ['- none']),
    '',
    `### Expected values not found (${missing.length})`,
    ...(missing.length
      ? ['These kept their old values. The page wording has probably changed and the pattern or parser needs updating:', ...missing.map(m => `- ${m}`)]
      : ['- none']),
    ...(refused.length ? ['', `### Not read here (${refused.length})`, `These sites refuse GitHub's machines, so their figures are unchanged in this pull request and are [read from home](${HOW_TO_READ_THEM}): ${bySite(refused)}.`] : []),
    ...(leftOut.length ? ['', `### Left out as too big a change (${leftOut.length})`, 'Check each against its page and set it by hand:', ...leftOut.map(e => `- ${e}`)] : []),
    ...(taxYearStuck ? ['', `**Warning:** rates are labelled ${currentFile.tax_year} but the current tax year is ${currentTaxYear}. The label moves on when at least ${UPRATING_QUORUM} of the yearly benefits have changed since 1 February; so far: ${season.join(', ') || 'none'}.`] : []),
    '',
    'Values with no source in scripts/rate-sources.json or the parser are not checked by this job and need a manual review each April.',
  ]

  if (changedCount === 0 && !bumpTaxYear) {
    console.log('No rate changes detected. benefit-rates.json is up to date.')
    writeSummary(summary)
    if (needsAttention) process.exit(3)
    return
  }

  // Validate before writing
  const validation = validateRates(updatedRates, currentRates as Record<string, unknown>, taxYear)

  if (validation.warnings.length > 0) {
    console.log('Warnings:')
    for (const w of validation.warnings) console.log(`  ⚠ ${w}`)
    console.log()
  }

  if (!validation.valid) {
    console.error('Validation FAILED — rates not written:')
    for (const e of validation.errors) console.error(`  ✗ ${e}`)
    writeSummary([...summary, '', '### Validation failed — rates not written', ...validation.errors.map(e => `- ${e}`)])
    process.exit(1)
  }

  // Write updated file
  const updatedFile: BenefitRatesFile = {
    tax_year: taxYear,
    last_updated: todayDate,
    core_rates_updated: uprating ? todayDate : coreUpdated,
    core_changed_on: coreChangedOn,
    source: bumpTaxYear ? sourceUrlFor(taxYear) : currentFile.source,
    rates: updatedRates,
  }

  writeFileSync(RATES_PATH, JSON.stringify(updatedFile, null, 2) + '\n', 'utf-8')
  console.log(`✓ Updated benefit-rates.json (${changedCount} changes, tax year ${taxYear})`)

  writeSummary([
    ...summary,
    ...(validation.warnings.length ? ['', '### Validation warnings', ...validation.warnings.map(w => `- ${w}`)] : []),
  ])

  if (needsAttention) process.exit(3)
}

main()
