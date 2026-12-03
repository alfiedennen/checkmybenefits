import { describe, it, expect } from 'vitest'
import { studentClaim } from '../../src/engine/students.ts'
import { nextFollowUp, readStudy } from '../../src/engine/follow-ups.ts'
import { extractFromMessage } from '../../src/services/message-extractor.ts'
import { buildBundle } from '../../src/engine/bundle-builder.ts'
import { createEmptyPerson, type PersonData, type ChildData } from '../../src/types/person.ts'

const child = (age: number): ChildData => ({ age, has_additional_needs: false, disability_benefit: 'none', in_education: age >= 4 })
const student: Partial<PersonData> = { age: 24, nation: 'england', relationship_status: 'single', employment_status: 'student', income_band: 'under_7400', gross_annual_income: 0, housing_tenure: 'rent_private', monthly_rent: 700, postcode: 'BA1 5LR', household_capital: 0, claims_confirmed: true }
const person = (over: Partial<PersonData> = {}): PersonData => ({ ...createEmptyPerson(), ...student, ...over })

async function run(over: Partial<PersonData>) {
  const bundle = await buildBundle(person(over), [])
  const all = [...bundle.gateway_entitlements, ...bundle.independent_entitlements, ...bundle.cascaded_entitlements.flatMap((g) => g.entitlements)]
  return { bundle, all, line: (id: string) => all.find((e) => e.id === id) }
}

describe('whether a student can claim Universal Credit', () => {
  it.each<[string, Partial<PersonData>, string]>([
    ['full time at university, single, no children', { study: 'full_time_advanced' }, 'cannot'],
    ['has a child', { study: 'full_time_advanced', children: [child(3)] }, 'can_claim'],
    ['studies part time', { study: 'part_time' }, 'can_claim'],
    ['lives with a partner', { study: 'full_time_advanced', relationship_status: 'couple_cohabiting' }, 'depends'],
    ['gets PIP', { study: 'full_time_advanced', claimed_benefits: ['pip'] }, 'depends'],
    ['is at college', { study: 'full_time_further', age: 19 }, 'depends'],
    ['has not said how they study', {}, 'depends'],
    ['already gets it', { study: 'full_time_advanced', claimed_benefits: ['universal_credit'] }, 'not_relevant'],
    ['is not a student', { employment_status: 'unemployed' }, 'not_relevant'],
  ])('someone who %s', (_who, over, claim) => {
    expect(studentClaim(person(over))).toBe(claim)
  })
})

describe('what a student is offered', () => {
  it('offers a full-time university student nothing that rests on Universal Credit or paying council tax', async () => {
    const r = await run({ study: 'full_time_advanced' })
    for (const id of ['universal_credit', 'warm_home_discount', 'council_tax_support_working_age', 'council_tax_single_person_discount', 'social_tariff_broadband', 'free_nhs_prescriptions', 'cold_weather_payment'])
      expect(r.line(id), id).toBeUndefined()
    expect(JSON.stringify(r.line('student_maintenance_loan'))).toContain('cannot usually get Universal Credit')
    expect(r.bundle.excludes_rent).toBeUndefined()
    expect(r.bundle.total_estimated_annual_value.high).toBeLessThan(1000)
  })

  it('keeps pregnancy help that needs no benefit', async () => {
    const r = await run({ study: 'full_time_advanced', is_pregnant: true })
    expect(r.line('free_nhs_prescriptions')).toBeDefined()
    expect(r.line('healthy_start')).toBeUndefined()
    expect(r.line('universal_credit')).toBeUndefined()
  })

  it('shows it as worth checking, outside the total, when it depends', async () => {
    const r = await run({ study: 'full_time_further' })
    expect(r.line('universal_credit')!.confidence).toBe('worth_checking')
    expect(r.line('universal_credit')!.in_total).toBe(false)
    expect(JSON.stringify(r.line('universal_credit'))).toContain('Full-time students usually cannot claim')
  })

  it('warns a student parent about the loan, and counts none of it as certain', async () => {
    const r = await run({ study: 'full_time_advanced', children: [child(3)] })
    expect(r.line('universal_credit')!.estimated_annual_value.low).toBe(0)
    expect(JSON.stringify(r.line('universal_credit'))).toContain('maintenance loan')
  })
})

describe('asking how someone studies', () => {
  it('asks before asking about rent', () => {
    expect(nextFollowUp(person({ monthly_rent: undefined }), new Set())?.id).toBe('study')
  })

  it('does not then ask a full-time university student for their rent', () => {
    expect(nextFollowUp(person({ monthly_rent: undefined, study: 'full_time_advanced' }), new Set(['study']))?.id).not.toBe('rent_amount')
  })

  it.each<[string, Partial<PersonData>]>([['has children', { children: [child(3)] }], ['has said', { study: 'part_time' }], ['is not a student', { employment_status: 'employed' }]])('does not ask someone who %s', (_who, over) => {
    expect(nextFollowUp(person(over), new Set())?.id).not.toBe('study')
  })

  it.each([['Full time at university or higher', 'full_time_advanced'], ['Full time at college or school', 'full_time_further'], ['Part time', 'part_time'], ['part time at uni', 'part_time'], ['full time', 'full_time'], ["I'm doing a masters", 'full_time_advanced']])('reads %s', (text, study) => {
    expect(readStudy(text)).toBe(study)
  })

  it('reads how someone studies only where it describes the course', () => {
    expect(extractFromMessage("I'm a full-time university student").study).toBe('full_time_advanced')
    expect(extractFromMessage("I'm a part time student").study).toBe('part_time')
    expect(extractFromMessage("I'm a student and I work part time").study).toBeUndefined()
    expect(extractFromMessage('I am a student with a full time job offer').study).toBeUndefined()
  })
})
