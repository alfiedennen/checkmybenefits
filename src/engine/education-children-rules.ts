/**
 * Help with school, childcare, study and a few odds and ends. Checked on
 * 3 December 2026 against the pages each entry links to. Most turn on things we
 * don't ask (the course, the distance to school, the council), so they are
 * "worth checking", and only for someone whose answers give a reason.
 */
import type { PersonData, ChildData } from '../types/person.ts'
import type { ConfidenceTier } from '../types/entitlements.ts'
import benefitRates from '../data/benefit-rates.json'
import { answered, has } from './tick-answers.ts'
import { incomeLimits, hasIncomeFigure, isCouple, dependentChildren, estimateUniversalCredit } from './universal-credit.ts'

const { education_children: rates } = benefitRates.rates

type Verdict = ConfidenceTier | null

const check = (applies: boolean): Verdict => (applies ? 'worth_checking' : null)
const age = (p: PersonData) => p.age ?? 30
const ticked = (p: PersonData, topic: string) => Boolean(p.topics?.includes(topic))
const childAged = (p: PersonData, from: number, to: number) => p.children.some((c) => c.age >= from && c.age <= to)
const teenInEducation = (p: PersonData) => p.children.some((c) => c.age >= 16 && c.age <= 18 && c.in_education)
const expecting = (p: PersonData) => Boolean(p.is_pregnant || p.expecting_first_child)
const lostJob = (p: PersonData) => Boolean(p.recently_redundant) || p.details?.job_which === 'lost' || p.details?.job_which === 'both'
const careLeaver = (p: PersonData) => p.details?.care_link === 'leaver'
const hasDla = (c: ChildData) => Boolean(c.disability_benefit?.startsWith('dla_'))

/** Studying now, or has ticked studying or training and not said they aren't */
const studying = (p: PersonData) =>
  p.study !== 'not_studying' && (p.employment_status === 'student' || ticked(p, 'study') || p.study !== undefined)
/** Studying, and not known to be below university level */
const higher = (p: PersonData) => studying(p) && p.study !== 'full_time_further'
/** Studying, and not known to be at university level */
const belowDegree = (p: PersonData) => studying(p) && p.study !== 'full_time_advanced'

/** Household earnings, as far as we know them */
const lowest = (p: PersonData) => incomeLimits(p)[0] + (p.partner_gross_annual_income ?? 0)
const highest = (p: PersonData) => incomeLimits(p)[1] + (p.partner_gross_annual_income ?? 0)
const surelyOver = (p: PersonData, line: number) => hasIncomeFigure(p) && lowest(p) > line
const surelyWithin = (p: PersonData, line: number) => hasIncomeFigure(p) && highest(p) <= line

const claims = (p: PersonData, id: string) => Boolean(p.claimed_benefits?.includes(id))
/** Gets, or might get, a means-tested benefit */
const maybeLowIncome = (p: PersonData) =>
  claims(p, 'universal_credit') || claims(p, 'pension_credit') || !hasIncomeFigure(p) || estimateUniversalCredit(p).high > 0

/** Free school meals under the lower income test, which holiday clubs use */
function holidayClubs(p: PersonData): Verdict {
  if (!childAged(p, 4, 16)) return null
  const discretion = p.children.some((c) => c.has_additional_needs) || p.details?.care_link === 'kinship' || p.details?.care_link === 'foster'
  if (claims(p, 'pension_credit')) return 'possible'
  if (!maybeLowIncome(p) || surelyOver(p, rates.haf_uc_earnings_limit)) return check(discretion)
  return claims(p, 'universal_credit') && surelyWithin(p, rates.haf_uc_earnings_limit) ? 'possible' : 'worth_checking'
}

function freeCourses(p: PersonData): Verdict {
  if (age(p) < 19 || !(belowDegree(p) || lostJob(p))) return null
  if (p.employment_status === 'unemployed') return 'possible'
  // The limit is on the person's own earnings
  const overLimit = hasIncomeFigure(p) && incomeLimits(p)[0] > rates.free_courses_earnings_limit
  return check(!(p.employment_status === 'employed' && overLimit))
}

function parentsLearning(p: PersonData): Verdict {
  if (!higher(p) || p.study === 'part_time') return null
  if (dependentChildren(p).length === 0) return check(expecting(p))
  // A partner's pay alone over the line settles it; what counts of a student's own does not
  if ((p.partner_gross_annual_income ?? 0) >= rates.pla_income_limit) return null
  return p.study === 'full_time_advanced' && surelyWithin(p, rates.pla_income_limit) ? 'possible' : 'worth_checking'
}

