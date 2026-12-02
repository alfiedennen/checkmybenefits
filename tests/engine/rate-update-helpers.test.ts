import { describe, it, expect } from 'vitest'
import { EXPECTED_KEYS, findMissingKeys, taxYearFor, compareTaxYears, sourceUrlFor } from '../../scripts/rate-update-helpers.ts'
import benefitRates from '../../src/data/benefit-rates.json'

describe('taxYearFor', () => {
  it('starts a new tax year on 6 April', () => {
    expect(taxYearFor(new Date('2026-04-05T12:00:00Z'))).toBe('2025-26')
    expect(taxYearFor(new Date('2026-04-06T00:00:00Z'))).toBe('2026-27')
  })

  it('handles dates either side of the calendar year end', () => {
    expect(taxYearFor(new Date('2026-12-02T00:00:00Z'))).toBe('2026-27')
    expect(taxYearFor(new Date('2027-01-15T00:00:00Z'))).toBe('2026-27')
  })

  it('pads the short year', () => {
    expect(taxYearFor(new Date('2099-06-01T00:00:00Z'))).toBe('2099-00')
    expect(taxYearFor(new Date('2108-06-01T00:00:00Z'))).toBe('2108-09')
  })
})

describe('compareTaxYears', () => {
  it('orders tax years', () => {
    expect(compareTaxYears('2025-26', '2026-27')).toBeLessThan(0)
    expect(compareTaxYears('2026-27', '2026-27')).toBe(0)
    expect(compareTaxYears('2027-28', '2026-27')).toBeGreaterThan(0)
  })
})

describe('sourceUrlFor', () => {
  it('builds the DWP annual publication URL', () => {
    expect(sourceUrlFor('2026-27')).toBe(
      'https://www.gov.uk/government/publications/benefit-and-pension-rates-2026-to-2027',
    )
  })
})

describe('findMissingKeys', () => {
  it('reports nothing when every expected value was parsed', () => {
    const parsed = Object.fromEntries(
      Object.entries(EXPECTED_KEYS).map(([benefit, keys]) => [benefit, Object.fromEntries(keys.map(k => [k, 1]))]),
    )
    expect(findMissingKeys(parsed)).toEqual([])
  })

  it('reports values the parser could not find', () => {
    const missing = findMissingKeys(
      { pension_credit: { couple_weekly: 363.25 } },
      { pension_credit: ['single_weekly', 'couple_weekly'], pip: ['mobility_standard_weekly'] },
    )
    expect(missing).toEqual(['pension_credit.single_weekly', 'pip.mobility_standard_weekly'])
  })

  it('treats NaN as missing', () => {
    expect(findMissingKeys({ a: { x: NaN } }, { a: ['x'] })).toEqual(['a.x'])
  })
})

describe('EXPECTED_KEYS', () => {
  it('only lists values that exist in benefit-rates.json', () => {
    const rates = benefitRates.rates as Record<string, unknown>
    for (const [benefit, keys] of Object.entries(EXPECTED_KEYS)) {
      const group = rates[benefit]
      for (const key of keys) {
        const value = group && typeof group === 'object' ? (group as Record<string, unknown>)[key] : rates[key]
        expect(typeof value, `${benefit}.${key}`).toBe('number')
      }
    }
  })
})
