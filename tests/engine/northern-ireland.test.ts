import { describe, expect, it } from 'vitest'
import { buildBundle } from '../../src/engine/bundle-builder.ts'
import { createEmptyPerson, type PersonData } from '../../src/types/person.ts'
import { topicQuestion } from '../../src/engine/topics.ts'
import { rentAreasFor } from '../../src/services/rent-areas.ts'
import data from '../../src/data/entitlements.json'
import benefitRates from '../../src/data/benefit-rates.json'
import { formatRate } from '../../src/utils/fill-rate-placeholders.ts'

const ni = (over: Partial<PersonData>): PersonData => ({
  ...createEmptyPerson(), nation: 'northern_ireland', postcode: 'BT7 1AA', age: 34,
  relationship_status: 'single', housing_tenure: 'rent_private', income_band: 'under_16000', ...over,
})
async function results(person: PersonData) {
  const bundle = await buildBundle(person, [])
  return [...bundle.gateway_entitlements, ...bundle.independent_entitlements, ...bundle.cascaded_entitlements.flatMap((g) => g.entitlements)]
}
const ids = async (person: PersonData) => (await results(person)).map((r) => r.id)
const child = (age: number) => ({ age, has_additional_needs: false, disability_benefit: 'none' as const, in_education: age >= 4 })

describe('Northern Ireland help stays in Northern Ireland', () => {
  const own = (data.entitlements as Array<{ id: string }>).map((e) => e.id).filter((id) => id.startsWith('nir_'))

  it('is never offered to the same household elsewhere', async () => {
    const home = { children: [child(2), child(9)], claimed_benefits: ['universal_credit'], topics: ['repairs', 'debt', 'study'] as PersonData['topics'], study: 'full_time_advanced' as const }
    expect(own.length).toBeGreaterThanOrEqual(29)
    // every Northern Ireland entry is limited to Northern Ireland
    const entries = data.entitlements as Array<{ id: string; available_in?: string[] }>
    for (const e of entries.filter((x) => x.id.startsWith('nir_')))
      expect(e.available_in, e.id).toEqual(['northern_ireland'])
    for (const nation of ['england', 'scotland', 'wales'] as const)
      expect((await ids(ni({ ...home, nation, postcode: 'LS1 4AP' }))).filter((id) => id.startsWith('nir_')), nation).toEqual([])
    expect((await ids(ni(home))).filter((id) => id.startsWith('nir_')).length).toBeGreaterThan(10)
  })

  it('offers help with rates to someone on Universal Credit, but not to someone living with family', async () => {
    const claimed = { claimed_benefits: ['universal_credit'] }
    expect(await ids(ni(claimed))).toContain('nir_rate_rebate')
    expect(await ids(ni({ ...claimed, housing_tenure: 'living_with_family' }))).not.toContain('nir_rate_rebate')
  })

  it('gives older people who live alone the rates allowance from 70', async () => {
    const older = { housing_tenure: 'own_outright' as const }
    expect(await ids(ni({ ...older, age: 72 }))).toContain('nir_lone_pensioner')
    expect(await ids(ni({ ...older, age: 68 }))).not.toContain('nir_lone_pensioner')
    expect(await ids(ni({ ...older, age: 72, relationship_status: 'couple_married' }))).not.toContain('nir_lone_pensioner')
  })

  it('offers oil support to an oil-heated home with a low income, and to no gas home', async () => {
    expect(await ids(ni({ details: { heating: 'oil' } }))).toContain('nir_heating_oil')
    expect(await ids(ni({ details: { heating: 'gas' }, topics: ['repairs'] }))).not.toContain('nir_heating_oil')
  })

  it('asks about adaptations, courses and sight', () => {
    const lines = (id: 'home_ticks' | 'course_ticks', over: Partial<PersonData>) => topicQuestion(id)!.ticks!(ni(over)).map((o) => o.id)
    expect(lines('home_ticks', { has_disability_or_health_condition: true })).toEqual(['adapted'])
    expect(lines('home_ticks', {})).toEqual([])
    expect(lines('course_ticks', { study: 'full_time_advanced' })).toEqual(['nhs', 'postgrad', 'medicine'])
  })
})

