/**
 * The suite freezes "today" (src/test-setup.ts) so tests do not break on a calendar date.
 * That could also hide a crash when the year turns, so this file moves the clock forward and
 * checks the engine still builds results, hides closed entries and shows sensible numbers.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildBundle } from '../../src/engine/bundle-builder.ts'
import { createEmptyPerson, type PersonData } from '../../src/types/person.ts'
import data from '../../src/data/entitlements.json'

const child = (age: number) => ({ age, has_additional_needs: false, disability_benefit: 'none' as const, in_education: age >= 4 })

const households: Array<[string, Partial<PersonData>]> = [
  ['lone parent in England', { nation: 'england', age: 31, relationship_status: 'separated', employment_status: 'unemployed', income_band: 'under_7400', gross_annual_income: 0, children: [child(3), child(7)], housing_tenure: 'rent_social' }],
  ['pensioner in Scotland', { nation: 'scotland', age: 78, relationship_status: 'single', employment_status: 'retired', income_band: 'under_12570', gross_annual_income: 11000, housing_tenure: 'own_outright' }],
  ['student in Wales', { nation: 'wales', age: 20, employment_status: 'student', study: 'full_time_advanced', income_band: 'under_7400', housing_tenure: 'rent_private' }],
  ['carer in Northern Ireland', { nation: 'northern_ireland', postcode: 'BT7 1AA', age: 45, is_carer: true, carer_hours_per_week: 40, employment_status: 'employed', income_band: 'under_16000', gross_annual_income: 15000, housing_tenure: 'rent_private', details: { heating: 'oil' } }],
]

const dates = ['2027-04-01', '2027-04-06', '2027-09-01', '2028-01-01']

const closesAt = new Map((data.entitlements as Array<{ id: string; available_until?: string }>).map((e) => [e.id, e.available_until]))

afterEach(() => { vi.setSystemTime(new Date('2026-12-03T12:00:00Z')) })

describe.each(dates)('with today set to %s', (day) => {
  it.each(households)('%s still gets a sensible result', async (_name, facts) => {
    vi.setSystemTime(new Date(`${day}T12:00:00Z`))
    const bundle = await buildBundle({ ...createEmptyPerson(), ...facts } as PersonData, [])
    const shown = [...bundle.gateway_entitlements, ...bundle.independent_entitlements, ...bundle.cascaded_entitlements.flatMap((g) => g.entitlements)]
    expect(shown.length).toBeGreaterThan(0)

    for (const e of shown) {
      const until = closesAt.get(e.id)
      if (until) expect(until >= day, `${e.id} closed on ${until} but is shown on ${day}`).toBe(true)
      expect(Number.isFinite(e.estimated_annual_value.low), `${e.id} low`).toBe(true)
      expect(Number.isFinite(e.estimated_annual_value.high), `${e.id} high`).toBe(true)
    }
    for (const total of [bundle.total_estimated_annual_value.low, bundle.total_estimated_annual_value.high])
      expect(Number.isFinite(total)).toBe(true)
  })
})
