import { describe, expect, it } from 'vitest'
import { buildBundle } from '../../src/engine/bundle-builder.ts'
import { createEmptyPerson, type PersonData } from '../../src/types/person.ts'
import { topicQuestion } from '../../src/engine/topics.ts'
import data from '../../src/data/entitlements.json'
import benefitRates from '../../src/data/benefit-rates.json'
import { formatRate } from '../../src/utils/fill-rate-placeholders.ts'

const welsh = (over: Partial<PersonData>): PersonData => ({
  ...createEmptyPerson(), nation: 'wales', postcode: 'CF10 3NQ', age: 34,
  relationship_status: 'single', housing_tenure: 'rent_private', income_band: 'under_16000', ...over,
})

async function results(person: PersonData) {
  const bundle = await buildBundle(person, [])
  return [...bundle.gateway_entitlements, ...bundle.independent_entitlements, ...bundle.cascaded_entitlements.flatMap((g) => g.entitlements)]
}
const ids = async (person: PersonData) => (await results(person)).map((r) => r.id)
const child = (age: number, extra: Partial<PersonData['children'][number]> = {}) => ({ age, has_additional_needs: false, disability_benefit: 'none' as const, in_education: age >= 4, ...extra })
const student = { employment_status: 'student' as const, study: 'full_time_advanced' as const }

describe('Welsh help stays in Wales', () => {
  const own = (data.entitlements as Array<{ id: string }>).map((e) => e.id).filter((id) => id.startsWith('wales_'))

  it('is never offered to the same household in England', async () => {
    const home = { ...student, age: 20, is_carer: true, children: [child(2), child(9, { has_additional_needs: true })], claimed_benefits: ['universal_credit'], topics: ['repairs', 'buy', 'losing', 'debt'] as PersonData['topics'] }
    expect(own.length).toBeGreaterThan(25)
    expect((await ids(welsh({ ...home, nation: 'england', postcode: 'LS1 4AP' }))).filter((id) => id.startsWith('wales_'))).toEqual([])
    expect((await ids(welsh(home))).length).toBeGreaterThan(10)
  })

  it('gives a student the Welsh grant and childcare help', async () => {
    const found = await ids(welsh({ ...student, age: 24, children: [child(3)] }))
    expect(found).toEqual(expect.arrayContaining(['student_maintenance_loan', 'wales_maintenance_grant', 'wales_student_childcare_grant', 'wales_parents_learning']))
    expect(found).not.toContain('childcare_grant_students')
  })
})

describe('shared entries read as Welsh', () => {
  it('speaks of the Welsh bus age and home care cap', async () => {
    const found = await results(welsh({ age: 62, needs_help_with_daily_living: true, has_disability_or_health_condition: true }))
    expect(found.find((r) => r.id === 'concessionary_bus_travel')?.plain_description).toContain('60 or over')
    expect(found.find((r) => r.id === 'care_needs_assessment')?.plain_description).toContain(formatRate(benefitRates.rates.wales.home_care_cap))
  })

  it('puts no English charge against free NHS care', async () => {
    const found = await results(welsh({ claimed_benefits: ['universal_credit'], is_pregnant: true }))
    for (const r of found.filter((x) => /^free_nhs_|nhs_optical|maternity_exemption/.test(x.id))) expect(r.estimated_annual_value, r.id).toEqual({ low: 0, high: 0 })
  })
})

