import { describe, it, expect } from 'vitest'
import { isOpen } from '../../src/engine/bundle-builder.ts'
import { checkEligibility } from '../../src/engine/eligibility-rules.ts'
import { childrenWithFreeMeals } from '../../src/engine/school-meals.ts'
import entitlements from '../../src/data/entitlements.json'
import { createEmptyPerson, type PersonData } from '../../src/types/person.ts'
import type { EntitlementDefinition } from '../../src/types/entitlements.ts'

const all = entitlements.entitlements as unknown as EntitlementDefinition[]
/** As the results page does it: the nation filter, then the rules */
const offered = (data: Partial<PersonData> & { nation: NonNullable<PersonData['nation']> }) => {
  const person = { ...createEmptyPerson(), relationship_status: 'single' as const, ...data }
  return checkEligibility(all.filter((e) => !e.available_in || e.available_in.includes(data.nation)), person, []).map((r) => r.id)
}

const struggling: Partial<PersonData> = {
  age: 72, employment_status: 'retired', income_band: 'under_12570', gross_annual_income: 9000, housing_tenure: 'rent_social',
  needs_help_with_daily_living: true, has_disability_or_health_condition: true, is_bereaved: true, deceased_relationship: 'partner', on_water_meter: true,
}

describe('what each nation is offered', () => {
  it('Scotland gets its own payments and none of those they replaced', () => {
    const ids = offered({ ...struggling, nation: 'scotland' })
    for (const gone of ['pip', 'attendance_allowance', 'winter_fuel_payment', 'cold_weather_payment', 'concessionary_bus_travel', 'council_tax_reduction_full', 'court_fee_remission', 'watersure', 'funeral_expenses_payment']) {
      expect(ids).not.toContain(gone)
    }
    for (const own of ['pension_age_disability_payment', 'pension_age_winter_heating_payment', 'free_bus_travel_scotland', 'funeral_support_payment', 'council_tax_reduction_scotland']) {
      expect(ids).toContain(own)
    }
  })

  it('Northern Ireland has no council tax, Warm Home Discount or prescription charges', () => {
    const ids = offered({ ...struggling, nation: 'northern_ireland' })
    expect(ids.filter((id) => id.startsWith('council_tax'))).toEqual([])
    for (const gone of ['warm_home_discount', 'warm_homes_local_grant', 'watersure', 'prescription_prepayment_cert']) expect(ids).not.toContain(gone)
    for (const own of ['free_nhs_prescriptions', 'cold_weather_payment', 'funeral_expenses_payment', 'concessionary_bus_travel', 'attendance_allowance', 'winter_fuel_payment']) {
      expect(ids).toContain(own)
    }
  })

  it('Northern Ireland bus travel starts at 60', () => {
    expect(offered({ nation: 'northern_ireland', age: 61 })).toContain('concessionary_bus_travel')
    expect(offered({ nation: 'england', age: 61, employment_status: 'employed' })).not.toContain('concessionary_bus_travel')
  })

  it('Northern Ireland has no school meals for every infant', () => {
    const child = { age: 5, has_additional_needs: false, disability_benefit: 'none' as const, in_education: true }
    const working = { ...createEmptyPerson(), age: 35, relationship_status: 'single' as const, children: [child], gross_annual_income: 60000, income_band: 'under_60000' as const }
    expect(childrenWithFreeMeals({ ...working, nation: 'northern_ireland' })).toEqual([])
    expect(childrenWithFreeMeals({ ...working, nation: 'england' })).toHaveLength(1)
  })

  it('Wales gets one council tax reduction, not two', () => {
    const ids = offered({ nation: 'wales', age: 72, housing_tenure: 'rent_social', income_band: 'under_16000', gross_annual_income: 15000 })
    expect(ids.filter((id) => /^council_tax_(?:reduction|support)/.test(id))).toEqual(['council_tax_reduction_wales'])
  })
})

describe('entries with a closing date', () => {
  it('drop out the day after', () => {
    const vat = all.find((e) => e.id === 'energy_saving_vat_zero')!
    expect(isOpen(vat, '2027-03-31')).toBe(true)
    expect(isOpen(vat, '2027-04-01')).toBe(false)
  })
})

describe('corrected entries', () => {
  it('Young Carer Grant runs to 19', () => {
    expect(offered({ nation: 'scotland', age: 19, is_carer: true })).toContain('young_carer_grant')
    expect(offered({ nation: 'scotland', age: 20, is_carer: true })).not.toContain('young_carer_grant')
  })

  it('Help to Stay is a mortgage loan, not a home adaptation grant', () => {
    expect(offered({ nation: 'wales', age: 40, housing_tenure: 'mortgage', employment_status: 'unemployed' })).toContain('help_to_stay_wales')
    expect(offered({ nation: 'wales', age: 72, housing_tenure: 'rent_social', has_disability_or_health_condition: true })).not.toContain('help_to_stay_wales')
  })

  it('Scottish eye tests are for everyone', () => {
    expect(offered({ nation: 'scotland', age: 40, employment_status: 'employed', gross_annual_income: 40000 })).toContain('free_nhs_sight_tests')
  })
})
