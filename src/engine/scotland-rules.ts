/**
 * Help that exists only in Scotland. Checked on 3 December 2026 against the
 * pages each entry links to. Most turns on a council, a college or an adviser,
 * so it is listed only for someone whose answers give a reason.
 */
import type { PersonData, ChildData } from '../types/person.ts'
import type { ConfidenceTier } from '../types/entitlements.ts'
import benefitRates from '../data/benefit-rates.json'
import { answered, has } from './tick-answers.ts'
import { isCouncilTaxExemptStudent } from './students.ts'
import { incomeLimits, hasIncomeFigure, isCouple, dependentChildren, takeHomeWithin, monthlyTakeHome, estimateUniversalCredit } from './universal-credit.ts'
import { isPensionAge } from './state-pension-age.ts'

const { scotland: rates } = benefitRates.rates

type Verdict = ConfidenceTier | null

const check = (applies: boolean): Verdict => (applies ? 'worth_checking' : null)
const age = (p: PersonData) => p.age ?? 30
const adult = (p: PersonData) => age(p) >= 18
const ticked = (p: PersonData, topic: string) => Boolean(p.topics?.includes(topic))
const claims = (p: PersonData, ...ids: string[]) => ids.some((id) => p.claimed_benefits?.includes(id))
const meansTested = (p: PersonData) => claims(p, 'universal_credit', 'pension_credit')
/** Our own line for "low income" where a page gives no figure. Not a published rule */
const SCREEN_LOW_INCOME = 16000
const lowIncome = (p: PersonData) => hasIncomeFigure(p) && incomeLimits(p)[1] <= SCREEN_LOW_INCOME
const childAged = (p: PersonData, from: number, to: number) => p.children.some((c) => c.age >= from && c.age <= to)
const expecting = (p: PersonData) => Boolean(p.is_pregnant || p.expecting_first_child)

const homeless = (p: PersonData) => p.housing_tenure === 'homeless' || p.details?.home_risk === 'homeless'
const ownBills = (p: PersonData) => p.housing_tenure !== 'living_with_family' && !homeless(p)
const owner = (p: PersonData) => p.housing_tenure === 'own_outright' || p.housing_tenure === 'mortgage'
const renting = (p: PersonData) => p.housing_tenure === 'rent_private' || p.housing_tenure === 'rent_social'
const atRisk = (p: PersonData) => p.details?.home_risk === 'at_risk' || p.details?.notice === 'yes'
const losing = (p: PersonData) => ticked(p, 'losing') || atRisk(p) || homeless(p)

const award = (p: PersonData) => p.disability_benefit_received ?? 'none'
const needsHelp = (p: PersonData) => p.needs_help_with_daily_living === true
const mobility = (p: PersonData) => Boolean(p.mobility_difficulty) || award(p).includes('mobility')
const ownHealth = (p: PersonData) =>
  Boolean(p.has_disability_or_health_condition) || mobility(p) || needsHelp(p) || award(p) !== 'none'
const childNeeds = (p: PersonData) => p.children.some((c) => c.has_additional_needs || c.disability_benefit !== 'none')
const caredNeeds = (p: PersonData) => {
  const cared = p.cared_for_person
  return Boolean(cared && (cared.age === 0 || cared.age >= 18) && (cared.needs_help_daily_living || cared.disability_benefit !== 'none'))
}
const disabilityPayment = (p: PersonData) =>
  award(p).startsWith('pip_') || claims(p, 'pip', 'adult_disability_payment')

const careLeaver = (p: PersonData) => p.details?.care_link === 'leaver'
const studying = (p: PersonData) =>
  p.study !== 'not_studying' && (p.employment_status === 'student' || ticked(p, 'study') || p.study !== undefined)
/** Studying, and not known to be below university level */
const higher = (p: PersonData) => studying(p) && p.study !== 'full_time_further'
const higherFullTime = (p: PersonData) => higher(p) && p.study !== 'part_time'
const surely = (p: PersonData) => p.study === 'full_time_advanced'

