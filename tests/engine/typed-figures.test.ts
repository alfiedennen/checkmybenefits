/**
 * Keeps government figures out of the code and the catalogue text, where the
 * weekly rates job cannot reach them.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import benefitRates from '../../src/data/benefit-rates.json'
import data from '../../src/data/entitlements.json'
import * as limits from '../../src/engine/limits.ts'
import { deriveBand } from '../../src/services/message-extractor.ts'

const rates = benefitRates.rates

/** Every name and short description shown to people, including a nation's own wording */
function shownText(node: unknown, id = ''): Array<[string, string]> {
  if (Array.isArray(node)) return node.flatMap((n) => shownText(n, id))
  if (node === null || typeof node !== 'object') return []
  const own = (node as { id?: string }).id ?? id
  return Object.entries(node).flatMap(([key, value]) =>
    (key === 'name' || key === 'short_description') && typeof value === 'string' ? [[own, value] as [string, string]] : shownText(value, own))
}

describe('catalogue text', () => {
  it('quotes money only through a {rate:} placeholder, so it follows the rates', () => {
    // "50p for every £1" is a ratio, not a figure that is uprated
    const typed = shownText(data.entitlements).filter(([, text]) => /£\s?\d/.test(text.replace(/for every £1\b/g, '')))
    expect(typed).toEqual([])
  })
})

describe('rules', () => {
  const folder = join(__dirname, '../../src/engine')
  const files = readdirSync(folder).filter((f) => f.endsWith('.ts') && f !== 'limits.ts')
  const code = (file: string) => readFileSync(join(folder, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|\s)\/\/.*$/gm, '$1')
    // The income bands have a test of their own below
    .replace(/const BAND_LIMITS[\s\S]*?\n}/, '')

  it('reads each government limit from the rates file instead of typing it', () => {
    const watched = new Set<number>([
      limits.PERSONAL_ALLOWANCE, limits.BASIC_RATE_LIMIT, limits.SAVINGS_LIMIT, limits.SAVINGS_IGNORED,
      limits.WINTER_FUEL_INCOME_LIMIT, limits.COURT_FEE_SAVINGS_LIMIT, limits.TAX_FREE_CHILDCARE_INCOME_LIMIT,
      limits.WALES_CHILDCARE_OFFER_INCOME_LIMIT, limits.WALES_HELP_TO_STAY_INCOME_LIMIT,
      limits.NIR_PENSION_RATES_CAPITAL, rates.home_housing.dro_debt,
    ])
    const typed = files.flatMap((file) =>
      [...code(file).matchAll(/(?<![\w.'])\d[\d_]{3,}(?![\w'])/g)]
        .filter((m) => watched.has(Number(m[0].replace(/_/g, ''))))
        .map((m) => `${file}: ${m[0]}`))
    expect(typed).toEqual([])
  })
})

/**
 * The income bands are named after tax thresholds ("under_12570"), so a new
 * threshold needs new bands and new quick replies, which is work for a person.
 */
describe('income bands', () => {
  it('still sit on the Personal Allowance, the savings limit and the higher-rate threshold', () => {
    for (const edge of [rates.personal_allowance, rates.universal_credit.capital_upper_threshold, rates.basic_rate_limit]) {
      expect(deriveBand(edge), `band edge ${edge}`).toBe(`under_${edge}`)
      expect(deriveBand(edge + 1), `band edge ${edge}`).not.toBe(`under_${edge}`)
    }
  })

  it('asks one debt question for both limits', () => {
    expect(rates.nir.dro_debt).toBe(rates.home_housing.dro_debt)
  })
})
