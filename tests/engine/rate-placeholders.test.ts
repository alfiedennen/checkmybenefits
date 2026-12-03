import { describe, it, expect } from 'vitest'
import { fillRatePlaceholders, formatRate, lookupRate } from '../../src/utils/fill-rate-placeholders.ts'
import entitlementData from '../../src/data/entitlements.json'
import benefitRates from '../../src/data/benefit-rates.json'

describe('formatRate', () => {
  it('shows pence only when there are any', () => {
    expect(formatRate(86.45)).toBe('£86.45')
    expect(formatRate(27.9)).toBe('£27.90')
    expect(formatRate(238)).toBe('£238')
    expect(formatRate(1260)).toBe('£1,260')
    expect(formatRate(1071.09)).toBe('£1,071.09')
  })
})

describe('lookupRate', () => {
  const rates = { carers_allowance: { weekly: 86.45, source: 'x' }, nhs_prescription_charge: 9.9 }

  it('reads nested and top-level rates', () => {
    expect(lookupRate('carers_allowance.weekly', rates)).toBe(86.45)
    expect(lookupRate('nhs_prescription_charge', rates)).toBe(9.9)
  })

  it('returns undefined for unknown or non-numeric paths', () => {
    expect(lookupRate('carers_allowance.monthly', rates)).toBeUndefined()
    expect(lookupRate('carers_allowance.source', rates)).toBeUndefined()
    expect(lookupRate('nope.weekly', rates)).toBeUndefined()
  })
})

describe('fillRatePlaceholders', () => {
  const rates = { carers_allowance: { weekly: 86.45 }, nhs_prescription_charge: 9.9 }

  it('replaces placeholders with formatted amounts', () => {
    expect(fillRatePlaceholders('{rate:carers_allowance.weekly}/week, saves {rate:nhs_prescription_charge} per item', rates))
      .toBe('£86.45/week, saves £9.90 per item')
  })

  it('leaves text without placeholders alone', () => {
    expect(fillRatePlaceholders('Free bus travel for over 60s.', rates)).toBe('Free bus travel for over 60s.')
  })

  it('leaves an unknown placeholder visible', () => {
    expect(fillRatePlaceholders('{rate:missing.value} a week', rates)).toBe('{rate:missing.value} a week')
  })
})

describe('entitlement descriptions', () => {
  const entitlements = (entitlementData as unknown as { entitlements: { id: string, short_description: string }[] }).entitlements

  it('every rate placeholder resolves against benefit-rates.json', () => {
    for (const e of entitlements) {
      const others = Object.values((e as { nations?: Record<string, { short_description?: string }> }).nations ?? {})
      for (const text of [e.short_description, ...others.map((n) => n.short_description ?? '')]) {
        expect(fillRatePlaceholders(text), e.id).not.toMatch(/\{rate:/)
      }
    }
  })

  it('placeholders are only used in descriptions, which are the only text that gets filled', () => {
    for (const e of entitlements) {
      const { short_description: _ignored, nations: _alsoFilled, ...rest } = e as Record<string, unknown> & { short_description: string }
      expect(JSON.stringify(rest), e.id).not.toContain('{rate:')
    }
  })

  it("quotes this year's Carer's Allowance rate", () => {
    const carers = entitlements.find(e => e.id === 'carers_allowance')!
    expect(fillRatePlaceholders(carers.short_description))
      .toContain(formatRate(benefitRates.rates.carers_allowance.weekly))
  })
})
