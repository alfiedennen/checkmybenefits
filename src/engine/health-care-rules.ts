/**
 * Help with health, social care, disability and getting about. Checked on
 * 3 December 2026 against nhs.uk, GOV.UK and scheme pages; the pages are the
 * ones each entry links to. Nearly all of it turns on an assessment we can't
 * make, so most is "worth checking", and none of it is put in front of someone
 * who gave no reason to want it.
 */
import type { PersonData, DisabilityBenefitLevel } from '../types/person.ts'
import type { ConfidenceTier } from '../types/entitlements.ts'
import benefitRates from '../data/benefit-rates.json'
import { incomeLimits, isCouple, hasIncomeFigure, takeHomeWithin } from './universal-credit.ts'
import { pensionAgeStatus } from './state-pension-age.ts'
import { answered, has } from './tick-answers.ts'

const { health_care: rates } = benefitRates.rates

type Verdict = ConfidenceTier | null

const age = (p: PersonData) => p.age ?? 30
const adult = (p: PersonData) => age(p) >= 18
const check = (applies: boolean): Verdict => (applies ? 'worth_checking' : null)
const claims = (p: PersonData, ...ids: string[]) => ids.some((id) => p.claimed_benefits?.includes(id))
const ticked = (p: PersonData, topic: string) => Boolean(p.topics?.includes(topic))

const award = (p: PersonData): DisabilityBenefitLevel => p.disability_benefit_received ?? 'none'
const higherMobility = (p: PersonData) => award(p) === 'pip_mobility_enhanced' || award(p) === 'dla_higher_mobility'
const mobility = (p: PersonData) =>
  Boolean(p.mobility_difficulty) || higherMobility(p) || award(p) === 'pip_mobility_standard' || award(p) === 'dla_lower_mobility'
const needsHelp = (p: PersonData) => p.needs_help_with_daily_living === true
/** The person themselves has a condition, a disability or an award for one */
const ownHealth = (p: PersonData) =>
  Boolean(p.has_disability_or_health_condition) || mobility(p) || needsHelp(p) || award(p) !== 'none'
const childNeeds = (p: PersonData) => p.children.some((c) => c.has_additional_needs || c.disability_benefit !== 'none')
const blindRegister = (p: PersonData) => p.details?.sight === 'yes'

/** Someone grown up they look after. An age of 0 means we were not told it */
const caredAdult = (p: PersonData) => {
  const cared = p.cared_for_person
  return cared && (cared.age === 0 || cared.age >= 18) ? cared : undefined
}
const caredNeeds = (p: PersonData) => {
  const cared = caredAdult(p)
  return Boolean(cared && (cared.needs_help_daily_living || cared.disability_benefit !== 'none'))
}
const caredOlder = (p: PersonData) => (p.cared_for_person?.age ?? 0) >= 65

/** The same London test the benefit cap uses: the council if we have it, else the postcode */
const LONDON_COUNCILS = new Set(['Barking and Dagenham', 'Barnet', 'Bexley', 'Brent', 'Bromley', 'Camden', 'City of London', 'Croydon', 'Ealing', 'Enfield', 'Greenwich', 'Hackney', 'Hammersmith and Fulham', 'Haringey', 'Harrow', 'Havering', 'Hillingdon', 'Hounslow', 'Islington', 'Kensington and Chelsea', 'Kingston upon Thames', 'Lambeth', 'Lewisham', 'Merton', 'Newham', 'Redbridge', 'Richmond upon Thames', 'Southwark', 'Sutton', 'Tower Hamlets', 'Waltham Forest', 'Wandsworth', 'Westminster'])
const LONDON_POSTCODE = /^(?:E|EC|N|NW|SE|SW|W|WC)\d/i
const london = (p: PersonData) =>
  (p.nation ?? 'england') === 'england' &&
  (p.local_authority ? LONDON_COUNCILS.has(p.local_authority) : LONDON_POSTCODE.test(p.postcode ?? ''))

const studying = (p: PersonData) => p.employment_status === 'student' || Boolean(p.study && p.study !== 'not_studying')
const teenager = (p: PersonData) => p.age === 16 || p.age === 17 || p.children.some((c) => c.age === 16 || c.age === 17)

/** A single person whose savings are over the line. A couple's figure may be mostly the other's */
const savingsOverCareLimit = (p: PersonData) => !isCouple(p) && (p.household_capital ?? 0) > rates.care_capital_upper

