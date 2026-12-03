/**
 * Tax reliefs and savings bonuses. Checked against GOV.UK on 3 December 2026;
 * the pages are the ones each entry links to. Few of these can be worked out from
 * what we ask, so most are "worth checking" and none are put in front of people
 * who gave no reason to want them.
 */
import type { PersonData } from '../types/person.ts'
import type { ConfidenceTier } from '../types/entitlements.ts'
import benefitRates from '../data/benefit-rates.json'
import { SAVINGS_LIMIT } from './limits.ts'
import { incomeLimits, isCouple, hasIncomeFigure, estimateUniversalCredit } from './universal-credit.ts'
import { pensionAgeStatus } from './state-pension-age.ts'
import { ageIfBorn } from './born.ts'

const { tax_reliefs: tax, personal_allowance: allowance, basic_rate_limit: basicLimit } = benefitRates.rates
/** Where extra pension relief starts: Scotland has a 21% band below the higher rates */
const extraReliefFrom = (p: PersonData) => (p.nation === 'scotland' ? tax.scotland_basic_limit : basicLimit)

type Verdict = ConfidenceTier | null

const age = (p: PersonData) => p.age ?? 30
const ticked = (p: PersonData, topic: string) => Boolean(p.topics?.includes(topic))
const employed = (p: PersonData) => p.employment_status === 'employed'
const working = (p: PersonData) => employed(p) || p.employment_status === 'self_employed'
const lostJob = (p: PersonData) => Boolean(p.recently_redundant) || p.details?.job_which === 'lost' || p.details?.job_which === 'both'
const married = (p: PersonData) => p.relationship_status === 'couple_married' || p.relationship_status === 'couple_civil_partner'
const owner = (p: PersonData) => p.housing_tenure === 'own_outright' || p.housing_tenure === 'mortgage'
/** True only when the figures we hold put everyone's income under the line */
const allUnder = (p: PersonData, line: number) => hasIncomeFigure(p) && incomeLimits(p)[1] <= line
const surelyOver = (p: PersonData, line: number) => hasIncomeFigure(p) && incomeLimits(p)[0] > line

export const TAX_SAVINGS_RULES: Record<string, (p: PersonData) => Verdict> = {
  job_expenses_tax_relief: (p) => {
    // Tax has to have been paid; claims reach back four years, so a job just lost still counts
    if (!(employed(p) || lostJob(p)) || (employed(p) && allUnder(p, allowance))) return null
    if (p.details?.work_costs === 'yes') return employed(p) ? 'possible' : 'worth_checking'
    return p.details?.work_costs === 'unsure' ? 'worth_checking' : null
  },

  overpaid_tax_refund: (p) => (ticked(p, 'tax') || (lostJob(p) && p.employment_status !== 'self_employed') ? 'worth_checking' : null),

  savings_interest_tax: (p) => {
    const capital = p.household_capital ?? 0
    return capital > SAVINGS_LIMIT || (ticked(p, 'tax') && capital > 0) ? 'worth_checking' : null
  },

  pension_tax_relief: (p) => {
    if (p.details?.pension_saving !== 'yes' || age(p) >= 75) return null
    if (!working(p)) return 'worth_checking'
    if (!hasIncomeFigure(p) || incomeLimits(p)[1] <= extraReliefFrom(p)) return null
    return !isCouple(p) && surelyOver(p, extraReliefFrom(p)) ? 'possible' : 'worth_checking'
  },

  low_earner_pension_payment: (p) =>
    employed(p) && p.details?.pension_saving === 'yes' && !surelyOver(p, allowance) ? 'worth_checking' : null,

  // Registration covers partial sight too, which does not count, so this is never more than a check
  blind_persons_allowance: (p) => {
    if (p.details?.sight !== 'yes') return null
    return !isCouple(p) && allUnder(p, allowance) ? null : 'worth_checking'
  },

  vat_relief_disabled: (p) =>
    p.has_disability_or_health_condition || p.mobility_difficulty || p.children.some((c) => c.has_additional_needs) ? 'worth_checking' : null,

  rent_a_room_relief: (p) => (ticked(p, 'tax') && p.housing_tenure !== 'homeless' ? 'worth_checking' : null),

  trading_property_allowance: (p) => (p.employment_status === 'self_employed' || ticked(p, 'tax') ? 'worth_checking' : null),

  lifetime_isa: (p) => {
    if (p.details?.first_home_isa === 'lifetime') return age(p) < 50 ? 'possible' : null
    return ticked(p, 'buy') && age(p) >= 18 && age(p) < 40 && !owner(p) ? 'worth_checking' : null
  },

  help_to_save: (p) => {
    if (pensionAgeStatus(age(p)) === 'over') return null
    const claiming = p.claimed_benefits?.includes('universal_credit')
    // On a joint claim a partner's pay counts
    if (!working(p)) return claiming && isCouple(p) && hasIncomeFigure(p) && incomeLimits(p)[1] > 0 ? 'worth_checking' : null
    if (claiming) return 'likely'
    // Opens only once Universal Credit is in payment
    return hasIncomeFigure(p) && (p.household_capital ?? 0) < SAVINGS_LIMIT && estimateUniversalCredit(p).high > 0 ? 'worth_checking' : null
  },

  help_to_buy_isa: (p) => (p.details?.first_home_isa === 'help_to_buy' ? 'likely' : null),

  child_trust_fund: (p) => {
    const youngest = ageIfBorn('2011-01-02')
    const oldest = ageIfBorn('2002-09-01')
    const own = p.age !== undefined && p.age >= 18 && p.age <= oldest
    return own || p.children.some((c) => c.age >= youngest && c.age <= oldest) ? 'worth_checking' : null
  },

  // One of them born before 6 April 1935: certain above that age today, possible at it
  married_couples_allowance: (p) => {
    const line = ageIfBorn('1935-04-06')
    // It comes off a tax bill, so there has to be one
    if (!married(p) || age(p) < line || allUnder(p, allowance)) return null
    return age(p) > line ? 'possible' : 'worth_checking'
  },

  qualifying_care_relief: (p) => {
    if (p.details?.care_link === 'foster') return 'possible'
    return p.details?.care_link === 'kinship' ? 'worth_checking' : null
  },
}

export function taxSavingsValue(id: string, p: PersonData): { low: number; high: number } | null {
  switch (id) {
    // What the allowance saves at the basic rate; nothing if there is no tax to save
    case 'blind_persons_allowance':
      return { low: 0, high: Math.round(tax.blind_persons_allowance * 0.2) }
    case 'married_couples_allowance':
      return { low: surelyOver(p, allowance * 2) ? tax.married_couples_saving_min : 0, high: tax.married_couples_saving_max }
    // Basic rate relief added to what a non-earner pays in
    case 'pension_tax_relief':
      return working(p) ? null : { low: 0, high: Math.round(tax.pension_non_earner_pay_in * 0.25) }
    case 'lifetime_isa':
      return { low: 0, high: tax.lisa_bonus_max }
    case 'help_to_save':
      return { low: 0, high: tax.help_to_save_bonus }
    case 'help_to_buy_isa':
      return { low: 0, high: tax.help_to_buy_max }
    default:
      return null
  }
}
