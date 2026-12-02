/**
 * State Pension age
 *
 * State Pension age is rising from 66 to 67 between April 2026 and March 2028
 * (Pensions Act 2014, section 26). It depends on date of birth:
 *
 *   born before 6 April 1960          → 66
 *   born 6 April 1960 – 5 March 1961  → 66 and 1 to 11 months, in monthly steps
 *   born 6 March 1961 or later        → 67
 *
 * We only know someone's age in whole years, not their date of birth. During
 * the transition a 66-year-old may or may not have reached State Pension age,
 * so the answer can be "borderline": show both pension-age and working-age
 * options and tell them to check their exact date.
 */

export type PensionAgeStatus = 'over' | 'under' | 'borderline'

/** Add whole months to a UTC date, clamping to the end of the month. */
function addMonths(date: Date, months: number): Date {
  const y = date.getUTCFullYear()
  const m = date.getUTCMonth() + months
  const d = date.getUTCDate()
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  return new Date(Date.UTC(y, m, Math.min(d, lastDay)))
}

function utc(y: number, month: number, day: number): Date {
  return new Date(Date.UTC(y, month - 1, day))
}

/** Months beyond 66 that someone born on this date must wait (0 to 12). */
export function extraMonthsBeyond66(dateOfBirth: Date): number {
  if (dateOfBirth < utc(1960, 4, 6)) return 0
  if (dateOfBirth >= utc(1961, 3, 6)) return 12
  // Monthly bands run from the 6th of one month to the 5th of the next,
  // starting 6 April 1960 (1 extra month).
  let months = (dateOfBirth.getUTCFullYear() - 1960) * 12 + (dateOfBirth.getUTCMonth() - 3)
  if (dateOfBirth.getUTCDate() < 6) months -= 1
  return months + 1
}

/** The date someone born on this date reaches State Pension age. */
export function statePensionDate(dateOfBirth: Date): Date {
  return addMonths(dateOfBirth, 66 * 12 + extraMonthsBeyond66(dateOfBirth))
}

/**
 * Whether someone of this age (in whole years) has reached State Pension age today.
 * Checks the oldest and youngest they could be: if both have reached it they are
 * 'over', if neither has they are 'under', otherwise 'borderline'.
 */
export function pensionAgeStatus(age: number, today: Date = new Date()): PensionAgeStatus {
  const t = utc(today.getUTCFullYear(), today.getUTCMonth() + 1, today.getUTCDate())
  // Aged exactly `age` today means born after (today − age − 1 years) and on or before (today − age years)
  const youngestDob = addMonths(t, -age * 12)
  const oldestDob = new Date(addMonths(t, -(age + 1) * 12).getTime() + 24 * 60 * 60 * 1000)

  const oldestReached = statePensionDate(oldestDob) <= t
  const youngestReached = statePensionDate(youngestDob) <= t

  if (oldestReached && youngestReached) return 'over'
  if (!oldestReached && !youngestReached) return 'under'
  return 'borderline'
}

/** Has reached State Pension age, or may have (borderline counts). */
export function isPensionAge(age: number, today: Date = new Date()): boolean {
  return pensionAgeStatus(age, today) !== 'under'
}

/** Is under State Pension age, or may be (borderline counts). */
export function isWorkingAge(age: number, today: Date = new Date()): boolean {
  return pensionAgeStatus(age, today) !== 'over'
}

export const STATE_PENSION_AGE_CHECK_URL = 'https://www.gov.uk/state-pension-age'
