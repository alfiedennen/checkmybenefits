import { describe, expect, it } from 'vitest'
import { buildBundle } from '../../src/engine/bundle-builder.ts'
import { createEmptyPerson, type PersonData } from '../../src/types/person.ts'
import { topicQuestion, mentionedTopics } from '../../src/engine/topics.ts'
import data from '../../src/data/entitlements.json'
import benefitRates from '../../src/data/benefit-rates.json'

const scot = (over: Partial<PersonData>): PersonData => ({
  ...createEmptyPerson(), nation: 'scotland', postcode: 'EH6 5AA', age: 34,
  relationship_status: 'single', housing_tenure: 'rent_private', income_band: 'under_16000', ...over,
})

async function results(person: PersonData) {
  const bundle = await buildBundle(person, [])
  return [...bundle.gateway_entitlements, ...bundle.independent_entitlements, ...bundle.cascaded_entitlements.flatMap((g) => g.entitlements)]
}
const ids = async (person: PersonData) => (await results(person)).map((r) => r.id)
const child = (age: number) => ({ age, has_additional_needs: false, disability_benefit: 'none' as const, in_education: age >= 4 })

describe('Scottish help stays in Scotland', () => {
  const own = (data.entitlements as Array<{ id: string }>).map((e) => e.id).filter((id) => id.startsWith('scot_'))

  it('is never offered to the same household in England', async () => {
    const home = { employment_status: 'student' as const, study: 'full_time_advanced' as const, children: [child(2), child(9)], claimed_benefits: ['universal_credit'], topics: ['repairs', 'buy', 'losing'] as PersonData['topics'] }
    expect(own.length).toBeGreaterThan(40)
    expect((await ids(scot({ ...home, nation: 'england', postcode: 'LS1 4AP' }))).filter((id) => id.startsWith('scot_'))).toEqual([])
    expect((await ids(scot(home))).length).toBeGreaterThan(10)
  })

  it('gives a student the Scottish funding, not the English loan', async () => {
    const found = await ids(scot({ age: 20, employment_status: 'student', study: 'full_time_advanced' }))
    expect(found).toEqual(expect.arrayContaining(['scot_tuition_fees', 'scot_student_support']))
    expect(found).not.toContain('student_maintenance_loan')
    expect(found).not.toContain('scot_college_bursary')
  })
})

describe('island help follows the postcode', () => {
  const young = { age: 19, employment_status: 'unemployed' as const }

  it('offers ferries and cheaper flights in the Western Isles', async () => {
    expect(await ids(scot({ ...young, postcode: 'HS1 2AB' }))).toEqual(expect.arrayContaining(['scot_ferry_vouchers', 'scot_air_discount']))
  })

  it('offers neither in Edinburgh, nor reads a longer district as a shorter one', async () => {
    for (const postcode of ['EH6 5AA', 'PA1 1AA', 'KA1 1AA']) {
      const found = await ids(scot({ ...young, postcode }))
      expect(found, postcode).not.toContain('scot_ferry_vouchers')
      expect(found, postcode).not.toContain('scot_air_discount')
    }
  })
})

describe('Scottish figures', () => {
  it('counts the supplement with Carer Support Payment', async () => {
    // Carer's Allowance plus the Scottish supplement, paid every week of the year
    const weekly52 = Math.round((benefitRates.rates.carers_allowance.weekly + benefitRates.rates.scotland.carer_supplement) * 52)
    const found = await results(scot({ is_carer: true, carer_hours_per_week: 40, cared_for_person: { relationship: 'mother', age: 80, disability_benefit: 'attendance_allowance_higher', needs_help_daily_living: true } }))
    expect(found.find((r) => r.id === 'carer_support_payment')?.estimated_annual_value).toEqual({ low: weekly52, high: weekly52 })
  })

  it('pays Best Start Foods thirteen times a year', async () => {
    // one baby: the under-1 four-weekly amount, thirteen four-week periods
    const yearly = Math.round(benefitRates.rates.scotland.foods_under_1_4_weeks * 13)
    const found = await results(scot({ children: [child(0)], claimed_benefits: ['universal_credit'] }))
    expect(found.find((r) => r.id === 'best_start_foods')?.estimated_annual_value).toEqual({ low: yearly, high: yearly })
  })
})