function adultDependant(p: PersonData): Verdict {
  if (!higher(p) || p.study === 'part_time') return null
  const married = p.relationship_status === 'couple_married' || p.relationship_status === 'couple_civil_partner'
  // An unmarried partner counts only once the student is 25
  const partner = isCouple(p) && (married || (p.age ?? 25) >= 25) && (p.partner_study ?? 'not_studying') === 'not_studying'
  const otherAdult = p.cared_for_person !== undefined && p.cared_for_person.age >= 18
  if (!partner && !otherAdult) return null
  return check(!((p.partner_gross_annual_income ?? 0) > rates.adg_income_limit))
}

function youngParent(p: PersonData): Verdict {
  if (p.age === undefined || p.age > 20 || p.study === 'full_time_advanced') return null
  if (p.children.length === 0 && !expecting(p)) return null
  // Under 20 when the course starts: at 20 only a course already under way counts
  if (p.age === 20) return check(studying(p))
  return p.study === 'full_time_further' && p.children.length > 0 ? 'possible' : 'worth_checking'
}

function collegeMeals(p: PersonData): Verdict {
  if (teenInEducation(p)) {
    if (claims(p, 'universal_credit')) return 'possible'
    return check(maybeLowIncome(p))
  }
  return check(belowDegree(p) && p.study !== 'part_time' && p.age !== undefined && p.age >= 16 && p.age <= 19)
}

function earlyYearsPremium(p: PersonData): Verdict {
  if (!childAged(p, 0, 4)) return null
  if (p.details?.care_link === 'kinship' || p.details?.care_link === 'foster') return 'worth_checking'
  if (claims(p, 'pension_credit')) return 'possible'
  if (!maybeLowIncome(p) || surelyOver(p, rates.eypp_uc_income_limit)) return null
  return claims(p, 'universal_credit') && surelyWithin(p, rates.eypp_uc_income_limit) ? 'possible' : 'worth_checking'
}

/**
 * Born on or before the date: whether that is certain, possible or ruled out,
 * from a date of birth or from an age in whole years.
 */
function bornBy(p: PersonData, cutoff: string, today = new Date()): Verdict {
  if (p.date_of_birth && /^\d{4}-\d{2}-\d{2}/.test(p.date_of_birth)) return p.date_of_birth.slice(0, 10) <= cutoff ? 'possible' : null
  if (p.age === undefined) return null
  const yearsAgo = (n: number) => `${today.getFullYear() - n}${today.toISOString().slice(4, 10)}`
  if (yearsAgo(p.age) <= cutoff) return 'possible'
  return check(yearsAgo(p.age + 1) < cutoff)
}

/** Once they have told us about the course, only the ones that fit it */
const onCourse = (rule: (p: PersonData) => Verdict, ...ids: string[]) => (p: PersonData): Verdict =>
  answered(p, 'course_ticks') && !has(p, 'course_ticks', ...ids) ? null : rule(p)

