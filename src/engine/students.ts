/**
 * Whether a student can claim Universal Credit. Full-time students usually
 * cannot; the exceptions are children, a partner who can claim, some disability
 * benefits, and some courses below degree level.
 *
 * https://www.gov.uk/guidance/universal-credit-and-students
 */
import benefitRates from '../data/benefit-rates.json'
import type { PersonData } from '../types/person.ts'
import { formatRate } from '../utils/fill-rate-placeholders.ts'
import { pensionAgeStatus } from './state-pension-age.ts'
import { dependentChildren, isCouple } from './universal-credit.ts'

const UC = benefitRates.rates.universal_credit

export type StudentClaim =
  /** Not a student, already claiming, or over State Pension age */
  | 'not_relevant'
  /** Studying does not stop a claim */
  | 'can_claim'
  /** Depends on something we don't know */
  | 'depends'
  /** Full time at degree level, with none of the exceptions */
  | 'cannot'

const AWARDS = ['pip', 'adult_disability_payment', 'attendance_allowance', 'dla_child', 'child_disability_payment']

export function isStudying(person: PersonData): boolean {
  return person.employment_status === 'student' && person.study !== 'not_studying'
}

export function isFullTimeStudent(person: PersonData): boolean {
  return isStudying(person) && person.study !== undefined && person.study !== 'part_time'
}

/** A home whose only adults are full-time students pays no council tax. We assume there are no adults but them and any partner. */
export function isCouncilTaxExemptStudent(person: PersonData): boolean {
  // In Scotland, someone over 20 counts only in higher education
  if (person.nation === 'scotland' && person.study === 'full_time_further' && (person.age ?? 30) >= 20) return false
  return isFullTimeStudent(person) && (!isCouple(person) || (person.partner_study ?? 'not_studying') !== 'not_studying')
}

export function studentClaim(person: PersonData): StudentClaim {
  if (!isStudying(person) || person.claimed_benefits?.includes('universal_credit')) return 'not_relevant'
  if (person.age !== undefined && pensionAgeStatus(person.age) === 'over') return 'not_relevant'
  if (dependentChildren(person).length > 0 || person.study === 'part_time') return 'can_claim'
  const disabilityAward = (person.disability_benefit_received ?? 'none') !== 'none' ||
    AWARDS.some((b) => person.claimed_benefits?.includes(b))
  // Someone moving across from an older benefit, or with a disability award, may still qualify
  if (disabilityAward || person.claimed_benefits?.includes('housing_benefit_legacy')) return 'depends'
  // So may a couple, unless both are studying at degree level
  if (isCouple(person) && person.partner_study !== 'full_time_advanced') return 'depends'
  return person.study === 'full_time_advanced' ? 'cannot' : 'depends'
}

/** Help that rests on getting a means-tested benefit */
const NEEDS_A_BENEFIT = new Set([
  'universal_credit',
  'warm_home_discount',
  'cold_weather_payment',
  'winter_heating_payment',
  'watersure',
  'healthy_start',
  'best_start_grant',
  'best_start_foods',
  'sure_start_maternity_grant',
  'funeral_expenses_payment',
  'funeral_support_payment',
  'support_mortgage_interest',
])

const COUNCIL_TAX = new Set([
  'council_tax_support_working_age',
  'council_tax_reduction_full',
  'council_tax_reduction_wales',
  'council_tax_reduction_scotland',
  'council_tax_single_person_discount',
  'council_tax_disability_reduction',
])

/** Young parents can get some of this without a benefit */
function neededNoBenefit(id: string, person: PersonData): boolean {
  const age = person.age ?? 30
  if (id === 'healthy_start') return !!person.is_pregnant && age < 18
  return (id === 'best_start_grant' || id === 'best_start_foods') && age < 20
}

export function ruledOutForStudent(id: string, person: PersonData): boolean {
  if (COUNCIL_TAX.has(id) && isCouncilTaxExemptStudent(person)) return true
  // Carer's Allowance is not paid to anyone in full-time education
  if (id === 'carers_allowance' && isFullTimeStudent(person)) return true
  if (studentClaim(person) !== 'cannot') return false
  return (NEEDS_A_BENEFIT.has(id) || COUNCIL_TAX.has(id)) && !neededNoBenefit(id, person)
}

/** Listed, but not to be counted on until we know whether a student can claim */
export function uncertainForStudent(id: string, person: PersonData): boolean {
  if (studentClaim(person) !== 'depends') return false
  if (id === 'carer_support_payment') return (person.age ?? 30) < 20 && person.study !== 'full_time_advanced'
  return (NEEDS_A_BENEFIT.has(id) || COUNCIL_TAX.has(id)) && !neededNoBenefit(id, person)
}

export function exemptionNote(person: PersonData): string {
  // Northern Ireland has rates, and relief that has to be applied for
  return person.nation === 'northern_ireland'
    ? 'A home where everyone is a full-time student can apply to the Department of Finance for relief from rates.'
    : 'A home whose only adults are full-time students pays no council tax. If you get a bill, ask your council for the exemption.'
}

/** What to say about Universal Credit beside the figure */
export function studentNotes(person: PersonData): string[] {
  const claim = studentClaim(person)
  if (claim === 'not_relevant' || claim === 'cannot') return []
  // Courses below degree level carry no maintenance loan
  const loan = person.study === 'full_time_further'
    ? []
    : [`A maintenance loan is taken off Universal Credit pound for pound, apart from ${formatRate(UC.student_income_ignored_monthly)} a month, including any you could have but did not take. Only ${UC.postgraduate_loan_counted_pct}% of a master\u2019s or doctoral loan counts. This figure does not take a loan off.`]
  if (claim === 'can_claim') {
    return person.study === 'part_time' ? ['As a part-time student you have to be available for work.', ...loan] : loan
  }
  if (isCouple(person)) return ['Full-time students can usually claim only if a partner is able to.', ...loan]
  return ['Full-time students usually cannot claim. The exceptions include: aged 21 or under on a course below degree level without support from parents; a course below degree level with no student loan or grant, while available for work; or getting a disability benefit, having been found to have limited capability for work before the course began.', ...loan]
}
