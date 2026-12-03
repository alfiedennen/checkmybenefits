/**
 * Loans against benefits, small automatic payments and State Pension protection.
 * Checked against GOV.UK on 3 December 2026; the pages are the ones each entry
 * links to.
 */
import type { PersonData } from '../types/person.ts'
import type { ConfidenceTier } from '../types/entitlements.ts'
import benefitRates from '../data/benefit-rates.json'
import { isCouple, incomeLimits, hasIncomeFigure } from './universal-credit.ts'
import { pensionAgeStatus } from './state-pension-age.ts'

const { other_money: rates } = benefitRates.rates

type Verdict = ConfidenceTier | null

const age = (p: PersonData) => p.age ?? 30
const claims = (p: PersonData, ...ids: string[]) => ids.some((id) => p.claimed_benefits?.includes(id))
const pensioner = (p: PersonData) => p.age !== undefined && pensionAgeStatus(p.age) !== 'under'
const widowed = (p: PersonData) => p.relationship_status === 'widowed' || Boolean(p.is_bereaved && p.deceased_relationship === 'partner')

/** Benefits that bring the bonus with them */
const BONUS_BENEFITS = ['pension_credit', 'state_pension', 'attendance_allowance', 'pip', 'dla_child', 'carers_allowance', 'adult_disability_payment', 'pension_age_disability_payment', 'carer_support_payment', 'child_disability_payment', 'industrial_injuries_benefit', 'war_pension']

export const OTHER_MONEY_RULES: Record<string, (p: PersonData) => Verdict> = {
  budgeting_advance: (p) => {
    if (!claims(p, 'universal_credit')) return null
    // Six months of earnings over the line rules it out. A year's figure only suggests that
    const line = 2 * (isCouple(p) ? rates.advance_earnings_couple : rates.advance_earnings_single)
    const working = p.employment_status === 'employed' || p.employment_status === 'self_employed'
    const over = working && hasIncomeFigure(p) && incomeLimits(p)[0] + (p.partner_gross_annual_income ?? 0) > line
    return (p.months_on_uc ?? 0) >= 6 && !over ? 'possible' : 'worth_checking'
  },
  budgeting_loan: (p) => (claims(p, 'pension_credit') && !claims(p, 'universal_credit') ? 'worth_checking' : null),
  christmas_bonus: (p) => (claims(p, ...BONUS_BENEFITS) ? 'worth_checking' : null),

  tv_licence_concession: (p) => {
    if (age(p) >= 75 && claims(p, 'pension_credit')) return 'likely'
    // We ask about blind or partially sighted together, and half price needs registered blind
    if (p.details?.sight === 'yes') return 'worth_checking'
    // From 74 it can be applied for ahead; Pension Credit is what opens it
    return age(p) >= 74 ? 'worth_checking' : null
  },

  // The record can be put right before pension age too, where there is a sign of caring before 2010
  home_responsibilities_protection: (p) =>
    pensioner(p) || (age(p) >= 50 && (p.is_carer || p.children.some((c) => c.age >= 17))) ? 'worth_checking' : null,

  ni_credits: (p) => {
    if (p.age === undefined || pensionAgeStatus(p.age) === 'over' || age(p) < 16) return null
    const notPaying = p.employment_status === 'unemployed' || p.employment_status === 'sick_disabled' || p.employment_status === 'carer_fulltime'
    // Universal Credit brings credits with it
    if (claims(p, 'universal_credit') && !p.is_carer) return null
    return notPaying || p.is_carer ? 'worth_checking' : null
  },

  inherited_state_pension: (p) => (pensioner(p) && widowed(p) ? 'worth_checking' : null),

  state_pension_deferral: (p) =>
    pensioner(p) && (p.employment_status === 'employed' || p.employment_status === 'self_employed') && !claims(p, 'state_pension', 'pension_credit') ? 'worth_checking' : null,
}

export function otherMoneyValue(id: string, p: PersonData): { low: number; high: number } | null {
  const loanLimit = p.children.length > 0 ? rates.advance_children : isCouple(p) ? rates.advance_couple : rates.advance_single
  switch (id) {
    case 'budgeting_advance':
    case 'budgeting_loan':
      // Northern Ireland has one limit for everyone
      return { low: 0, high: p.nation === 'northern_ireland' ? benefitRates.rates.nir.budget_loan_max : loanLimit }
    case 'christmas_bonus':
      return { low: 0, high: rates.christmas_bonus }
    default:
      return null
  }
}
