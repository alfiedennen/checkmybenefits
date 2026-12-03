import { describe, it, expect } from 'vitest'
import { checkEligibility } from '../../src/engine/eligibility-rules.ts'
import { resolveConflicts } from '../../src/engine/conflict-resolver.ts'
import { studentClaim, isCouncilTaxExemptStudent } from '../../src/engine/students.ts'
import { nextFollowUp, readFollowUpAnswer } from '../../src/engine/follow-ups.ts'
import { extractFromMessage } from '../../src/services/message-extractor.ts'
import entitlements from '../../src/data/entitlements.json'
import { createEmptyPerson, type PersonData } from '../../src/types/person.ts'
import type { EntitlementDefinition } from '../../src/types/entitlements.ts'

const person = (data: Partial<PersonData>): PersonData => ({ ...createEmptyPerson(), nation: 'england', housing_tenure: 'rent_private', relationship_status: 'single', ...data })
const result = (id: string, data: Partial<PersonData>) =>
  checkEligibility((entitlements.entitlements as unknown as EntitlementDefinition[]).filter((e) => e.id === id), person(data), [])[0]
const child = (age: number, in_education = age >= 4 && age <= 18) => ({ age, has_additional_needs: false, disability_benefit: 'none' as const, in_education })

describe('benefits their answers rule out', () => {
  it('Bereavement Support Payment stops at State Pension age', () => {
    expect(result('bereavement_support_payment', { age: 78, relationship_status: 'widowed' })).toBeUndefined()
    expect(result('bereavement_support_payment', { age: 50, relationship_status: 'widowed' })).toBeDefined()
  })

  it('Child Benefit stops when children have grown up', () => {
    expect(result('child_benefit', { age: 53, children: [child(24, false)] })).toBeUndefined()
    expect(result('child_benefit', { age: 53, children: [child(22, false), child(17)] })).toBeDefined()
  })

  it('Warm Home Discount needs a qualifying benefit in England', () => {
    expect(result('warm_home_discount', { age: 72, employment_status: 'retired', gross_annual_income: 45000, income_band: 'under_50270' })).toBeUndefined()
    expect(result('warm_home_discount', { age: 72, claimed_benefits: ['pension_credit'] })?.confidence).toBe('likely')
  })

  it('Warm Home Discount is not offered in Northern Ireland', () => {
    expect(result('warm_home_discount', { nation: 'northern_ireland', age: 40, claimed_benefits: ['universal_credit'] })).toBeUndefined()
  })

  it('a couple on £43,000 cannot count on Council Tax Support', () => {
    expect(result('council_tax_support_working_age', { age: 29, relationship_status: 'couple_cohabiting', gross_annual_income: 43000, income_band: 'under_50270' })?.confidence).toBe('worth_checking')
  })

  it('voluntary National Insurance is not for people already building a record', () => {
    expect(result('ni_voluntary_contributions', { age: 52, employment_status: 'unemployed', claimed_benefits: ['universal_credit'] })).toBeUndefined()
    expect(result('ni_voluntary_contributions', { age: 53, employment_status: 'employed', gross_annual_income: 21000 })).toBeUndefined()
    expect(result('ni_voluntary_contributions', { age: 55, employment_status: 'self_employed', gross_annual_income: 40000 })).toBeDefined()
  })

  it('a parent’s Pension Credit is not weighed against their carer’s Universal Credit', () => {
    const edge = [{ between: ['pension_credit', 'universal_credit'] as [string, string], resolution: 'x' }]
    const ids = new Set(['pension_credit', 'universal_credit'])
    expect(resolveConflicts(ids, edge as never, person({ age: 48, cared_for_person: { relationship: 'parent', age: 80, disability_benefit: 'none', needs_help_daily_living: true } }))).toEqual([])
  })
})

describe('a couple who both study', () => {
  const said = "I'm 24 and studying full time at university. My partner is a full time student too."
  const both: Partial<PersonData> = { age: 24, employment_status: 'student', study: 'full_time_advanced', relationship_status: 'couple_cohabiting', claims_confirmed: true, income_band: 'under_7400', gross_annual_income: 3000 }

  it('hears that the partner studies too', () => {
    expect(extractFromMessage(said).partner_study).toBe('full_time')
    expect(extractFromMessage("We're both full time students at university").partner_study).toBe('full_time_advanced')
    expect(extractFromMessage('My partner is a part time student').partner_study).toBe('not_studying')
    expect(extractFromMessage('My partner has a student loan').partner_study).toBeUndefined()
    expect(extractFromMessage('My daughter is a full time student').partner_study).toBeUndefined()
  })

  it('asks about the partner when it matters', () => {
    expect(nextFollowUp(person(both), new Set())?.id).toBe('partner_study')
    expect(readFollowUpAnswer('partner_study', 'No', person(both))).toEqual({ partner_study: 'not_studying' })
    expect(readFollowUpAnswer('partner_study', 'Yes, at university or higher', person(both))).toEqual({ partner_study: 'full_time_advanced' })
  })

  it('rules out council tax help and Universal Credit', () => {
    const couple = person({ ...both, partner_study: 'full_time_advanced' })
    expect(isCouncilTaxExemptStudent(couple)).toBe(true)
    expect(studentClaim(couple)).toBe('cannot')
  })

  it('keeps both open where the partner does not study', () => {
    const couple = person({ ...both, partner_study: 'not_studying' })
    expect(isCouncilTaxExemptStudent(couple)).toBe(false)
    expect(studentClaim(couple)).toBe('depends')
  })
})

describe('a death some time ago', () => {
  const widowed: Partial<PersonData> = { age: 55, is_bereaved: true, deceased_relationship: 'partner', relationship_status: 'widowed', income_band: 'under_12570' }

  it('hears how long ago', () => {
    expect(extractFromMessage('My wife passed away two years ago').months_since_bereavement).toBe(24)
    expect(extractFromMessage('My husband died 3 months ago').months_since_bereavement).toBe(3)
    expect(extractFromMessage('My husband died last month. I retired two years ago').months_since_bereavement).toBeUndefined()
  })

  it('stops offering what has to be claimed soon after', () => {
    expect(result('funeral_expenses_payment', { ...widowed, months_since_bereavement: 24 })).toBeUndefined()
    expect(result('bereavement_support_payment', { ...widowed, months_since_bereavement: 24 })).toBeUndefined()
    expect(result('bereavement_support_payment', { ...widowed, months_since_bereavement: 12 })).toBeDefined()
    expect(result('funeral_expenses_payment', { ...widowed, months_since_bereavement: 3 })).toBeDefined()
  })
})