describe('Welsh rules', () => {
  it('offers funded childcare for a 2 year old in any area', async () => {
    expect(await ids(welsh({ children: [child(2)] }))).toContain('flying_start_wales')
    expect(await ids(welsh({ children: [child(5)] }))).not.toContain('flying_start_wales')
  })

  it('gives free dental check-ups under 25 and from 60', async () => {
    expect(await ids(welsh({ age: 23, income_band: 'over_125140' }))).toContain('free_nhs_dental')
    expect(await ids(welsh({ age: 40, income_band: 'over_125140' }))).not.toContain('free_nhs_dental')
  })

  it('gives a foster carer the school grant whatever they earn', async () => {
    const family = { income_band: 'over_125140' as const, children: [child(9)] }
    expect(await ids(welsh(family))).not.toContain('school_essentials_grant_wales')
    expect(await ids(welsh({ ...family, details: { care_link: 'foster' } }))).toContain('school_essentials_grant_wales')
  })

  it('rules Council Tax Reduction out on large savings', async () => {
    expect(await ids(welsh({ household_capital: 20000 }))).not.toContain('council_tax_reduction_wales')
    expect(await ids(welsh({ household_capital: 2000 }))).toContain('council_tax_reduction_wales')
  })

  it('asks the Welsh about their course, home and sight', () => {
    const lines = (id: 'course_ticks' | 'home_ticks' | 'health_ticks', over: Partial<PersonData>) => topicQuestion(id)!.ticks!(welsh(over)).map((o) => o.id)
    expect(lines('course_ticks', { study: 'full_time_advanced' })).toEqual(['nhs', 'postgrad', 'medicine', 'social_work', 'teaching'])
    expect(lines('home_ticks', {})).toEqual(['landlord', 'empty_home'])
    expect(lines('health_ticks', {})).toEqual(expect.arrayContaining(['hearing', 'sight', 'memory']))
    expect(lines('health_ticks', { nation: 'england' })).not.toContain('sight')
  })

  it('offers property help only to someone with such a property', async () => {
    const owner = { housing_tenure: 'own_outright' as const, topics: ['repairs'] as PersonData['topics'] }
    expect(await ids(welsh(owner))).not.toContain('wales_empty_homes_grant')
    expect(await ids(welsh({ ...owner, details: { home_ticks: 'empty_home' } }))).toContain('wales_empty_homes_grant')
  })
})

describe('what the review found', () => {
  const study = (course: string) => ({ ...student, age: 24, details: { course_ticks: course } })

  it('keeps the undergraduate package for teacher training', async () => {
    expect(await ids(welsh(study('postgrad,teaching')))).toContain('wales_maintenance_grant')
    expect(await ids(welsh(study('postgrad')))).not.toContain('wales_maintenance_grant')
  })

  it('does not promise the grant to an NHS bursary student, or cancellation to a part-timer', async () => {
    const nhs = await results(welsh(study('nhs')))
    expect(nhs.find((r) => r.id === 'wales_maintenance_grant')?.estimated_annual_value?.low).toBe(0)
    expect(await ids(welsh({ age: 35, employment_status: 'employed', study: 'part_time' }))).not.toContain('wales_loan_cancellation')
  })

  it('finds the sight test and bus card for someone on the blind register', async () => {
    const found = await ids(welsh({ age: 45, has_disability_or_health_condition: true, details: { sight: 'yes' } }))
    expect(found).toEqual(expect.arrayContaining(['free_nhs_sight_tests', 'concessionary_bus_travel']))
  })

  it('respects the childcare income limit and who pays council tax', async () => {
    expect(await ids(welsh({ employment_status: 'employed', income_band: 'over_125140', children: [child(3)] }))).not.toContain('childcare_offer_wales')
    expect(await ids(welsh({ age: 17, housing_tenure: 'living_with_family' }))).not.toContain('welsh_government_fuel_support')
  })

  it('does not raise a child\u2019s funeral with someone in their late seventies', async () => {
    const lost = { is_bereaved: true, deceased_relationship: 'child' as const, months_since_bereavement: 2 }
    expect(await ids(welsh({ ...lost, age: 78 }))).not.toContain('wales_child_funeral')
    expect(await ids(welsh({ ...lost, age: 30 }))).toContain('wales_child_funeral')
  })

  it('gives a young carer an assessment', async () => {
    expect(await ids(welsh({ age: 16, is_carer: true, housing_tenure: 'living_with_family' }))).toContain('carers_assessment')
  })
})

describe('what the walk-through found', () => {
  it('shows a university student both loans, even if they called themselves out of work', async () => {
    const found = await results(welsh({ employment_status: 'unemployed', study: 'full_time_advanced' }))
    expect(found.map((r) => r.id)).toEqual(expect.arrayContaining(['student_maintenance_loan', 'tuition_fee_loan', 'wales_maintenance_grant']))
    expect(found.find((r) => r.id === 'tuition_fee_loan')?.plain_description).toContain(formatRate(benefitRates.rates.wales.fee_loan_max))
  })
})
