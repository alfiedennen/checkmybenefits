import { describe, expect, it } from 'vitest'
import { buildBundle } from '../../src/engine/bundle-builder.ts'
import { checkEligibility } from '../../src/engine/eligibility-rules.ts'
import { TAX_SAVINGS_RULES } from '../../src/engine/tax-savings-rules.ts'
import { HARM_SERVICE_RULES } from '../../src/engine/harm-service-rules.ts'
import { viewOf, valueText } from '../../src/engine/result-view.ts'
import type { PersonData } from '../../src/types/person.ts'
import type { EntitlementDefinition } from '../../src/types/entitlements.ts'
import data from '../../src/data/entitlements.json'
import benefitRates from '../../src/data/benefit-rates.json'
import { formatRate } from '../../src/utils/fill-rate-placeholders.ts'
import { topicQuestion } from '../../src/engine/topics.ts'

const NEW = [...Object.keys(TAX_SAVINGS_RULES), ...Object.keys(HARM_SERVICE_RULES)]
const entries = data.entitlements as unknown as EntitlementDefinition[]
const found = (p: Partial<PersonData>) =>
  checkEligibility(entries, { children: [], ...p } as PersonData, [])
    .filter((r) => NEW.includes(r.id))
    .map((r) => r.id)

describe('tax, savings, service and harm entries', () => {
  it('every rule has an entry', () => {
    const ids = new Set(entries.map((e) => e.id))
    expect(NEW.filter((id) => !ids.has(id))).toEqual([])
  })

  it('none are offered to someone who gave no reason', () => {
    expect(found({ age: 30, employment_status: 'employed', gross_annual_income: 24000, relationship_status: 'single', housing_tenure: 'rent_private', household_capital: 0 })).toEqual([])
  })

  it('offers work cost relief only to someone who paid tax and the costs', () => {
    const base = { age: 30, employment_status: 'employed' as const, relationship_status: 'single' as const, topics: ['tax'], details: { work_costs: 'yes' } }
    expect(found({ ...base, gross_annual_income: 30000 })).toContain('job_expenses_tax_relief')
    expect(found({ ...base, gross_annual_income: 9000 })).not.toContain('job_expenses_tax_relief')
    expect(found({ ...base, gross_annual_income: 30000, details: { work_costs: 'no' } })).not.toContain('job_expenses_tax_relief')
  })

  it('splits service injuries at April 2005', () => {
    const ids = (when: string) => found({ age: 60, details: { service_injury: 'yes', service_when: when } })
    expect(ids('before')).toEqual(['war_pension'])
    expect(ids('after')).toEqual(['armed_forces_compensation', 'armed_forces_independence_payment'])
    expect(ids('both')).toContain('war_pension')
    expect(found({ age: 60, details: { service_injury: 'no' } })).toEqual([])
  })

  it('lists compensation only for the harm named', () => {
    expect(found({ age: 50, details: { harm_kind: 'windrush' } })).toEqual(['windrush_compensation'])
    expect(found({ age: 50, details: { harm_kind: 'vaccine' } })).toEqual(['vaccine_damage_payment'])
  })

  it('never adds a lump sum into the yearly total', async () => {
    const bundle = await buildBundle({ age: 50, children: [], details: { harm_kind: 'vaccine' } } as unknown as PersonData, [])
    const row = viewOf(bundle).rows.find((r) => r.entitlement.id === 'vaccine_damage_payment')!
    expect(valueText(row.entitlement)).toBe(`up to ${formatRate(benefitRates.rates.harm_and_service.vaccine_payment)} once`)
    expect(row.entitlement.value_type).toBe('one_off')
  })

  it('gives the children’s funeral fund in England after a child’s death', () => {
    expect(found({ age: 35, is_bereaved: true, deceased_relationship: 'child', months_since_bereavement: 1 })).toContain('childrens_funeral_fund')
  })

  it('writes every figure out, with no placeholder left', async () => {
    const bundle = await buildBundle({ age: 93, relationship_status: 'couple_married', children: [], gross_annual_income: 20000, topics: ['tax'], details: { sight: 'yes' } } as unknown as PersonData, [])
    const text = JSON.stringify(bundle)
    expect(text).not.toContain('{rate:')
    expect(text).toContain(formatRate(benefitRates.rates.tax_reliefs.married_couples_saving_min))
    expect(text).toContain(formatRate(benefitRates.rates.tax_reliefs.blind_persons_allowance))
  })
})

describe('what the review of the new entries found', () => {
  const ids = (p: Partial<PersonData>) => checkEligibility(entries, { children: [], ...p } as PersonData, []).map((r) => r.id)
  const read = (id: string, text: string) => topicQuestion(id)!.read(text, { children: [] } as unknown as PersonData)

  it('tells adopting apart from someone else having a baby', () => {
    expect(read('who_birth', 'Someone else').details?.who_birth).toBe('other')
    expect(read('who_birth', 'My daughter, we may adopt').details?.who_birth).toBe('other')
    expect(read('who_birth', 'We are adopting or using a surrogate').details?.who_birth).toBe('adopting')
    const worker = { age: 35, relationship_status: 'couple_married' as const, employment_status: 'employed' as const, gross_annual_income: 40000 }
    expect(ids({ ...worker, details: { who_birth: 'other' } })).not.toContain('statutory_adoption_pay')
    expect(ids({ ...worker, details: { who_birth: 'adopting' } })).toEqual(expect.arrayContaining(['statutory_adoption_pay', 'statutory_paternity_pay', 'shared_parental_pay', 'neonatal_care_pay']))
  })

  it('keeps the funeral fund open for a death 3 to 6 months ago', () => {
    const months = read('death_when', '3 to 6 months ago').months_since_bereavement
    expect(ids({ age: 35, is_bereaved: true, deceased_relationship: 'child', months_since_bereavement: months })).toContain('childrens_funeral_fund')
  })

  it("offers no tax cut to a couple with no tax to pay, and offers Scots pension relief from the 21% band", () => {
    expect(ids({ age: 93, relationship_status: 'couple_married', income_band: 'under_12570' })).not.toContain('married_couples_allowance')
    const saver = { age: 40, relationship_status: 'single' as const, employment_status: 'employed' as const, gross_annual_income: 47000, details: { pension_saving: 'yes' } }
    expect(ids({ ...saver, nation: 'scotland' })).toContain('pension_tax_relief')
    expect(ids({ ...saver, nation: 'england' })).not.toContain('pension_tax_relief')
  })

  it('keeps ESA out of the bottom of the total', async () => {
    const bundle = await buildBundle({ age: 45, children: [], relationship_status: 'single', employment_status: 'sick_disabled', household_capital: 30000, income_band: 'under_7400', details: { ni_recent: 'yes' } } as unknown as PersonData, [])
    const esa = viewOf(bundle).rows.find((r) => r.entitlement.id === 'new_style_esa')!
    expect(esa).toBeDefined()
    expect(bundle.total_estimated_annual_value.low).toBeLessThan(esa.entitlement.estimated_annual_value.low)
  })

  it('gives parental pay as a range when only a band is known', async () => {
    const bundle = await buildBundle({ age: 30, children: [], is_pregnant: true, relationship_status: 'single', employment_status: 'employed', income_band: 'under_50270', details: { who_birth: 'me' } } as unknown as PersonData, [])
    const smp = viewOf(bundle).rows.find((r) => r.entitlement.id === 'statutory_maternity_pay')!.entitlement.estimated_annual_value
    expect(smp.high).toBeGreaterThan(smp.low)
  })
})
