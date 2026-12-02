import { describe, it, expect } from 'vitest'
import { buildBundle } from '../../src/engine/bundle-builder.ts'
import { createEmptyPerson, type PersonData, type ChildData } from '../../src/types/person.ts'

const child = (age: number): ChildData => ({ age, has_additional_needs: false, disability_benefit: 'none', in_education: age >= 4 })

async function run(facts: Partial<PersonData>) {
  const bundle = await buildBundle({ ...createEmptyPerson(), nation: 'england', ...facts }, [])
  const all = [
    ...bundle.gateway_entitlements,
    ...bundle.cascaded_entitlements.flatMap((g) => g.entitlements),
    ...bundle.independent_entitlements,
  ]
  const line = (id: string) => all.find((e) => e.id === id)
  return { bundle, all, line }
}

const carer: Partial<PersonData> = {
  age: 45, relationship_status: 'couple_married', employment_status: 'unemployed', income_band: 'under_16000',
  gross_annual_income: 14000, children: [child(7), child(10)], is_carer: true, carer_hours_per_week: 40,
  cared_for_person: { relationship: 'parent', age: 82, disability_benefit: 'none', needs_help_daily_living: true },
}

const expecting: Partial<PersonData> = {
  age: 30, relationship_status: 'couple_married', employment_status: 'employed', income_band: 'under_25000',
  gross_annual_income: 22000, is_pregnant: true, expecting_first_child: true,
}

describe('what goes into the total', () => {
  it("lists a cared-for parent's benefits without adding them to the carer's total", async () => {
    const { bundle, line, all } = await run(carer)
    expect(line('attendance_allowance')?.in_total).toBe(false)
    expect(line('pension_credit')?.in_total).toBe(false)
    const counted = all.filter((e) => (e.value_type ?? 'recurring') === 'recurring' && e.in_total !== false)
    expect(bundle.total_estimated_annual_value.high).toBe(Math.round(counted.reduce((s, e) => s + e.estimated_annual_value.high, 0)))
  })

  it('keeps them in when the person themselves is over pension age', async () => {
    const { line } = await run({ age: 80, relationship_status: 'single', employment_status: 'retired', income_band: 'under_12570', gross_annual_income: 9000, needs_help_with_daily_living: true })
    expect(line('attendance_allowance')?.in_total).not.toBe(false)
  })

  it('does not count help that waits for the baby', async () => {
    const { line } = await run(expecting)
    expect(line('child_benefit')?.in_total).toBe(false)
    expect(line('free_childcare_30hrs')?.in_total).toBe(false)
    expect(line('maternity_allowance')?.value_type).toBe('time_limited')
  })

  it('does not add the universal 15 hours on top of the 30, or Tax-Free Childcare on top of Universal Credit', async () => {
    const { line } = await run({ age: 35, relationship_status: 'couple_married', employment_status: 'employed', income_band: 'under_25000', gross_annual_income: 22000, children: [child(3)] })
    expect(line('free_childcare_15hrs_universal')?.in_total).toBe(false)
    expect(line('tax_free_childcare')?.in_total).toBe(false)
  })

  it('treats NHS charges help as only paid if needed', async () => {
    const { line } = await run({ ...carer, income_band: 'under_7400', gross_annual_income: 0 })
    expect(line('free_nhs_dental')?.value_type).toBe('conditional')
    expect(line('free_nhs_prescriptions')?.value_type).toBe('conditional')
  })
})