export const EDUCATION_CHILDREN_RULES: Record<string, (p: PersonData) => Verdict> = {
  free_breakfast_clubs: (p) => check(childAged(p, 4, 11)),
  holiday_activities_food: holidayClubs,
  school_uniform_help_england: (p) => check(childAged(p, 4, 16) && (maybeLowIncome(p) || ticked(p, 'debt'))),
  free_school_transport: (p) => check(childAged(p, 5, 16)),
  transport_help_16_19: (p) => {
    const aged = (to: number) => p.age !== undefined && p.age >= 16 && p.age <= to
    // The Northern Ireland card is for anyone aged 16 to 23, studying or not
    if (p.nation === 'northern_ireland') return aged(23) ? 'possible' : check(teenInEducation(p))
    return check(teenInEducation(p) || (belowDegree(p) && aged(19)))
  },

  tuition_fee_loan: (p) => {
    if (!higher(p)) return null
    return p.study === 'full_time_advanced' && age(p) < 60 ? 'possible' : 'worth_checking'
  },
  postgraduate_masters_loan: (p) => check(higher(p) && age(p) >= 20 && age(p) < 60),
  postgraduate_doctoral_loan: (p) => check(higher(p) && age(p) >= 20 && age(p) < 60),
  advanced_learner_loan: (p) => {
    if (!belowDegree(p) || age(p) < 19) return null
    return p.study === 'full_time_further' ? 'possible' : 'worth_checking'
  },
  free_courses_for_jobs: freeCourses,
  free_english_maths_esol: (p) => check(age(p) >= 16 && (belowDegree(p) || lostJob(p))),

  disabled_students_allowance: (p) => {
    const condition = p.has_disability_or_health_condition || (p.disability_benefit_received ?? 'none') !== 'none'
    if (!higher(p) || !condition) return null
    return p.study === 'full_time_advanced' ? 'possible' : 'worth_checking'
  },
  parents_learning_allowance: parentsLearning,
  adult_dependants_grant: adultDependant,
  nhs_learning_support_fund: onCourse((p) => check(higher(p)), 'nhs'),
  // From the later years of the course, so not for someone just starting
  nhs_bursary_medical_dental: onCourse((p) => check(higher(p) && age(p) >= 20), 'medicine'),
  social_work_bursary: onCourse((p) => check(higher(p) && age(p) >= 19), 'social_work'),
  // Postgraduate, so a first degree comes before it
  teacher_training_bursary: onCourse((p) => check(higher(p) && age(p) >= 20), 'teaching'),
  student_travel_grant: onCourse((p) => check(higher(p) && p.study !== 'part_time'), 'abroad', 'medicine'),

  care_to_learn: youngParent,
  free_meals_16_19: collegeMeals,
  college_accommodation_help: (p) => {
    const own = belowDegree(p) && p.study !== 'part_time' && p.age !== undefined && p.age >= 16 && p.age <= 19
    return check(own || (teenInEducation(p) && !surelyOver(p, rates.rss_income_limit)))
  },
  dance_drama_awards: (p) => {
    const right = p.study !== 'part_time' && p.age !== undefined && p.age >= 16 && p.age <= 23
    // People call these schools college or higher education, so their tick settles it
    if (answered(p, 'course_ticks')) return check(right && has(p, 'course_ticks', 'dance'))
    return check(right && belowDegree(p))
  },
  music_dance_scheme: (p) => check(p.children.some((c) => c.age >= 8 && c.age <= 18 && c.in_education)),

  care_leaver_he_bursary: (p) => {
    if (!careLeaver(p) || !(higher(p) || age(p) < 25)) return null
    return p.study === 'full_time_advanced' ? 'possible' : 'worth_checking'
  },
  care_leaver_apprenticeship_bursary: (p) => {
    const apprentice = p.details?.apprentice === 'yes'
    // Needs time in care after the 16th birthday
    const leftEarly = Number(p.details?.care_left_age ?? 16) < 16
    if (!(careLeaver(p) && age(p) < 25 && !leftEarly)) return null
    return apprentice ? 'possible' : 'worth_checking'
  },

  early_years_pupil_premium: earlyYearsPremium,
  disability_access_fund: (p) => {
    const young = p.children.filter((c) => c.age <= 4)
    if (young.some(hasDla)) return 'possible'
    return check(young.some((c) => c.has_additional_needs))
  },
  adoption_sg_support_fund: (p) =>
    check((p.details?.care_link === 'kinship' && (p.children.length > 0 || Boolean(p.has_children_without_ages))) || p.details?.who_birth === 'adopting'),
  disabled_children_short_breaks: (p) => {
    const children = p.children.filter((c) => c.age < 18)
    if (children.some((c) => (c.disability_benefit ?? 'none') !== 'none')) return 'possible'
    return check(children.some((c) => c.has_additional_needs) || (p.cared_for_person !== undefined && p.cared_for_person.age < 18))
  },
  best_start_family_hubs: (p) => check(expecting(p) || childAged(p, 0, 4) || p.children.some((c) => c.has_additional_needs)),

  // Only while a funeral may still need arranging, and where paying for one may be hard
  public_health_funeral: (p) =>
    check(Boolean(p.is_bereaved) && (p.months_since_bereavement ?? 0) <= 1 && (maybeLowIncome(p) || ticked(p, 'debt'))),

  help_with_prison_visits: (p) => {
    if (!has(p, 'justice_which', 'visit', 'both') || !maybeLowIncome(p)) return null
    return claims(p, 'universal_credit') || claims(p, 'pension_credit') ? 'possible' : 'worth_checking'
  },
  // Nothing we ask says that someone lacks photo ID; these are the likelier cases
  voter_authority_certificate: (p) =>
    check(age(p) >= 18 && (p.housing_tenure === 'homeless' || p.details?.home_risk === 'homeless' || careLeaver(p) || p.details?.sight === 'yes')),
  free_passport_born_before_1929: (p) => bornBy(p, rates.passport_free_born_on_or_before),
}

export function educationChildrenValue(id: string, p: PersonData): { low: number; high: number } | null {
  switch (id) {
    // Paid yearly and not repaid, but how much depends on income we can't assess
    case 'parents_learning_allowance':
      return parentsLearning(p) === 'possible' ? { low: 0, high: Math.round(rates.pla_max) } : null
    case 'care_leaver_apprenticeship_bursary':
      return { low: 0, high: rates.care_leaver_apprentice_bursary }
    default:
      return null
  }
}