/* Areas by postcode district. A district can hold both islands and mainland, so nothing here is certain */
const district = (p: PersonData) => {
  const code = (p.postcode ?? '').toUpperCase().replace(/\s+/g, '')
  return code.length > 4 ? code.slice(0, -3) : code
}
const OUTER_ISLES = /^(?:HS\d|ZE\d|KW1[5-7]$)/
const OTHER_ISLES = /^(?:KA2[78]$|PA20$|PA4[1-9]$|PA6\d$|PA7[0-8]$|PH4[2-4]$)/
// Caithness, Orkney and north-west Sutherland, not the east of Sutherland
const AIR_AREAS = /^(?:HS\d|ZE\d|KW(?:[1-3]|[5-7]|1[1-7])$|PA4[2-9]$|PA6[01]$|IV27$)/
// Districts that hold a few islands and much of the mainland
const SHARED_ISLES = /^(?:PA34|PH41|IV40)$/
const CROFTING = /^(?:HS|ZE|KW|IV)\d/

function ferry(p: PersonData): Verdict {
  const here = district(p)
  const outer = OUTER_ISLES.test(here)
  const young = (n: number) => n >= 16 && n <= 21
  if (SHARED_ISLES.test(here)) return check((p.age !== undefined && young(p.age)) || p.children.some((c) => young(c.age)))
  if (!outer && !OTHER_ISLES.test(here)) return null
  if ((p.age !== undefined && young(p.age)) || p.children.some((c) => young(c.age))) return 'possible'
  if (!outer) return null
  if (age(p) >= 60) return 'possible'
  return check(ownHealth(p) || childNeeds(p) || childAged(p, 5, 15))
}

function twoYearOld(p: PersonData): Verdict {
  if (!childAged(p, 2, 2)) return null
  if (claims(p, 'pension_credit')) return 'likely'
  if (['kinship', 'foster'].includes(p.details?.care_link ?? '') || careLeaver(p)) return 'possible'
  if (claims(p, 'universal_credit')) {
    if (!hasIncomeFigure(p) || !takeHomeWithin(p, rates.two_year_old_take_home)) return hasIncomeFigure(p) ? null : 'possible'
    // A band can start under the limit and end over it
    return monthlyTakeHome(incomeLimits(p)[1]) <= rates.two_year_old_take_home ? 'likely' : 'possible'
  }
  if (!hasIncomeFigure(p)) return 'worth_checking'
  return check(takeHomeWithin(p, rates.two_year_old_take_home) && estimateUniversalCredit(p).high > 0)
}

const highestCare = (c: ChildData) => c.disability_benefit === 'dla_higher_care' || c.disability_benefit === 'pip_daily_living_enhanced'

function childHeating(p: PersonData): Verdict {
  const ownAward = p.age !== undefined && p.age < 19 && (award(p) === 'dla_higher_care' || award(p) === 'pip_daily_living_enhanced')
  if (ownAward || p.children.some((c) => c.age < 19 && highestCare(c))) return 'likely'
  return check(claims(p, 'child_disability_payment') && childAged(p, 0, 18))
}

function waterReduction(p: PersonData): Verdict {
  // It rests on Council Tax Reduction, which an exempt student has no use for
  if (!ownBills(p) || p.on_water_meter === true || isCouncilTaxExemptStudent(p)) return null
  if (claims(p, 'council_tax_reduction', 'council_tax_reduction_scotland')) return 'likely'
  return meansTested(p) || lowIncome(p) ? 'possible' : null
}

function discretionaryHousing(p: PersonData): Verdict {
  if (!renting(p)) return null
  if (claims(p, 'universal_credit', 'housing_benefit_legacy')) {
    return p.rent_help === 'partial' || p.details?.bills === 'housing' || losing(p) ? 'possible' : 'worth_checking'
  }
  return check(losing(p) || p.details?.bills === 'housing')
}

function warmerHomes(p: PersonData): Verdict {
  if (!(owner(p) || p.housing_tenure === 'rent_private')) return null
  const reason = ticked(p, 'repairs') || p.details?.bills === 'energy'
  if (meansTested(p)) return reason ? 'possible' : 'worth_checking'
  if (age(p) > 75) return check(reason)
  return check(reason && (lowIncome(p) || ownHealth(p)))
}

function heatingOil(p: PersonData): Verdict {
  if (!ownBills(p)) return null
  const struggling = p.details?.bills === 'energy' || ticked(p, 'debt') || lowIncome(p) || meansTested(p)
  if (p.details?.heating === 'oil') return struggling ? 'possible' : 'worth_checking'
  // Off the gas grid is likeliest in these areas
  return check(p.details?.heating === undefined && struggling && CROFTING.test(district(p)))
}

function legalAid(p: PersonData): Verdict {
  const problem = losing(p) || p.details?.bills === 'housing' || has(p, 'justice_which', 'police', 'both')
  if (!problem) return check(ticked(p, 'repairs') && renting(p))
  return meansTested(p) || lowIncome(p) ? 'possible' : 'worth_checking'
}

