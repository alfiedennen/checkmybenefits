/**
 * The tax year, which is also the year benefit rates are set for: it starts on
 * 6 April. Kept in one place for the app and for the job that updates the rates.
 */

/** The tax year a day falls in: 6 April 2027 is in "2027-28" */
export function taxYearFor(day: Date): string {
  const y = day.getUTCFullYear()
  const m = day.getUTCMonth() + 1
  const d = day.getUTCDate()
  const start = m > 4 || (m === 4 && d >= 6) ? y : y - 1
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`
}

/** Negative if a is an earlier tax year than b, 0 if the same, positive if later */
export function compareTaxYears(a: string, b: string): number {
  return Number(a.slice(0, 4)) - Number(b.slice(0, 4))
}

/** True once a later tax year than the one the rates are labelled for has begun */
export function ratesAreBehind(label: string, day: Date): boolean {
  return compareTaxYears(label, taxYearFor(day)) < 0
}
