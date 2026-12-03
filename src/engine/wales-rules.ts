/**
 * Help that exists only in Wales. Checked on 3 December 2026 against the pages
 * each entry links to. Most turns on a council, a college or an adviser, so it
 * is listed only for someone whose answers give a reason.
 */
import type { PersonData } from '../types/person.ts'
import type { ConfidenceTier } from '../types/entitlements.ts'
import benefitRates from '../data/benefit-rates.json'
import { answered, has } from './tick-answers.ts'
import { incomeLimits, hasIncomeFigure, isCouple } from './universal-credit.ts'

const { wales: rates } = benefitRates.rates

type Verdict = ConfidenceTier | null

const check = (applies: boolean): Verdict => (applies ? 'worth_checking' : null)
const age = (p: PersonData) => p.age ?? 30
const aged = (p: PersonData, from: number, to: number) => p.age !== undefined && p.age >= from && p.age <= to
const ticked = (p: PersonData, topic: string) => Boolean(p.topics?.includes(topic))
const claims = (p: PersonData, ...ids: string[]) => ids.some((id) => p.claimed_benefits?.includes(id))
const meansTested = (p: PersonData) => claims(p, 'universal_credit', 'pension_credit')
/** Our own line for "low income" where a page gives no figure. Not a published rule */
const SCREEN_LOW_INCOME = 16000
const lowIncome = (p: PersonData) => hasIncomeFigure(p) && incomeLimits(p)[1] <= SCREEN_LOW_INCOME
const surelyOver = (p: PersonData, limit: number) => hasIncomeFigure(p) && incomeLimits(p)[0] > limit
const childAged = (p: PersonData, from: number, to: number) => p.children.some((c) => c.age >= from && c.age <= to)

const homeless = (p: PersonData) => p.housing_tenure === 'homeless' || p.details?.home_risk === 'homeless'
const ownBills = (p: PersonData) => p.housing_tenure !== 'living_with_family' && !homeless(p)
const owner = (p: PersonData) => p.housing_tenure === 'own_outright' || p.housing_tenure === 'mortgage'
const renting = (p: PersonData) => p.housing_tenure === 'rent_private' || p.housing_tenure === 'rent_social'
const atRisk = (p: PersonData) => p.details?.home_risk === 'at_risk' || p.details?.notice === 'yes'
const losing = (p: PersonData) => ticked(p, 'losing') || atRisk(p) || homeless(p)

const award = (p: PersonData) => p.disability_benefit_received ?? 'none'
const condition = (p: PersonData) => Boolean(p.has_disability_or_health_condition) || award(p) !== 'none'
const childNeeds = (c: PersonData['children'][number]) => c.has_additional_needs || c.disability_benefit !== 'none'

const studying = (p: PersonData) =>
  p.study !== 'not_studying' && (p.employment_status === 'student' || ticked(p, 'study') || p.study !== undefined)
/** Studying, and not known to be below university level */
const higher = (p: PersonData) => studying(p) && p.study !== 'full_time_further'
const surely = (p: PersonData) => p.study === 'full_time_advanced'
const further = (p: PersonData) => studying(p) && p.study !== 'full_time_advanced'
/** Once they have told us about the course, only the ones that fit it */
const onCourse = (p: PersonData, ...ids: string[]) => !answered(p, 'course_ticks') || has(p, 'course_ticks', ...ids)
const picked = (p: PersonData, ...ids: string[]) => has(p, 'course_ticks', ...ids)
/** Teacher training is a postgraduate course that keeps the undergraduate package */
const postgradOnly = (p: PersonData) => picked(p, 'postgrad') && !picked(p, 'teaching')
/** An NHS or medical bursary takes the place of the grant */
const healthBursary = (p: PersonData) => picked(p, 'nhs', 'medicine')

const undergraduate = (p: PersonData): Verdict => {
  if (!higher(p) || postgradOnly(p)) return null
  return surely(p) ? 'possible' : 'worth_checking'
}

function ema(p: PersonData): Verdict {
  const own = aged(p, 16, 18) && studying(p) && p.study !== 'full_time_advanced'
  const theirs = p.children.some((c) => c.age >= 16 && c.age <= 18 && c.in_education)
  if (!own && !theirs) return null
  if (p.details?.care_link === 'leaver') return 'possible'
  if (surelyOver(p, rates.ema_income_more)) return null
  const limit = p.children.length > 1 ? rates.ema_income_more : rates.ema_income_one
  return hasIncomeFigure(p) && incomeLimits(p)[1] <= limit ? 'possible' : 'worth_checking'
}

function nest(p: PersonData): Verdict {
  if (!(owner(p) || p.housing_tenure === 'rent_private')) return null
  const reason = ticked(p, 'repairs') || p.details?.bills === 'energy'
  if (meansTested(p) || lowIncome(p)) return reason ? 'possible' : 'worth_checking'
  // The income test is after housing costs and rises with each child
  return check(reason && !surelyOver(p, rates.nest_couple * 2))
}

function discretionaryHousing(p: PersonData): Verdict {
  if (!renting(p)) return null
  if (claims(p, 'universal_credit', 'housing_benefit_legacy'))
    return p.rent_help === 'partial' || p.details?.bills === 'housing' || losing(p) ? 'possible' : 'worth_checking'
  return check(losing(p) && !surelyOver(p, SCREEN_LOW_INCOME * 2))
}

