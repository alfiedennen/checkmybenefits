import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { buildBundle } from '../../src/engine/bundle-builder.ts'
import { viewOf, valueText } from '../../src/engine/result-view.ts'
import { extractClaimedBenefits } from '../../src/services/claimed-benefits.ts'
import { followUpFor, readFollowUpAnswer } from '../../src/engine/follow-ups.ts'
import { createEmptyPerson, type PersonData } from '../../src/types/person.ts'
import benefitRates from '../../src/data/benefit-rates.json'
import { formatRate } from '../../src/utils/fill-rate-placeholders.ts'

beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-03T12:00:00Z') }) })
afterAll(() => { vi.useRealTimers() })

const NEW = ['state_pension', 'over_80_pension', 'statutory_sick_pay', 'new_style_esa', 'new_style_jsa', 'statutory_redundancy_pay', 'insolvent_employer_claim', 'statutory_maternity_pay', 'statutory_paternity_pay', 'shared_parental_pay', 'statutory_adoption_pay', 'neonatal_care_pay', 'parental_bereavement_pay', 'access_to_work']

async function offered(over: Partial<PersonData>) {
  const bundle = await buildBundle({ ...createEmptyPerson(), nation: 'england', relationship_status: 'single', housing_tenure: 'rent_social', ...over }, [])
  const view = viewOf(bundle)
  const all = [...view.rows, ...view.rights].map((r) => r.entitlement)
  return { bundle, all, ids: all.map((e) => e.id).filter((id) => NEW.includes(id)).sort() }
}

const worker = { age: 35, employment_status: 'employed' as const, gross_annual_income: 26000, income_band: 'under_50270' as const }

describe('work, sickness, family pay and pensions', () => {
  it('offers none of them to someone in work with nothing going on', async () => {
    expect((await offered(worker)).ids).toEqual([])
  })

  it('someone made redundant after years in the job', async () => {
    const { ids } = await offered({ age: 45, employment_status: 'unemployed', recently_redundant: true, gross_annual_income: 0, income_band: 'under_7400', details: { ni_recent: 'yes', job_length: '2_plus', employer_closed: 'yes' } })
    expect(ids).toEqual(['insolvent_employer_claim', 'new_style_jsa', 'statutory_redundancy_pay'])
  })

  it('a short job and no National Insurance rule them out', async () => {
    const { ids } = await offered({ age: 22, employment_status: 'unemployed', recently_redundant: true, gross_annual_income: 0, income_band: 'under_7400', details: { ni_recent: 'no', job_length: 'under_2', employer_closed: 'no' } })
    expect(ids).toEqual([])
  })

  it('an employee off sick', async () => {
    const { ids, all } = await offered({ ...worker, has_disability_or_health_condition: true, details: { job_which: 'sick', ni_recent: 'yes' } })
    expect(ids).toEqual(['access_to_work', 'new_style_esa', 'statutory_sick_pay'])
    expect(valueText(all.find((e) => e.id === 'statutory_sick_pay')!)).toBe(`up to ${formatRate(Math.round(benefitRates.rates.statutory_pay.sick_weekly * 28))} over up to 28 weeks`)
  })

  it('a pregnant employee gets maternity pay, not the partner’s', async () => {
    const { ids, all } = await offered({ ...worker, is_pregnant: true, details: { who_birth: 'me' } })
    expect(ids).toEqual(['neonatal_care_pay', 'statutory_maternity_pay'])
    // 6 weeks at 90% of average weekly pay (26,000 / 52 = £500), then 33 at the flat rate
    const { weekly } = benefitRates.rates.statutory_pay
    const expected = Math.round(6 * 0.9 * (worker.gross_annual_income / 52) + 33 * weekly)
    expect(all.find((e) => e.id === 'statutory_maternity_pay')!.estimated_annual_value.high).toBe(expected)
  })

  it('a partner expecting gets paternity pay', async () => {
    const { ids } = await offered({ ...worker, relationship_status: 'couple_cohabiting', is_pregnant: false, expecting_first_child: true, details: { who_birth: 'partner' } })
    expect(ids).toEqual(['neonatal_care_pay', 'shared_parental_pay', 'statutory_paternity_pay'])
  })

  it('earnings under the floor give no statutory pay', async () => {
    const { ids } = await offered({ ...worker, gross_annual_income: 5000, income_band: 'under_7400', is_pregnant: true })
    expect(ids).toEqual([])
  })

  it('an older person is told about the State Pension unless they get it', async () => {
    const old = { age: 83, employment_status: 'retired' as const, gross_annual_income: 4000, income_band: 'under_7400' as const }
    expect((await offered(old)).ids).toEqual(['over_80_pension', 'state_pension'])
    expect((await offered({ ...old, claimed_benefits: ['state_pension'] })).ids).toEqual(['over_80_pension'])
  })

  it('does not add them to the regular total twice over', async () => {
    const { bundle } = await offered({ age: 40, employment_status: 'sick_disabled', gross_annual_income: 0, income_band: 'under_7400', has_disability_or_health_condition: true, details: { ni_recent: 'yes' } })
    const esa = viewOf(bundle).rows.find((r) => r.entitlement.id === 'new_style_esa')!.entitlement
    expect(esa.in_total).toBe(false)
  })

  it('offers maternity pay in Northern Ireland, but not neonatal care pay, which it does not have', async () => {
    expect((await offered({ ...worker, nation: 'northern_ireland', is_pregnant: true })).ids).toEqual(['statutory_maternity_pay'])
  })

  it('hears that a State Pension is already paid, but not talk of pension age', () => {
    expect(extractClaimedBenefits('I get my state pension and that is it')).toEqual(['state_pension'])
    expect(extractClaimedBenefits('I am not at state pension age yet')).toEqual([])
  })
})

describe('asking a pensioner what they already get', () => {
  it('names the State Pension and hears the answer', () => {
    const person = { ...createEmptyPerson(), age: 72 }
    const question = followUpFor('existing_claims', person)
    expect(question.message).toContain('State Pension')
    for (const reply of question.quickReplies!.slice(1)) {
      expect(readFollowUpAnswer('existing_claims', reply.label, person).claimed_benefits?.length).toBeGreaterThan(0)
    }
    expect(readFollowUpAnswer('existing_claims', 'State Pension and Pension Credit', person).claimed_benefits?.sort()).toEqual(['pension_credit', 'state_pension'])
  })
})
