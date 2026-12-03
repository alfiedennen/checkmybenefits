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
import { EXPECTED_KEYS, findMissingKeys, nextTaxYear, taxYearFor, sourceUrlFor } from './rate-update-helpers.js'

const RATES_PATH = resolve(import.meta.dirname ?? '.', '../src/data/benefit-rates.json')
const SOURCES_PATH = resolve(import.meta.dirname ?? '.', 'rate-sources.json')

interface BenefitRatesFile {
  tax_year: string
  last_updated: string
  /** When the annual DWP rates last changed, which is what the tax year label rests on */
  core_rates_updated?: string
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

  const coreChanged = changedCount

  // Figures read one by one from the page each is published on
  const sourced = await readSources(JSON.parse(readFileSync(SOURCES_PATH, 'utf-8')) as RateSources)
  const applied = applyFigures(updatedRates, sourced.found)
  updatedRates = applied.rates
  changes.push(...applied.changes)
  changedCount += applied.changes.length

  for (const c of changes) console.log(`  ✓ ${c}`)

  // Values the parser is responsible for but could not find. These keep their
  // old value, which is how rates went stale unnoticed before — so say so loudly.
  const missing = [...findMissingKeys(parsed as unknown as Record<string, Record<string, number>>, EXPECTED_KEYS), ...sourced.missing]

  console.log(`\nParsed: ${changedCount} changed, ${unchangedCount} unchanged, ${missing.length} expected values not found\n`)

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

  const coreRejected = first.rejected.filter((key) => key.split('.')[0] in EXPECTED_KEYS || key.startsWith('state_pension')).length
  const coreTaken = Math.max(0, coreChanged - coreRejected)
  const coreUpdated = currentFile.core_rates_updated ?? currentFile.last_updated
  const { taxYear, bumped: bumpTaxYear, stuck: taxYearStuck } = nextTaxYear(currentFile.tax_year, coreUpdated, coreTaken, today)
  const currentTaxYear = taxYearFor(today)

  if (taxYearStuck) {
    console.log(`⚠ Rates are labelled ${currentFile.tax_year} but the current tax year is ${currentTaxYear} and no changed rates were found.\n`)
  }

  const needsAttention = missing.length > 0 || taxYearStuck || leftOut.length > 0

  const summary = [
    `Automated benefit rate update from GOV.UK (${today.toISOString().split('T')[0]}).`,
    '',
    `**Tax year:** ${taxYear}${bumpTaxYear ? ` (was ${currentFile.tax_year})` : ''}`,
    '',
    `### Changed (${changes.length})`,
    ...(changes.length ? changes.map(c => `- ${c}`) : ['- none']),
    '',
    `### Expected values not found (${missing.length})`,
    ...(missing.length
      ? ['These kept their old values. The page wording has probably changed and the pattern or parser needs updating:', ...missing.map(m => `- ${m}`)]
      : ['- none']),
    ...(leftOut.length ? ['', `### Left out as too big a change (${leftOut.length})`, 'Check each against its page and set it by hand:', ...leftOut.map(e => `- ${e}`)] : []),
    ...(taxYearStuck ? ['', `**Warning:** rates are labelled ${currentFile.tax_year} but the current tax year is ${currentTaxYear}.`] : []),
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
    last_updated: today.toISOString().split('T')[0],
    core_rates_updated: coreTaken > 0 ? today.toISOString().split('T')[0] : coreUpdated,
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
