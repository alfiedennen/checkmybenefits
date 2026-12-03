import { describe, it, expect } from 'vitest'
import { rentAreasFor } from '../../src/services/rent-areas.ts'
import { bedroomsAllowed, rentLimitCategories, housingElement } from '../../src/engine/housing-costs.ts'
import { estimateUniversalCredit } from '../../src/engine/universal-credit.ts'
import { readRent, nextFollowUp } from '../../src/engine/follow-ups.ts'
import { extractFromMessage } from '../../src/services/message-extractor.ts'
import { trustedModelData } from '../../src/engine/turn.ts'
import { buildBundle } from '../../src/engine/bundle-builder.ts'
import { createEmptyPerson, type PersonData, type ChildData } from '../../src/types/person.ts'
import limits from '../../src/data/rent-limits.json'
import { publicationUrl } from '../../scripts/rent-limit-helpers.ts'
import benefitRates from '../../src/data/benefit-rates.json'

const child = (age: number, over: Partial<ChildData> = {}): ChildData => ({ age, has_additional_needs: false, disability_benefit: 'none', in_education: age >= 4, ...over })
const person = (over: Partial<PersonData> = {}): PersonData => ({ ...createEmptyPerson(), nation: 'england', ...over })
const area = (name: string) => limits.areas.find((a) => a.name === name)!

async function run(over: Partial<PersonData>) {
  const bundle = await buildBundle(person(over), [])
  const all = [...bundle.gateway_entitlements, ...bundle.independent_entitlements, ...bundle.cascaded_entitlements.flatMap((g) => g.entitlements)]
  return { bundle, uc: all.find((e) => e.id === 'universal_credit') }
}

describe('local rent limits', () => {
  // The figures themselves are replaced each April by scripts/update-rent-limits.ts
  it('holds five monthly figures for every area, from the publication it names', () => {
    expect(limits.areas).toHaveLength(192)
    for (const a of limits.areas) {
      expect(a.monthly, a.name).toHaveLength(5)
      for (const [i, amount] of a.monthly.entries()) {
        expect(amount, a.name).toBeGreaterThan(100)
        // More bedrooms never allow less
        if (i > 1) expect(amount, a.name).toBeGreaterThanOrEqual(a.monthly[i - 1])
      }
    }
    expect(limits.source).toBe(publicationUrl(limits.tax_year))
  })

  it.each([['BA1 5LR', 'Bath'], ['bd11hu', 'Bradford & South Dales'], ['CF10 1EP', 'Cardiff']])('finds the area for %s', async (postcode, name) => {
    expect((await rentAreasFor(postcode)).map((a) => a.name)).toEqual([name])
  })

  it('returns every area half a postcode may be in, and none for nonsense', async () => {
    expect((await rentAreasFor('BA1')).map((a) => a.name)).toContain('Bath')
    expect(await rentAreasFor('ZZ99 9ZZ')).toEqual([])
    expect(await rentAreasFor('Leeds')).toEqual([])
  })
})

