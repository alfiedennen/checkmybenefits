import type { PersonData, ChildData } from '../types/person.ts'
import { has } from './tick-answers.ts'
import type { EntitlementDefinition, ConfidenceTier } from '../types/entitlements.ts'
import type { SituationId } from '../types/conversation.ts'
import benefitRates from '../data/benefit-rates.json'
import { isDeprivedArea } from '../services/deprivation.ts'
import { housingElement } from './housing-costs.ts'
import { studentClaim, ruledOutForStudent, uncertainForStudent, isStudying, isFullTimeStudent } from './students.ts'
import { estimateUniversalCredit, incomeLimits, takeHomeWithin, hasIncomeFigure, monthlyTakeHome, dependentChildren } from './universal-credit.ts'
import { childrenWithFreeMeals, meansTestedMealsWales, universalMealsAge } from './school-meals.ts'
import { isRenting } from './follow-ups.ts'
import { WORK_FAMILY_RULES } from './work-family-rules.ts'
import { TAX_SAVINGS_RULES } from './tax-savings-rules.ts'
import { HARM_SERVICE_RULES } from './harm-service-rules.ts'
import { OTHER_MONEY_RULES } from './other-money-rules.ts'
import { NIR_RULES } from './nir-rules.ts'
import { WALES_RULES } from './wales-rules.ts'
import { SCOTLAND_RULES } from './scotland-rules.ts'
import { HOME_HOUSING_RULES } from './home-housing-rules.ts'
import { EDUCATION_CHILDREN_RULES } from './education-children-rules.ts'
import { HEALTH_CARE_RULES } from './health-care-rules.ts'
import { isPensionAge, isWorkingAge, pensionAgeStatus } from './state-pension-age.ts'
import {
  BASIC_RATE_LIMIT, COURT_FEE_SAVINGS_LIMIT, NI_RECORD_YEARLY_PAY, PERSONAL_ALLOWANCE, SAVINGS_LIMIT, SCREEN_LOW_INCOME,
  WALES_CHILDCARE_OFFER_INCOME_LIMIT, WALES_HELP_TO_STAY_INCOME_LIMIT, WINTER_FUEL_INCOME_LIMIT,
} from './limits.ts'


/** No Council Tax Reduction scheme reaches households this far up the income scale */
const ABOVE_MEANS_TESTS = new Set(['under_60000', 'under_100000', 'under_125140', 'over_125140'])
/** Two people cannot be a non-taxpayer plus a basic-rate taxpayer above this between them */
const MARRIAGE_ALLOWANCE_HOUSEHOLD_LIMIT = PERSONAL_ALLOWANCE + BASIC_RATE_LIMIT

export interface EligibilityResult {
  id: string
  eligible: boolean
  confidence: ConfidenceTier
  reason?: string
}

/**
 * Run deterministic eligibility checks against person data.
 * Returns whether each entitlement is eligible and at what confidence.
 */
export function checkEligibility(
  entitlements: EntitlementDefinition[],
  personData: PersonData,
  situations: SituationId[],
): EligibilityResult[] {
  return entitlements
    .map((ent) => checkSingle(ent, personData, situations))
    .filter((r) => r.eligible)
}

function checkSingle(
  ent: EntitlementDefinition,
  person: PersonData,
  situations: SituationId[],
): EligibilityResult {
  if (ruledOutForStudent(ent.id, person)) return { id: ent.id, eligible: false, confidence: 'likely' }

  const checker = RULE_MAP[ent.id]
  if (checker) {
    const result = softenIfNearPensionAge(checker(person, situations), person)
    return result.eligible && uncertainForStudent(ent.id, person) ? { ...result, confidence: 'worth_checking' } : result
  }

  // For entitlements without specific rules that made it through the situation filter,
  // default to eligible with low confidence — better to show and let user check
  return { id: ent.id, eligible: true, confidence: 'worth_checking' }
}

/**
 * Entitlements whose rule turns on whether the person has reached State Pension age.
 * State Pension age is rising from 66 to 67 (April 2026 to March 2028) and we only
 * know age in whole years, so a 66-year-old may be either side of the line.
 */
const PENSION_AGE_DEPENDENT = new Set([
  'attendance_allowance',
  'pension_credit',
  'universal_credit',
  'council_tax_reduction_full',
  'council_tax_support_working_age',
  'pip',
  'housing_benefit_legacy',
  'winter_fuel_payment',
  'pension_age_winter_heating_payment',
  'concessionary_bus_travel',
  'adult_disability_payment',
  'pension_age_disability_payment',
  'state_pension',
])

/**
 * If the person may or may not have reached State Pension age, we show both the
 * pension-age and working-age options, but never as "likely".
 */
function softenIfNearPensionAge(result: EligibilityResult, person: PersonData): EligibilityResult {
  if (!result.eligible || result.confidence !== 'likely') return result
  if (person.age === undefined || !PENSION_AGE_DEPENDENT.has(result.id)) return result
  if (pensionAgeStatus(person.age) !== 'borderline') return result
  return {
    ...result,
    confidence: 'possible',
    reason: 'Depends on whether you have reached State Pension age, which is rising from 66 to 67. Check your exact date at gov.uk/state-pension-age.',
  }
}

type RuleChecker = (person: PersonData, situations: SituationId[]) => EligibilityResult

const fromVerdicts = (rules: typeof WORK_FAMILY_RULES): Record<string, RuleChecker> =>
  Object.fromEntries(Object.entries(rules).map(([id, rule]) => [id, (person: PersonData) => {
    const confidence = rule(person)
    return { id, eligible: confidence !== null, confidence: confidence ?? 'likely' }
  }]))

/** Whether an entry has a rule of its own. Without one it would be offered to everyone */
export const hasRule = (id: string): boolean => Object.hasOwn(RULE_MAP, id)

