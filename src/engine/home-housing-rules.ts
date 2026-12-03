/**
 * Help with water, energy, council tax, finding or keeping a home, legal advice
 * and debt. Checked against official and scheme pages on 3 December 2026; the
 * pages are the ones each entry links to. Most of these turn on a council, a
 * company or an adviser, so they are listed only for someone who gave a reason.
 */
import type { PersonData, CaredForPerson, DisabilityBenefitLevel } from '../types/person.ts'
import type { ConfidenceTier } from '../types/entitlements.ts'
import benefitRates from '../data/benefit-rates.json'
import { incomeLimits, hasIncomeFigure, isCouple } from './universal-credit.ts'
import { isPensionAge, pensionAgeStatus } from './state-pension-age.ts'
import { isFullTimeStudent, isCouncilTaxExemptStudent, isStudying } from './students.ts'
import { answered, has } from './tick-answers.ts'

const { home_housing: rates } = benefitRates.rates

type Verdict = ConfidenceTier | null

const check = (applies: boolean): Verdict => (applies ? 'worth_checking' : null)
const age = (p: PersonData) => p.age ?? 30
const ticked = (p: PersonData, topic: string) => Boolean(p.topics?.includes(topic))
const bills = (p: PersonData) => p.details?.bills
const struggling = (p: PersonData) => ticked(p, 'debt') || bills(p) !== undefined
const homeless = (p: PersonData) => p.housing_tenure === 'homeless' || p.details?.home_risk === 'homeless'
const atRisk = (p: PersonData) => p.details?.home_risk === 'at_risk' || p.details?.notice === 'yes'
const losing = (p: PersonData) => ticked(p, 'losing') || atRisk(p) || homeless(p)
/** Someone staying in another person's home, or with none, has no bills of their own */
const ownBills = (p: PersonData) => p.housing_tenure !== 'living_with_family' && p.housing_tenure !== 'homeless'
const owner = (p: PersonData) => p.housing_tenure === 'own_outright' || p.housing_tenure === 'mortgage'
const renting = (p: PersonData) => p.housing_tenure === 'rent_private' || p.housing_tenure === 'rent_social'
const unwell = (p: PersonData) =>
  Boolean(p.has_disability_or_health_condition || p.mobility_difficulty || p.needs_help_with_daily_living)
const surelyOver = (p: PersonData, line: number) => hasIncomeFigure(p) && incomeLimits(p)[0] >= line
const surelyUnder = (p: PersonData, line: number) => hasIncomeFigure(p) && incomeLimits(p)[1] <= line
/** Our own screening line, not a rule of any scheme */
/** Our own line for "low income" where a page gives no figure. Not a published rule */
const SCREEN_LOW_INCOME = 16000
const lowIncome = (p: PersonData) => surelyUnder(p, SCREEN_LOW_INCOME)

/** Awards that let a carer or an impaired person be left out of council tax */
const CARE_AWARDS: DisabilityBenefitLevel[] = [
  'attendance_allowance_lower', 'attendance_allowance_higher', 'dla_middle_care', 'dla_higher_care',
  'pip_daily_living_standard', 'pip_daily_living_enhanced',
]
const hasCareAward = (award?: DisabilityBenefitLevel) => award !== undefined && CARE_AWARDS.includes(award)
const partner = (c: CaredForPerson) => /partner|wife|husband|spouse/i.test(c.relationship)
// Their own child only: a grandchild does not stop the discount
const ownYoungChild = (c: CaredForPerson) => /^(?:my\s+)?(?:step-?)?(?:child|son|daughter)$/i.test((c.relationship ?? '').trim()) && c.age < 18

function liveInCarer(p: PersonData): Verdict {
  if (!p.is_carer || homeless(p)) return null
  const cared = p.cared_for_person
  if (cared && (partner(cared) || ownYoungChild(cared))) return null
  if (p.carer_hours_per_week !== undefined && p.carer_hours_per_week < rates.live_in_carer_hours) return null
  if (has(p, 'care_ticks', 'lives')) return 'possible'
  // Answered without saying they live together
  return answered(p, 'care_ticks') ? null : 'worth_checking'
}

function severeImpairment(p: PersonData): Verdict {
  if (homeless(p)) return null
  const cared = p.cared_for_person
  const child = cared !== undefined && cared.age > 0 && cared.age < 18
  if (has(p, 'health_ticks', 'memory') || (has(p, 'care_ticks', 'memory') && !child)) return 'worth_checking'
  // Until we have asked, a care award with a need for daily help is the nearest sign
  const own = !answered(p, 'health_ticks') && hasCareAward(p.disability_benefit_received) && Boolean(p.needs_help_with_daily_living)
  const theirs = !answered(p, 'care_ticks') && cared !== undefined && cared.age >= 18 && hasCareAward(cared.disability_benefit) && cared.needs_help_daily_living
  const grownChild = p.children.some((c) => c.age >= 18 && hasCareAward(c.disability_benefit))
  return check(own || theirs || grownChild)
}