describe('what the walk-through found', () => {
  it('puts no English charge against free NHS care', async () => {
    const found = await results(scot({ claimed_benefits: ['universal_credit'] }))
    for (const r of found.filter((x) => /^free_nhs_|nhs_optical/.test(x.id))) expect(r.estimated_annual_value, r.id).toEqual({ low: 0, high: 0 })
  })

  it('notices that someone says they were in care', () => {
    expect(mentionedTopics('I was in care until I was 18')).toContain('leaver')
    expect(mentionedTopics('my mum was in care home for a year')).not.toContain('leaver')
  })
})

describe('what the review found', () => {
  it('does not call an older college student exempt from council tax', async () => {
    expect(await ids(scot({ age: 30, employment_status: 'student', study: 'full_time_further' }))).not.toContain('council_tax_student')
    expect(await ids(scot({ age: 19, employment_status: 'student', study: 'full_time_further' }))).toContain('council_tax_student')
  })

  it('leaves Carer Support Payment out of a pensioner\u2019s total', async () => {
    const found = await results(scot({ age: 75, employment_status: 'retired', is_carer: true, carer_hours_per_week: 40 }))
    expect(found.find((r) => r.id === 'carer_support_payment')?.in_total).toBe(false)
  })

  it('finds Best Start and the Welfare Fund for someone on Universal Credit with some earnings', async () => {
    const found = await ids(scot({ income_band: 'under_25000', claimed_benefits: ['universal_credit'], children: [child(0), child(7)] }))
    expect(found).toEqual(expect.arrayContaining(['best_start_foods', 'best_start_grant', 'scottish_welfare_fund', 'school_clothing_grant_scotland']))
  })

  it('pays the care leaver payment only to a recent leaver', async () => {
    expect(await ids(scot({ age: 19, details: { care_link: 'leaver', care_left_age: '16' } }))).not.toContain('scot_care_leaver_payment')
    expect(await ids(scot({ age: 18, details: { care_link: 'leaver', care_left_age: '18' } }))).toContain('scot_care_leaver_payment')
  })

  it('does not read abuse at home as abuse in care', () => {
    const question = topicQuestion('harm_kind')!
    const read = (text: string) => question.read(text, scot({})).details?.harm_kind
    expect(read('domestic abuse from my ex')).toBe('crime')
    expect(read('Abuse while in care')).toBe('abuse')
  })

  it('asks Scots about their course and their property', () => {
    const lines = (id: 'course_ticks' | 'home_ticks', over: Partial<PersonData>) => topicQuestion(id)!.ticks!(scot(over)).map((o) => o.id)
    expect(lines('course_ticks', { study: 'full_time_advanced' })).toEqual(['nhs', 'postgrad'])
    expect(lines('home_ticks', {})).toEqual(['landlord', 'private_water'])
    expect(lines('home_ticks', { nation: 'england' })).toEqual([])
  })

  it('offers the landlord loan only to a landlord', async () => {
    const owner = { housing_tenure: 'own_outright' as const, topics: ['repairs'] as PersonData['topics'] }
    expect(await ids(scot(owner))).not.toContain('scot_landlord_loan')
    expect(await ids(scot({ ...owner, details: { home_ticks: 'landlord' } }))).toContain('scot_landlord_loan')
  })
})

describe('the care system and sensitive matters', () => {
  it('leaves a care leaver under 26 out of council tax', async () => {
    expect(await ids(scot({ age: 24, details: { care_link: 'leaver' } }))).toContain('council_tax_care_leaver')
    expect(await ids(scot({ age: 27, details: { care_link: 'leaver' } }))).not.toContain('council_tax_care_leaver')
  })

  it('raises redress only with someone who has spoken of abuse', async () => {
    expect(await ids(scot({ age: 50, topics: ['police'] }))).not.toContain('scot_redress')
    expect(await ids(scot({ age: 50, details: { harm_kind: 'abuse' } }))).toContain('scot_redress')
  })
})