export const WALES_RULES: Record<string, (p: PersonData) => Verdict> = {
  wales_young_bus_fares: (p) => (aged(p, 5, 21) ? 'likely' : childAged(p, 5, 21) ? 'possible' : null),
  wales_nest: nest,
  wales_water_fuel_vouchers: (p) => {
    const short = p.details?.bills === 'energy' || ticked(p, 'debt')
    return check(ownBills(p) && short && (meansTested(p) || lowIncome(p)))
  },
  wales_discretionary_housing: discretionaryHousing,
  wales_help_to_buy: (p) => check(!owner(p) && age(p) >= 18 && ticked(p, 'buy')),
  wales_empty_homes_grant: (p) => (has(p, 'home_ticks', 'empty_home') ? 'possible' : null),
  wales_leasing_scheme: (p) => check(has(p, 'home_ticks', 'landlord')),

  wales_ema: ema,
  wales_maintenance_grant: (p) => (healthBursary(p) && undergraduate(p) ? 'worth_checking' : undergraduate(p)),
  wales_student_childcare_grant: (p) => {
    if (!higher(p) || !childAged(p, 0, 16)) return null
    return surely(p) ? 'possible' : 'worth_checking'
  },
  wales_parents_learning: (p) => {
    if (!higher(p) || p.children.length === 0) return null
    return surely(p) ? 'possible' : 'worth_checking'
  },
  wales_adult_dependant: (p) => check(higher(p) && isCouple(p)),
  wales_disabled_students: (p) => {
    if (!higher(p) || !condition(p)) return null
    return surely(p) ? 'possible' : 'worth_checking'
  },
  wales_loan_cancellation: (p) => (p.study === 'part_time' ? null : undergraduate(p)),
  wales_fe_grant: (p) => {
    if (!further(p) || age(p) < 19) return null
    if (p.study !== 'full_time_further') return 'worth_checking'
    return lowIncome(p) || meansTested(p) ? 'possible' : 'worth_checking'
  },
  wales_masters_loan: (p) => {
    if (!higher(p) || age(p) < 20 || !onCourse(p, 'postgrad', 'social_work', 'teaching')) return null
    return postgradOnly(p) ? 'possible' : 'worth_checking'
  },
  wales_doctoral_loan: (p) => check(higher(p) && age(p) >= 20 && onCourse(p, 'postgrad')),
  wales_personal_learning_account: (p) => {
    const working = p.employment_status === 'employed' || p.employment_status === 'self_employed' || p.is_carer === true
    const fullTime = p.study === 'full_time_advanced' || p.study === 'full_time_further'
    return check(working && !fullTime && age(p) >= 19 && (ticked(p, 'study') || p.study === 'part_time'))
  },
  wales_react_plus: (p) => (p.recently_redundant && age(p) >= 20 ? 'possible' : null),
  wales_jobs_growth: (p) => (aged(p, 16, 19) && p.employment_status === 'unemployed' ? 'possible' : null),
  wales_nhs_bursary: (p) => {
    if (!higher(p) || !onCourse(p, 'nhs', 'medicine')) return null
    return picked(p, 'nhs') ? 'possible' : 'worth_checking'
  },
  wales_social_work_bursary: (p) => {
    if (!higher(p) || age(p) < 18 || !onCourse(p, 'social_work')) return null
    return picked(p, 'social_work') ? 'possible' : 'worth_checking'
  },
  wales_teaching_welsh_incentive: (p) => check(higher(p) && age(p) >= 20 && onCourse(p, 'teaching')),
  wales_additional_learning_plan: (p) => {
    if (p.children.some((c) => c.age <= 18 && childNeeds(c))) return 'possible'
    return check(p.children.some((c) => c.age <= 25 && childNeeds(c)) || (aged(p, 16, 25) && condition(p) && studying(p)))
  },

  wales_carers_breaks: (p) => {
    if (!p.is_carer) return null
    return meansTested(p) || lowIncome(p) || claims(p, 'carers_allowance') ? 'possible' : 'worth_checking'
  },
  wales_low_vision: (p) => (has(p, 'health_ticks', 'sight') ? 'likely' : null),
  wales_hynt: (p) => {
    const companion = (value: string) => /^(?:pip_daily_living|dla_.*care|attendance_allowance_higher)/.test(value)
    if (companion(award(p)) || p.children.some((c) => companion(c.disability_benefit))) return 'possible'
    return check(has(p, 'health_ticks', 'sight') || p.needs_help_with_daily_living === true)
  },
  wales_period_products: (p) => {
    const short = meansTested(p) || lowIncome(p) || ticked(p, 'debt')
    return check(short && (childAged(p, 10, 18) || age(p) < 55))
  },
  wales_child_funeral: (p) =>
    // Their child may be grown up: past this age we do not raise it
    p.is_bereaved && p.deceased_relationship === 'child' && (p.months_since_bereavement ?? 0) <= 12 && (p.age ?? 0) <= 70 ? 'possible' : null,
}

/** Only what is paid to the person in a figure we can read off a page */
export function walesValue(id: string, p: PersonData): { low: number; high: number } | null {
  switch (id) {
    case 'wales_maintenance_grant':
      if (p.study === 'part_time') return { low: 0, high: rates.part_grant_max }
      return { low: healthBursary(p) ? 0 : rates.grant_base, high: rates.grant_london }
    case 'wales_loan_cancellation':
      return { low: 0, high: rates.loan_cancellation }
    case 'wales_child_funeral':
      return { low: rates.child_funeral, high: rates.child_funeral }
    default:
      return null
  }
}