const careHomeSelf = (p: PersonData) => has(p, 'health_ticks', 'care_home')
const careHomeTheirs = (p: PersonData) => has(p, 'care_ticks', 'care_home')
/** Before the question about them is answered: an older person looked after may come to need a care home */
const careHomeLikely = (p: PersonData) => !answered(p, 'care_ticks') && caredOlder(p) && caredNeeds(p)

/** For the one moving in. Their home only counts while it is theirs and their other money is under the line */
const careHomeAndOwnHome = (p: PersonData): Verdict => {
  const renter = p.housing_tenure === 'rent_private' || p.housing_tenure === 'rent_social'
  return check((careHomeSelf(p) && !renter && !savingsOverCareLimit(p)) || careHomeTheirs(p) || careHomeLikely(p))
}

/** Nothing to buy a certificate for */
const prescriptionsAlreadyFree = (p: PersonData) =>
  Boolean(p.has_medical_exemption || p.is_pregnant) ||
  (age(p) <= 18 && studying(p)) ||
  (p.details?.who_birth === 'me' && p.children.some((c) => c.age === 0)) ||
  claims(p, 'pension_credit', 'income_support') ||
  (claims(p, 'universal_credit') && p.gross_annual_income !== undefined && takeHomeWithin(p, nhsLimit(p)))

const nhsLimit = (p: PersonData) =>
  p.children.length > 0 || p.employment_status === 'sick_disabled'
    ? benefitRates.rates.nhs_free_uc_take_home_limit_with_child_or_lcw_monthly
    : benefitRates.rates.nhs_free_uc_take_home_limit_monthly

