/**
 * Help that exists only in Northern Ireland. Checked on 3 December 2026 against
 * the pages each entry links to. Much of it turns on a project area, a scheme or
 * an assessment, so it is listed only for someone whose answers give a reason.
 */
import type { PersonData } from '../types/person.ts'
import type { ConfidenceTier } from '../types/entitlements.ts'
import benefitRates from '../data/benefit-rates.json'
import { answered, has } from './tick-answers.ts'
import { incomeLimits, hasIncomeFigure, isCouple, estimateUniversalCredit } from './universal-credit.ts'
import { isPensionAge, isWorkingAge } from './state-pension-age.ts'
import { childrenWithFreeMeals } from './school-meals.ts'
import { studentClaim } from './students.ts'

const { nir: rates } = benefitRates.rates

type Verdict = ConfidenceTier | null

/** Savings above this rule out help with rates for pensioner homeowners */
const PENSION_RATES_CAPITAL = 50000
/** Our own line for "low income" where a page gives no figure. Not a published rule */
const SCREEN_LOW_INCOME = 16000

const check = (applies: boolean): Verdict => (applies ? 'worth_checking' : null)
const age = (p: PersonData) => p.age ?? 30
const aged = (p: PersonData, from: number, to: number) => p.age !== undefined && p.age >= from && p.age <= to
const ticked = (p: PersonData, topic: string) => Boolean(p.topics?.includes(topic))
const claims = (p: PersonData, ...ids: string[]) => ids.some((id) => p.claimed_benefits?.includes(id))
const meansTested = (p: PersonData) => claims(p, 'universal_credit', 'pension_credit')
const lowIncome = (p: PersonData) => hasIncomeFigure(p) && incomeLimits(p)[1] <= SCREEN_LOW_INCOME
const within = (p: PersonData, limit: number) => hasIncomeFigure(p) && incomeLimits(p)[1] <= limit
const surelyOver = (p: PersonData, limit: number) => hasIncomeFigure(p) && incomeLimits(p)[0] > limit
const childAged = (p: PersonData, from: number, to: number) => p.children.some((c) => c.age >= from && c.age <= to)

const homeless = (p: PersonData) => p.housing_tenure === 'homeless' || p.details?.home_risk === 'homeless'
const ownHome = (p: PersonData) => p.housing_tenure !== 'living_with_family' && !homeless(p)
const owner = (p: PersonData) => p.housing_tenure === 'own_outright' || p.housing_tenure === 'mortgage'
const atRisk = (p: PersonData) => p.details?.home_risk === 'at_risk' || p.details?.notice === 'yes'
const losing = (p: PersonData) => ticked(p, 'losing') || atRisk(p) || homeless(p)
const energyReason = (p: PersonData) => ticked(p, 'repairs') || p.details?.bills === 'energy'
const crisis = (p: PersonData) => ticked(p, 'debt') || losing(p) || p.recently_redundant === true

const award = (p: PersonData) => p.disability_benefit_received ?? 'none'
const condition = (p: PersonData) => Boolean(p.has_disability_or_health_condition) || award(p) !== 'none'
const childNeeds = (c: PersonData['children'][number]) => c.has_additional_needs || c.disability_benefit !== 'none'

const studying = (p: PersonData) =>
  p.study !== 'not_studying' && (p.employment_status === 'student' || ticked(p, 'study') || p.study !== undefined)
/** Studying, and not known to be below university level */
const higher = (p: PersonData) => studying(p) && p.study !== 'full_time_further'
const surely = (p: PersonData) => p.study === 'full_time_advanced'
const fullTimeHigher = (p: PersonData) => higher(p) && p.study !== 'part_time'
const onCourse = (p: PersonData, ...ids: string[]) => !answered(p, 'course_ticks') || has(p, 'course_ticks', ...ids)
const picked = (p: PersonData, ...ids: string[]) => has(p, 'course_ticks', ...ids)
const sure = (p: PersonData): Verdict => (surely(p) ? 'possible' : 'worth_checking')

const qualifiesForOil = (p: PersonData) =>
  meansTested(p) || claims(p, 'pip', 'dla', 'attendance_allowance', 'employment_support_allowance') || award(p) !== 'none'

