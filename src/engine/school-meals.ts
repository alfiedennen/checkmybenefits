/** Which children get free school meals, and the grants that follow them */
import type { PersonData, ChildData } from '../types/person.ts'
import { estimateUniversalCredit, incomeLimits, takeHomeWithin } from './universal-credit.ts'
import { isWorkingAge, isPensionAge } from './state-pension-age.ts'
import benefitRates from '../data/benefit-rates.json'
import { PERSONAL_ALLOWANCE, SAVINGS_LIMIT } from './limits.ts'

function onUniversalCredit(person: PersonData): boolean {
  if (person.claimed_benefits?.includes('universal_credit')) return true
  return isWorkingAge(person.age ?? 30) && (person.household_capital ?? 0) < SAVINGS_LIMIT && estimateUniversalCredit(person).high > 0
}

/** Wales: the means-tested route, which also opens the School Essentials Grant */
export function meansTestedMealsWales(person: PersonData): boolean {
  return onUniversalCredit(person) && takeHomeWithin(person, benefitRates.rates.wales_fsm_take_home_limit_annual / 12)
}

/** The oldest age at which every child gets school meals, whatever the household earns */
export function universalMealsAge(person: PersonData): number {
  if (person.nation === 'northern_ireland') return 0
  if (person.nation === 'wales') return 10
  if (person.nation === 'scotland') return 9
  return 6
}

function schoolChildren(person: PersonData): ChildData[] {
  return person.children.filter((c) => c.age >= 4 && c.age <= 16)
}

export function childrenWithFreeMeals(person: PersonData): ChildData[] {
  const children = schoolChildren(person)
  const lowIncome = incomeLimits(person)[0] < PERSONAL_ALLOWANCE
  if (person.nation === 'wales') {
    // Every primary pupil; years 7 and 8 on Universal Credit from September 2026; others on low earnings
    return children.filter((c) => c.age <= universalMealsAge(person) || (c.age <= 12 && onUniversalCredit(person)) || meansTestedMealsWales(person))
  }
  if (person.nation === 'scotland') {
    // Primary 6 and 7 follow Scottish Child Payment; secondary school caps earnings on Universal Credit
    const uc = onUniversalCredit(person)
    const secondary = uc && takeHomeWithin(person, benefitRates.rates.scotland_fsm_secondary_earnings_limit_monthly)
    return children.filter((c) => c.age <= universalMealsAge(person) || lowIncome || (c.age <= 11 && uc) || secondary)
  }
  // Northern Ireland has no meals for every infant, and caps earnings for families on Universal Credit
  if (person.nation === 'northern_ireland') {
    // A low income counts only where it could lead to one of those benefits: savings rule out Universal Credit
    const couldClaim = lowIncome && (isPensionAge(person.age ?? 30) || (person.household_capital ?? 0) <= benefitRates.rates.universal_credit.capital_upper_threshold)
    const qualifies = couldClaim || person.claimed_benefits?.includes('pension_credit') ||
      (onUniversalCredit(person) && takeHomeWithin(person, benefitRates.rates.ni_fsm_take_home_limit_annual / 12))
    return qualifies ? children : []
  }
  // England: universal in the infant years, and any household on Universal Credit
  if (onUniversalCredit(person) || lowIncome) return children
  return children.filter((c) => c.age <= universalMealsAge(person))
}
