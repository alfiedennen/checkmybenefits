#!/usr/bin/env npx tsx
/** Reads every sourced figure and compares it with ours, writing nothing. For use when adding a source */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { readSources, applyFigures, type RateSources } from './sourced-rates.js'
import { bySite } from './refused-sites.js'

const here = import.meta.dirname ?? '.'
const rates = (JSON.parse(readFileSync(resolve(here, '../src/data/benefit-rates.json'), 'utf-8')) as { rates: Record<string, unknown> }).rates
const sources = JSON.parse(readFileSync(resolve(here, 'rate-sources.json'), 'utf-8')) as RateSources

readSources(sources).then(({ found, missing, refused }) => {
  const { changes } = applyFigures(rates, found)
  console.log(`${Object.keys(found).length} of ${Object.keys(sources).length} read`)
  if (Object.keys(refused).length > 0) console.log(`Not readable from GitHub: ${bySite(Object.values(refused))}`)
  for (const line of [...missing, ...changes]) console.log(line)
  if (missing.length + changes.length > 0) process.exit(3)
})
