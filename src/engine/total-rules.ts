/**
 * Some help is real but must not be added to the person's own regular total:
 * it is paid to someone else, overlaps another line, cannot be held at the same
 * time as another, or has not started yet. It is still listed, with the reason.
 */
import type { PersonData } from '../types/person.ts'
import type { EntitlementResult } from '../types/entitlements.ts'
import { isPensionAge } from './state-pension-age.ts'
import benefitRates from '../data/benefit-rates.json'
import { incomeLimits, isCouple, minimumIncomeFloorTakeHome } from './universal-credit.ts'
import { childrenWithFreeMeals, universalMealsAge } from './school-meals.ts'
import { housingElement, rentLimitCategories } from './housing-costs.ts'
import { studentClaim, studentNotes, isCouncilTaxExemptStudent, exemptionNote } from './students.ts'
import { estimateUniversalCredit, type UniversalCreditEstimate } from './universal-credit.ts'
import { isRenting } from './follow-ups.ts'
import { CONSUMER_RIGHTS } from './value-types.ts'

const rates = benefitRates.rates

const PAID_TO_PENSION_AGE_PERSON = ['attendance_allowance', 'pension_credit', 'pension_age_disability_payment']
const NEEDS_BABY_TO_ARRIVE = ['child_benefit', 'tax_free_childcare', 'free_childcare_30hrs']
const CARER_BENEFITS = ['carers_allowance', 'carer_support_payment']

/** Real possibilities, but they turn on a medical assessment or on using childcare, so they are not in the bottom of the range */
const NOT_IN_LOW_END = new Set([
  'new_style_esa',
  'pip', 'adult_disability_payment', 'dla_child', 'child_disability_payment', 'attendance_allowance', 'pension_age_disability_payment',
  'free_childcare_15hrs_universal', 'free_childcare_15hrs_disadvantaged', 'free_childcare_30hrs', 'childcare_offer_wales', 'flying_start_wales', 'tax_free_childcare',
])

export function lowEndOf(r: EntitlementResult): number {
  return NOT_IN_LOW_END.has(r.id) ? 0 : r.estimated_annual_value.low
}

/** What the Universal Credit figure does and does not include */
function rentNotes(person: PersonData, estimate: UniversalCreditEstimate): string[] {
  const grace = estimate.healthLiftsCap
    ? 'The top of the range assumes you are awarded the health element, which lifts it.'
    : person.recently_redundant && person.employment_status === 'unemployed'
    ? 'The top of the range allows for 9 months without it, if you earned enough over the past year. After that it applies.'
    : person.employment_status === 'unemployed'
    ? 'It may not apply for the first 9 months if you earned enough over the past year.'
    : 'Some disability and carer benefits, or enough earnings, lift it.'
  const cap = estimate.capped ? [`The benefit cap holds this figure down. ${grace}`] : []
  if (!isRenting(person)) return ['An estimate from your household and earnings, not including childcare costs.', ...cap]
  const housing = housingElement(person)
  if (!housing) {
    const missing = !person.monthly_rent || person.housing_tenure !== 'rent_private'
      ? []
      : [person.postcode ? 'We do not have a local rent limit for your postcode.' : 'Add your postcode to include help with your rent: the limit depends on where you live.']
    return ['Not including help with rent or childcare costs, which could add to this.', ...missing, ...cap]
  }

  const pounds = (n: number) => '£' + Math.round(n).toLocaleString('en-GB')
  const range = Math.round(housing.low) === Math.round(housing.high) ? 'up to ' + pounds(housing.high) : pounds(housing.low) + ' to ' + pounds(housing.high)
  const notes = ['Counts ' + range + ' a month towards your rent, before any reduction for earnings or the benefit cap. Not including childcare costs.', ...cap]
  if (person.nation === 'northern_ireland') {
    notes.push('Universal Credit does not pay rates: claim Rate Rebate for those.')
    if (person.housing_tenure === 'rent_social') notes.push('Any spare bedroom reduction is usually made up by Welfare Supplementary Payments.')
  }
  if (person.housing_tenure === 'rent_private') {
    const areas = person.rent_areas ?? []
    if (areas.length > 1) notes.push('Your postcode could be in more than one rent area. A full postcode would narrow this down.')
    if (housing.high < (person.monthly_rent ?? 0)) notes.push('Private rent is only covered up to the local limit' + (areas.length === 1 ? ' for the ' + areas[0].name + ' area' : '') + '.')
    if (rentLimitCategories(person)[1] === 0) notes.push('Single and under 35, the limit is usually the rate for a room in a shared home. There are exceptions.')
    notes.push('Rent owed to a close relative who lives with you is not covered.')
  } else if (housing.low < housing.high) {
    notes.push(person.nation === 'scotland'
      ? 'A spare bedroom lowers this, but in Scotland a Discretionary Housing Payment from your council can make it up.'
      : 'A spare bedroom lowers help with a council or housing association rent.')
  }
  notes.push('Other adults living with you can lower the help with rent.')
  return notes
}

