import { buildBundle } from '../../src/engine/bundle-builder.ts'
import { createEmptyPerson } from '../../src/types/person.ts'
import { CONSUMER_RIGHTS } from '../../src/engine/value-types.ts'
import { describe, expect, it } from 'vitest'
import sources from '../../scripts/rate-sources.json'
import { applyFigures, fetchPage, readFigure, readSources, textOf } from '../../scripts/sourced-rates.ts'
import { findings, fingerprint, pagesOf, report } from '../../scripts/page-check-helpers.ts'
import { EXPECTED_KEYS, nextTaxYear } from '../../scripts/rate-update-helpers.ts'
import { validateRates } from '../../scripts/validate-rates.ts'
import { lookupRate } from '../../src/utils/fill-rate-placeholders.ts'
import { ageIfBorn } from '../../src/engine/born.ts'
import benefitRates from '../../src/data/benefit-rates.json'
import data from '../../src/data/entitlements.json'
import type { CheckedEntry } from '../../scripts/page-check-helpers.ts'

const entries = data.entitlements as unknown as CheckedEntry[]

/** Figures no page states as such: worked out from a published one, or fixed by the scheme */
const BY_HAND = new Set([
  'tax_reliefs.married_couples_saving_min',
  'tax_reliefs.married_couples_saving_max',
  'contributory_benefits.esa_support_weekly',
  'marriage_allowance.backdate_years',
  'marriage_allowance.max_backdate_value',
  // Pence in the pound, written as words on the page
  'universal_credit.earnings_taper',
  // Our own estimates, which no page publishes
  'free_school_meals.estimated_annual_value',
  'free_childcare_hourly_rate',
  'nhs_sight_test_cost',
])