export const HEALTH_CARE_RULES: Record<string, (p: PersonData) => Verdict> = {
  // From 60 prescriptions are free anyway, and under 16 too
  medical_exemption_certificate: (p) =>
    check(age(p) >= 16 && age(p) < 60 && (p.has_medical_exemption === true || (mobility(p) && needsHelp(p)))),

  hrt_prepayment_certificate: (p) =>
    check(has(p, 'health_ticks', 'hrt') && age(p) >= 16 && age(p) < 60 && !prescriptionsAlreadyFree(p)),

  // For people without the conditions the NHS already follows up, so only where they told us of none
  nhs_health_check: (p) => check(p.has_disability_or_health_condition === false && age(p) >= 40 && age(p) <= 74),

  nhs_hearing_aids: (p) => check(has(p, 'health_ticks', 'hearing') || has(p, 'care_ticks', 'hearing')),

  free_hospital_parking: (p) => {
    if (claims(p, 'blue_badge') || higherMobility(p)) return claims(p, 'blue_badge') ? 'possible' : 'worth_checking'
    return check(ownHealth(p) || childNeeds(p) || caredNeeds(p))
  },

  nhs_patient_transport: (p) => check(mobility(p) || needsHelp(p) || caredNeeds(p)),

  nhs_wheelchair: (p) => check(mobility(p)),

  // Free by age, study or benefit. A medical exemption certificate does not count
  nhs_wigs_fabric_supports: (p) =>
    check(ownHealth(p) && (age(p) < 16 || (age(p) <= 18 && studying(p)) || claims(p, 'universal_credit', 'pension_credit'))),

  // Until we have asked about the person looked after, their needing help is reason enough
  nhs_continence_products: (p) =>
    check(has(p, 'health_ticks', 'bladder') || has(p, 'care_ticks', 'bladder') || childNeeds(p) || (!answered(p, 'care_ticks') && caredNeeds(p))),

  personal_health_budget: (p) => check((needsHelp(p) && mobility(p)) || caredNeeds(p)),

  // Anyone may ask for one, so a stated need for help is enough
  care_needs_assessment: (p) => {
    if ((needsHelp(p) && adult(p)) || caredNeeds(p)) return 'likely'
    return check(ownHealth(p) || childNeeds(p))
  },

  council_care_funding: (p) => check((needsHelp(p) && adult(p) && !savingsOverCareLimit(p)) || caredNeeds(p)),

  carers_assessment: (p) => {
    // Wales gives young carers the same right
    if ((!adult(p) && p.nation !== 'wales') || p.carer_hours_per_week === 0) return null
    if (p.is_carer || (p.carer_hours_per_week ?? 0) > 0) return 'likely'
    return check(p.is_carer !== false && (Boolean(p.cared_for_person) || childNeeds(p)))
  },

  free_care_equipment: (p) => {
    const asked = p.details?.adaptations
    if (needsHelp(p) || mobility(p) || asked === 'yes') return 'possible'
    return check(asked === 'unsure' || caredNeeds(p) || childNeeds(p))
  },

  intermediate_care: (p) => check(needsHelp(p) || caredNeeds(p)),

  nhs_continuing_healthcare: (p) => check((needsHelp(p) && adult(p)) || caredNeeds(p)),

  nhs_funded_nursing_care: (p) => check(careHomeSelf(p) || careHomeTheirs(p) || careHomeLikely(p)),
  deferred_payment_agreement: careHomeAndOwnHome,
  twelve_week_property_disregard: careHomeAndOwnHome,

  section_117_aftercare: (p) => check(has(p, 'health_ticks', 'sectioned') || has(p, 'care_ticks', 'sectioned')),

  // Over State Pension age the older person's pass covers it
  disabled_bus_pass: (p) => {
    if (age(p) < 5 || pensionAgeStatus(age(p)) === 'over') return childNeeds(p) ? 'worth_checking' : null
    if (mobility(p) || blindRegister(p)) return 'possible'
    return check(ownHealth(p) || childNeeds(p))
  },

  london_freedom_pass: (p) => {
    if (!london(p)) return null
    const status = p.age === undefined ? 'under' : pensionAgeStatus(p.age)
    if (status !== 'under') return status === 'over' ? 'likely' : 'possible'
    if (mobility(p) || blindRegister(p)) return 'possible'
    return check(ownHealth(p) || childNeeds(p))
  },

  // Applies to every Londoner from 60 until State Pension age
  london_60_oyster: (p) => (london(p) && age(p) >= 60 && pensionAgeStatus(age(p)) !== 'over' ? 'likely' : null),

  tfl_zip_photocard: (p) =>
    london(p) && (teenager(p) || p.children.some((c) => c.age >= 5 && c.age <= 17)) ? 'possible' : null,

  tfl_student_photocard: (p) => check(london(p) && adult(p) && studying(p)),

  disabled_persons_railcard: (p) => {
    if ((award(p) !== 'none' && award(p) !== 'dla_lower_care') || blindRegister(p)) return 'likely'
    if (claims(p, 'pip', 'adult_disability_payment', 'attendance_allowance', 'blue_badge')) return 'likely'
    return check(ownHealth(p) || p.children.some((c) => c.age >= 5 && (c.has_additional_needs || c.disability_benefit !== 'none')))
  },

  // Open to everyone of that age
  railcard_16_17: (p) => (teenager(p) ? 'likely' : null),

  veterans_railcard: (p) => (ticked(p, 'forces') ? 'possible' : null),

  blue_badge_congestion_discount: (p) => {
    if (!london(p)) return null
    return claims(p, 'blue_badge') ? 'likely' : check(mobility(p))
  },

  dart_charge_exemption: (p) => (claims(p, 'vehicle_excise_duty_exemption') ? 'likely' : check(higherMobility(p))),

  phone_accessibility_services: (p) => check(ownHealth(p)),

  // The donor's income and benefits decide it. We only know them when the donor is the person asking
  lpa_fee_reduction: (p) => {
    if (caredNeeds(p) || (caredAdult(p) && p.is_carer)) return 'worth_checking'
    if (!(ownHealth(p) && age(p) >= 65)) return null
    const overLimit = !isCouple(p) && hasIncomeFigure(p) && incomeLimits(p)[0] >= rates.lpa_income_limit
    return overLimit && !claims(p, 'pension_credit', 'universal_credit') ? null : 'worth_checking'
  },

  // For conditions caused by service, which only the NHS can judge
  veterans_nhs_priority: (p) => {
    if (!ticked(p, 'forces') || p.details?.service_injury === 'no') return null
    return p.details?.service_injury === 'yes' ? 'possible' : 'worth_checking'
  },

  // Only with a War Pension, which is for injury from service before April 2005
  war_pensioner_extras: (p) => {
    const injured = p.details?.service_injury
    return check((injured === 'yes' || injured === 'unsure') && p.details?.service_when !== 'after')
  },

  disabled_facilities_grant: (p) => {
    const asked = p.details?.adaptations
    if (p.housing_tenure === 'homeless' || asked === 'no') return null
    if (asked === 'yes') return 'possible'
    return check(asked === 'unsure' || mobility(p) || needsHelp(p) || childNeeds(p) || caredNeeds(p))
  },
}

/**
 * None of this is regular money paid to the person: it is services, discounts,
 * grants towards works and fees paid to others. So nothing enters the totals.
 */
export function healthCareValue(_id: string, _p: PersonData): { low: number; high: number } | null {
  return null
}