/** Our own cut-off for England, where each council sets its own */
const CARE_LEAVER_ENGLAND_UP_TO = 25

function careLeaver(p: PersonData): Verdict {
  if (p.details?.care_link !== 'leaver' || homeless(p)) return null
  const years = p.age
  if (p.nation === 'scotland') {
    if (years === undefined) return 'worth_checking'
    return years >= 18 && years < benefitRates.rates.scotland.care_leaver_ct_under_age ? 'possible' : null
  }
  if (p.nation === 'wales') {
    if (years === undefined) return 'worth_checking'
    return years >= 18 && years < rates.care_leaver_wales_under_age ? 'possible' : null
  }
  // Council schemes are for young people; each sets its own upper age
  return check(years === undefined || years <= CARE_LEAVER_ENGLAND_UP_TO)
}

function sharedOwnership(p: PersonData): Verdict {
  if (!ticked(p, 'buy') || age(p) < 18 || surelyOver(p, rates.so_income_london + 1)) return null
  return 'worth_checking'
}

function debtReliefOrder(p: PersonData): Verdict {
  if (!(ticked(p, 'debt') || bills(p) === 'debts') || owner(p) || age(p) < 18) return null
  if (p.details?.debt_amount === 'over_50000') return null
  // A couple's savings may be mostly the other's
  const assets = p.nation === 'northern_ireland' ? benefitRates.rates.nir.dro_assets : rates.dro_assets
  if (!isCouple(p) && (p.household_capital ?? 0) >= assets) return null
  if (surelyOver(p, benefitRates.rates.basic_rate_limit)) return null
  return p.details?.debt_amount === 'under_50000' && lowIncome(p) ? 'possible' : 'worth_checking'
}

