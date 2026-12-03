/**
 * Pure helpers for the benefit rate updater (kept separate so they can be unit tested).
 */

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

/** UK tax year containing the given date, e.g. 6 April 2026 → "2026-27". */
export function taxYearFor(date: Date): string {
  const y = date.getUTCFullYear()
  const m = date.getUTCMonth() + 1
  const d = date.getUTCDate()
  const start = m > 4 || (m === 4 && d >= 6) ? y : y - 1
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`
}

/** Negative if a is an earlier tax year than b, 0 if the same, positive if later. */
export function compareTaxYears(a: string, b: string): number {
  return Number(a.slice(0, 4)) - Number(b.slice(0, 4))
}

/**
 * Whether the year label may move on. Only the annual DWP rates count: a grant or
 * a fee changing in May says nothing about whether this year's benefit rates are in.
 */
export function nextTaxYear(label: string, coreRatesUpdated: string, coreChanged: number, today: Date): { taxYear: string; bumped: boolean; stuck: boolean } {
  const current = taxYearFor(today)
  const behind = compareTaxYears(label, current) < 0
  const updatedForNewYear = new Date(coreRatesUpdated) >= new Date(Date.UTC(Number(current.slice(0, 4)), 1, 1))
  const bumped = behind && (coreChanged > 0 || updatedForNewYear)
  return { taxYear: bumped ? current : label, bumped, stuck: behind && !bumped }
}

/** The DWP annual rates publication for a tax year. */
export function sourceUrlFor(taxYear: string): string {
  const start = Number(taxYear.slice(0, 4))
  const slug = `benefit-and-pension-rates-${start}-to-${start + 1}`
  return `https://www.gov.uk/government/publications/${slug}`
}
