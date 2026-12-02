import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { buildBundle } from '../../src/engine/bundle-builder.ts'
import { createEmptyPerson } from '../../src/types/person.ts'
import type { PersonData } from '../../src/types/person.ts'
import benefitRates from '../../src/data/benefit-rates.json'

const rates = benefitRates.rates

describe('2026-27 follow-ups', () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-02T00:00:00Z'))
  })
  afterAll(() => {
    vi.useRealTimers()
  })

  const person = (overrides: Partial<PersonData>): PersonData => ({
    ...createEmptyPerson(),
    relationship_status: 'single',
    housing_tenure: 'rent_social',
    ...overrides,
  })

  async function results(p: PersonData) {
    const bundle = await buildBundle(p, ['struggling_financially'])
    const all = [
      ...bundle.gateway_entitlements,
      ...bundle.independent_entitlements,
      ...bundle.cascaded_entitlements.flatMap(g => g.entitlements),
    ]
    return new Map(all.map(e => [e.id, e]))
  }

  describe('Pension Age Winter Heating Payment (Scotland)', () => {
    const pensioner = { nation: 'scotland' as const, employment_status: 'retired' as const, housing_tenure: 'own_outright' as const }

    it('is shown to a Scottish pensioner, with the under-80 amount', async () => {
      const r = await results(person({ ...pensioner, age: 72, income_band: 'under_25000', gross_annual_income: 18000 }))
      const payment = r.get('pension_age_winter_heating_payment')
      expect(payment?.confidence).toBe('likely')
      expect(payment?.estimated_annual_value.high).toBe(Math.round(rates.pension_age_winter_heating_payment_under_80))
      expect(payment?.plain_description).toContain('£211.15')
      expect(r.has('winter_fuel_payment')).toBe(false)
    })

    it('uses the higher amount at 80 and over', async () => {
      const r = await results(person({ ...pensioner, age: 83, income_band: 'under_25000', gross_annual_income: 18000 }))
      expect(r.get('pension_age_winter_heating_payment')?.estimated_annual_value.high)
        .toBe(Math.round(rates.pension_age_winter_heating_payment_80_plus))
    })

    it('is not shown to a single pensioner with income over £35,000', async () => {
      const r = await results(person({ ...pensioner, age: 72, income_band: 'under_50270', gross_annual_income: 42000 }))
      expect(r.has('pension_age_winter_heating_payment')).toBe(false)
    })

    it('is not shown outside Scotland or under pension age', async () => {
      const england = await results(person({ ...pensioner, nation: 'england', age: 72, income_band: 'under_25000', gross_annual_income: 18000 }))
      expect(england.has('pension_age_winter_heating_payment')).toBe(false)
      const young = await results(person({ ...pensioner, age: 50, employment_status: 'employed', income_band: 'under_25000', gross_annual_income: 18000 }))
      expect(young.has('pension_age_winter_heating_payment')).toBe(false)
    })
  })

  describe('Universal Credit health element', () => {
    const base = { nation: 'england' as const, age: 40, income_band: 'under_7400' as const, gross_annual_income: 0 }

    it('raises only the top of the estimate for someone too ill to work', async () => {
      const well = await results(person({ ...base, employment_status: 'unemployed' }))
      const ill = await results(person({ ...base, employment_status: 'sick_disabled', has_disability_or_health_condition: true }))
      const wellUc = well.get('universal_credit')!.estimated_annual_value
      const illUc = ill.get('universal_credit')!.estimated_annual_value
      expect(illUc.low).toBe(wellUc.low)
      expect(illUc.high - wellUc.high).toBe(
        Math.round((rates.universal_credit.standard_allowance_single_25_plus_monthly + rates.universal_credit.lcwra_element_new_claim_monthly) * 12) -
        Math.round(rates.universal_credit.standard_allowance_single_25_plus_monthly * 12),
      )
    })
  })

  describe('Welsh winter energy support', () => {
    const welsh = { nation: 'wales' as const, age: 45, employment_status: 'employed' as const, income_band: 'under_50270' as const, gross_annual_income: 40000 }

    it('is likely for a home in council tax bands A to D, whatever the income', async () => {
      const r = await results(person({ ...welsh, council_tax_band: 'C' }))
      expect(r.get('welsh_government_fuel_support')?.confidence).toBe('likely')
    })

    it('is not shown for a higher band home on a higher income', async () => {
      const r = await results(person({ ...welsh, council_tax_band: 'F' }))
      expect(r.has('welsh_government_fuel_support')).toBe(false)
    })

    it('is possible when the band is not known', async () => {
      const r = await results(person(welsh))
      expect(r.get('welsh_government_fuel_support')?.confidence).toBe('possible')
    })
  })

  describe('Welsh school grants', () => {
    const family = {
      nation: 'wales' as const, age: 35, employment_status: 'unemployed' as const, income_band: 'under_7400' as const, gross_annual_income: 0,
      children: [{ age: 8, has_additional_needs: false, disability_benefit: 'none' as const, in_education: true }],
    }

    it('does not count the Pupil Development Grant as money for the family', async () => {
      const r = await results(person(family))
      const pdg = r.get('pupil_development_grant_wales')
      if (pdg) expect(pdg.estimated_annual_value).toEqual({ low: 0, high: 0 })
    })

    it('describes the School Essentials Grant with the current amounts', async () => {
      const r = await results(person(family))
      expect(r.get('school_essentials_grant_wales')?.plain_description).toContain('£125')
      expect(r.get('school_essentials_grant_wales')?.plain_description).toContain('£200')
    })
  })
})
