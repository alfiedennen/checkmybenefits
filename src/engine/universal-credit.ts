/**
 * An estimate of Universal Credit: the allowances for the household, less 55p
 * for each £1 of take-home pay above any work allowance, less income from
 * savings. Help with rent is included when we know the rent (and, for private
 * renters, the local limit). Help with childcare costs is not.
 *
 * https://www.gov.uk/universal-credit/how-your-wages-affect-your-payments
 */
import type { PersonData, IncomeBand, ChildData } from '../types/person.ts'
import benefitRates from '../data/benefit-rates.json'
import { housingElement } from './housing-costs.ts'

const rates = benefitRates.rates
const uc = rates.universal_credit

const BAND_LIMITS: Record<IncomeBand, [number, number]> = {
  under_7400: [0, 7400],
  under_12570: [7400, 12570],
  under_16000: [12570, 16000],
  under_25000: [16000, 25000],
  under_50270: [25000, 50270],
  under_60000: [50270, 60000],
  under_100000: [60000, 100000],
  under_125140: [100000, 125140],
  over_125140: [125140, 150000],
  prefer_not_to_say: [0, 25000],
}

/** The lowest and highest yearly earnings consistent with what we've been told */
export function incomeLimits(person: PersonData): [number, number] {
  if (person.gross_annual_income !== undefined) return [person.gross_annual_income, person.gross_annual_income]
  return (person.income_band && BAND_LIMITS[person.income_band]) || BAND_LIMITS.prefer_not_to_say
}

/** Whether we have anything to estimate means-tested help from */
export function hasIncomeFigure(person: PersonData): boolean {
  return person.gross_annual_income !== undefined ||
    (person.income_band !== undefined && person.income_band !== 'prefer_not_to_say' && person.income_band in BAND_LIMITS)
}

export function isCouple(person: PersonData): boolean {
  return (
    person.relationship_status === 'couple_married' ||
    person.relationship_status === 'couple_civil_partner' ||
    person.relationship_status === 'couple_cohabiting'
  )
}

/** Take-home pay a month, after Income Tax and National Insurance, if split between `earners` people */
export function monthlyTakeHome(annualGross: number, earners = 1): number {
  const each = annualGross / earners
  const deductions = Math.max(0, each - rates.personal_allowance) * 0.28
  return ((each - deductions) * earners) / 12
}

/** Children who count for benefits: under 16, or under 20 and still in education */
export function dependentChildren(person: PersonData): ChildData[] {
  return person.children.filter((c) => c.age < 16 || (c.age < 20 && c.in_education))
}

export interface UniversalCreditEstimate {
  /** £ a year */
  low: number
  high: number
  /** True when the benefit cap holds either figure down */
  capped: boolean
  /** True when the top of the range escapes the cap through the health element */
  healthLiftsCap: boolean
}

/**
 * Whether the person can get Carer's Allowance and the carer element now. If we
 * know who they care for and that person gets no qualifying benefit, they can't yet.
 */
export function caresForSomeoneWhoQualifies(person: PersonData): boolean {
  if (person.claimed_benefits?.some((b) => b === 'carers_allowance' || b === 'carer_support_payment')) return true
  if (!person.is_carer || (person.carer_hours_per_week ?? 0) < 35) return false
  return person.cared_for_person ? person.cared_for_person.disability_benefit !== 'none' : true
}

/** The extra for a first child born before 6 April 2017, which we can only judge from ages in whole years */
function olderChildExtra(ages: number[]): { low: number; high: number } {
  const eldest = Math.max(-1, ...ages)
  const extra = uc.child_element_extra_before_april_2017_monthly
  return { low: eldest >= 10 ? extra : 0, high: eldest >= 9 ? extra : 0 }
}

/**
 * Once self-employed for a year, Universal Credit assumes at least minimum wage
 * pay: 35 hours a week, or 30 for a lone parent whose youngest is 3 to 12.
 */
export function minimumIncomeFloorTakeHome(person: PersonData): number {
  // A condition someone reports does not lift this; only a work capability decision does
  if (person.employment_status !== 'self_employed' || isCouple(person)) return 0
  const ages = dependentChildren(person).map((c) => c.age)
  const youngest = ages.length ? Math.min(...ages) : undefined
  if (youngest !== undefined && youngest < 3) return 0
  const hours = youngest !== undefined && youngest <= 12 ? 30 : 35
  return monthlyTakeHome(rates.national_living_wage_hourly * hours * 52)
}

const LONDON_COUNCILS = new Set(['Barking and Dagenham', 'Barnet', 'Bexley', 'Brent', 'Bromley', 'Camden', 'City of London', 'Croydon', 'Ealing', 'Enfield', 'Greenwich', 'Hackney', 'Hammersmith and Fulham', 'Haringey', 'Harrow', 'Havering', 'Hillingdon', 'Hounslow', 'Islington', 'Kensington and Chelsea', 'Kingston upon Thames', 'Lambeth', 'Lewisham', 'Merton', 'Newham', 'Redbridge', 'Richmond upon Thames', 'Southwark', 'Sutton', 'Tower Hamlets', 'Waltham Forest', 'Wandsworth', 'Westminster'])