const RULE_MAP: Record<string, RuleChecker> = {
  ...fromVerdicts(WORK_FAMILY_RULES),
  ...fromVerdicts(TAX_SAVINGS_RULES),
  ...fromVerdicts(HARM_SERVICE_RULES),
  ...fromVerdicts(OTHER_MONEY_RULES),
  ...fromVerdicts(NIR_RULES),
  ...fromVerdicts(WALES_RULES),
  ...fromVerdicts(SCOTLAND_RULES),
  ...fromVerdicts(HOME_HOUSING_RULES),
  ...fromVerdicts(EDUCATION_CHILDREN_RULES),
  ...fromVerdicts(HEALTH_CARE_RULES),
  attendance_allowance: (person) => {
    // AA is for the person who needs care — either the user themselves or their cared-for person
    const userAge = person.age ?? 0
    const caredFor = person.cared_for_person

    // Check if cared-for person (e.g. parent) qualifies
    if (caredFor && isPensionAge(caredFor.age) && caredFor.needs_help_daily_living) {
      return { id: 'attendance_allowance', eligible: true, confidence: 'possible' }
    }
    // Check if user themselves qualifies
    if (isPensionAge(userAge) && person.needs_help_with_daily_living) {
      return { id: 'attendance_allowance', eligible: true, confidence: 'possible' }
    }
    return { id: 'attendance_allowance', eligible: false, confidence: 'worth_checking' }
  },

  pension_credit: (person) => {
    // PC is for pension-age people — either the user or their cared-for person
    const userAge = person.age ?? 0
    const caredFor = person.cared_for_person

    // Check if cared-for person (e.g. parent) could qualify
    if (caredFor && isPensionAge(caredFor.age)) {
      return { id: 'pension_credit', eligible: true, confidence: 'possible' }
    }
    // Check if user themselves qualifies. With a partner under State Pension age, a couple has to claim Universal Credit
    if (isPensionAge(userAge) && !isMixedAgeCouple(person)) {
      const threshold = isCoupleish(person)
        ? benefitRates.rates.pension_credit.couple_weekly
        : benefitRates.rates.pension_credit.single_weekly
      if (!hasIncomeFigure(person))
        return { id: 'pension_credit', eligible: true, confidence: 'worth_checking' }
      const [lowest, highest] = incomeLimits(person)
      const weeklyIncome = lowest / 52
      if (weeklyIncome < threshold)
        return { id: 'pension_credit', eligible: true, confidence: highest / 52 < threshold ? 'likely' : 'possible' }
      // Just over the line: extra amounts for disability, caring or housing can still make an award
      if (weeklyIncome < threshold * 1.2)
        return { id: 'pension_credit', eligible: true, confidence: 'worth_checking' }
    }
    return { id: 'pension_credit', eligible: false, confidence: 'likely' }
  },

  universal_credit: (person) => {
    const age = person.age ?? 30
    const student = studentClaim(person)
    if (student === 'cannot')
      return { id: 'universal_credit', eligible: false, confidence: 'likely' }
    const mixedAge = isMixedAgeCouple(person)
    if (age < 18 || (!isWorkingAge(age) && !mixedAge))
      return { id: 'universal_credit', eligible: false, confidence: 'likely' }
    if ((person.household_capital ?? 0) >= SAVINGS_LIMIT)
      return { id: 'universal_credit', eligible: false, confidence: 'likely' }
    // Our sums are for working-age claimants, so for a pensioner with a younger partner we only say to look
    if (mixedAge)
      return { id: 'universal_credit', eligible: !hasIncomeFigure(person) || incomeLimits(person)[0] < BASIC_RATE_LIMIT, confidence: 'worth_checking' }
    if (!hasIncomeFigure(person))
      return { id: 'universal_credit', eligible: false, confidence: 'likely' }
    const estimate = estimateUniversalCredit(person)
    if (estimate.high <= 0) {
      // Rent we could not count, or childcare help, can still leave an award
      const mayHaveMore = ((isRenting(person) && !housingElement(person)) || person.children.length > 0) && incomeLimits(person)[0] < BASIC_RATE_LIMIT
      return { id: 'universal_credit', eligible: mayHaveMore, confidence: 'worth_checking' }
    }
    if (student === 'depends')
      return { id: 'universal_credit', eligible: true, confidence: 'worth_checking' }
    return { id: 'universal_credit', eligible: true, confidence: estimate.low > 0 && student !== 'can_claim' ? 'likely' : 'possible' }
  },

  carers_allowance: (person) => {
    if (!person.is_carer) return { id: 'carers_allowance', eligible: false, confidence: 'likely' }
    // A carer who works must earn under the limit (a couple's figure may be mostly the partner's)
    const weeklyLimit = benefitRates.rates.carers_allowance.earnings_limit_weekly
    if ((person.employment_status === 'employed' || person.employment_status === 'self_employed') &&
        !isCoupleish(person) && monthlyTakeHome(incomeLimits(person)[0]) * 12 / 52 > weeklyLimit)
      return { id: 'carers_allowance', eligible: false, confidence: 'likely' }
    const hours = person.carer_hours_per_week ?? 0
    if (hours >= 35) {
      // Check cared-for person has qualifying benefit
      const carerFor = person.cared_for_person
      if (carerFor) {
        const qualifying = [
          'dla_middle_care',
          'dla_higher_care',
          'pip_daily_living_standard',
          'pip_daily_living_enhanced',
          'attendance_allowance_lower',
          'attendance_allowance_higher',
        ]
        if (qualifying.includes(carerFor.disability_benefit))
          return { id: 'carers_allowance', eligible: true, confidence: 'likely' }
      }
      // If AA is being claimed for parent, CA becomes possible
      return { id: 'carers_allowance', eligible: true, confidence: 'possible' }
    }
    // Caring but under 35 hours — still worth flagging if they might increase hours
    // or if hours were underestimated (common with informal carers)
    if (hours >= 20 && person.cared_for_person?.needs_help_daily_living) {
      return { id: 'carers_allowance', eligible: true, confidence: 'worth_checking' }
    }
    return { id: 'carers_allowance', eligible: false, confidence: 'likely' }
  },

  carers_credit: (person) => {
    if (!person.is_carer) return { id: 'carers_credit', eligible: false, confidence: 'likely' }
    if ((person.carer_hours_per_week ?? 0) >= 20)
      return { id: 'carers_credit', eligible: true, confidence: 'likely' }
    // Even at lower hours, worth checking if caring for someone with significant needs
    if (person.cared_for_person?.needs_help_daily_living)
      return { id: 'carers_credit', eligible: true, confidence: 'worth_checking' }
    return { id: 'carers_credit', eligible: false, confidence: 'likely' }
  },

  child_benefit: (person) => {
    // Under 16, or under 20 and still in education
    if (dependentChildren(person).length > 0)
      return { id: 'child_benefit', eligible: true, confidence: 'likely' }
    // A 19-year-old may still be finishing a course, and we aren't told
    if (person.children.some((c) => c.age === 19))
      return { id: 'child_benefit', eligible: true, confidence: 'worth_checking' }
    // Pregnant people will be eligible once baby arrives
    if (person.is_pregnant)
      return { id: 'child_benefit', eligible: true, confidence: 'likely' }
    return { id: 'child_benefit', eligible: false, confidence: 'likely' }
  },

  council_tax_reduction_full: (person) => {
    const age = person.age ?? 0
    if (!isPensionAge(age) || !paysHouseholdBills(person))
      return { id: 'council_tax_reduction_full', eligible: false, confidence: 'likely' }
    return { id: 'council_tax_reduction_full', eligible: true, confidence: 'possible' }
  },

  council_tax_support_working_age: (person) => {
    const age = person.age ?? 30
    if (!paysHouseholdBills(person))
      return { id: 'council_tax_support_working_age', eligible: false, confidence: 'likely' }
    if (!isWorkingAge(age))
      return { id: 'council_tax_support_working_age', eligible: false, confidence: 'likely' }
    if (person.income_band && ABOVE_MEANS_TESTS.has(person.income_band))
      return { id: 'council_tax_support_working_age', eligible: false, confidence: 'likely' }
    // Schemes rarely reach a household over £25,000 that gets no means-tested benefit
    if (person.income_band === 'under_50270' && !getsMeansTestedBenefit(person))
      return { id: 'council_tax_support_working_age', eligible: true, confidence: 'worth_checking' }
    // 300+ schemes, can only say possible
    return { id: 'council_tax_support_working_age', eligible: true, confidence: 'possible' }
  },

  council_tax_single_person_discount: (person) => {
    if (!paysHouseholdBills(person))
      return { id: 'council_tax_single_person_discount', eligible: false, confidence: 'likely' }
    // An adult they look after who lives with them is a second adult, unless left out of the count
    const cared = person.cared_for_person
    // An age of 0 is a relative mentioned without one
    const caredChild = cared
      ? (cared.age > 0 && cared.age < 18) || /^(?:child|son|daughter)$/i.test(cared.relationship)
      : person.children.some((c) => c.has_additional_needs || c.disability_benefit !== 'none')
    if (has(person, 'care_ticks', 'lives') && !caredChild) {
      return { id: 'council_tax_single_person_discount', eligible: has(person, 'care_ticks', 'memory') && (person.relationship_status === 'single' || person.relationship_status === 'widowed'), confidence: 'possible', reason: 'The person you look after can be left out of the count if their memory or understanding is severely and permanently affected.' }
    }
    const alone = person.relationship_status === 'single' || person.relationship_status === 'widowed'
    if (person.details?.cared_lives === 'yes' && !caredChild) {
      return { id: 'council_tax_single_person_discount', eligible: alone, confidence: 'worth_checking', reason: 'Another adult at home normally ends this discount, but not if their memory or understanding is severely and permanently affected.' }
    }
    if (alone)
      return { id: 'council_tax_single_person_discount', eligible: true, confidence: 'likely' }
    return { id: 'council_tax_single_person_discount', eligible: false, confidence: 'likely' }
  },

  warm_home_discount: (person) => {
    const no = { id: 'warm_home_discount', eligible: false, confidence: 'likely' } as const
    // Northern Ireland has no Warm Home Discount
    if (!paysHouseholdBills(person) || person.nation === 'northern_ireland') return no
    const claimed = person.claimed_benefits ?? []
    if (claimed.some((b) => b === 'universal_credit' || b === 'pension_credit' || b === 'housing_benefit_legacy')) {
      // In Scotland only some of these are automatic
      const sure = person.nation !== 'scotland' || claimed.includes('pension_credit')
      return { id: 'warm_home_discount', eligible: true, confidence: sure ? 'likely' : 'possible' }
    }
    // It follows a qualifying benefit they could claim
    if (getsMeansTestedBenefit(person))
      return { id: 'warm_home_discount', eligible: true, confidence: 'possible', reason: 'You would need to be getting a qualifying benefit, such as Universal Credit or Pension Credit.' }
    // Scottish suppliers also take applications from other low-income households
    const low = ['under_7400', 'under_12570', 'under_16000'].includes(person.income_band ?? '')
    if (person.nation === 'scotland' && low)
      return { id: 'warm_home_discount', eligible: true, confidence: 'worth_checking', reason: 'Ask your electricity supplier whether you can apply.' }
    return no
  },

  free_school_meals: (person) => {
    const fed = childrenWithFreeMeals(person)
    if (fed.length === 0) return { id: 'free_school_meals', eligible: false, confidence: 'likely' }
    const inEngland = person.nation === undefined || person.nation === 'england'
    const universal = fed.every((c) => c.age <= universalMealsAge(person))
    const sure = universal || (inEngland ? estimateUniversalCredit(person).low > 0 : incomeLimits(person)[1] <= SCREEN_LOW_INCOME)
    // Northern Ireland has no route on income alone, so without the benefit it is only something to check
    if (person.nation === 'northern_ireland' && !person.claimed_benefits?.some((b) => b === 'universal_credit' || b === 'pension_credit'))
      return { id: 'free_school_meals', eligible: true, confidence: 'worth_checking' }
    return { id: 'free_school_meals', eligible: true, confidence: sure ? 'likely' : 'possible' }
  },

  tax_free_childcare: (person) => {
    const hasYoungChild = person.children.some((c) => c.age < 12)
    const expecting = person.is_pregnant || person.expecting_first_child
    if (!hasYoungChild && !expecting)
      return { id: 'tax_free_childcare', eligible: false, confidence: 'likely' }
    if (
      person.employment_status === 'employed' ||
      person.employment_status === 'self_employed'
    ) {
      return { id: 'tax_free_childcare', eligible: true, confidence: earnsEnoughForChildcare(person) }
    }
    return { id: 'tax_free_childcare', eligible: false, confidence: 'likely' }
  },

  pip: (person) => {
    const age = person.age ?? 30
    if (age < 16 || !isWorkingAge(age)) return { id: 'pip', eligible: false, confidence: 'likely' }
    if (person.has_disability_or_health_condition)
      return { id: 'pip', eligible: true, confidence: 'possible' }
    return { id: 'pip', eligible: false, confidence: 'likely' }
  },

  dla_child: (person) => {
    const hasChildWithNeeds = person.children.some((c) => c.has_additional_needs && c.age < 16)
    if (hasChildWithNeeds) return { id: 'dla_child', eligible: true, confidence: 'possible' }
    return { id: 'dla_child', eligible: false, confidence: 'likely' }
  },

  ehcp_assessment: (person) => {
    const hasChildWithNeeds = person.children.some((c) => c.has_additional_needs)
    if (hasChildWithNeeds) return { id: 'ehcp_assessment', eligible: true, confidence: 'likely' }
    return { id: 'ehcp_assessment', eligible: false, confidence: 'likely' }
  },

  marriage_allowance: (person) => {
    if (
      person.relationship_status !== 'couple_married' &&
      person.relationship_status !== 'couple_civil_partner'
    ) {
      return { id: 'marriage_allowance', eligible: false, confidence: 'likely' }
    }
    // Needs one basic-rate taxpayer and one person under the Personal Allowance
    const [lowest, highest] = incomeLimits(person)
    const noTaxpayer = person.income_band !== undefined && highest <= PERSONAL_ALLOWANCE
    if (noTaxpayer || lowest > MARRIAGE_ALLOWANCE_HOUSEHOLD_LIMIT) return { id: 'marriage_allowance', eligible: false, confidence: 'likely' }
    return { id: 'marriage_allowance', eligible: true, confidence: 'possible' }
  },

  healthy_start: (person) => {
    const no = { id: 'healthy_start', eligible: false, confidence: 'likely' as const }
    if (!person.is_pregnant && !person.children.some((c) => c.age < 4)) return no
    if (person.is_pregnant && (person.age ?? 30) < 18)
      return { id: 'healthy_start', eligible: true, confidence: 'likely' }
    // Needs Universal Credit with little or no take-home pay (or Pension Credit with a child)
    if (!takeHomeWithin(person, benefitRates.rates.healthy_start.uc_take_home_limit_monthly)) return no
    return { id: 'healthy_start', eligible: true, confidence: incomeLimits(person)[1] === 0 ? 'likely' : 'possible' }
  },

  maternity_allowance: (person) => {
    if (!person.is_pregnant && !person.expecting_first_child)
      return { id: 'maternity_allowance', eligible: false, confidence: 'likely' }
    // Employed women typically get SMP from employer, but MA is fallback
    if (person.employment_status === 'employed')
      return { id: 'maternity_allowance', eligible: true, confidence: 'worth_checking' }
    return { id: 'maternity_allowance', eligible: true, confidence: 'possible' }
  },

  social_tariff_broadband: (person) => {
    // Eligible if on UC, PC, ESA, JSA
    if (getsMeansTestedBenefit(person))
      return { id: 'social_tariff_broadband', eligible: true, confidence: 'possible' }
    return { id: 'social_tariff_broadband', eligible: false, confidence: 'worth_checking' }
  },

  council_tax_disability_reduction: (person) => {
    if (person.has_disability_or_health_condition || person.children.some((c) => c.has_additional_needs))
      return { id: 'council_tax_disability_reduction', eligible: true, confidence: 'worth_checking' }
    return { id: 'council_tax_disability_reduction', eligible: false, confidence: 'likely' }
  },

  blue_badge: (person) => {
    if (
      person.disability_benefit_received === 'dla_higher_mobility' ||
      person.disability_benefit_received === 'pip_mobility_enhanced'
    ) {
      return { id: 'blue_badge', eligible: true, confidence: 'likely' }
    }
    // Being registered blind is enough
    if (person.details?.sight === 'yes')
      return { id: 'blue_badge', eligible: true, confidence: 'worth_checking' }
    if (person.mobility_difficulty)
      return { id: 'blue_badge', eligible: true, confidence: 'possible' }
    return { id: 'blue_badge', eligible: false, confidence: 'likely' }
  },

  free_nhs_prescriptions: (person) => {
    // Wales: free for everyone since 2007
    // Scotland: free for everyone since 2011; Northern Ireland since 2010
    if (person.nation === 'wales' || person.nation === 'scotland' || person.nation === 'northern_ireland')
      return { id: 'free_nhs_prescriptions', eligible: true, confidence: 'likely' }
    const age = person.age ?? 30
    if (youngInFullTimeEducation(person, 18))
      return { id: 'free_nhs_prescriptions', eligible: true, confidence: 'likely' }
    // Age 60+ = automatic exemption
    if (age >= 60)
      return { id: 'free_nhs_prescriptions', eligible: true, confidence: 'likely' }
    // Pregnant = automatic exemption (maternity exemption cert)
    if (person.is_pregnant)
      return { id: 'free_nhs_prescriptions', eligible: true, confidence: 'likely' }
    // Medical exemption certificate (diabetes, thyroid, epilepsy, etc.)
    if (person.has_medical_exemption)
      return { id: 'free_nhs_prescriptions', eligible: true, confidence: 'likely' }
    // On a qualifying benefit
    if (nhsHelpThroughBenefits(person))
      return { id: 'free_nhs_prescriptions', eligible: true, confidence: 'possible' }
    return { id: 'free_nhs_prescriptions', eligible: false, confidence: 'likely' }
  },

  free_nhs_dental: (person) => {
    const age = person.age ?? 30
    // Under 18 or pregnant = exempt; under 26 in Scotland
    if (age < (person.nation === 'scotland' ? 26 : 18) || person.is_pregnant || youngInFullTimeEducation(person, 18))
      return { id: 'free_nhs_dental', eligible: true, confidence: 'likely' }
    // In Wales check-ups are free under 25 and from 60, and treatment for a year after a birth
    if (person.nation === 'wales' && (age < 25 || age >= 60))
      return { id: 'free_nhs_dental', eligible: true, confidence: 'likely' }
    if (person.nation === 'wales' && person.children.some((c) => c.age === 0))
      return { id: 'free_nhs_dental', eligible: true, confidence: 'possible' }
    // On a qualifying benefit
    if (nhsHelpThroughBenefits(person))
      return { id: 'free_nhs_dental', eligible: true, confidence: 'possible' }
    // Age 60+ on low income likely on PC. In Scotland check-ups are free at any age
    if (age >= 60 || person.nation === 'scotland')
      return { id: 'free_nhs_dental', eligible: true, confidence: age >= 60 ? 'possible' : 'worth_checking' }
    return { id: 'free_nhs_dental', eligible: false, confidence: 'likely' }
  },

  free_nhs_sight_tests: (person) => {
    const age = person.age ?? 30
    if (person.nation === 'scotland')
      return { id: 'free_nhs_sight_tests', eligible: true, confidence: 'likely' }
    if (youngInFullTimeEducation(person, 18))
      return { id: 'free_nhs_sight_tests', eligible: true, confidence: 'likely' }
    // Age 60+ = free
    if (age >= 60)
      return { id: 'free_nhs_sight_tests', eligible: true, confidence: 'likely' }
    // Under 16 = free
    if (age < 16)
      return { id: 'free_nhs_sight_tests', eligible: true, confidence: 'likely' }
    // In Wales a hearing impairment is enough
    if (person.nation === 'wales' && has(person, 'health_ticks', 'hearing'))
      return { id: 'free_nhs_sight_tests', eligible: true, confidence: 'likely' }
    if (person.nation === 'wales' && person.details?.sight === 'yes')
      return { id: 'free_nhs_sight_tests', eligible: true, confidence: 'likely' }
    // Diabetes or glaucoma (proxied by has_disability_or_health_condition)
    if (person.has_disability_or_health_condition && person.has_medical_exemption)
      return { id: 'free_nhs_sight_tests', eligible: true, confidence: 'likely' }
    // On a qualifying benefit
    if (nhsHelpThroughBenefits(person))
      return { id: 'free_nhs_sight_tests', eligible: true, confidence: 'possible' }
    // The Welsh list of conditions is long, and we do not ask which they have
    if (person.nation === 'wales' && person.has_disability_or_health_condition)
      return { id: 'free_nhs_sight_tests', eligible: true, confidence: 'worth_checking' }
    return { id: 'free_nhs_sight_tests', eligible: false, confidence: 'likely' }
  },

  nhs_optical_vouchers: (person) => {
    const age = person.age ?? 30
    // Children and people on qualifying benefits
    if (age < 16 || youngInFullTimeEducation(person, 18))
      return { id: 'nhs_optical_vouchers', eligible: true, confidence: 'likely' }
    if (studentClaim(person) === 'cannot')
      return { id: 'nhs_optical_vouchers', eligible: false, confidence: 'likely' }
    if (
      person.income_band === 'under_7400' ||
      person.income_band === 'under_12570' ||
      person.income_band === 'under_16000'
    )
      return { id: 'nhs_optical_vouchers', eligible: true, confidence: 'possible' }
    return { id: 'nhs_optical_vouchers', eligible: false, confidence: 'likely' }
  },

  nhs_low_income_scheme: (person) => {
    // For people NOT already on qualifying benefits but on low income
    const capital = person.household_capital ?? 0
    if (capital >= SAVINGS_LIMIT)
      return { id: 'nhs_low_income_scheme', eligible: false, confidence: 'likely' }
    // For a student without a qualifying benefit this is the way to help with health costs
    const student = studentClaim(person)
    if ((student === 'cannot' || student === 'depends') && !youngInFullTimeEducation(person, 18) &&
        incomeLimits(person)[0] < 25000)
      return { id: 'nhs_low_income_scheme', eligible: true, confidence: 'possible' }
    // If already on very low income (likely on UC/PC), they get auto-exemption, not LIS
    if (person.income_band === 'under_7400')
      return { id: 'nhs_low_income_scheme', eligible: false, confidence: 'likely' }
    // Target: low-to-moderate income not on qualifying benefits
    if (
      person.income_band === 'under_16000' ||
      person.income_band === 'under_25000'
    )
      return { id: 'nhs_low_income_scheme', eligible: true, confidence: 'possible' }
    if (person.income_band === 'under_12570')
      return { id: 'nhs_low_income_scheme', eligible: true, confidence: 'worth_checking' }
    return { id: 'nhs_low_income_scheme', eligible: false, confidence: 'likely' }
  },

  nhs_travel_costs: (person) => {
    // On qualifying benefit or HC2/HC3
    if (
      person.income_band === 'under_7400' ||
      person.income_band === 'under_12570' ||
      person.income_band === 'under_16000'
    )
      return { id: 'nhs_travel_costs', eligible: true, confidence: 'possible' }
    const age = person.age ?? 30
    if (isPensionAge(age))
      return { id: 'nhs_travel_costs', eligible: true, confidence: 'possible' }
    // Highland and island residents can be helped with long journeys whatever they earn
    if (person.nation === 'scotland' && /^(?:HS|ZE|KW|IV|PH|PA[2-7])\d/i.test(person.postcode ?? '') &&
      (person.has_disability_or_health_condition || person.is_pregnant || person.children.some((c) => c.has_additional_needs)))
      return { id: 'nhs_travel_costs', eligible: true, confidence: 'worth_checking' }
    return { id: 'nhs_travel_costs', eligible: false, confidence: 'likely' }
  },

  maternity_exemption_cert: (person) => {
    if (person.is_pregnant)
      return { id: 'maternity_exemption_cert', eligible: true, confidence: 'likely' }
    return { id: 'maternity_exemption_cert', eligible: false, confidence: 'likely' }
  },

  free_childcare_15hrs_universal: (person) => {
    // Universal for all 3-4 year olds
    const hasChild3to4 = person.children.some((c) => c.age >= 3 && c.age <= 4)
    if (hasChild3to4) {
      const certain = person.children.some((c) => c.age === 3)
      return { id: 'free_childcare_15hrs_universal', eligible: true, confidence: certain ? 'likely' : 'worth_checking' }
    }
    return { id: 'free_childcare_15hrs_universal', eligible: false, confidence: 'likely' }
  },

  free_childcare_15hrs_disadvantaged: (person) => {
    // For 2 year olds on qualifying benefits
    const hasChild2 = person.children.some((c) => c.age === 2)
    if (!hasChild2)
      return { id: 'free_childcare_15hrs_disadvantaged', eligible: false, confidence: 'likely' }
    // Qualifying benefits proxy: low income
    if (
      person.income_band === 'under_7400' ||
      person.income_band === 'under_12570' ||
      person.income_band === 'under_16000'
    )
      return { id: 'free_childcare_15hrs_disadvantaged', eligible: true, confidence: 'likely' }
    // Also eligible if child has DLA/EHCP
    if (person.children.some((c) => c.age === 2 && c.has_additional_needs))
      return { id: 'free_childcare_15hrs_disadvantaged', eligible: true, confidence: 'possible' }
    return { id: 'free_childcare_15hrs_disadvantaged', eligible: false, confidence: 'likely' }
  },

  free_childcare_30hrs: (person) => {
    // Working parents, child 9mo-4yr, each earning 16hrs NMW, neither >£100k
    const hasYoungChild = person.children.some((c) => c.age <= 4)
    const expecting = person.is_pregnant || person.expecting_first_child
    if (!hasYoungChild && !expecting)
      return { id: 'free_childcare_30hrs', eligible: false, confidence: 'likely' }
    // Must be working
    if (
      person.employment_status === 'employed' ||
      person.employment_status === 'self_employed'
    ) {
      // Neither parent above £100k
      if (
        person.income_band === 'under_100000' ||
        person.income_band === 'under_60000' ||
        person.income_band === 'under_50270' ||
        person.income_band === 'under_25000' ||
        person.income_band === 'under_16000' ||
        person.income_band === 'under_12570' ||
        person.income_band === 'under_7400'
      )
        return { id: 'free_childcare_30hrs', eligible: true, confidence: onlyFourYearOlds(person) ? 'worth_checking' : earnsEnoughForChildcare(person) }
    }
    return { id: 'free_childcare_30hrs', eligible: false, confidence: 'likely' }
  },

  sure_start_maternity_grant: (person) => {
    if (!person.is_pregnant && !person.expecting_first_child)
      return { id: 'sure_start_maternity_grant', eligible: false, confidence: 'likely' }
    // First child + qualifying benefit
    if (person.expecting_first_child) {
      if (
        person.income_band === 'under_7400' ||
        person.income_band === 'under_12570' ||
        person.income_band === 'under_16000'
      )
        return { id: 'sure_start_maternity_grant', eligible: true, confidence: 'possible' }
    }
    // Pregnant but not first child — only if multiple birth (can't determine)
    if (person.is_pregnant && !person.expecting_first_child) {
      if (
        person.income_band === 'under_7400' ||
        person.income_band === 'under_12570'
      )
        return { id: 'sure_start_maternity_grant', eligible: true, confidence: 'worth_checking' }
    }
    return { id: 'sure_start_maternity_grant', eligible: false, confidence: 'likely' }
  },

  student_maintenance_loan: (person) => {
    // Someone who says they are at university full time is a student, whatever they call their work
    if ((isStudying(person) || person.study === 'full_time_advanced') && person.study !== 'full_time_further')
      return { id: 'student_maintenance_loan', eligible: true, confidence: 'possible' }
    return { id: 'student_maintenance_loan', eligible: false, confidence: 'likely' }
  },

  childcare_grant_students: (person) => {
    // England only, and for full-time higher education
    if (!isStudying(person) || (person.nation ?? 'england') !== 'england' || person.study === 'part_time' || person.study === 'full_time_further')
      return { id: 'childcare_grant_students', eligible: false, confidence: 'likely' }
    // Full-time student with children
    if (person.children.length > 0)
      return { id: 'childcare_grant_students', eligible: true, confidence: 'possible' }
    if (person.is_pregnant)
      return { id: 'childcare_grant_students', eligible: true, confidence: 'worth_checking' }
    return { id: 'childcare_grant_students', eligible: false, confidence: 'likely' }
  },

  housing_benefit_legacy: (person) => {
    const age = person.age ?? 30
    // A pensioner whose partner is under State Pension age is treated as working age for this
    if (!isPensionAge(age) || isMixedAgeCouple(person)) {
      // Someone with no home of their own may be in temporary accommodation, where it can still be claimed
      // In Northern Ireland tenants must be over pension age
      const temporary = person.housing_tenure === 'homeless' && person.nation !== 'northern_ireland'
      return { id: 'housing_benefit_legacy', eligible: temporary, confidence: 'worth_checking' }
    }
    if (person.housing_tenure !== 'rent_social' && person.housing_tenure !== 'rent_private')
      return { id: 'housing_benefit_legacy', eligible: false, confidence: 'likely' }
    return { id: 'housing_benefit_legacy', eligible: true, confidence: 'possible' }
  },

  support_mortgage_interest: (person) => {
    if (person.housing_tenure !== 'mortgage')
      return { id: 'support_mortgage_interest', eligible: false, confidence: 'likely' }
    // After 3 months on Universal Credit, or straight away on Pension Credit
    if ((person.months_on_uc ?? 0) >= 3 || person.claimed_benefits?.includes('pension_credit'))
      return { id: 'support_mortgage_interest', eligible: true, confidence: 'possible' }
    // On low income with mortgage — worth flagging before there is a qualifying benefit
    if (
      person.income_band === 'under_7400' ||
      person.income_band === 'under_12570' ||
      person.income_band === 'under_16000'
    )
      return { id: 'support_mortgage_interest', eligible: true, confidence: 'worth_checking' }
    return { id: 'support_mortgage_interest', eligible: false, confidence: 'likely' }
  },

  winter_fuel_payment: (person) => {
    const age = person.age ?? 30
    if (!isPensionAge(age))
      return { id: 'winter_fuel_payment', eligible: false, confidence: 'likely' }
    // Scotland has its own Pension Age Winter Heating Payment instead
    if (person.nation === 'scotland')
      return { id: 'winter_fuel_payment', eligible: false, confidence: 'likely' }
    // Anyone whose own total income is over £35,000 has the payment taken back by HMRC.
    // A partner's income does not count, and for couples the income we hold may be
    // the household's, so a couple over the limit is "possible" rather than ruled out.
    const couple = isCoupleish(person)
    const income = person.gross_annual_income
    if (income !== undefined) {
      if (income > WINTER_FUEL_INCOME_LIMIT)
        return { id: 'winter_fuel_payment', eligible: couple, confidence: couple ? 'possible' : 'likely' }
      return { id: 'winter_fuel_payment', eligible: true, confidence: 'likely' }
    }
    const band = person.income_band
    if (band === 'under_60000' || band === 'under_100000' || band === 'under_125140' || band === 'over_125140')
      return { id: 'winter_fuel_payment', eligible: couple, confidence: couple ? 'possible' : 'likely' }
    // £25,000 to £50,270 straddles the limit
    if (band === 'under_50270')
      return { id: 'winter_fuel_payment', eligible: true, confidence: 'possible' }
    return { id: 'winter_fuel_payment', eligible: true, confidence: 'likely' }
  },

  cold_weather_payment: (person) => {
    // On qualifying benefit — automatic when cold
    const age = person.age ?? 30
    if (isPensionAge(age))
      return { id: 'cold_weather_payment', eligible: true, confidence: 'possible' }
    if (
      person.income_band === 'under_7400' ||
      person.income_band === 'under_12570'
    )
      return { id: 'cold_weather_payment', eligible: true, confidence: 'possible' }
    return { id: 'cold_weather_payment', eligible: false, confidence: 'likely' }
  },

  watersure: (person) => {
    // Must have water meter + qualifying benefit + high essential use
    if (!person.on_water_meter)
      return { id: 'watersure', eligible: false, confidence: 'likely' }
    // Qualifying benefit proxy
    if (
      person.income_band === 'under_7400' ||
      person.income_band === 'under_12570' ||
      person.income_band === 'under_16000'
    ) {
      // High essential use: medical condition or 3+ young children
      const youngChildren = person.children.filter((c) => c.age < 5).length
      if (youngChildren >= 3 || person.has_disability_or_health_condition)
        return { id: 'watersure', eligible: true, confidence: 'possible' }
    }
    return { id: 'watersure', eligible: false, confidence: 'likely' }
  },

  concessionary_bus_travel: (person) => {
    const age = person.age ?? 30
    // Wales and Northern Ireland: free from 60
    if ((person.nation === 'wales' || person.nation === 'northern_ireland') && age >= 60)
      return { id: 'concessionary_bus_travel', eligible: true, confidence: 'likely' }
    // England: free from SPA
    if (isPensionAge(age))
      return { id: 'concessionary_bus_travel', eligible: true, confidence: 'likely' }
    // In Wales the card goes with a disability at any age; the council decides which ones
    if (person.nation === 'wales' && ((person.disability_benefit_received ?? 'none') !== 'none' || person.details?.sight === 'yes'))
      return { id: 'concessionary_bus_travel', eligible: true, confidence: 'possible' }
    // Under 60 in Northern Ireland the passes for disabled people are separate entries
    if (person.nation === 'northern_ireland') return { id: 'concessionary_bus_travel', eligible: false, confidence: 'likely' }
    // Also available to some disabled people
    if (person.has_disability_or_health_condition && person.mobility_difficulty)
      return { id: 'concessionary_bus_travel', eligible: true, confidence: 'possible' }
    return { id: 'concessionary_bus_travel', eligible: false, confidence: 'likely' }
  },

  vehicle_excise_duty_exemption: (person) => {
    // A vehicle can be taxed free in a disabled child's name too
    if (person.children.some((c) => c.disability_benefit === 'dla_higher_mobility') || person.claimed_benefits?.includes('armed_forces_independence_payment'))
      return { id: 'vehicle_excise_duty_exemption', eligible: true, confidence: 'likely' }
    // The mobility supplement comes on top of a war pension, and we don't ask about it
    if (person.claimed_benefits?.includes('war_pension'))
      return { id: 'vehicle_excise_duty_exemption', eligible: true, confidence: 'worth_checking' }
    // Free at the higher rate; half price with PIP standard rate mobility
    if (
      person.disability_benefit_received === 'pip_mobility_enhanced' ||
      person.disability_benefit_received === 'pip_mobility_standard' ||
      person.disability_benefit_received === 'dla_higher_mobility'
    )
      return { id: 'vehicle_excise_duty_exemption', eligible: true, confidence: 'likely' }
    return { id: 'vehicle_excise_duty_exemption', eligible: false, confidence: 'likely' }
  },

  motability_scheme: (person) => {
    // In Scotland a parent can lease for a child
    if (person.nation === 'scotland' && person.children.some((c) => c.disability_benefit === 'dla_higher_mobility' || c.disability_benefit === 'pip_mobility_enhanced'))
      return { id: 'motability_scheme', eligible: true, confidence: 'possible' }
    if (
      person.disability_benefit_received === 'pip_mobility_enhanced' ||
      person.disability_benefit_received === 'dla_higher_mobility'
    )
      return { id: 'motability_scheme', eligible: true, confidence: 'likely' }
    return { id: 'motability_scheme', eligible: false, confidence: 'likely' }
  },

  court_fee_remission: (person) => {
    // Northern Ireland exempts these benefits outright
    if (person.nation === 'northern_ireland' && person.claimed_benefits?.some((b) => b === 'universal_credit' || b === 'pension_credit'))
      return { id: 'court_fee_remission', eligible: true, confidence: 'possible' }
    // On qualifying benefit = full remission
    if (
      person.income_band === 'under_7400' ||
      person.income_band === 'under_12570'
    )
      return { id: 'court_fee_remission', eligible: true, confidence: 'possible' }
    // Low income + low capital
    if (person.income_band === 'under_16000' && (person.household_capital ?? 0) < COURT_FEE_SAVINGS_LIMIT)
      return { id: 'court_fee_remission', eligible: true, confidence: 'possible' }
    return { id: 'court_fee_remission', eligible: false, confidence: 'likely' }
  },

  funeral_expenses_payment: (person) => {
    // Has to be claimed within 6 months of the funeral
    if ((person.months_since_bereavement ?? 0) > 6)
      return { id: 'funeral_expenses_payment', eligible: false, confidence: 'likely' }
    if (!person.is_bereaved)
      return { id: 'funeral_expenses_payment', eligible: false, confidence: 'likely' }
    // On qualifying benefit
    if (
      person.income_band === 'under_7400' ||
      person.income_band === 'under_12570' ||
      person.income_band === 'under_16000'
    )
      return { id: 'funeral_expenses_payment', eligible: true, confidence: 'possible' }
    return { id: 'funeral_expenses_payment', eligible: false, confidence: 'likely' }
  },

  '16_19_bursary': (person) => {
    // Check if any child is 16-19 in education
    const hasChild16to19 = person.children.some((c) => c.age >= 16 && c.age <= 19 && c.in_education)
    if (!hasChild16to19)
      return { id: '16_19_bursary', eligible: false, confidence: 'likely' }
    // Low income or vulnerable student
    if (
      person.income_band === 'under_7400' ||
      person.income_band === 'under_12570' ||
      person.income_band === 'under_16000' ||
      person.income_band === 'under_25000'
    )
      return { id: '16_19_bursary', eligible: true, confidence: 'possible' }
    return { id: '16_19_bursary', eligible: true, confidence: 'worth_checking' }
  },

  prescription_prepayment_cert: (person) => {
    const age = person.age ?? 30
    // Not needed if already exempt (age 60+, pregnant, medical exemption, low income on benefits)
    if (age >= 60 || person.is_pregnant || person.has_medical_exemption)
      return { id: 'prescription_prepayment_cert', eligible: false, confidence: 'likely' }
    if (
      person.income_band === 'under_7400' ||
      person.income_band === 'under_12570' ||
      person.income_band === 'under_16000'
    )
      return { id: 'prescription_prepayment_cert', eligible: false, confidence: 'likely' }
    // Worth flagging for people with health conditions who pay for prescriptions
    if (person.has_disability_or_health_condition)
      return { id: 'prescription_prepayment_cert', eligible: true, confidence: 'worth_checking' }
    return { id: 'prescription_prepayment_cert', eligible: false, confidence: 'likely' }
  },

  bereavement_support_payment: (person) => {
    // Only for people under State Pension age, claimed within 21 months of the death
    if ((person.age !== undefined && pensionAgeStatus(person.age) === 'over') || (person.months_since_bereavement ?? 0) > 21)
      return { id: 'bereavement_support_payment', eligible: false, confidence: 'likely' }
    if (person.is_bereaved && person.deceased_relationship === 'partner')
      return { id: 'bereavement_support_payment', eligible: true, confidence: 'possible' }
    if (person.relationship_status === 'widowed')
      return { id: 'bereavement_support_payment', eligible: true, confidence: 'possible' }
    return { id: 'bereavement_support_payment', eligible: false, confidence: 'likely' }
  },

  // Consumer rights: anyone may need them. Shown apart from benefits, never counted
  delay_repay: () => ({ id: 'delay_repay', eligible: true, confidence: 'worth_checking' }),
  flight_compensation_uk261: () => ({ id: 'flight_compensation_uk261', eligible: true, confidence: 'worth_checking' }),
  section_75_claim: () => ({ id: 'section_75_claim', eligible: true, confidence: 'worth_checking' }),

  ni_voluntary_contributions: (person) => {
    const age = person.age ?? 30
    // Work and Universal Credit both add to the National Insurance record already
    const building = (person.employment_status === 'employed' && incomeLimits(person)[1] >= NI_RECORD_YEARLY_PAY) || (age >= 50 && getsUniversalCredit(person))
    if (age >= 50 && isWorkingAge(age) && !building)
      return { id: 'ni_voluntary_contributions', eligible: true, confidence: 'worth_checking' }
    return { id: 'ni_voluntary_contributions', eligible: false, confidence: 'likely' }
  },

  // ── Wales-specific entitlements ──────────────────

  council_tax_reduction_wales: (person) => {
    if (person.nation !== 'wales' || !paysHouseholdBills(person))
      return { id: 'council_tax_reduction_wales', eligible: false, confidence: 'likely' }
    // Savings of £16,000 or more rule it out, except with the guarantee part of Pension Credit
    if ((person.household_capital ?? 0) >= SAVINGS_LIMIT && !person.claimed_benefits?.includes('pension_credit'))
      return { id: 'council_tax_reduction_wales', eligible: false, confidence: 'likely' }
    // On a qualifying benefit, or on a low income
    if (getsMeansTestedBenefit(person))
      return { id: 'council_tax_reduction_wales', eligible: true, confidence: 'likely' }
    if (
      person.income_band === 'under_7400' ||
      person.income_band === 'under_12570' ||
      person.income_band === 'under_16000'
    )
      return { id: 'council_tax_reduction_wales', eligible: true, confidence: 'likely' }
    if (person.income_band === 'under_25000')
      return { id: 'council_tax_reduction_wales', eligible: true, confidence: 'possible' }
    // With no income figure, or over State Pension age, we can't rule a reduction out
    const age = person.age ?? 30
    if (!hasIncomeFigure(person) || (isPensionAge(age) && !(person.income_band && ABOVE_MEANS_TESTS.has(person.income_band))))
      return { id: 'council_tax_reduction_wales', eligible: true, confidence: 'worth_checking' }
    return { id: 'council_tax_reduction_wales', eligible: false, confidence: 'likely' }
  },

  childcare_offer_wales: (person) => {
    if (person.nation !== 'wales')
      return { id: 'childcare_offer_wales', eligible: false, confidence: 'likely' }
    const hasChild3to4 = person.children.some((c) => c.age >= 3 && c.age <= 4)
    // £100,000 is the most each parent can earn; we only hold a household figure
    if (!hasChild3to4 || (hasIncomeFigure(person) && incomeLimits(person)[0] >= WALES_CHILDCARE_OFFER_INCOME_LIMIT * (isCoupleish(person) ? 2 : 1)))
      return { id: 'childcare_offer_wales', eligible: false, confidence: 'likely' }
    if (
      person.employment_status === 'employed' ||
      person.employment_status === 'self_employed'
    )
      return { id: 'childcare_offer_wales', eligible: true, confidence: onlyFourYearOlds(person) ? 'worth_checking' : earnsEnoughForChildcare(person) }
    // Further and higher education counts too
    if (isStudying(person))
      return { id: 'childcare_offer_wales', eligible: true, confidence: onlyFourYearOlds(person) ? 'worth_checking' : 'possible' }
    return { id: 'childcare_offer_wales', eligible: false, confidence: 'likely' }
  },

  flying_start_wales: (person) => {
    const two = person.nation === 'wales' && person.children.some((c) => c.age === 2)
    // A place runs into the term after the third birthday
    const three = person.nation === 'wales' && person.children.some((c) => c.age === 3)
    if (!two && !three)
      return { id: 'flying_start_wales', eligible: false, confidence: 'likely' }
    return { id: 'flying_start_wales', eligible: true, confidence: two ? 'possible' : 'worth_checking' }
  },

  school_essentials_grant_wales: (person) => {
    const hasSchoolAgeChild = person.children.some((c) => c.age >= 4 && c.age <= 16)
    // Every child in the care of a council qualifies, whatever the carer earns
    const lookedAfter = person.details?.care_link === 'foster'
    if (person.nation !== 'wales' || !hasSchoolAgeChild || !(lookedAfter || meansTestedMealsWales(person)))
      return { id: 'school_essentials_grant_wales', eligible: false, confidence: 'likely' }
    return { id: 'school_essentials_grant_wales', eligible: true, confidence: 'possible' }
  },

  discretionary_assistance_fund_wales: (person) => {
    if (person.nation !== 'wales')
      return { id: 'discretionary_assistance_fund_wales', eligible: false, confidence: 'likely' }
    if ((person.age ?? 30) < 16)
      return { id: 'discretionary_assistance_fund_wales', eligible: false, confidence: 'likely' }
    // Emergency grants need a crisis rather than a benefit; household items need a benefit
    if (
      getsMeansTestedBenefit(person) ||
      person.recently_redundant ||
      person.income_band === 'under_7400' ||
      person.income_band === 'under_12570' ||
      person.income_band === 'under_16000'
    )
      return { id: 'discretionary_assistance_fund_wales', eligible: true, confidence: 'possible' }
    return { id: 'discretionary_assistance_fund_wales', eligible: false, confidence: 'likely' }
  },

  help_to_stay_wales: (person) => {
    const no = { id: 'help_to_stay_wales', eligible: false, confidence: 'likely' } as const
    // A loan for homeowners struggling with a mortgage, with a household income of £67,000 or less
    if (person.nation !== 'wales' || person.housing_tenure !== 'mortgage' || incomeLimits(person)[0] > WALES_HELP_TO_STAY_INCOME_LIMIT) return no
    const struggling = person.recently_redundant || person.employment_status === 'unemployed' || (hasIncomeFigure(person) && incomeLimits(person)[0] < SCREEN_LOW_INCOME)
    return struggling ? { id: 'help_to_stay_wales', eligible: true, confidence: 'worth_checking' } : no
  },

  welsh_government_fuel_support: (person) => {
    if (person.nation !== 'wales' || !paysHouseholdBills(person))
      return { id: 'welsh_government_fuel_support', eligible: false, confidence: 'likely' }
    // £100 Household Energy Payment goes to every home in council tax bands A to D,
    // and to Council Tax Reduction households in any band (the low-income check below).
    const band = person.council_tax_band?.trim().toUpperCase()
    if (band && ['A', 'B', 'C', 'D'].includes(band))
      return { id: 'welsh_government_fuel_support', eligible: true, confidence: 'likely' }
    if (!band)
      return { id: 'welsh_government_fuel_support', eligible: true, confidence: 'possible' }
    // A band reduction for an adapted home counts in any band
    if (person.mobility_difficulty || person.details?.adaptations === 'yes')
      return { id: 'welsh_government_fuel_support', eligible: true, confidence: 'worth_checking' }
    if (person.claimed_benefits?.includes('council_tax_reduction') ||
      person.income_band === 'under_7400' ||
      person.income_band === 'under_12570' ||
      person.income_band === 'under_16000'
    )
      return { id: 'welsh_government_fuel_support', eligible: true, confidence: 'possible' }
    return { id: 'welsh_government_fuel_support', eligible: false, confidence: 'likely' }
  },

  // ── Scotland-specific entitlements ──────────────────

  scottish_child_payment: (person) => {
    if (person.nation !== 'scotland')
      return { id: 'scottish_child_payment', eligible: false, confidence: 'likely' }
    const hasChildUnder16 = person.children.some((c) => c.age < 16)
    if (!hasChildUnder16)
      return { id: 'scottish_child_payment', eligible: false, confidence: 'likely' }
    if (
      person.income_band === 'under_7400' ||
      person.income_band === 'under_12570' ||
      person.income_band === 'under_16000' ||
      person.income_band === 'under_25000'
    )
      return { id: 'scottish_child_payment', eligible: true, confidence: 'likely' }
    return { id: 'scottish_child_payment', eligible: false, confidence: 'likely' }
  },

  best_start_grant: (person) => {
    if (person.nation !== 'scotland')
      return { id: 'best_start_grant', eligible: false, confidence: 'likely' }
    const hasYoungChild = person.children.some((c) => c.age <= 5)
    if (!hasYoungChild && !person.is_pregnant)
      return { id: 'best_start_grant', eligible: false, confidence: 'likely' }
    return bestStart('best_start_grant', person, 'possible')
  },

  best_start_foods: (person) => {
    if (person.nation !== 'scotland')
      return { id: 'best_start_foods', eligible: false, confidence: 'likely' }
    const hasChildUnder3 = person.children.some((c) => c.age < 3)
    if (!hasChildUnder3 && !person.is_pregnant)
      return { id: 'best_start_foods', eligible: false, confidence: 'likely' }
    return bestStart('best_start_foods', person, 'likely')
  },

  carer_support_payment: (person) => {
    if (person.nation !== 'scotland' || (person.age ?? 30) < 16)
      return { id: 'carer_support_payment', eligible: false, confidence: 'likely' }
    if (!person.is_carer)
      return { id: 'carer_support_payment', eligible: false, confidence: 'likely' }
    const hours = person.carer_hours_per_week ?? 0
    if (hours >= 35)
      return { id: 'carer_support_payment', eligible: true, confidence: 'possible' }
    if (hours >= 20 && person.cared_for_person?.needs_help_daily_living)
      return { id: 'carer_support_payment', eligible: true, confidence: 'worth_checking' }
    return { id: 'carer_support_payment', eligible: false, confidence: 'likely' }
  },

  adult_disability_payment: (person) => {
    if (person.nation !== 'scotland')
      return { id: 'adult_disability_payment', eligible: false, confidence: 'likely' }
    const age = person.age ?? 30
    if (age < 16 || !isWorkingAge(age))
      return { id: 'adult_disability_payment', eligible: false, confidence: 'likely' }
    if (person.has_disability_or_health_condition)
      return { id: 'adult_disability_payment', eligible: true, confidence: 'possible' }
    return { id: 'adult_disability_payment', eligible: false, confidence: 'likely' }
  },

  child_disability_payment: (person) => {
    if (person.nation !== 'scotland')
      return { id: 'child_disability_payment', eligible: false, confidence: 'likely' }
    const hasChildWithNeeds = person.children.some((c) => c.has_additional_needs && c.age < 16)
    if (hasChildWithNeeds)
      return { id: 'child_disability_payment', eligible: true, confidence: 'possible' }
    return { id: 'child_disability_payment', eligible: false, confidence: 'likely' }
  },

  pension_age_disability_payment: (person) => {
    if (person.nation !== 'scotland')
      return { id: 'pension_age_disability_payment', eligible: false, confidence: 'likely' }
    const userAge = person.age ?? 0
    const caredFor = person.cared_for_person
    if (caredFor && isPensionAge(caredFor.age) && caredFor.needs_help_daily_living)
      return { id: 'pension_age_disability_payment', eligible: true, confidence: 'possible' }
    if (isPensionAge(userAge) && person.needs_help_with_daily_living)
      return { id: 'pension_age_disability_payment', eligible: true, confidence: 'possible' }
    return { id: 'pension_age_disability_payment', eligible: false, confidence: 'worth_checking' }
  },

  winter_heating_payment: (person) => {
    if (person.nation !== 'scotland')
      return { id: 'winter_heating_payment', eligible: false, confidence: 'likely' }
    if (
      person.income_band === 'under_7400' ||
      person.income_band === 'under_12570'
    )
      return { id: 'winter_heating_payment', eligible: true, confidence: 'likely' }
    const age = person.age ?? 30
    if (isPensionAge(age))
      return { id: 'winter_heating_payment', eligible: true, confidence: 'possible' }
    return { id: 'winter_heating_payment', eligible: false, confidence: 'likely' }
  },

  pension_age_winter_heating_payment: (person) => {
    if (person.nation !== 'scotland')
      return { id: 'pension_age_winter_heating_payment', eligible: false, confidence: 'likely' }
    const age = person.age ?? 30
    if (!isPensionAge(age))
      return { id: 'pension_age_winter_heating_payment', eligible: false, confidence: 'likely' }
    // Same recovery rule as Winter Fuel Payment: taken back if your own income is over £35,000
    const couple = isCoupleish(person)
    const income = person.gross_annual_income
    if (income !== undefined) {
      if (income > WINTER_FUEL_INCOME_LIMIT)
        return { id: 'pension_age_winter_heating_payment', eligible: couple, confidence: couple ? 'possible' : 'likely' }
      return { id: 'pension_age_winter_heating_payment', eligible: true, confidence: 'likely' }
    }
    const band = person.income_band
    if (band === 'under_60000' || band === 'under_100000' || band === 'under_125140' || band === 'over_125140')
      return { id: 'pension_age_winter_heating_payment', eligible: couple, confidence: couple ? 'possible' : 'likely' }
    if (band === 'under_50270')
      return { id: 'pension_age_winter_heating_payment', eligible: true, confidence: 'possible' }
    return { id: 'pension_age_winter_heating_payment', eligible: true, confidence: 'likely' }
  },

  funeral_support_payment: (person) => {
    // Has to be claimed within 6 months of the funeral
    if ((person.months_since_bereavement ?? 0) > 6)
      return { id: 'funeral_support_payment', eligible: false, confidence: 'likely' }
    if (person.nation !== 'scotland')
      return { id: 'funeral_support_payment', eligible: false, confidence: 'likely' }
    if (!person.is_bereaved)
      return { id: 'funeral_support_payment', eligible: false, confidence: 'likely' }
    if (
      person.income_band === 'under_7400' ||
      person.income_band === 'under_12570' ||
      person.income_band === 'under_16000'
    )
      return { id: 'funeral_support_payment', eligible: true, confidence: 'possible' }
    return { id: 'funeral_support_payment', eligible: false, confidence: 'likely' }
  },

  young_carer_grant: (person) => {
    if (person.nation !== 'scotland')
      return { id: 'young_carer_grant', eligible: false, confidence: 'likely' }
    // For carers aged 16 to 19
    const age = person.age ?? 30
    if (age >= 16 && age <= 19 && person.is_carer)
      return { id: 'young_carer_grant', eligible: true, confidence: 'possible' }
    return { id: 'young_carer_grant', eligible: false, confidence: 'likely' }
  },

  school_clothing_grant_scotland: (person) => {
    if (person.nation !== 'scotland')
      return { id: 'school_clothing_grant_scotland', eligible: false, confidence: 'likely' }
    if (!person.children.some(atSchoolInScotland))
      return { id: 'school_clothing_grant_scotland', eligible: false, confidence: 'likely' }
    if (
      person.income_band === 'under_7400' ||
      person.income_band === 'under_12570' ||
      getsMeansTestedBenefit(person)
    )
      return { id: 'school_clothing_grant_scotland', eligible: true, confidence: 'likely' }
    // Each council draws its own line
    if (person.income_band === 'under_16000' || person.income_band === 'under_25000')
      return { id: 'school_clothing_grant_scotland', eligible: true, confidence: 'worth_checking' }
    return { id: 'school_clothing_grant_scotland', eligible: false, confidence: 'likely' }
  },

  ema_scotland: (person) => {
    if (person.nation !== 'scotland')
      return { id: 'ema_scotland', eligible: false, confidence: 'likely' }
    const hasChild16to19 = person.children.some((c) => c.age >= 16 && c.age <= 19)
    if (!hasChild16to19)
      return { id: 'ema_scotland', eligible: false, confidence: 'likely' }
    if (
      person.income_band === 'under_7400' ||
      person.income_band === 'under_12570' ||
      person.income_band === 'under_16000' ||
      person.income_band === 'under_25000'
    )
      return { id: 'ema_scotland', eligible: true, confidence: 'possible' }
    return { id: 'ema_scotland', eligible: false, confidence: 'likely' }
  },

  scottish_welfare_fund: (person) => {
    if (person.nation !== 'scotland' || (person.age ?? 30) < 16)
      return { id: 'scottish_welfare_fund', eligible: false, confidence: 'likely' }
    if (
      getsMeansTestedBenefit(person) ||
      person.income_band === 'under_7400' ||
      person.income_band === 'under_12570' ||
      person.income_band === 'under_16000'
    )
      return { id: 'scottish_welfare_fund', eligible: true, confidence: 'possible' }
    return { id: 'scottish_welfare_fund', eligible: false, confidence: 'likely' }
  },

  council_tax_reduction_scotland: (person) => {
    if (person.nation !== 'scotland' || !paysHouseholdBills(person))
      return { id: 'council_tax_reduction_scotland', eligible: false, confidence: 'likely' }
    if (getsMeansTestedBenefit(person))
      return { id: 'council_tax_reduction_scotland', eligible: true, confidence: 'likely' }
    if (
      person.income_band === 'under_7400' ||
      person.income_band === 'under_12570' ||
      person.income_band === 'under_16000'
    )
      return { id: 'council_tax_reduction_scotland', eligible: true, confidence: 'likely' }
    if (person.income_band === 'under_25000')
      return { id: 'council_tax_reduction_scotland', eligible: true, confidence: 'possible' }
    // With no income figure, or over State Pension age, we can't rule a reduction out
    const age = person.age ?? 30
    if (!hasIncomeFigure(person) || (isPensionAge(age) && !(person.income_band && ABOVE_MEANS_TESTS.has(person.income_band))))
      return { id: 'council_tax_reduction_scotland', eligible: true, confidence: 'worth_checking' }
    return { id: 'council_tax_reduction_scotland', eligible: false, confidence: 'likely' }
  },

  free_bus_travel_scotland: (person) => {
    if (person.nation !== 'scotland')
      return { id: 'free_bus_travel_scotland', eligible: false, confidence: 'likely' }
    const age = person.age ?? 30
    if (age < 22 || age >= 60)
      return { id: 'free_bus_travel_scotland', eligible: true, confidence: 'likely' }
    if (person.has_disability_or_health_condition)
      return { id: 'free_bus_travel_scotland', eligible: true, confidence: 'possible' }
    return { id: 'free_bus_travel_scotland', eligible: false, confidence: 'likely' }
  },
}

