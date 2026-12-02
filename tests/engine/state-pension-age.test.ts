import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { extraMonthsBeyond66, statePensionDate, pensionAgeStatus, isPensionAge, isWorkingAge } from '../../src/engine/state-pension-age.ts'
import { buildBundle } from '../../src/engine/bundle-builder.ts'
import { createEmptyPerson } from '../../src/types/person.ts'
import type { PersonData } from '../../src/types/person.ts'

const d = (iso: string) => new Date(`${iso}T00:00:00Z`)
const iso = (date: Date) => date.toISOString().slice(0, 10)

describe('State Pension age timetable (Pensions Act 2014, s.26)', () => {
  it('is 66 for people born before 6 April 1960', () => {
    expect(extraMonthsBeyond66(d('1960-04-05'))).toBe(0)
    expect(iso(statePensionDate(d('1959-12-10')))).toBe('2025-12-10')
  })

  it('rises by a month for each monthly band from 6 April 1960', () => {
    expect(extraMonthsBeyond66(d('1960-04-06'))).toBe(1)
    expect(extraMonthsBeyond66(d('1960-05-05'))).toBe(1)
    expect(extraMonthsBeyond66(d('1960-05-06'))).toBe(2)
    expect(extraMonthsBeyond66(d('1960-08-05'))).toBe(4)
    expect(extraMonthsBeyond66(d('1960-08-06'))).toBe(5)
    expect(extraMonthsBeyond66(d('1960-12-06'))).toBe(9)
    expect(extraMonthsBeyond66(d('1961-01-05'))).toBe(9)
    expect(extraMonthsBeyond66(d('1961-02-06'))).toBe(11)
    expect(extraMonthsBeyond66(d('1961-03-05'))).toBe(11)
  })

  it('is 67 for people born from 6 March 1961', () => {
    expect(extraMonthsBeyond66(d('1961-03-06'))).toBe(12)
    expect(iso(statePensionDate(d('1961-03-06')))).toBe('2028-03-06')
    expect(iso(statePensionDate(d('1970-07-15')))).toBe('2037-07-15')
  })

  it('gives the dates in the Act for a mid-band birthday', () => {
    // Born 6 April 1960 → 66 years 1 month → 6 May 2026
    expect(iso(statePensionDate(d('1960-04-06')))).toBe('2026-05-06')
    // Born 20 July 1960 → 66 years 4 months → 20 November 2026
    expect(iso(statePensionDate(d('1960-07-20')))).toBe('2026-11-20')
  })
})

describe('pensionAgeStatus from age in whole years', () => {
  it('before the rise began, 66 was clearly over', () => {
    const today = d('2026-03-01')
    expect(pensionAgeStatus(65, today)).toBe('under')
    expect(pensionAgeStatus(66, today)).toBe('over')
  })

  it('during the rise, a 66-year-old can be either side', () => {
    const today = d('2026-12-02')
    expect(pensionAgeStatus(65, today)).toBe('under')
    expect(pensionAgeStatus(66, today)).toBe('borderline')
    expect(pensionAgeStatus(67, today)).toBe('over')
    expect(isPensionAge(66, today)).toBe(true)
    expect(isWorkingAge(66, today)).toBe(true)
  })

  it('after the rise, 66 is clearly under and 67 clearly over', () => {
    const today = d('2028-06-01')
    expect(pensionAgeStatus(66, today)).toBe('under')
    expect(pensionAgeStatus(67, today)).toBe('over')
    expect(isPensionAge(66, today)).toBe(false)
    expect(isWorkingAge(67, today)).toBe(false)
  })
})

describe('2026-27 rules in the bundle', () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(d('2026-12-02'))
  })
  afterAll(() => {
    vi.useRealTimers()
  })

  const person = (overrides: Partial<PersonData>): PersonData => ({
    ...createEmptyPerson(),
    nation: 'england',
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

  describe('someone aged 66 while State Pension age is rising', () => {
    it('is shown both Pension Credit and Universal Credit, neither as likely', async () => {
      const r = await results(person({ age: 66, employment_status: 'unemployed', income_band: 'under_7400', gross_annual_income: 5000 }))
      expect(r.get('pension_credit')?.confidence).toBe('possible')
      expect(r.get('universal_credit')?.confidence).toBe('possible')
    })

    it('a 67-year-old is still clearly pension age', async () => {
      const r = await results(person({ age: 67, employment_status: 'retired', income_band: 'under_7400', gross_annual_income: 5000 }))
      expect(r.get('pension_credit')?.confidence).toBe('likely')
      expect(r.has('universal_credit')).toBe(false)
    })

    it('a 65-year-old is still clearly working age', async () => {
      const r = await results(person({ age: 65, employment_status: 'unemployed', income_band: 'under_7400', gross_annual_income: 5000 }))
      expect(r.has('pension_credit')).toBe(false)
      expect(r.get('universal_credit')?.confidence).toBe('likely')
    })
  })

  describe('free school meals in England', () => {
    const child = { age: 8, has_additional_needs: false, disability_benefit: 'none' as const, in_education: true }

    it('is likely for a Universal Credit household earning above the old £7,400 limit', async () => {
      const r = await results(person({ age: 35, employment_status: 'employed', income_band: 'under_25000', gross_annual_income: 20000, children: [child] }))
      expect(r.get('universal_credit')?.confidence).toBe('likely')
      expect(r.get('free_school_meals')?.confidence).toBe('likely')
    })

    it('is not upgraded where Universal Credit is ruled out by savings', async () => {
      const r = await results(person({ age: 35, employment_status: 'employed', income_band: 'under_25000', gross_annual_income: 20000, household_capital: 20000, children: [child] }))
      expect(r.has('universal_credit')).toBe(false)
      expect(r.get('free_school_meals')?.confidence).not.toBe('likely')
    })

    it('keeps the earlier rule outside England', async () => {
      const r = await results(person({ nation: 'wales', age: 35, employment_status: 'employed', income_band: 'under_25000', gross_annual_income: 20000, children: [child] }))
      expect(r.get('free_school_meals')?.confidence).toBe('possible')
    })
  })

  describe('Winter Fuel Payment', () => {
    const pensioner = { age: 72, employment_status: 'retired' as const, housing_tenure: 'own_outright' as const }

    it('is likely for a pensioner with income up to £35,000', async () => {
      const r = await results(person({ ...pensioner, income_band: 'under_25000', gross_annual_income: 18000 }))
      expect(r.get('winter_fuel_payment')?.confidence).toBe('likely')
    })

    it('is not shown to a single pensioner with income over £35,000', async () => {
      const r = await results(person({ ...pensioner, income_band: 'under_50270', gross_annual_income: 42000 }))
      expect(r.has('winter_fuel_payment')).toBe(false)
    })

    it('is only possible for a couple over £35,000, because the limit is per person', async () => {
      const r = await results(person({ ...pensioner, relationship_status: 'couple_married', income_band: 'under_50270', gross_annual_income: 42000 }))
      expect(r.get('winter_fuel_payment')?.confidence).toBe('possible')
    })

    it('is not shown in Scotland', async () => {
      const r = await results(person({ ...pensioner, nation: 'scotland', income_band: 'under_25000', gross_annual_income: 18000 }))
      expect(r.has('winter_fuel_payment')).toBe(false)
    })
  })
})