function courtFees(p: PersonData): Verdict {
  const trouble = losing(p) || p.details?.bills === 'debts' || ticked(p, 'debt')
  if (meansTested(p)) return trouble ? 'possible' : 'worth_checking'
  if (disabilityPayment(p) && !(hasIncomeFigure(p) && incomeLimits(p)[0] >= rates.court_fee_income)) return 'worth_checking'
  return check(trouble && lowIncome(p))
}

function attorneyFee(p: PersonData): Verdict {
  const likelyGranter = caredNeeds(p) || (ownHealth(p) && age(p) >= 65)
  if (!likelyGranter) return null
  // The test is on the person granting the power, which for a carer is someone else
  return caredNeeds(p) || meansTested(p) || lowIncome(p) || disabilityPayment(p) ? 'worth_checking' : null
}

function jobStart(p: PersonData): Verdict {
  const upTo = careLeaver(p) ? 25 : 24
  if (p.age === undefined || p.age < 16 || p.age > upTo || p.employment_status !== 'unemployed') return null
  return claims(p, 'universal_credit') ? 'possible' : 'worth_checking'
}

export const SCOTLAND_RULES: Record<string, (p: PersonData) => Verdict> = {
  scot_early_learning: (p) => (childAged(p, 3, 3) ? 'likely' : check(childAged(p, 4, 5))),
  scot_early_learning_two: twoYearOld,
  scot_baby_box: (p) => (p.is_pregnant ? 'likely' : check(expecting(p) && p.details?.who_birth !== 'adopting')),
  scot_school_transport: (p) => check(childAged(p, 5, 16)),
  scot_music_tuition: (p) => check(p.children.some((c) => c.age >= 8 && c.age <= 17 && c.in_education)),
  scot_co_ordinated_support_plan: (p) => check(p.children.some((c) => c.has_additional_needs && c.age >= 3 && c.age <= 18)),
  scot_child_winter_heating: childHeating,
  // "My child" says nothing about age, so never more than possible, and only soon after
  scot_childrens_funeral_fees: (p) =>
    p.is_bereaved && p.deceased_relationship === 'child' && (p.months_since_bereavement ?? 0) <= 6 && (p.age ?? 0) <= 70 ? 'possible' : null,
  scot_kinship_foster_allowance: (p) => {
    if (p.details?.care_link === 'foster') return 'possible'
    return check(p.details?.care_link === 'kinship')
  },
  scot_young_patients_fund: (p) => check(p.children.some((c) => c.age < 18 && c.has_additional_needs)),

  scot_tuition_fees: (p) => (higherFullTime(p) ? (surely(p) ? 'possible' : 'worth_checking') : null),
  scot_student_support: (p) => (higherFullTime(p) ? (surely(p) && age(p) < 61 ? 'possible' : 'worth_checking') : null),
  scot_care_experienced_bursary: (p) => {
    if (!careLeaver(p) || !higherFullTime(p)) return null
    return surely(p) ? 'possible' : 'worth_checking'
  },
  scot_dsa: (p) => (higher(p) && ownHealth(p) ? (surely(p) ? 'possible' : 'worth_checking') : null),
  scot_nursing_bursary: (p) => {
    if (!higherFullTime(p)) return null
    if (answered(p, 'course_ticks')) return has(p, 'course_ticks', 'nhs') ? 'possible' : null
    return 'worth_checking'
  },
  scot_lone_parent_grant: (p) => {
    if (!higherFullTime(p) || isCouple(p) || dependentChildren(p).length === 0) return null
    return surely(p) ? 'possible' : 'worth_checking'
  },
  scot_postgraduate_loans: (p) => {
    if (!higher(p)) return null
    if (answered(p, 'course_ticks')) return has(p, 'course_ticks', 'postgrad') ? 'possible' : null
    return check(age(p) >= 22)
  },
  scot_part_time_fee_grant: (p) => {
    if (!higher(p) || (p.study !== 'part_time' && p.study !== undefined)) return null
    return p.study === 'part_time' && lowIncome(p) ? 'possible' : 'worth_checking'
  },
  scot_college_bursary: (p) => {
    if (!studying(p) || p.study === 'full_time_advanced' || age(p) < 16) return null
    return p.study === 'full_time_further' ? 'possible' : 'worth_checking'
  },

  scot_water_charges_reduction: waterReduction,
  scot_discretionary_housing: discretionaryHousing,
  scot_home_energy_grant: (p) => {
    if (!owner(p)) return null
    if (ticked(p, 'repairs') || p.details?.bills === 'energy') return 'possible'
    return null
  },
  scot_warmer_homes: warmerHomes,
  scot_heating_oil: heatingOil,
  scot_adaptation_grant: (p) => {
    const asked = p.details?.adaptations
    if (!(owner(p) || p.housing_tenure === 'rent_private') || asked === 'no') return null
    if (asked === 'yes') return 'possible'
    return check(asked === 'unsure' || mobility(p) || needsHelp(p) || childNeeds(p) || caredNeeds(p))
  },
  scot_private_water_grant: (p) => (has(p, 'home_ticks', 'private_water') ? 'possible' : null),
  scot_landlord_loan: (p) => (has(p, 'home_ticks', 'landlord') ? 'possible' : null),
  // A crofter owns or shares the house; someone renting a flat or a council home is neither
  scot_croft_house_grant: (p) =>
    check(CROFTING.test(district(p)) && adult(p) && !renting(p) && (ticked(p, 'repairs') || ticked(p, 'buy'))),
  scot_lbtt_first_time_buyer: (p) => check(!owner(p) && adult(p) && ticked(p, 'buy')),
  scot_shared_equity: (p) => check(!owner(p) && adult(p) && ticked(p, 'buy')),
  scot_period_products: (p) => {
    const teen = childAged(p, 10, 18)
    const own = age(p) < 55 && (p.employment_status === 'student' || meansTested(p) || lowIncome(p))
    return check((teen && (meansTested(p) || lowIncome(p) || ticked(p, 'debt'))) || own)
  },

  scot_free_personal_care: (p) => (needsHelp(p) || caredNeeds(p) ? 'possible' : null),
  scot_self_directed_support: (p) => {
    if (needsHelp(p) || caredNeeds(p)) return 'possible'
    return check(childNeeds(p) || (p.is_carer === true && adult(p)))
  },
  scot_independent_living_fund: (p) => {
    if (age(p) < 16) return null
    if (age(p) <= 25 && ownHealth(p)) return 'possible'
    return check((needsHelp(p) && ownHealth(p)) || p.children.some((c) => c.age >= 16 && c.age <= 25 && c.has_additional_needs))
  },

  scot_ferry_vouchers: ferry,
  scot_air_discount: (p) => (AIR_AREAS.test(district(p)) ? 'possible' : null),

  scot_legal_aid: legalAid,
  scot_court_fee_exemption: courtFees,
  scot_poa_fee_exemption: attorneyFee,
  // Only for someone who has spoken of abuse in care, and is old enough for it to be historical
  scot_redress: (p) => check(p.details?.harm_kind === 'abuse' && (p.age === undefined || p.age >= 22)),

  scot_job_start: jobStart,
  // Leaving care from April 2026 means they are still young
  scot_care_leaver_payment: (p) => {
    if (!careLeaver(p) || age(p) < 16 || age(p) > 22) return null
    const left = Number(p.details?.care_left_age)
    if (left) {
      // Only leaving from April 2026 counts, after being looked after at 16 or later
      const since = age(p) - left
      if (left < 16 || since >= 2) return null
      if (since === 1) return 'worth_checking'
    }
    return age(p) <= 19 ? 'possible' : 'worth_checking'
  },
  scot_short_term_assistance: (p) =>
    check(claims(p, 'adult_disability_payment', 'child_disability_payment', 'pension_age_disability_payment') && (age(p) < 130 || isPensionAge(age(p)))),
}

/** Only what is paid to the person in a figure we can read off a page */
export function scotlandValue(id: string, p: PersonData): { low: number; high: number } | null {
  switch (id) {
    case 'scot_child_winter_heating': {
      const count = p.children.filter((c) => c.age < 19 && highestCare(c)).length
      const total = Math.round(rates.child_winter_heating * Math.max(1, count))
      return childHeating(p) === 'likely' ? { low: total, high: total } : { low: 0, high: total }
    }
    case 'scot_care_leaver_payment':
      return { low: 0, high: rates.care_leaver_payment }
    case 'scot_job_start':
      return { low: 0, high: p.children.length > 0 ? rates.job_start_carer : rates.job_start }
    case 'carer_support_payment': {
      const year = Math.round((benefitRates.rates.carers_allowance.weekly + rates.carer_supplement) * 52)
      return { low: year, high: year }
    }
    default:
      return null
  }
}