describe('rent in Northern Ireland', () => {
  it('finds the area from the postcode district and turns weekly limits into monthly ones', async () => {
    expect((await rentAreasFor('BT7 1AA'))[0]).toMatchObject({ name: 'Belfast' })
    expect((await rentAreasFor('BT47 2AB'))[0].name).toBe('North West')
    expect((await rentAreasFor('BT4'))[0].name).toBe('Belfast')
    expect((await rentAreasFor('BT99 9ZZ'))).toEqual([])
    expect((await rentAreasFor('BT7 1AA'))[0].monthly[1]).toBeCloseTo(benefitRates.rates.nir.rent_belfast_1 * 52 / 12, 1)
  })
})

describe('shared entries say what Northern Ireland says', () => {
  const find = async (person: PersonData, id: string) => (await results(person)).find((r) => r.id === id)

  it('uses the Northern Ireland redundancy limits', async () => {
    const found = await find(ni({ employment_status: 'unemployed', recently_redundant: true, details: { job_length: '2_plus' } }), 'statutory_redundancy_pay')
    expect(found?.plain_description).toContain(formatRate(benefitRates.rates.nir.redundancy_week_cap))
  })

  it('offers rates relief for students only when the home is theirs alone to count', async () => {
    const student = { employment_status: 'student' as const, study: 'full_time_advanced' as const }
    expect(await ids(ni(student))).toContain('council_tax_student')
    expect(await ids(ni({ ...student, housing_tenure: 'living_with_family' }))).not.toContain('council_tax_student')
  })

  it('offers none of the council tax discounts', async () => {
    const found = await ids(ni({ has_disability_or_health_condition: true, is_carer: true, children: [child(19)] }))
    for (const id of ['council_tax_severe_impairment', 'council_tax_live_in_carer', 'council_tax_young_adult', 'council_tax_single_person_discount']) expect(found, id).not.toContain(id)
  })
})

describe('help that England and Wales also have, in its Northern Ireland form', () => {
  it('offers the yLink card to a 22 year old who is not studying', async () => {
    expect(await ids(ni({ age: 22, employment_status: 'unemployed' }))).toContain('transport_help_16_19')
  })

  it('offers none of what Northern Ireland does not have', async () => {
    const everything = ni({ topics: ['debt', 'repairs', 'losing'], details: { bills: 'water' }, has_disability_or_health_condition: true, children: [child(7)], study: 'full_time_advanced', employment_status: 'student' })
    const found = await ids(everything)
    for (const id of ['breathing_space', 'water_social_tariff', 'water_meter_option', 'boiler_upgrade_scheme', 'section_117_aftercare', 'free_breakfast_clubs', 'nhs_learning_support_fund']) expect(found, id).not.toContain(id)
    expect(found).toContain('priority_services_water')
  })
})

describe('what the review found', () => {
  const find = async (person: PersonData, id: string) => (await results(person)).find((r) => r.id === id)

  it('offers no bus pass or Housing Benefit below the qualifying age', async () => {
    const disabled = await ids(ni({ age: 45, has_disability_or_health_condition: true, mobility_difficulty: true }))
    expect(disabled).not.toContain('concessionary_bus_travel')
    expect(await ids(ni({ age: 19, employment_status: 'unemployed', housing_tenure: 'homeless' }))).not.toContain('housing_benefit_legacy')
  })

  it('does not give school meals to a household whose savings rule out Universal Credit', async () => {
    const saver = { income_band: 'under_7400' as const, household_capital: 40000, children: [child(8)], housing_tenure: 'own_outright' as const }
    const found = await ids(ni(saver))
    for (const id of ['free_school_meals', 'nir_uniform_grant', 'nir_rate_rebate']) expect(found, id).not.toContain(id)
  })

  it('raises Rate Rebate with a working family who could get Universal Credit', async () => {
    const family = ni({ employment_status: 'employed', relationship_status: 'couple_married', income_band: 'under_25000', children: [child(4), child(7)] })
    expect(await ids(family)).toEqual(expect.arrayContaining(['universal_credit', 'nir_rate_rebate']))
  })

  it('speaks of rates to a student, never council tax', async () => {
    const found = await results(ni({ age: 20, employment_status: 'student', study: 'full_time_advanced' }))
    expect(JSON.stringify(found)).not.toMatch(/pays no council tax/i)
  })

  it('gives the Northern Ireland adaptations grant its own limits', async () => {
    const grant = await find(ni({ has_disability_or_health_condition: true, mobility_difficulty: true }), 'disabled_facilities_grant')
    expect(grant?.plain_description).toContain(formatRate(benefitRates.rates.nir.facilities_grant))
    expect(grant?.plain_description).not.toContain('council')
  })
})