describe('bedrooms and rate', () => {
  it('lets two young children share', () => {
    expect(bedroomsAllowed(person({ children: [child(3), child(7)] }))).toEqual([2, 2])
  })

  it('allows for either sex once a child is ten', () => {
    expect(bedroomsAllowed(person({ children: [child(4), child(10)] }))).toEqual([2, 3])
  })

  it('gives a disabled child another room only where they would have to share', () => {
    const higher = { disability_benefit: 'dla_higher_care' as const }
    expect(bedroomsAllowed(person({ children: [child(5, higher)] }))).toEqual([2, 2])
    expect(bedroomsAllowed(person({ children: [child(12, higher)] }))).toEqual([2, 2])
    expect(bedroomsAllowed(person({ children: [child(5, higher), child(7, higher)] }))).toEqual([2, 3])
  })

  it('stops at four bedrooms', () => {
    expect(bedroomsAllowed(person({ children: [child(11), child(13), child(16), child(17), child(18)] }))).toEqual([4, 4])
  })

  it('uses the shared room rate for a single person under 35 without an exemption', () => {
    expect(rentLimitCategories(person({ age: 28 }))).toEqual([0, 0])
    expect(rentLimitCategories(person({ age: 35 }))).toEqual([1, 1])
    expect(rentLimitCategories(person({ age: 28, relationship_status: 'couple_cohabiting' }))).toEqual([1, 1])
    expect(rentLimitCategories(person({ age: 28, disability_benefit_received: 'pip_daily_living_standard' }))).toEqual([1, 1])
    expect(rentLimitCategories(person({ age: 28, disability_benefit_received: 'pip_mobility_enhanced' }))).toEqual([0, 0])
    expect(rentLimitCategories(person({ age: 28, claimed_benefits: ['pip'] }))).toEqual([0, 1])
  })

  it('caps private rent at the limit, and trims social rent only at the bottom of the range', () => {
    const areas = [area('Cardiff')]
    // One adult of 40 with no children is allowed one bedroom
    const limit = areas[0].monthly[1]
    expect(housingElement(person({ age: 40, housing_tenure: 'rent_private', monthly_rent: limit + 250, rent_areas: areas }))).toEqual({ low: limit, high: limit })
    expect(housingElement(person({ age: 40, housing_tenure: 'rent_private', monthly_rent: limit - 150, rent_areas: areas }))).toEqual({ low: limit - 150, high: limit - 150 })
    const trimmed = 400 * (1 - benefitRates.rates.housing_benefit_spare_rooms_pct / 100)
    expect(housingElement(person({ housing_tenure: 'rent_social', monthly_rent: 400 }))).toEqual({ low: trimmed, high: 400 })
    expect(housingElement(person({ housing_tenure: 'rent_private', monthly_rent: 900 }))).toBeNull()
    expect(housingElement(person({ housing_tenure: 'mortgage', monthly_rent: 900 }))).toBeNull()
  })
})

describe('Universal Credit with rent', () => {
  const single: Partial<PersonData> = { age: 52, relationship_status: 'single', employment_status: 'unemployed', income_band: 'under_7400', gross_annual_income: 0, housing_tenure: 'rent_private', postcode: 'BA1 5LR' }

  it('adds the local limit to the standard allowance', async () => {
    const uc = benefitRates.rates.universal_credit
    const limit = Math.min(1500, area('Bath').monthly[1])
    const monthly = Math.min(uc.standard_allowance_single_25_plus_monthly + limit, uc.benefit_cap_single_monthly)
    const r = await run({ ...single, monthly_rent: 1500 })
    expect(r.uc!.estimated_annual_value.high).toBe(Math.round(monthly * 12))
    expect(r.uc!.why_this_matters + JSON.stringify(r.uc)).toContain('towards your rent')
    expect(r.bundle.excludes_rent).toBeUndefined()
  })

  it('still says rent is left out when the rent is unknown', async () => {
    expect((await run(single)).bundle.excludes_rent).toBe(true)
  })

  it('can be what makes an award for someone in work', async () => {
    const worker: Partial<PersonData> = { ...single, employment_status: 'employed', income_band: 'under_25000', gross_annual_income: 20000 }
    const without = await run(worker)
    const withRent = await run({ ...worker, monthly_rent: 1000 })
    expect(without.uc?.estimated_annual_value.high ?? 0).toBe(0)
    expect(withRent.uc!.estimated_annual_value.high).toBeGreaterThan(0)
  })
})

