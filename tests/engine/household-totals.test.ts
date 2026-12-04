/**
 * Marked households: totals and lines worked out by hand from 2026-27 rules.
 * Universal Credit figures exclude help with rent and childcare costs.
 */
import { describe, it, expect } from 'vitest'
import { buildBundle } from '../../src/engine/bundle-builder.ts'
import { createEmptyPerson, type PersonData, type ChildData } from '../../src/types/person.ts'
import benefitRates from '../../src/data/benefit-rates.json'

const uc = benefitRates.rates.universal_credit

const child = (age: number): ChildData => ({ age, has_additional_needs: false, disability_benefit: 'none', in_education: age >= 4 })

async function run(facts: Partial<PersonData>) {
  const bundle = await buildBundle({ ...createEmptyPerson(), nation: 'england', ...facts }, [])
  const all = [
    ...bundle.gateway_entitlements,
    ...bundle.cascaded_entitlements.flatMap((g) => g.entitlements),
    ...bundle.independent_entitlements,
  ]
  const line = (id: string) => all.find((e) => e.id === id)
  return { total: bundle.total_estimated_annual_value, line, excludesRent: bundle.excludes_rent }
}

const married = 'couple_married' as const

describe('Universal Credit', () => {
  it('is the full allowances when nobody earns: lone parent of two', async () => {
    // (single allowance + subsequent child element x 2) x 12; both born after April 2017
    const full = Math.round((uc.standard_allowance_single_25_plus_monthly + uc.child_element_subsequent_monthly * 2) * 12)
    const { line } = await run({ age: 31, relationship_status: 'separated', employment_status: 'unemployed', income_band: 'under_7400', gross_annual_income: 0, children: [child(3), child(7)], housing_tenure: 'living_with_family' })
    expect(line('universal_credit')?.estimated_annual_value).toEqual({ low: full, high: full })
  })

  it('falls by 55p for each pound of take-home pay above the work allowance', async () => {
    // Allowances = single + one child element; take-home 8,000/12 = 666.67; taper x (take-home - work allowance)
    const allowances = uc.standard_allowance_single_25_plus_monthly + uc.child_element_subsequent_monthly
    const reduction = uc.earnings_taper * (8000 / 12 - uc.work_allowance_with_housing_monthly)
    const { line } = await run({ age: 34, relationship_status: 'single', employment_status: 'self_employed', income_band: 'under_12570', gross_annual_income: 8000, children: [child(6)], housing_tenure: 'rent_private' })
    expect(line('universal_credit')?.estimated_annual_value.high).toBe(Math.round((allowances - reduction) * 12))
    // The bottom of the range assumes the minimum income floor
    expect(line('universal_credit')!.estimated_annual_value.low).toBeLessThan(3000)
  })

  it('is worth far less to a working couple than the allowances alone', async () => {
    const { line } = await run({ age: 35, relationship_status: married, employment_status: 'employed', income_band: 'under_50270', gross_annual_income: 28000, children: [child(4), child(10)], housing_tenure: 'rent_private' })
    const allowances = (uc.standard_allowance_couple_25_plus_monthly + uc.child_element_subsequent_monthly * 2) * 12
    expect(line('universal_credit')!.estimated_annual_value.high).toBeLessThan(allowances / 2)
  })

  it('has Carer’s Allowance taken off it', async () => {
    const household: Partial<PersonData> = { age: 45, relationship_status: married, employment_status: 'unemployed', income_band: 'under_16000', gross_annual_income: 14000, children: [child(7), child(10)], housing_tenure: 'rent_social' }
    const high = async (facts: Partial<PersonData>) => (await run(facts)).line('universal_credit')!.estimated_annual_value.high
    // The carer element is added, and the whole of Carer's Allowance taken off
    const difference = (uc.carer_element_monthly * 12) - benefitRates.rates.carers_allowance.weekly * 52
    expect(await high({ ...household, is_carer: true, carer_hours_per_week: 40 }) - await high(household)).toBeCloseTo(difference, -1)
  })
})

