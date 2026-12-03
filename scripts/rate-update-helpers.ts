/**
 * Pure helpers for the benefit rate updater (kept separate so they can be unit tested).
 */
import { compareTaxYears, taxYearFor } from '../src/utils/tax-year.js'

export { compareTaxYears, taxYearFor }

/**
 * Values the GOV.UK parser is responsible for. If any of these cannot be read,
 * the updater reports it instead of silently keeping last year's figure.
 */
export const EXPECTED_KEYS: Record<string, string[]> = {
  attendance_allowance: ['lower_weekly', 'higher_weekly'],
  pension_credit: ['single_weekly', 'couple_weekly', 'savings_credit_single_max_weekly', 'savings_credit_couple_max_weekly'],
  carers_allowance: ['weekly', 'earnings_limit_weekly'],
  child_benefit: ['first_child_weekly', 'additional_child_weekly', 'hicbc_threshold', 'hicbc_full_clawback'],
  universal_credit: [
    'standard_allowance_single_under_25_monthly',
    'standard_allowance_single_25_plus_monthly',
    'standard_allowance_couple_under_25_monthly',
    'standard_allowance_couple_25_plus_monthly',
    'child_element_first_monthly',
    'child_element_subsequent_monthly',
    'disabled_child_lower_monthly',
    'disabled_child_higher_monthly',
    'carer_element_monthly',
    'lcwra_element_monthly',
    'lcwra_element_new_claim_monthly',
    'childcare_one_child_max_monthly',
    'childcare_two_children_max_monthly',
    'capital_lower_threshold',
    'capital_upper_threshold',
  ],
  pip: ['daily_living_standard_weekly', 'daily_living_enhanced_weekly', 'mobility_standard_weekly', 'mobility_enhanced_weekly'],
  marriage_allowance: ['transferable_amount', 'annual_value'],
  maternity_allowance: ['weekly', 'duration_weeks'],
  bereavement_support_payment: ['higher_lump_sum', 'higher_monthly', 'standard_lump_sum', 'standard_monthly', 'duration_months'],
  state_pension: ['state_pension_full_new_weekly'],
}

/** Where the parser reads each benefit, under https://www.gov.uk */
const PARSER_PAGES: Record<string, string> = {
  attendance_allowance: '/attendance-allowance',
  pension_credit: '/pension-credit',
  carers_allowance: '/carers-allowance',
  child_benefit: '/child-benefit',
  universal_credit: '/universal-credit',
  pip: '/pip',
  marriage_allowance: '/marriage-allowance',
  maternity_allowance: '/maternity-allowance',
  bereavement_support_payment: '/bereavement-support-payment',
  state_pension: '/new-state-pension',
}

/** The page the parser read a figure on, for whoever checks the change */
export function parserPageFor(key: string, expected: Record<string, string[]> = EXPECTED_KEYS): string | undefined {
  const [first, second] = key.split('.')
  // The State Pension's figures are kept at the top level of the file
  const benefit = second === undefined ? Object.keys(expected).find((b) => expected[b].includes(first)) : first
  if (!benefit || !PARSER_PAGES[benefit] || !expected[benefit]?.includes(second ?? first)) return undefined
  const path = second?.startsWith('hicbc') ? '/child-benefit-tax-charge' : PARSER_PAGES[benefit]
  return `https://www.gov.uk${path}`
}

/** Expected keys the parser did not return, as "benefit.key" strings. */
export function findMissingKeys(
  parsed: Record<string, Record<string, number> | undefined>,
  expected: Record<string, string[]> = EXPECTED_KEYS,
): string[] {
  const missing: string[] = []
  for (const [benefit, keys] of Object.entries(expected)) {
    const values = parsed[benefit] ?? {}
    for (const key of keys) {
      const v = values[key]
      if (typeof v !== 'number' || isNaN(v)) missing.push(`${benefit}.${key}`)
    }
  }
  return missing
}

/**
 * How many of the benefits in EXPECTED_KEYS must have a changed figure in one
 * season before the rates count as the new year's. One page updating early is not the yearly
 * uprating, and a label that moved on for it would hide that the rest are old.
 */
export const UPRATING_QUORUM = 4

/** The benefits in EXPECTED_KEYS that these changes ("group.key: old → new") touch */
export function coreBenefitsIn(changes: string[], expected: Record<string, string[]> = EXPECTED_KEYS): string[] {
  const touched = new Set<string>()
  for (const change of changes) {
    const [group, key] = change.split(':')[0].split('.')
    for (const [benefit, keys] of Object.entries(expected)) {
      // The State Pension's figures are kept at the top level of the file
      if ((group === benefit && keys.includes(key)) || (key === undefined && keys.includes(group))) touched.add(benefit)
    }
  }
  return [...touched]
}

/** Benefits among them whose figures have been frozen: no change is not a sign of an old figure */
const FROZEN = ['marriage_allowance', 'bereavement_support_payment']

/** The 1 February the latest uprating can have appeared from */
const seasonStart = (today: Date): Date => new Date(Date.UTC(today.getUTCFullYear() - (today.getUTCMonth() === 0 ? 1 : 0), 1, 1))

/**
 * The yearly benefits that have changed in this uprating season. GOV.UK changes
 * its pages on different days, and each batch may be merged before the next
 * appears, so the day each benefit last changed is kept and counted together.
 */
export function changedThisSeason(changedOn: Record<string, string>, today: Date): string[] {
  const from = seasonStart(today)
  return Object.keys(changedOn).filter((benefit) => new Date(changedOn[benefit]) >= from)
}

/** Benefits that normally rise each April and have not changed this season */
export function notYetChanged(changedThisSeason: string[], expected: Record<string, string[]> = EXPECTED_KEYS): string[] {
  return Object.keys(expected).filter((benefit) => !FROZEN.includes(benefit) && !changedThisSeason.includes(benefit))
}

/** True if enough of the yearly rates moved in one season to be the uprating */
export const isUprating = (coreBenefitsChanged: number): boolean => coreBenefitsChanged >= UPRATING_QUORUM

/**
 * Whether the year label may move on. Only the annual DWP rates count: a grant or
 * a fee changing in May says nothing about whether this year's benefit rates are in.
 * `coreRatesUpdated` is the day the uprating was last taken.
 */
export function nextTaxYear(label: string, coreRatesUpdated: string, coreBenefitsChanged: number, today: Date): { taxYear: string; bumped: boolean; stuck: boolean } {
  const current = taxYearFor(today)
  const behind = compareTaxYears(label, current) < 0
  const updatedForNewYear = new Date(coreRatesUpdated) >= new Date(Date.UTC(Number(current.slice(0, 4)), 1, 1))
  const bumped = behind && (isUprating(coreBenefitsChanged) || updatedForNewYear)
  return { taxYear: bumped ? current : label, bumped, stuck: behind && !bumped }
}

/** The DWP annual rates publication for a tax year. */
export function sourceUrlFor(taxYear: string): string {
  const start = Number(taxYear.slice(0, 4))
  const slug = `benefit-and-pension-rates-${start}-to-${start + 1}`
  return `https://www.gov.uk/government/publications/${slug}`
}
