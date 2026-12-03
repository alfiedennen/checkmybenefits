import { describe, it, expect } from 'vitest'
import entitlementData from '../../src/data/entitlements.json'
import { amount, valueText, tagOf, viewOf, isGrouped } from '../../src/engine/result-view.ts'
import { buildBundle } from '../../src/engine/bundle-builder.ts'
import { createEmptyPerson } from '../../src/types/person.ts'
import type { EntitlementResult } from '../../src/types/entitlements.ts'

const entry = (o: Partial<EntitlementResult>): EntitlementResult => ({
  id: 'x', name: 'X', plain_description: '', estimated_annual_value: { low: 0, high: 0 }, confidence: 'likely',
  difficulty: 'easy', application_method: '', what_you_need: [], timeline: '', ...o,
})

const parent = {
  ...createEmptyPerson(), age: 27, nation: 'scotland' as const, relationship_status: 'single' as const, employment_status: 'employed' as const,
  gross_annual_income: 8000, income_band: 'under_12570' as const, housing_tenure: 'rent_private' as const, monthly_rent: 700, household_capital: 0,
  children: [0, 6].map((age) => ({ age, has_additional_needs: false, disability_benefit: 'none' as const, in_education: age > 4 })),
}

describe('how results are laid out', () => {
  it('every catalogue entry has a place', () => {
    expect(entitlementData.entitlements.map((e) => e.id).filter((id) => !isGrouped(id))).toEqual([])
  })

  it('a range never reads "up to £X – £Y"', () => {
    expect(amount(300, 750)).toBe('£300 to £750')
    expect(amount(0, 750)).toBe('up to £750')
    expect(amount(750, 750)).toBe('£750')
    expect(amount(0, 0)).toBe('')
    expect(valueText(entry({ estimated_annual_value: { low: 332, high: 1461 }, value_type: 'one_off' }))).toBe('£332 to £1,461 once')
  })

  it('warns of an entry closing within three months', () => {
    const today = new Date('2026-12-03')
    expect(tagOf(entry({ closes_on: '2026-12-31' }), today)).toBe('Closing soon')
    expect(tagOf(entry({ closes_on: '2027-06-30' }), today)).toBe('Likely')
    expect(tagOf(entry({ confidence: 'possible' }), today)).toBe('Worth checking')
  })

  it('puts what opens other help first, and consumer rights apart', async () => {
    const view = viewOf(await buildBundle(parent, ['new_baby']))
    expect(view.first[0].entitlement.id).toBe('universal_credit')
    expect(view.first.length).toBe(3)
    for (const r of view.first) expect(r.after).toBeUndefined()
    expect(view.rows.some((r) => r.group === 'rights')).toBe(false)
    expect(view.counts.Likely + view.counts['Worth checking'] + view.counts['Closing soon']).toBe(view.rows.length)
  })
})