function heatingOil(p: PersonData): Verdict {
  if (!ownHome(p)) return null
  const heating = p.details?.heating
  if (heating && heating !== 'oil') return null
  const qualifies = qualifiesForOil(p) || within(p, rates.heating_oil_income)
  if (heating === 'oil') {
    if (qualifies) return 'likely'
    return surelyOver(p, rates.heating_oil_income) ? null : 'worth_checking'
  }
  return check(qualifies && (energyReason(p) || ticked(p, 'debt')))
}

function affordableWarmth(p: PersonData): Verdict {
  if (!(owner(p) || p.housing_tenure === 'rent_private') || surelyOver(p, rates.warmth_income)) return null
  if (within(p, rates.warmth_income)) return energyReason(p) ? 'possible' : 'worth_checking'
  return check(energyReason(p))
}

function ema(p: PersonData): Verdict {
  const own = aged(p, 16, 19) && studying(p) && p.study !== 'full_time_advanced' && p.study !== 'part_time'
  const theirs = p.children.some((c) => c.age >= 16 && c.age <= 19 && c.in_education)
  if (!own && !theirs) return null
  if (surelyOver(p, rates.ema_income_more)) return null
  return within(p, p.children.length > 1 ? rates.ema_income_more : rates.ema_income_one) ? 'possible' : 'worth_checking'
}