describe('rules the independent review caught', () => {
  it('holds back Carer’s Allowance until the person cared for gets a qualifying benefit', async () => {
    const { line } = await run({ age: 45, relationship_status: married, employment_status: 'unemployed', income_band: 'under_16000', gross_annual_income: 14000, children: [child(7), child(10)], is_carer: true, carer_hours_per_week: 40, cared_for_person: { relationship: 'parent', age: 82, disability_benefit: 'none', needs_help_daily_living: true }, housing_tenure: 'rent_social' })
    expect(line('carers_allowance')?.in_total).toBe(false)
    // 666.97 + 303.94 x 2 + 47.94, less 55% of take-home above 427
    expect(line('universal_credit')!.estimated_annual_value.high).toBeGreaterThan(11000)
  })

  it('does not count childcare hours for a child who is probably in school', async () => {
    const { line } = await run({ age: 35, relationship_status: married, employment_status: 'employed', income_band: 'under_50270', gross_annual_income: 28000, children: [child(4), child(10)], housing_tenure: 'rent_private' })
    expect(line('free_childcare_30hrs')?.in_total).toBe(false)
    expect(line('social_tariff_broadband')).toBeDefined()
    expect(line('warm_home_discount')).toBeDefined()
  })

  it('gives a Welsh grant only through means-tested school meals, and counts the energy payment once', async () => {
    const { line } = await run({ nation: 'wales', age: 30, relationship_status: 'single', employment_status: 'employed', income_band: 'under_12570', gross_annual_income: 8000, children: [child(4)], housing_tenure: 'rent_private' })
    expect(line('school_essentials_grant_wales')).toBeUndefined()
    expect(line('welsh_government_fuel_support')?.value_type).toBe('one_off')
    expect(line('childcare_offer_wales')?.in_total).toBe(false)
  })

  it('applies the benefit cap to a large family with nobody working', async () => {
    const { line } = await run({ age: 35, relationship_status: married, employment_status: 'unemployed', income_band: 'under_7400', gross_annual_income: 0, children: [child(2), child(3), child(5), child(7), child(8)], postcode: 'BD1 1HU', housing_tenure: 'rent_social' })
    expect(line('universal_credit')!.estimated_annual_value.high).toBeLessThan(uc.benefit_cap_family_monthly * 12)
  })

  it('does not offer Tax-Free Childcare to someone already on Universal Credit', async () => {
    const { line } = await run({ age: 35, relationship_status: 'single', employment_status: 'employed', income_band: 'under_25000', gross_annual_income: 18000, children: [child(3)], claimed_benefits: ['universal_credit'] })
    expect(line('tax_free_childcare')?.in_total).toBe(false)
  })
})

describe('rules the re-mark caught', () => {
  const lone = { age: 34, relationship_status: 'single' as const, housing_tenure: 'rent_private' as const }

  it('applies the self-employed income floor even with a reported health condition', async () => {
    const { line } = await run({ ...lone, employment_status: 'self_employed', income_band: 'under_12570', gross_annual_income: 8000, children: [child(6)], has_disability_or_health_condition: true })
    expect(line('universal_credit')!.estimated_annual_value.low).toBeLessThan(3000)
  })

  it('keeps the carer element for someone already getting Carer’s Allowance', async () => {
    const { line } = await run({ ...lone, employment_status: 'unemployed', income_band: 'under_7400', gross_annual_income: 0, is_carer: true, carer_hours_per_week: 40, cared_for_person: { relationship: 'parent', age: 82, disability_benefit: 'none', needs_help_daily_living: true }, claimed_benefits: ['carers_allowance'] })
    expect(line('universal_credit')!.estimated_annual_value.high).toBeGreaterThan(3000)
  })

  it('uses the London cap in outer London', async () => {
    const family: Partial<PersonData> = { ...lone, relationship_status: married, employment_status: 'unemployed', income_band: 'under_7400', gross_annual_income: 0, children: [child(2), child(3), child(5), child(7), child(8)] }
    const outer = await run({ ...family, postcode: 'CR0 1AA' })
    const north = await run({ ...family, postcode: 'BD1 1HU' })
    expect(outer.line('universal_credit')!.estimated_annual_value.high).toBeGreaterThan(north.line('universal_credit')!.estimated_annual_value.high)
  })

  it('does not offer Pension Credit to a couple well over the limit on a band alone', async () => {
    const { line } = await run({ age: 74, relationship_status: married, employment_status: 'retired', income_band: 'under_50270', housing_tenure: 'own_outright' })
    expect(line('pension_credit')).toBeUndefined()
  })

  it('keeps Pension Credit out of the total when we cannot show it is worth anything', async () => {
    const pensioners = { age: 74, relationship_status: married, employment_status: 'retired' as const, housing_tenure: 'own_outright' as const }
    const noFigure = await run(pensioners)
    expect(noFigure.line('pension_credit')?.in_total).toBe(false)
    const justOver = await run({ ...pensioners, income_band: 'under_25000', gross_annual_income: 20000 })
    expect(justOver.line('social_tariff_broadband')).toBeUndefined()
    expect(justOver.line('marriage_allowance')?.in_total).not.toBe(false)
  })

  it('does not count school meals every child of that age gets', async () => {
    const { line } = await run({ ...lone, employment_status: 'unemployed', income_band: 'under_7400', gross_annual_income: 0, children: [child(5)] })
    expect(line('free_school_meals')?.in_total).toBe(false)
  })
})