describe('figures keep themselves current', () => {
  it('every figure is re-read by the updater or is listed as worked by hand', () => {
    const parsed = new Set(Object.entries(EXPECTED_KEYS).flatMap(([group, keys]) => keys.flatMap((k) => [`${group}.${k}`, k])))
    const unread: string[] = []
    const walk = (node: object, path: string) => {
      for (const [k, v] of Object.entries(node)) {
        const key = path ? `${path}.${k}` : k
        if (typeof v === 'object' && v !== null) walk(v, key)
        else if (typeof v === 'number' && !(key in sources) && !parsed.has(key) && !BY_HAND.has(key)) unread.push(key)
      }
    }
    walk(benefitRates.rates, '')
    expect(unread).toEqual([])
  })

  it('every source points at a figure we hold, with a pattern that captures it', () => {
    for (const [key, source] of Object.entries(sources)) {
      expect(lookupRate(key), key).toBeDefined()
      expect(source.url, key).toMatch(/^https:\/\//)
      expect(new RegExp(`${source.match}|`).exec('')!.length, key).toBeGreaterThan(1)
    }
  })

  it('pins no pattern to a year, which would go on matching last year\'s row', () => {
    expect(Object.entries(sources).filter(([, s]) => /20\d\d to 20\d\d/.test(s.match)).map(([k]) => k)).toEqual([])
  })

  it('will not choose between two figures a pattern fits', async () => {
    const page = async () => ({ text: 'London £10 elsewhere £8' })
    const found = await readSources({ 'a.b': { url: 'https://x', match: String.raw`£(\d+)` } }, page)
    expect(found.found).toEqual({})
    expect(found.missing[0]).toContain('10 and 8')
  })

  it('names a figure that moved too far, so the others can still be taken', () => {
    const result = validateRates({ a: { b: 5, c: 11 } }, { a: { b: 50, c: 10 } }, '2026-27')
    expect(result.rejected).toEqual(['a.b'])
  })

  it('moves the year label only for the annual rates', () => {
    const may = new Date(Date.UTC(2027, 4, 1))
    expect(nextTaxYear('2026-27', '2026-12-02', 0, may)).toMatchObject({ taxYear: '2026-27', stuck: true })
    expect(nextTaxYear('2026-27', '2026-12-02', 3, may)).toMatchObject({ taxYear: '2027-28', bumped: true })
    expect(nextTaxYear('2026-27', '2027-03-10', 0, may)).toMatchObject({ bumped: true })
  })

  it('reads a figure out of a page and applies a change', async () => {
    const page = async () => ({ text: textOf('<table><tr><td>25 or over</td><td>up to £1,234.50</td></tr></table>') })
    const found = await readSources({ 'a.b': { url: 'https://x', match: String.raw`25 or over up to £\s?([\d,.]+)` } }, page)
    expect(found).toEqual({ found: { 'a.b': 1234.5 }, missing: [] })
    expect(applyFigures({ a: { b: 1000 } }, found.found).changes).toEqual(['a.b: 1000 → 1234.5'])
    expect(readFigure('nothing here', String.raw`£(\d+)`)).toBeUndefined()
  })

  it('reports a page that cannot be read rather than keeping quiet', async () => {
    const found = await readSources({ 'a.b': { url: 'https://x', match: String.raw`£(\d+)` } }, async () => { throw new Error('404') })
    expect(found.missing).toHaveLength(1)
  })
})

describe('pages are watched', () => {
  it('goes by the sitemap for a site that sends a script no words', async () => {
    const map = '<urlset><url><loc>https://www.saas.gov.uk/a</loc><lastmod>2026-04-29T13:49:46+01:00</lastmod></url></urlset>'
    const asked: string[] = []
    const get = (async (url: string) => { asked.push(url); return new Response(map) }) as unknown as typeof fetch
    expect(await fetchPage('https://www.saas.gov.uk/a', get)).toEqual({ text: '', updated: '2026-04-29T13:49:46+01:00' })
    await expect(fetchPage('https://www.saas.gov.uk/gone', get)).rejects.toThrow('not in the sitemap')
    expect(asked).toEqual(['https://www.saas.gov.uk/sitemap.xml'])
  })

  const sample: CheckedEntry[] = [{ id: 'a', application_url: 'https://x/a', verified_on: ['https://x/b'] }, { id: 'c', application_url: 'https://x/a', available_until: '2027-01-10', review_by: '2026-12-01' }]

  it('lists each page once with the entries resting on it', () => {
    expect(pagesOf(sample)).toEqual({ 'https://x/a': ['a', 'c'], 'https://x/b': ['a'] })
  })

  it('flags changes, losses, closing dates and reviews', () => {
    const found = findings(sample, { 'https://x/a': { updated: '2026-01-01' }, 'https://x/b': { updated: null } }, { 'https://x/a': { updated: '2026-02-01' } }, { 'https://x/b': '404' }, '2026-12-20')
    expect(found.map((f) => f.kind).sort()).toEqual(['changed', 'closing', 'gone', 'review'])
    expect(report(found)).toContain('--accept')
    expect(report([])).not.toContain('###')
  })

  it('notices new words on a page that gives no date', () => {
    const seen = (text: string) => ({ 'https://x/a': { updated: null, hash: fingerprint(text) }, 'https://x/b': { updated: null, hash: 'same' } })
    const found = findings([sample[0]], seen('You can get £5'), seen('You can get £6'), {}, '2026-12-03')
    expect(found.map((f) => f.kind)).toEqual(['changed'])
    expect(fingerprint('You  can get\n£5')).toBe(fingerprint('you can get £5'))
  })

  // These came before pages were recorded, and still need one each. The list may only shrink
  const NO_PAGE = ['council_tax_support_working_age', 'council_tax_reduction_full']

  it('every newer entry rests on a page that can be watched', () => {
    expect(entries.filter((e) => !e.application_url && !e.verified_on?.length && !NO_PAGE.includes(e.id)).map((e) => e.id)).toEqual([])
  })
})

describe('ages that follow from a date of birth', () => {
  it('moves with the calendar', () => {
    expect(ageIfBorn('1935-04-06', new Date(2026, 11, 3))).toBe(91)
    expect(ageIfBorn('1935-04-06', new Date(2027, 3, 6))).toBe(92)
    expect(ageIfBorn('2002-09-01', new Date(2026, 11, 3))).toBe(24)
  })
})

describe('older entries brought up to date', () => {
  const named = (id: string) => (data.entitlements as unknown as Array<{ id: string; name: string; short_description: string }>).find((e) => e.id === id)!

  it('uses the names the schemes go by now', () => {
    expect(named('healthy_start').name).toBe('Healthy Start')
    expect(named('free_childcare_30hrs').name).toBe('Free Childcare for Working Parents')
  })

  it('carries no figure nobody could source', () => {
    expect(JSON.stringify(data)).not.toMatch(/97% of eligible|tribunal_success_rate/)
  })

  it('has dropped the energy scheme that ends this year', () => {
    expect(JSON.stringify(data)).not.toContain('eco_home_insulation')
  })
})

describe('consumer rights stay apart', () => {
  const student = { ...createEmptyPerson(), nation: 'scotland' as const, age: 30, employment_status: 'student' as const, study: 'full_time_advanced' as const, relationship_status: 'single' as const, income_band: 'under_50270' as const, housing_tenure: 'rent_private' as const }

  it('never carries another entry\'s note, nor appears in the plan', async () => {
    const bundle = await buildBundle(student, [])
    const all = [...bundle.gateway_entitlements, ...bundle.independent_entitlements, ...bundle.cascaded_entitlements.flatMap((g) => g.entitlements)]
    const rights = all.filter((r) => CONSUMER_RIGHTS.has(r.id))
    expect(rights.length).toBeGreaterThan(0)
    expect(JSON.stringify(rights)).not.toMatch(/council tax/i)
    expect(bundle.action_plan.flatMap((s) => s.actions).filter((a) => CONSUMER_RIGHTS.has(a.entitlement_id))).toEqual([])
  })

  it('leaves this winter\'s discount out of the total for someone not yet claiming', async () => {
    const bundle = await buildBundle({ ...createEmptyPerson(), age: 30, nation: 'england', employment_status: 'unemployed', income_band: 'under_7400', housing_tenure: 'rent_social', relationship_status: 'single' }, [])
    const all = [...bundle.gateway_entitlements, ...bundle.independent_entitlements, ...bundle.cascaded_entitlements.flatMap((g) => g.entitlements)]
    expect(all.find((r) => r.id === 'warm_home_discount')?.in_total).toBe(false)
  })
})