describe('the benefit cap and what the result says', () => {
  const base: Partial<PersonData> = { age: 40, relationship_status: 'single', employment_status: 'unemployed', income_band: 'under_7400', gross_annual_income: 0, housing_tenure: 'rent_private' }

  it('lets the health element lift the cap at the top of the range', () => {
    const e = estimateUniversalCredit(person({ ...base, employment_status: 'sick_disabled', monthly_rent: 1400, postcode: 'E17 4PP', rent_areas: [{ name: 'x', monthly: [800, 1200, 1500, 1800, 2200] }] }))
    expect(e.high).toBeGreaterThan(e.low)
    expect(e.capped).toBe(true)
  })

  it('allows no more than nine months without the cap after redundancy', () => {
    const family = person({ ...base, children: [child(5), child(8)], monthly_rent: 2000, postcode: 'E17 4PP', rent_areas: [{ name: 'x', monthly: [800, 1500, 2000, 2500, 3000] }] })
    const settled = estimateUniversalCredit(family)
    const redundant = estimateUniversalCredit({ ...family, recently_redundant: true })
    const uncapped = (benefitRates.rates.universal_credit.standard_allowance_single_25_plus_monthly + 2 * benefitRates.rates.universal_credit.child_element_subsequent_monthly + 2000) * 12
    expect(redundant.high).toBeGreaterThan(settled.high)
    expect(redundant.high).toBeLessThan(uncapped)
  })

  it('uses the council, not the postcode letters, to find London', () => {
    const family = person({ ...base, relationship_status: 'couple_married', children: [child(3), child(5), child(7)], monthly_rent: 2200, postcode: 'TW9 1DN', rent_areas: [{ name: 'x', monthly: [800, 1500, 1900, 2300, 2900] }] })
    const outside = estimateUniversalCredit({ ...family, local_authority: 'Spelthorne' })
    const inside = estimateUniversalCredit({ ...family, local_authority: 'Richmond upon Thames' })
    expect(inside.high).toBeGreaterThan(outside.high)
  })

  it('says when the cap holds the figure down', async () => {
    const r = await run({ ...base, monthly_rent: 1500, postcode: 'BA1 5LR' })
    expect(JSON.stringify(r.uc)).toContain('benefit cap holds this figure down')
  })

  it('does not list Universal Credit worth nothing once rent has been counted', async () => {
    const r = await run({ ...base, employment_status: 'employed', income_band: 'under_50270', gross_annual_income: 45000, monthly_rent: 900, postcode: 'BA1 5LR' })
    expect(r.uc).toBeUndefined()
  })

  it('asks for a postcode when rent cannot be counted without one', async () => {
    const r = await run({ ...base, monthly_rent: 900 })
    expect(JSON.stringify(r.uc)).toContain('Add your postcode')
  })
})

