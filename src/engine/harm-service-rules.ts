/**
 * Compensation for harm done by service, work, crime or public scandal, and help
 * after some deaths. Checked against GOV.UK on 3 December 2026; the pages are the
 * ones each entry links to. These turn on facts only a claim can settle, so they
 * are listed only for someone who has said which applies to them.
 */
import type { PersonData } from '../types/person.ts'
import type { ConfidenceTier } from '../types/entitlements.ts'
import benefitRates from '../data/benefit-rates.json'

const { harm_and_service: rates } = benefitRates.rates

type Verdict = ConfidenceTier | null

/** Injured or ill from service, in the period asked about. Unsure is worth a look */
function service(p: PersonData, period: 'before' | 'after'): Verdict {
  const injured = p.details?.service_injury
  if (injured !== 'yes' && injured !== 'unsure') return null
  const when = p.details?.service_when
  if (when && when !== period && when !== 'both') return null
  return injured === 'yes' && when ? 'possible' : 'worth_checking'
}

const harmed = (p: PersonData, ...kinds: string[]) => kinds.includes(p.details?.harm_kind ?? '')
const check = (applies: boolean): Verdict => (applies ? 'worth_checking' : null)

export const HARM_SERVICE_RULES: Record<string, (p: PersonData) => Verdict> = {
  armed_forces_compensation: (p) => service(p, 'after'),
  war_pension: (p) => service(p, 'before'),
  // Only for those already awarded the higher bands, which we don't ask about
  armed_forces_independence_payment: (p) => check(service(p, 'after') !== null),

  industrial_injuries_benefit: (p) => check(harmed(p, 'work')),
  dust_disease_lump_sum: (p) => check(harmed(p, 'work')),
  mesothelioma_payment: (p) => check(harmed(p, 'work')),

  criminal_injuries_compensation: (p) => (harmed(p, 'crime') ? 'possible' : check(harmed(p, 'abuse'))),
  overseas_terrorism_compensation: (p) => check(harmed(p, 'crime')),
  vaccine_damage_payment: (p) => check(harmed(p, 'vaccine')),
  infected_blood_compensation: (p) => (harmed(p, 'infected_blood') ? 'possible' : null),
  windrush_compensation: (p) => (harmed(p, 'windrush') ? 'possible' : null),

  horizon_convictions_redress: (p) => check(harmed(p, 'horizon')),
  capture_redress: (p) => check(harmed(p, 'horizon')),
  horizon_family_redress: (p) => check(harmed(p, 'horizon')),

  guardians_allowance: (p) => check(p.details?.care_link === 'kinship' && p.children.length > 0),

  childrens_funeral_fund: (p) =>
    p.is_bereaved && p.deceased_relationship === 'child' && (p.months_since_bereavement ?? 0) <= 6 && (p.age ?? 0) <= 70 ? 'possible' : null,
}

export function harmServiceValue(id: string, p: PersonData): { low: number; high: number } | null {
  switch (id) {
    case 'industrial_injuries_benefit':
      return { low: 0, high: Math.round(rates.iidb_max_weekly * 52) }
    case 'guardians_allowance':
      return { low: 0, high: Math.round(rates.guardians_weekly * 52 * Math.max(1, p.children.length)) }
    case 'vaccine_damage_payment':
      return { low: 0, high: rates.vaccine_payment }
    default:
      return null
  }
}