export const HOME_HOUSING_RULES: Record<string, (p: PersonData) => Verdict> = {
  water_social_tariff: (p) => {
    if (!ownBills(p)) return null
    if (bills(p) === 'water') return 'possible'
    return check(struggling(p) || lowIncome(p))
  },

  water_meter_option: (p) => check(ownBills(p) && bills(p) === 'water' && p.on_water_meter !== true),

  priority_services_energy: (p) => {
    if (homeless(p)) return null
    // The Northern Ireland register is for people who depend on power or water for care
    if (p.nation === 'northern_ireland') return check(unwell(p))
    if (unwell(p) || (p.age !== undefined && pensionAgeStatus(p.age) === 'over')) return 'possible'
    const change = p.is_pregnant || p.is_bereaved || p.recently_redundant || p.children.some((c) => c.age < 5 || c.has_additional_needs)
    return check(Boolean(change))
  },

  priority_services_water: (p) => {
    // NI Water's register names older customers too
    const older = p.nation === 'northern_ireland' && p.age !== undefined && pensionAgeStatus(p.age) === 'over'
    return !homeless(p) && (unwell(p) || older) ? 'possible' : null
  },

  crisis_resilience_fund: (p) => {
    if (struggling(p) || losing(p)) return 'possible'
    return check(Boolean(p.recently_redundant))
  },

  council_tax_student: (p) => {
    if (!isStudying(p) || p.study === 'part_time') return null
    // Northern Ireland relieves rates only where everyone in the home qualifies
    if (p.nation === 'northern_ireland') {
      if (!(isCouncilTaxExemptStudent(p) && ownBills(p))) return null
      return isFullTimeStudent(p) && !p.relationship_status?.startsWith('couple') ? 'possible' : 'worth_checking'
    }
    if (p.nation === 'scotland' && p.study === 'full_time_further' && age(p) >= 20) return null
    if (isCouncilTaxExemptStudent(p) && ownBills(p)) return isFullTimeStudent(p) ? 'possible' : 'worth_checking'
    // Living with others who aren't students: they may get a discount
    return homeless(p) ? null : 'worth_checking'
  },

  council_tax_severe_impairment: severeImpairment,
  council_tax_live_in_carer: liveInCarer,

  council_tax_apprentice: (p) => {
    if (homeless(p)) return null
    if (p.details?.apprentice === 'yes') return 'possible'
    if (!ticked(p, 'study') || isFullTimeStudent(p)) return null
    // Until they say how they study, work alongside it may be an apprenticeship. A grown child's may be too
    const own = p.study === undefined && p.employment_status === 'employed'
    return check(own || p.children.some((c) => c.age >= 18 && !c.in_education))
  },

  council_tax_young_adult: (p) => {
    if (!ownBills(p)) return null
    const atHome = p.children.filter((c) => c.age >= 18 && c.age <= 19)
    if (atHome.some((c) => c.in_education)) return 'possible'
    // Scotland leaves out any school leaver under 20
    if (p.nation === 'scotland') return check(atHome.length > 0)
    // Wales also leaves out an 18 year old still on Child Benefit, and school leavers from May to October
    const month = new Date().getMonth()
    return check(p.nation === 'wales' && atHome.some((c) => c.age === 18 || (month >= 4 && month <= 9)))
  },

  council_tax_annexe_exempt: (p) => {
    const cared = p.cared_for_person
    if (!cared || partner(cared)) return null
    const dependent = cared.age >= rates.annexe_relative_age || hasCareAward(cared.disability_benefit) || has(p, 'care_ticks', 'memory')
    if (has(p, 'care_ticks', 'annexe')) return dependent || cared.age === 0 ? 'possible' : null
    // Until we have asked, an owner looking after such a person may have one
    return check(!answered(p, 'care_ticks') && owner(p) && dependent)
  },

  // A partner who dies usually leaves someone living in the home
  council_tax_empty_after_death: (p) =>
    check(Boolean(p.is_bereaved) && p.deceased_relationship !== 'partner' && p.deceased_relationship !== 'child'),

  // Someone staying with family while giving or getting care may have left a home empty
  council_tax_moved_for_care: (p) =>
    check(p.housing_tenure === 'living_with_family' && Boolean(p.is_carer || p.needs_help_with_daily_living)),

  council_tax_in_care_home: (p) => {
    if (has(p, 'health_ticks', 'care_home') || has(p, 'care_ticks', 'care_home')) return 'worth_checking'
    const cared = p.cared_for_person
    return check(!answered(p, 'care_ticks') && cared !== undefined && cared.needs_help_daily_living && isPensionAge(cared.age))
  },

  council_tax_discretionary_reduction: (p) => (ownBills(p) && bills(p) === 'council_tax' ? 'possible' : null),
  council_tax_care_leaver: (p) => (p.nation === 'northern_ireland' ? check(careLeaver(p) !== null) : careLeaver(p)),
  council_tax_band_challenge: (p) => check(ownBills(p) && bills(p) === 'council_tax'),

  warm_homes_local_grant: (p) => {
    if (!(owner(p) || p.housing_tenure === 'rent_private') || !(ticked(p, 'repairs') || bills(p) === 'energy')) return null
    return surelyUnder(p, rates.warm_homes_income) ? 'possible' : 'worth_checking'
  },

  boiler_upgrade_scheme: (p) => {
    if (!owner(p) || !ticked(p, 'repairs')) return null
    const heating = p.details?.heating
    return heating === 'gas' || heating === 'electric' || heating === 'oil' ? 'possible' : 'worth_checking'
  },

  energy_saving_vat_zero: (p) => check((owner(p) || p.housing_tenure === 'rent_private') && ticked(p, 'repairs')),

  homelessness_help: (p) => {
    if (homeless(p) || atRisk(p)) return 'likely'
    return check(ticked(p, 'losing'))
  },

  social_housing_application: (p) => {
    if (p.housing_tenure === 'rent_social' || age(p) < 16) return null
    if (homeless(p)) return 'possible'
    if (losing(p)) return 'worth_checking'
    if (p.housing_tenure !== 'rent_private' && p.housing_tenure !== 'living_with_family') return null
    return check(bills(p) === 'housing' || p.details?.adaptations === 'yes')
  },

  right_to_buy: (p) => check(p.housing_tenure === 'rent_social' && ticked(p, 'buy')),

  shared_ownership: sharedOwnership,

  first_homes: (p) => {
    if (owner(p) || age(p) < 18 || surelyOver(p, rates.fh_income_london + 1)) return null
    return check(ticked(p, 'buy'))
  },

  rent_repayment_order: (p) => check(p.housing_tenure === 'rent_private' && (losing(p) || ticked(p, 'repairs'))),

  legal_aid: (p) => {
    const problem = losing(p) || bills(p) === 'housing'
    if (!problem) return check(ticked(p, 'repairs') && renting(p))
    // Northern Ireland has its own financial limits, which a solicitor applies
    if (p.nation === 'northern_ireland') return 'worth_checking'
    const passported = p.claimed_benefits?.some((b) => b === 'universal_credit' || b === 'pension_credit')
    return passported || surelyUnder(p, rates.legal_aid_monthly_income * 12) ? 'possible' : 'worth_checking'
  },

  police_station_legal_advice: (p) => (has(p, 'justice_which', 'police', 'both') ? 'likely' : null),

  housing_loss_prevention_advice: (p) => {
    if (homeless(p)) return null
    if (atRisk(p)) return 'likely'
    return check(ticked(p, 'losing') || (bills(p) === 'housing' && p.housing_tenure !== 'living_with_family'))
  },

  breathing_space: (p) => {
    if (age(p) < 18 || !struggling(p)) return null
    return bills(p) === 'debts' ? 'possible' : 'worth_checking'
  },

  debt_relief_order: debtReliefOrder,
}

export function homeHousingValue(id: string, p: PersonData): { low: number; high: number } | null {
  if (id !== 'boiler_upgrade_scheme') return null
  // The extra for oil heating runs until the end of March 2027
  const extra = p.details?.heating === 'oil' && new Date() < new Date('2027-04-01') ? rates.bus_oil_extra : 0
  return { low: 0, high: rates.bus_heat_pump + extra }
}