describe('asking about rent', () => {
  const renter = person({ age: 40, relationship_status: 'single', income_band: 'under_16000', housing_tenure: 'rent_private', claims_confirmed: true, postcode: 'BA1 5LR' })

  it('asks a working-age renter who may get Universal Credit', () => {
    expect(nextFollowUp(renter, new Set())?.id).toBe('rent_amount')
  })

  it.each<[string, Partial<PersonData>]>([
    ['already gets it', { claimed_benefits: ['universal_credit'], rent_help: 'full' }],
    ['is over State Pension age', { age: 75 }],
    ['has too much saved', { household_capital: 20000 }],
    ['earns too much', { income_band: 'under_100000' }],
    ['does not rent', { housing_tenure: 'mortgage' }],
    ['has said the rent', { monthly_rent: 800 }],
  ])('does not ask someone who %s', (_why, over) => {
    expect(nextFollowUp({ ...renter, ...over }, new Set())?.id).not.toBe('rent_amount')
  })

  it.each<[string, number]>([['£950', 950], ['1,200 pcm', 1200], ['about 200 a week', 867], ['£400 a fortnight', 867], ['£800 every four weeks', 867], ['1.1k', 1100], ['£800 4 weekly', 867], ['£800 4-weekly', 867], ['£400 2 weekly', 867], ['£400 bi-weekly', 867], ['£400 every two weeks', 867], ['£400/fortnight', 867], ['£200pw', 867], ['200pw', 867], ['£175 per wk', 758], ['175 a wk', 758], ['£175 p/w', 758], ['£7,200 per annum', 600], ['£650 a month, I pay weekly', 650], ['£1200 a month but my share is £600', 600], ['2 bed flat, £950', 950], ['I pay 200 weekly', 867], ['£400 every other week', 867], ['weekly rent is £320', 1387], ['£350, paid weekly', 1517], ["it's weekly, £325", 1408], ['Weekly: £300', 1300], ['£400 for two weeks', 867], ['£800 for 4 weeks', 867], ['£200, I am paid weekly', 200], ['£900, I get paid weekly', 900], ['£900. I get £100 a week', 900], ['£950 plus £20 a week service charge', 950], ['£900 and I am paid every two weeks', 900], ['£900 due in 2 weeks', 900], ['£900, moved in 4 weeks ago', 900]])('reads %s', (text, monthly) => {
    expect(readRent(text)).toBe(monthly)
  })

  it.each(['Skip', 'not sure', '90', '2 of us', '£3000 a quarter', '£900 rent, paid weekly'])('does not guess from %s', (text) => {
    expect(readRent(text)).toBeUndefined()
  })

  it('reads a rent volunteered in plain words, and no other monthly figure', () => {
    expect(extractFromMessage('My rent is £950 a month').monthly_rent).toBe(950)
    expect(extractFromMessage('I pay £600 pcm rent').monthly_rent).toBe(600)
    expect(extractFromMessage('I earn £2,000 a month and rent privately').monthly_rent).toBeUndefined()
    expect(extractFromMessage('My rent is actually £700 a month').monthly_rent).toBe(700)
    expect(extractFromMessage('My rent went up to £1000 a month').monthly_rent).toBe(1000)
    expect(extractFromMessage('My rent is £950.50 a month').monthly_rent).toBe(951)
  })

  it.each<[string, number]>([
    ["I'm 40, single, rent is £950 a month", 950],
    ['Single, renting privately, rent £600 pcm', 600],
    ["My rent's £900 a month", 900],
    ['I pay rent of £600 a month', 600],
    ["I'm paying £900 a month rent", 900],
    ['I rent privately, £900 a month rent', 900],
    ["My rent is £900 a month and I can't afford it", 900],
    ['I was made redundant and my rent is £900 a month', 900],
    ['I live in a shared house and my rent is £500 a month', 500],
    ['My rent is £900 a month, what could I get?', 900],
    ['My rent is £900 a month so I can’t afford food', 900],
  ])('reads the rent from: %s', (text, monthly) => {
    expect(extractFromMessage(text).monthly_rent).toBe(monthly)
  })

  it.each([
    "I'm £600 a month in rent arrears",
    'Housing benefit covers £400 a month in rent',
    'I can only afford £500 a month for rent',
    "My mum's rent is £500 a month",
    'I rent out a room, the rent is £500 a month',
    'The rent is £1200 pcm split with my flatmate',
    'The rent is £1200 pcm, split with my flatmate',
    'My rent is £900 a month short',
    'If I move, rent is £1200 a month',
  ])('does not take a rent from: %s', (text) => {
    expect(extractFromMessage(text).monthly_rent).toBeUndefined()
  })
})

describe('a pension named beside the rent', () => {
  const said = 'I rent from a housing association and get about £10,000 a year.'

  it('is income, not a month of rent, and the landlord is not private', () => {
    const found = extractFromMessage(said)
    expect(found.gross_annual_income).toBe(10000)
    expect(found.monthly_housing_cost).toBeUndefined()
    expect(found.housing_tenure).toBe('rent_social')
  })

  it('is refused as rent when the model offers it', () => {
    expect(trustedModelData({ monthly_housing_cost: 10000 }, said, extractFromMessage(said)).monthly_housing_cost).toBeUndefined()
  })

  it('divides a rent given by the year', () => {
    expect(extractFromMessage('My rent is £7,200 a year').monthly_housing_cost).toBe(600)
  })
})