/** Used when we have no council name for the postcode */
const LONDON_POSTCODE = /^(?:E|EC|N|NW|SE|SW|W|WC|BR|CR|HA|IG|RM|SM|UB)\d/i

/** Benefits that take a household out of the cap */
const CAP_EXEMPTING = ['pip', 'adult_disability_payment', 'dla_child', 'child_disability_payment', 'attendance_allowance', 'carers_allowance', 'carer_support_payment']

/** The most the cap leaves for Universal Credit, a month, once Child Benefit is counted */
function benefitCapRoom(person: PersonData, takeHome: number): number {
  const exempt =
    takeHome >= uc.benefit_cap_earnings_exemption_monthly ||
    caresForSomeoneWhoQualifies(person) ||
    CAP_EXEMPTING.some((b) => person.claimed_benefits?.includes(b)) ||
    (person.disability_benefit_received ?? 'none') !== 'none' ||
    person.children.some((c) => c.disability_benefit !== 'none')
  if (exempt) return Infinity
  const london = person.local_authority ? LONDON_COUNCILS.has(person.local_authority) : LONDON_POSTCODE.test(person.postcode ?? '')
  const children = dependentChildren(person).length
  const family = isCouple(person) || children > 0
  const cap = family
    ? london ? uc.benefit_cap_family_london_monthly : uc.benefit_cap_family_monthly
    : london ? uc.benefit_cap_single_london_monthly : uc.benefit_cap_single_monthly
  const childBenefit = children
    ? ((rates.child_benefit.first_child_weekly + (children - 1) * rates.child_benefit.additional_child_weekly) * 52) / 12
    : 0
  return cap - childBenefit
}

export function estimateUniversalCredit(person: PersonData): UniversalCreditEstimate {
  const age = person.age ?? 30
  const couple = isCouple(person)
  const ages = dependentChildren(person).map((c) => c.age)
  const children = ages.length

  let max = couple
    ? age >= 25 ? uc.standard_allowance_couple_25_plus_monthly : uc.standard_allowance_couple_under_25_monthly
    : age >= 25 ? uc.standard_allowance_single_25_plus_monthly : uc.standard_allowance_single_under_25_monthly
  max += children * uc.child_element_subsequent_monthly
  const extra = olderChildExtra(ages)
  const carer = caresForSomeoneWhoQualifies(person) ? uc.carer_element_monthly : 0

  const renting = person.housing_tenure === 'rent_private' || person.housing_tenure === 'rent_social'
  const allowance = renting ? uc.work_allowance_with_housing_monthly : uc.work_allowance_without_housing_monthly

  const savings = person.household_capital ?? 0
  const fromSavings = savings > uc.capital_lower_threshold
    ? Math.ceil((savings - uc.capital_lower_threshold) / uc.capital_tariff_step) * uc.capital_tariff_monthly
    : 0

  // The health element and its work allowance need a Work Capability Assessment,
  // which we cannot foresee, so they only raise the top of the range
  const mayBeAssessed =
    person.employment_status === 'sick_disabled' ||
    Boolean(person.has_disability_or_health_condition && person.needs_help_with_daily_living)
  // One person cannot have both the carer and the health element for themselves
  const addition = mayBeAssessed
    ? couple ? carer + uc.lcwra_element_new_claim_monthly : Math.max(carer, uc.lcwra_element_new_claim_monthly)
    : carer

  let capped = false
  const award = (takeHome: number, maximum: number, workAllowance: number, capExempt = false) => {
    const entitled = Math.max(0, maximum - uc.earnings_taper * Math.max(0, takeHome - workAllowance) - fromSavings)
    const room = capExempt ? Infinity : benefitCapRoom(person, takeHome)
    if (entitled > room) capped = true
    return Math.min(entitled, room) * 12
  }
  // The health element lifts the cap, and so does having earned enough before losing a job (for 9 months)
  const healthElement = mayBeAssessed && addition > carer
  const mayHaveGrace = Boolean(person.recently_redundant) && person.employment_status === 'unemployed'

  const [lowest, highest] = incomeLimits(person)
  const housing = housingElement(person) ?? { low: 0, high: 0 }
  // Two earners pay less tax between them, so they keep more pay and get less Universal Credit
  const mostPay = Math.max(monthlyTakeHome(highest, couple ? 2 : 1), minimumIncomeFloorTakeHome(person))
  const low = award(mostPay, max + extra.low + carer + housing.low, children > 0 ? allowance : 0)
  const top = (capExempt: boolean) => award(
    monthlyTakeHome(lowest),
    max + extra.high + addition + housing.high,
    children > 0 || mayBeAssessed || person.has_disability_or_health_condition ? allowance : 0,
    capExempt,
  )
  // The grace period lasts nine months at most, so the first year holds three capped ones
  const high = healthElement ? top(true) : mayHaveGrace ? top(true) * 0.75 + top(false) * 0.25 : top(false)
  return { low: Math.round(low), high: Math.round(high), capped, healthLiftsCap: healthElement }
}

/** Whether the least this person could be earning is within a monthly take-home limit */
export function takeHomeWithin(person: PersonData, monthlyLimit: number): boolean {
  return monthlyTakeHome(incomeLimits(person)[0]) <= monthlyLimit
}