/** Someone staying in another person's home, or with none, has no council tax or energy bill of their own */
/** Best Start asks for a benefit, not an income, and nothing at all of under-18s */
function bestStart(id: string, person: PersonData, onLowIncome: ConfidenceTier): EligibilityResult {
  const yes = (confidence: ConfidenceTier) => ({ id, eligible: true, confidence })
  const age = person.age ?? 30
  if (age < 18 || getsMeansTestedBenefit(person)) return yes('likely')
  if (['under_7400', 'under_12570', 'under_16000'].includes(person.income_band ?? '')) return yes(onLowIncome)
  if (hasIncomeFigure(person) && estimateUniversalCredit(person).high > 0) return yes('possible')
  // A parent's benefit can open it at 18 or 19
  if (age < 20 || !hasIncomeFigure(person)) return yes('worth_checking')
  return { id, eligible: false, confidence: 'likely' }
}

const atSchoolInScotland = (c: ChildData) => c.age >= 4 && c.age <= 18 && (c.age <= 15 || c.in_education)

function paysHouseholdBills(person: PersonData): boolean {
  return person.housing_tenure !== 'living_with_family' && person.housing_tenure !== 'homeless'
}

function getsMeansTestedBenefit(person: PersonData): boolean {
  if (person.claimed_benefits?.some((b) => b === 'universal_credit' || b === 'pension_credit')) return true
  const rule = isPensionAge(person.age ?? 0) ? RULE_MAP.pension_credit : RULE_MAP.universal_credit
  const result = rule(person, [])
  return result.eligible && result.confidence !== 'worth_checking'
}