describe('household totals', () => {
  it('warns that rent help is left out only when Universal Credit is newly suggested', async () => {
    const renter = { age: 52, relationship_status: 'single' as const, employment_status: 'unemployed' as const, income_band: 'under_7400' as const, gross_annual_income: 0, housing_tenure: 'rent_private' as const }
    expect((await run(renter)).excludesRent).toBe(true)
    expect((await run({ ...renter, claimed_benefits: ['universal_credit'] })).excludesRent).toBeUndefined()
    expect((await run({ ...renter, claimed_benefits: ['housing_benefit_legacy'] })).excludesRent).toBeUndefined()
    expect((await run({ ...renter, housing_tenure: 'mortgage' })).excludesRent).toBeUndefined()
  })

  it('stays modest for a working couple expecting a first baby', async () => {
    const { total, line } = await run({ age: 30, relationship_status: married, employment_status: 'employed', income_band: 'under_25000', gross_annual_income: 22000, is_pregnant: true, expecting_first_child: true, housing_tenure: 'rent_private' })
    expect(total.high).toBeLessThan(4000)
    expect(line('healthy_start')).toBeUndefined()
  })

  it('offers an £85,000 family no means-tested help', async () => {
    const { total, line } = await run({ age: 40, relationship_status: married, employment_status: 'employed', income_band: 'under_100000', gross_annual_income: 85000, children: [child(2), child(8)], housing_tenure: 'mortgage' })
    for (const id of ['universal_credit', 'council_tax_support_working_age', 'free_school_meals', 'healthy_start', 'marriage_allowance'])
      expect(line(id), id).toBeUndefined()
    expect(total.low).toBe(0)
  })

  it('offers no household bill discounts to someone staying with family', async () => {
    const { line } = await run({ age: 31, relationship_status: 'separated', employment_status: 'unemployed', income_band: 'under_7400', gross_annual_income: 0, children: [child(3)], housing_tenure: 'living_with_family' })
    expect(line('council_tax_support_working_age')).toBeUndefined()
    expect(line('warm_home_discount')).toBeUndefined()
  })

  it('pays Scottish Child Payment per child, not as a range for any family size', async () => {
    const yearly = Math.round(benefitRates.rates.scottish_child_payment_weekly * 52) // one child
    const { line } = await run({ nation: 'scotland', age: 32, relationship_status: 'couple_cohabiting', employment_status: 'unemployed', income_band: 'under_12570', gross_annual_income: 10000, children: [child(0)], housing_tenure: 'rent_social' })
    expect(line('scottish_child_payment')?.estimated_annual_value).toEqual({ low: yearly, high: yearly })
  })

  it('keeps disability awards and childcare out of the bottom of the range', async () => {
    const { total, line } = await run({ age: 34, relationship_status: 'single', employment_status: 'self_employed', income_band: 'under_12570', gross_annual_income: 8000, children: [child(6)], housing_tenure: 'rent_private', has_disability_or_health_condition: true })
    expect(total.high - total.low).toBeGreaterThan(line('pip')!.estimated_annual_value.high - 1)
  })
})