export const NIR_RULES: Record<string, (p: PersonData) => Verdict> = {
  nir_rate_rebate: (p) => {
    if (!ownHome(p)) return null
    if (claims(p, 'universal_credit')) return 'likely'
    if (!isWorkingAge(age(p)) || !hasIncomeFigure(p) || studentClaim(p) === 'cannot') return null
    if ((p.household_capital ?? 0) > benefitRates.rates.universal_credit.capital_upper_threshold) return null
    return check(estimateUniversalCredit(p).high > 0)
  },
  nir_pension_rate_relief: (p) => {
    if (!owner(p) || !isPensionAge(age(p)) || claims(p, 'universal_credit')) return null
    if ((p.household_capital ?? 0) > PENSION_RATES_CAPITAL) return null
    if (claims(p, 'pension_credit') || lowIncome(p)) return 'possible'
    return surelyOver(p, SCREEN_LOW_INCOME * 2) ? null : 'worth_checking'
  },
  nir_lone_pensioner: (p) => {
    if (!ownHome(p) || p.age === undefined || p.age < 70) return null
    if (!isCouple(p)) return 'possible'
    // A couple qualifies only in special cases, such as dementia in the home
    return check(condition(p) || p.is_carer === true)
  },
  nir_disabled_rates: (p) => {
    if (!ownHome(p) || !(condition(p) || p.children.some(childNeeds))) return null
    if (has(p, 'home_ticks', 'adapted')) return 'likely'
    if (answered(p, 'home_ticks')) return null
    return check(p.mobility_difficulty === true || p.needs_help_with_daily_living === true)
  },
  nir_welfare_supplementary: (p) => {
    const social = p.housing_tenure === 'rent_social' && claims(p, 'universal_credit', 'housing_benefit_legacy')
    return check(social || (claims(p, 'universal_credit') && estimateUniversalCredit(p).capped === true))
  },
  nir_discretionary_support: (p) => {
    if (age(p) < 16 || !crisis(p)) return null
    if (!meansTested(p) && surelyOver(p, rates.discretionary_income_limit)) return null
    return meansTested(p) || within(p, rates.discretionary_income_limit) ? 'possible' : 'worth_checking'
  },
  nir_new_claim_grant: (p) => {
    if (claims(p, 'universal_credit') || !isWorkingAge(age(p)) || age(p) < 16) return null
    if (surelyOver(p, rates.discretionary_income_limit) || estimateUniversalCredit(p).high <= 0) return null
    return check(crisis(p) || (hasIncomeFigure(p) && incomeLimits(p)[1] === 0))
  },
  nir_heating_oil: heatingOil,
  nir_affordable_warmth: affordableWarmth,
  nir_sustainable_energy: (p) => check(ownHome(p) && energyReason(p) && (meansTested(p) || !surelyOver(p, SCREEN_LOW_INCOME * 3))),
  nir_discretionary_housing: (p) => {
    if (p.housing_tenure !== 'rent_private') return null
    if (claims(p, 'universal_credit'))
      return p.rent_help === 'partial' || p.details?.bills === 'housing' || losing(p) ? 'possible' : 'worth_checking'
    return check(claims(p, 'housing_benefit_legacy') && (p.rent_help === 'partial' || losing(p)))
  },

  nir_childcare_subsidy: (p) => {
    const working = p.employment_status === 'employed' || p.employment_status === 'self_employed'
    const young = p.children.some((c) => c.age <= 11 || (c.age <= 16 && childNeeds(c)))
    if (!working || !young || claims(p, 'universal_credit') || surelyOver(p, isCouple(p) ? 200000 : 100000)) return null
    return claims(p, 'tax_free_childcare') ? 'likely' : 'possible'
  },
  nir_preschool: (p) => (childAged(p, 3, 3) ? 'possible' : check(childAged(p, 2, 2))),
  nir_sure_start: (p) => check(p.is_pregnant === true || p.expecting_first_child === true || childAged(p, 0, 3)),
  nir_uniform_grant: (p) => (childrenWithFreeMeals(p).some((c) => c.age >= 5) ? 'possible' : null),
  nir_sen_statement: (p) => (p.children.some((c) => c.age <= 18 && childNeeds(c)) ? 'possible' : null),

  nir_ema: ema,
  nir_fe_grant: (p) => {
    if (!studying(p) || p.study === 'full_time_advanced' || age(p) < 19) return null
    if (p.study !== 'full_time_further') return 'worth_checking'
    return lowIncome(p) || meansTested(p) ? 'possible' : 'worth_checking'
  },
  nir_maintenance_grant: (p) => {
    if (!fullTimeHigher(p) || picked(p, 'postgrad')) return null
    return picked(p, 'nhs') ? 'worth_checking' : sure(p)
  },
  nir_part_time_support: (p) => (p.study === 'part_time' && !picked(p, 'postgrad') ? 'worth_checking' : null),
  nir_student_childcare_grant: (p) => (fullTimeHigher(p) && !picked(p, 'postgrad') && childAged(p, 0, 16) ? sure(p) : null),
  nir_parents_learning: (p) => (fullTimeHigher(p) && !picked(p, 'postgrad') && p.children.length > 0 ? sure(p) : null),
  nir_adult_dependant: (p) => check(fullTimeHigher(p) && !picked(p, 'postgrad') && isCouple(p)),
  nir_postgraduate_loan: (p) => {
    if (!higher(p) || age(p) < 20 || !onCourse(p, 'postgrad')) return null
    return picked(p, 'postgrad') ? 'possible' : 'worth_checking'
  },
  nir_health_bursary: (p) => {
    if (!higher(p) || !onCourse(p, 'nhs', 'medicine')) return null
    return picked(p, 'nhs') ? 'possible' : 'worth_checking'
  },

  nir_half_fare_smartpass: (p) => {
    if (!aged(p, 16, 59)) return null
    if (/^pip_mobility/.test(award(p))) return 'likely'
    return check(claims(p, 'pip') || p.details?.sight === 'yes' || p.mobility_difficulty === true)
  },
  nir_blind_smartpass: (p) => check(p.details?.sight === 'yes'),
  nir_war_smartpass: (p) => (claims(p, 'war_pension') ? 'likely' : check(p.details?.service_injury === 'yes')),

  nir_child_funeral: (p) => {
    if (!p.is_bereaved || p.deceased_relationship !== 'child' || (p.months_since_bereavement ?? 0) > 12) return null
    // Their child may be grown up: past this age we do not raise it
    return (p.age ?? 0) <= 70 ? 'possible' : null
  },
}

/** Only what is paid to the person in a figure we can read off a page */
export function nirValue(id: string, p: PersonData): { low: number; high: number } | null {
  switch (id) {
    case 'nir_heating_oil':
      return { low: rates.heating_oil, high: rates.heating_oil }
    case 'nir_maintenance_grant':
      return { low: 0, high: rates.grant_max }
    case 'nir_child_funeral':
      return { low: rates.child_funeral, high: rates.child_funeral }
    case 'nir_uniform_grant': {
      const pupils = childrenWithFreeMeals(p).filter((c) => c.age >= 5)
      const sum = pupils.reduce(
        (total, c) => total + (c.age <= 10 ? rates.uniform_primary : (c.age >= 15 ? rates.uniform_senior : rates.uniform_secondary) + rates.uniform_pe),
        0,
      )
      return pupils.length ? { low: Math.round(sum), high: Math.round(sum) } : null
    }
    default:
      return null
  }
}