function getsUniversalCredit(person: PersonData): boolean {
  if (person.claimed_benefits?.includes('universal_credit')) return true
  if (!isWorkingAge(person.age ?? 30)) return false
  const result = RULE_MAP.universal_credit(person, [])
  return result.eligible && result.confidence !== 'worth_checking'
}

function onlyFourYearOlds(person: PersonData): boolean {
  const young = person.children.filter((c) => c.age <= 4)
  return young.length > 0 && young.every((c) => c.age === 4)
}

/** Each working parent must expect at least this; we only hold a household figure */
function earnsEnoughForChildcare(person: PersonData): ConfidenceTier {
  const each = benefitRates.rates.free_childcare_min_earnings_quarterly * 4
  return incomeLimits(person)[1] >= each * (isCoupleish(person) ? 2 : 1) ? 'possible' : 'worth_checking'
}

/** Free NHS help in England and Wales for those still in full-time education */
function youngInFullTimeEducation(person: PersonData, upTo: number): boolean {
  const age = person.age ?? 30
  return age >= 16 && age <= upTo && isFullTimeStudent(person) && ['england', 'wales'].includes(person.nation ?? 'england')
}

function nhsHelpThroughBenefits(person: PersonData): boolean {
  // A student who cannot, or may not, claim has no benefit to get this through
  const student = studentClaim(person)
  if (student === 'cannot' || student === 'depends') return false
  const low = ['under_7400', 'under_12570', 'under_16000'].includes(person.income_band ?? '')
  if (person.nation !== undefined && person.nation !== 'england') return low
  const higherLimit = person.children.length > 0 || person.employment_status === 'sick_disabled'
  const limit = higherLimit
    ? benefitRates.rates.nhs_free_uc_take_home_limit_with_child_or_lcw_monthly
    : benefitRates.rates.nhs_free_uc_take_home_limit_monthly
  return (low || person.gross_annual_income !== undefined) && takeHomeWithin(person, limit)
}

function isCoupleish(person: PersonData): boolean {
  return (
    person.relationship_status === 'couple_married' ||
    person.relationship_status === 'couple_civil_partner' ||
    person.relationship_status === 'couple_cohabiting'
  )
}

/**
 * One partner over State Pension age and the other under it. Since May 2019 such
 * a couple cannot newly claim Pension Credit or pension-age Housing Benefit: they
 * claim Universal Credit together.
 */
export function isMixedAgeCouple(person: PersonData): boolean {
  return isCoupleish(person) && person.age !== undefined && person.partner_age !== undefined &&
    pensionAgeStatus(person.age) === 'over' && pensionAgeStatus(person.partner_age) === 'under'
}

