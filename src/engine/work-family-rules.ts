/**
 * Pay and benefits that follow from work, sickness, a new child or old age.
 * Checked against GOV.UK on 3 December 2026; the pages are the ones each entry
 * links to.
 */
import type { PersonData } from '../types/person.ts'
import type { ConfidenceTier } from '../types/entitlements.ts'
import benefitRates from '../data/benefit-rates.json'
import { incomeLimits, isCouple, hasIncomeFigure } from './universal-credit.ts'
import { pensionAgeStatus } from './state-pension-age.ts'

const { statutory_pay: pay, contributory_benefits: contributory, older_pensions: pension } = benefitRates.rates

type Verdict = ConfidenceTier | null

const age = (p: PersonData) => p.age ?? 30
const offSick = (p: PersonData) => p.details?.job_which === 'sick' || p.details?.job_which === 'both'
const lostJob = (p: PersonData) => Boolean(p.recently_redundant) || p.details?.job_which === 'lost' || p.details?.job_which === 'both'
const working = (p: PersonData) => p.employment_status === 'employed' || p.employment_status === 'self_employed'
const adultUnderPensionAge = (p: PersonData, from: number) => age(p) >= from && pensionAgeStatus(age(p)) !== 'over'

/** Statutory pay needs average earnings over a floor. A couple's figure may be mostly the other's */
function earnsEnoughForStatutoryPay(p: PersonData): boolean {
  return !hasIncomeFigure(p) || incomeLimits(p)[1] / 52 >= pay.lower_earnings_limit
}

const gaveBirth = (p: PersonData) => Boolean(p.is_pregnant) || (p.details?.who_birth === 'me' && p.children.some((c) => c.age === 0))
const partnerBirth = (p: PersonData) => p.details?.who_birth === 'partner'
const adopting = (p: PersonData) => p.details?.who_birth === 'adopting'
/** In work as an employee now, or may have been when the leave began */
const employee = (p: PersonData) => p.employment_status === 'employed' && earnsEnoughForStatutoryPay(p)

export const WORK_FAMILY_RULES: Record<string, (p: PersonData) => Verdict> = {
  state_pension: (p) => (p.age !== undefined && pensionAgeStatus(p.age) !== 'under' ? 'worth_checking' : null),

  // Turns on how much basic State Pension someone gets, which household income can't tell us
  over_80_pension: (p) => (age(p) >= 80 ? 'worth_checking' : null),

  statutory_sick_pay: (p) => {
    if (p.employment_status === 'employed' && offSick(p) && !p.recently_redundant) return 'likely'
    return p.employment_status === 'sick_disabled' && p.details?.job_which === 'sick' ? 'worth_checking' : null
  },

  new_style_esa: (p) => {
    if (!adultUnderPensionAge(p, 16)) return null
    // The question asks about work as an employee; self-employed contributions count for this too
    if (p.details?.ni_recent === 'no') return p.employment_status === 'self_employed' && offSick(p) ? 'worth_checking' : null
    if (p.employment_status === 'sick_disabled') return p.details?.ni_recent === 'yes' ? 'possible' : 'worth_checking'
    // Can be claimed as sick pay runs out
    return offSick(p) ? 'worth_checking' : null
  },

  new_style_jsa: (p) => {
    if (p.employment_status !== 'unemployed' || !adultUnderPensionAge(p, 18) || p.details?.ni_recent === 'no') return null
    if (p.details?.ni_recent === 'yes') return 'possible'
    return lostJob(p) ? 'worth_checking' : null
  },

  statutory_redundancy_pay: (p) => {
    if (!lostJob(p) || p.employment_status === 'self_employed' || p.details?.job_length === 'under_2') return null
    return p.recently_redundant && p.details?.job_length === '2_plus' ? 'likely' : 'worth_checking'
  },

  insolvent_employer_claim: (p) => {
    if (!lostJob(p) || p.employment_status === 'self_employed') return null
    if (p.details?.employer_closed === 'yes') return 'likely'
    return p.details?.employer_closed === 'unsure' ? 'worth_checking' : null
  },

  statutory_maternity_pay: (p) => {
    if (!gaveBirth(p)) return null
    if (employee(p)) return 'possible'
    return p.details?.worked_recently === 'yes' && !working(p) ? 'worth_checking' : null
  },

  statutory_paternity_pay: (p) => {
    if (!employee(p)) return null
    if (partnerBirth(p)) return 'possible'
    // One adopter takes adoption pay and a partner can take paternity pay
    return adopting(p) && isCouple(p) ? 'worth_checking' : null
  },

  shared_parental_pay: (p) => ((gaveBirth(p) || partnerBirth(p) || adopting(p)) && isCouple(p) && employee(p) ? 'worth_checking' : null),

  statutory_adoption_pay: (p) => (adopting(p) && employee(p) ? 'worth_checking' : null),

  neonatal_care_pay: (p) => ((gaveBirth(p) || partnerBirth(p) || adopting(p)) && employee(p) ? 'worth_checking' : null),

  parental_bereavement_pay: (p) =>
    p.is_bereaved && p.deceased_relationship === 'child' && employee(p) && (p.months_since_bereavement ?? 0) <= 13 ? 'worth_checking' : null,

  access_to_work: (p) =>
    age(p) >= 16 && working(p) && (p.has_disability_or_health_condition || p.mobility_difficulty) ? 'possible' : null,
}

/** 90% of weekly earnings for 6 weeks, then the lower of that and the flat rate for 33. A couple's earnings aren't split, so only the flat rate is used */
function statutoryParentPay(p: PersonData): { low: number; high: number } {
  const flat = pay.weekly
  if (!hasIncomeFigure(p) || isCouple(p)) return { low: 0, high: Math.round(39 * flat) }
  const total = (yearly: number) => {
    const share = (yearly / 52) * 0.9
    return Math.round(6 * share + 33 * Math.min(flat, share))
  }
  const [low, high] = incomeLimits(p)
  return { low: total(low), high: total(high) }
}

const weeks = (rate: number, n: number) => ({ low: 0, high: Math.round(rate * n) })

export function workFamilyValue(id: string, p: PersonData): { low: number; high: number } | null {
  switch (id) {
    case 'statutory_sick_pay':
      return weeks(pay.sick_weekly, 28)
    case 'new_style_jsa': {
      const rate = age(p) < 25 ? contributory.under_25_weekly : contributory.standard_weekly
      return weeks(rate, 26)
    }
    case 'new_style_esa': {
      const rate = age(p) < 25 ? contributory.under_25_weekly : contributory.standard_weekly
      return { low: Math.round(rate * 52), high: Math.round(contributory.esa_support_weekly * 52) }
    }
    case 'over_80_pension':
      return weeks(pension.over_80_weekly, 52)
    case 'statutory_maternity_pay':
    case 'statutory_adoption_pay':
      return statutoryParentPay(p)
    case 'statutory_paternity_pay':
    case 'parental_bereavement_pay':
      return weeks(pay.weekly, 2)
    default:
      return null
  }
}