export function applyTotalRules(results: EntitlementResult[], person: PersonData, claimed: ReadonlySet<string>): void {
  const find = (id: string) => results.find((r) => r.id === id)
  const leaveOut = (id: string, reason: string) => {
    const r = find(id)
    if (!r) return
    r.in_total = false
    r.value_note = reason
  }
  const note = (r: EntitlementResult, text: string) => {
    r.value_note = [r.value_note, text].filter(Boolean).join(' ')
  }

  for (const r of results) {
    // One already left out has been given its own reason
    if (r.in_total !== false && r.confidence === 'worth_checking' && (r.value_type ?? 'recurring') === 'recurring' && r.estimated_annual_value.high > 0)
      leaveOut(r.id, "We can't tell whether you'd qualify, so it isn't in your total.")
  }

  // Meals every child of that age gets anyway are not new money
  const meals = find('free_school_meals')
  if (meals) {
    const fed = childrenWithFreeMeals(person)
    const extra = fed.filter((c) => c.age > universalMealsAge(person)).length
    if (extra === 0) {
      leaveOut('free_school_meals', 'Every child this age gets these, so they are not counted as new help.')
    } else if (extra < fed.length) {
      const annual = rates.free_school_meals.estimated_annual_value * extra
      meals.estimated_annual_value = { low: annual, high: annual }
      note(meals, 'Counts only older children; the younger ones get free meals whatever you earn.')
    }
  }

  const young = person.children.filter((c) => c.age <= 4)
  if (young.length > 0 && young.every((c) => c.age === 4)) {
    for (const id of ['free_childcare_15hrs_universal', 'free_childcare_30hrs', 'childcare_offer_wales']) {
      leaveOut(id, 'These hours end when a child starts reception, which most four-year-olds have, so they are not in your total.')
    }
  }

  // A younger carer's list can include help that only the older person they care for can claim
  if (person.cared_for_person && !(person.age !== undefined && isPensionAge(person.age))) {
    for (const id of PAID_TO_PENSION_AGE_PERSON) {
      leaveOut(id, 'This would be paid to the person you care for, so it is not added to your total.')
    }
  }

  if (person.children.length === 0 && (person.is_pregnant || person.expecting_first_child)) {
    for (const id of NEEDS_BABY_TO_ARRIVE) {
      leaveOut(id, 'This starts after your baby arrives, so it is not in your total yet.')
    }
  }

  const thirtyHours = find('free_childcare_30hrs')
  if (thirtyHours && thirtyHours.in_total !== false) {
    leaveOut('free_childcare_15hrs_universal', 'These hours are part of the 30 hours for working parents, so they are not added twice.')
  }

  if (person.age !== undefined && isPensionAge(person.age) && !claimed.has('carer_support_payment')) {
    leaveOut('carer_support_payment', 'State Pension reduces this, often to nothing, so it is not in your total.')
  }

  if (person.is_carer && person.cared_for_person?.disability_benefit === 'none' && !CARER_BENEFITS.some((id) => claimed.has(id))) {
    for (const id of CARER_BENEFITS) {
      const awards = person.nation === 'scotland' ? 'Pension Age or Adult Disability Payment' : 'Attendance Allowance or PIP'
      leaveOut(id, `Only once the person you care for gets a disability benefit such as ${awards}. It would also add a carer amount to Universal Credit.`)
    }
  }

  // Carer's Allowance comes off Universal Credit pound for pound
  const uc = find('universal_credit')
  const carerLine = results.find((r) => CARER_BENEFITS.includes(r.id) && r.in_total !== false)
  const getsCarerBenefit = CARER_BENEFITS.some((id) => claimed.has(id))
  if (uc && (carerLine || getsCarerBenefit)) {
    const carerAnnual = Math.round(rates.carers_allowance.weekly * 52)
    uc.estimated_annual_value = {
      low: Math.max(0, uc.estimated_annual_value.low - carerAnnual),
      high: Math.max(0, uc.estimated_annual_value.high - carerAnnual),
    }
    note(uc, "Carer's Allowance is taken off Universal Credit, so this figure is after that.")
  }

  // The discount goes by what someone was getting on a date that has passed by winter
  if (!claimed.has('universal_credit') && !claimed.has('pension_credit') && !claimed.has('housing_benefit_legacy')) {
    leaveOut('warm_home_discount', 'It goes by the benefits you were getting on a set date each August, so it is not added to your total.')
  }

  // Say why the help a student might expect is missing
  const studentLoan = find('student_maintenance_loan') ?? find('scot_student_support') ?? find('scot_tuition_fees')
  if (studentLoan && studentClaim(person) === 'cannot')
    note(studentLoan, 'Full-time students at this level cannot usually get Universal Credit, so it is not listed.')
  const exemptionLine = studentLoan ?? find('universal_credit') ?? find('nhs_low_income_scheme') ?? results.find((r) => !CONSUMER_RIGHTS.has(r.id))
  if (exemptionLine && isCouncilTaxExemptStudent(person)) note(exemptionLine, exemptionNote(person))

  if (uc) {
    for (const line of studentNotes(person)) note(uc, line)
    // A student loan could take most of it, so none of it is certain
    if (studentClaim(person) === 'can_claim' && person.study !== 'part_time' && person.study !== 'full_time_further')
      uc.estimated_annual_value = { low: 0, high: uc.estimated_annual_value.high }
    for (const line of rentNotes(person, estimateUniversalCredit(person))) note(uc, line)
    if (minimumIncomeFloorTakeHome(person) > 0)
      note(uc, 'After a year of self-employment, Universal Credit may assume you earn at least minimum wage, which is the bottom of this range.')
  }

  // A discount already taken off leaves less of the bill for a reduction to cover
  const discount = find('council_tax_single_person_discount')
  if (discount && discount.in_total !== false) {
    for (const r of results) {
      if (!/^council_tax_(?:reduction|support)/.test(r.id) || r.ctrDetail) continue
      r.estimated_annual_value = { low: Math.round(r.estimated_annual_value.low * 0.75), high: Math.round(r.estimated_annual_value.high * 0.75) }
    }
  }

  if (uc && uc.in_total !== false && uc.estimated_annual_value.high > 0)
    leaveOut('new_style_esa', 'Taken off Universal Credit pound for pound, so it is not added again.')
  leaveOut('over_80_pension', 'The amount depends on how much basic State Pension you already get.')

  const pensionCredit = find('pension_credit')
  if (pensionCredit && pensionCredit.in_total !== false && pensionCredit.estimated_annual_value.high > 0)
    for (const id of ['marriage_allowance', 'married_couples_allowance'])
      leaveOut(id, 'Pension Credit counts your income after tax, so you would gain little while getting it.')

  const childBenefit = find('child_benefit')
  const [lowest, highest] = incomeLimits(person)
  const threshold = rates.child_benefit.hicbc_threshold
  if (childBenefit && highest > threshold) {
    // We hold a household figure, so the charge may or may not bite: nothing at the bottom of the range
    childBenefit.estimated_annual_value = { ...childBenefit.estimated_annual_value, low: 0 }
    if (!isCouple(person) && lowest >= rates.child_benefit.hicbc_full_clawback)
      leaveOut('child_benefit', 'At your income the High Income Child Benefit Charge takes all of it back.')
    else note(childBenefit, `If anyone in your home earns over £${threshold.toLocaleString('en-GB')}, some or all of it is taken back through tax.`)
  }

  const marriage = find('marriage_allowance')
  if (marriage) note(marriage, `Needs one of you to earn under £${rates.personal_allowance.toLocaleString('en-GB')}. A backdated claim can add up to £${rates.marriage_allowance.max_backdate_value.toLocaleString('en-GB')} once.`)

  const maternity = find('maternity_allowance')
  if (maternity && person.employment_status === 'employed')
    note(maternity, "If you're employed you will usually get Statutory Maternity Pay from your employer instead.")

  for (const r of results) {
    if (/childcare/.test(r.id) && countsTowardsTotal(r)) note(r, 'Only worth this if you use childcare.')
  }

  if (claimed.has('universal_credit') || (uc && uc.in_total !== false && uc.estimated_annual_value.high > 0)) {
    leaveOut('tax_free_childcare', "You can't have this and Universal Credit at the same time. Universal Credit has its own help with childcare costs.")
  }
}

export function countsTowardsTotal(r: EntitlementResult): boolean {
  return (r.value_type ?? 'recurring') === 'recurring' && r.in_total !== false
}
