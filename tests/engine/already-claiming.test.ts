import { describe, it, expect, vi, afterEach } from 'vitest'
import { extractClaimedBenefits } from '../../src/services/claimed-benefits.ts'
import { nextFollowUp, readFollowUpAnswer, readRentHelp, type FollowUpId } from '../../src/engine/follow-ups.ts'
import { buildRentAdvice } from '../../src/engine/rent-advice.ts'
import { buildBundle } from '../../src/engine/bundle-builder.ts'
import { extractFromMessage } from '../../src/services/message-extractor.ts'
import { mapPersonToAnswers } from '../../src/services/missing-benefit.ts'
import { createEmptyPerson } from '../../src/types/person.ts'
import type { PersonData } from '../../src/types/person.ts'

const OPENING = "I'm a software engineer at CTO level, 52, living in Bath. I've been on Universal Credit for 12 months because I can't find a role. My parent owns the house I live in but doesn't live here - they're my landlord and I pay them rent."

const persona = (overrides: Partial<PersonData> = {}): PersonData => ({
  ...createEmptyPerson(),
  age: 52,
  nation: 'england',
  relationship_status: 'single',
  employment_status: 'unemployed',
  income_band: 'under_7400',
  gross_annual_income: 0,
  housing_tenure: 'rent_private',
  postcode: 'BA2 3AA',
  claimed_benefits: ['universal_credit'],
  claims_confirmed: true,
  rent_help: 'partial',
  ...overrides,
})

const allOf = (b: Awaited<ReturnType<typeof buildBundle>>) => [
  ...b.gateway_entitlements,
  ...b.independent_entitlements,
  ...b.cascaded_entitlements.flatMap((g) => g.entitlements),
]

describe('extractClaimedBenefits', () => {
  it('picks up what someone says they get', () => {
    expect(extractClaimedBenefits(OPENING)).toEqual(['universal_credit'])
    expect(extractClaimedBenefits('I have no earnings at all, my only income is the Universal Credit.')).toEqual(['universal_credit'])
    expect(extractClaimedBenefits("I've got no earnings at all, just the Universal Credit.")).toEqual(['universal_credit'])
    expect(extractClaimedBenefits("I'm on UC and PIP")).toEqual(['universal_credit', 'pip'])
  })

  it('ignores questions, wishes, refusals and negatives', () => {
    for (const text of [
      'Can I get Universal Credit?',
      'Do I qualify for PIP?',
      "I'm not on Universal Credit",
      "I haven't been getting child benefit",
      'I want to claim attendance allowance',
      'I applied for PIP and was refused',
      'How do I claim Pension Credit',
      'I stopped getting housing benefit',
      'What is Universal Credit',
    ]) expect(extractClaimedBenefits(text), text).toEqual([])
  })

  it("ignores someone else's benefits", () => {
    expect(extractClaimedBenefits('My mum gets attendance allowance')).toEqual([])
    expect(extractClaimedBenefits('She is on pension credit')).toEqual([])
  })

  it('reads a direct answer, where naming a benefit is enough', () => {
    expect(extractClaimedBenefits('PIP and council tax', true)).toEqual(['pip', 'council_tax_reduction'])
    expect(extractClaimedBenefits('Single person discount', true)).toEqual(['council_tax_single_person_discount'])
    expect(extractClaimedBenefits('Nothing else', true)).toEqual([])
    expect(extractClaimedBenefits('None', true)).toEqual([])
  })
})

describe('age in a comma list', () => {
  it('reads "…engineer, 52, living in Bath"', () => {
    expect(extractFromMessage(OPENING).age).toBe(52)
  })
})

describe('follow-up questions', () => {
  it('asks about existing claims, then rent, then a full postcode, once each', () => {
    const asked = new Set<FollowUpId>()
    let person = persona({ claims_confirmed: undefined, rent_help: undefined, postcode: 'BA2' })
    const order: FollowUpId[] = []
    for (const answer of ['Nothing else', 'Only part of it', 'Skip']) {
      const q = nextFollowUp(person, asked)!
      order.push(q.id)
      asked.add(q.id)
      person = { ...person, ...readFollowUpAnswer(q.id, answer, person) }
    }
    expect(order).toEqual(['existing_claims', 'rent_help', 'full_postcode'])
    expect(nextFollowUp(person, asked)).toBeNull()
    expect(person.claimed_benefits).toEqual(['universal_credit'])
    expect(person.rent_help).toBe('partial')
    expect(person.postcode).toBe('BA2')
  })

  it('asks for a full postcode when given a town name', () => {
    expect(nextFollowUp(persona({ postcode: 'Bath' }), new Set())?.id).toBe('full_postcode')
    expect(readFollowUpAnswer('full_postcode', "it's BA2 3AA", persona()).postcode).toBe('BA2 3AA')
  })

  it('does not ask a homeowner about rent, or a homeless person for a postcode', () => {
    expect(nextFollowUp(persona({ housing_tenure: 'own_outright', rent_help: undefined }), new Set())).toBeNull()
    expect(nextFollowUp(persona({ housing_tenure: 'homeless', postcode: undefined }), new Set())).toBeNull()
  })

  it('reads answers about rent help', () => {
    expect(readRentHelp('Yes, all of it')).toBe('full')
    expect(readRentHelp('Only part of it')).toBe('partial')
    expect(readRentHelp('No')).toBe('partial')
    expect(readRentHelp('I get no help with rent')).toBe('none')
    expect(readRentHelp('yes he does get help with paying rent, but not all of it')).toBe('partial')
    expect(readRentHelp('not sure')).toBeUndefined()
  })
})

describe('rent advice', () => {
  it('points England to the council fund that replaced Discretionary Housing Payments', () => {
    const advice = buildRentAdvice(persona())!
    expect(advice.text).toContain('Crisis and Resilience Fund')
    expect(advice.url).toBe('https://www.gov.uk/cost-living-help-local-council')
  })

  it('uses Discretionary Housing Payments in Wales and Scotland', () => {
    expect(buildRentAdvice(persona({ nation: 'wales' }))!.title).toContain('Discretionary Housing Payment')
    expect(buildRentAdvice(persona({ nation: 'scotland' }))!.url).toContain('mygov.scot')
  })

  it('says to check the claim when no rent help is received, and nothing when rent is covered', () => {
    expect(buildRentAdvice(persona({ rent_help: 'none' }))!.title).toContain('includes your rent')
    expect(buildRentAdvice(persona({ rent_help: 'full' }))).toBeUndefined()
    expect(buildRentAdvice(persona({ claimed_benefits: [] }))).toBeUndefined()
  })
})

describe('bundle for someone already on Universal Credit', () => {
  const realFetch = globalThis.fetch
  afterEach(() => {
    globalThis.fetch = realFetch
  })

  const ctrResponse = (confidenceScore: number, councilName: string | undefined) => {
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({
      benefits: [{
        id: 'council-tax-reduction', name: 'Council Tax Reduction', eligible: true, monthlyAmount: 127.5, annualAmount: 1530,
        description: '', councilName, confidenceScore,
        breakdown: [{ label: 'Single person discount', amount: 450 }, { label: 'Council Tax Reduction', amount: 1080 }],
      }],
    }), { status: 200 })) as unknown as typeof fetch
  }

  it('lists it as already claimed and never says to apply for it', async () => {
    ctrResponse(90, 'Bath and North East Somerset')
    const b = await buildBundle(persona(), ['lost_job'])
    expect(allOf(b).map((e) => e.id)).not.toContain('universal_credit')
    expect(b.already_claiming).toEqual([{ id: 'universal_credit', name: expect.stringContaining('Universal Credit') }])
    const actions = b.action_plan.flatMap((s) => s.actions.map((a) => a.action))
    expect(actions.join(' ')).not.toMatch(/Apply for Universal Credit/)
    expect(actions[0]).toContain('rent shortfall')
    expect(b.action_plan[0].week).toBe('This week')
  })

  it('counts only regular help in the total', async () => {
    ctrResponse(90, 'Bath and North East Somerset')
    const b = await buildBundle(persona(), ['lost_job'])
    const results = allOf(b)
    expect(results.find((e) => e.id === 'flight_compensation_uk261')?.value_type).toBe('one_off')
    expect(results.find((e) => e.id === 'court_fee_remission')?.value_type).toBe('conditional')
    const regular = results.filter((e) => e.value_type === 'recurring')
    expect(b.total_estimated_annual_value.high).toBe(Math.round(regular.reduce((s, e) => s + e.estimated_annual_value.high, 0)))
    expect(b.total_estimated_annual_value.high).toBeLessThan(6000)
  })

  it('lists regular help before one-off and conditional help', async () => {
    ctrResponse(90, 'Bath and North East Somerset')
    const b = await buildBundle(persona(), ['lost_job'])
    const types = b.independent_entitlements.map((e) => e.value_type === 'recurring')
    expect(types).toEqual([...types].sort((x, y) => Number(y) - Number(x)))
  })

  it('does not count the single person discount twice', async () => {
    ctrResponse(90, 'Bath and North East Somerset')
    const b = await buildBundle(persona(), ['lost_job'])
    expect(allOf(b).find((e) => e.id === 'council_tax_support_working_age')?.estimated_annual_value.high).toBe(1080)
  })

  it('shows a rough range, and says so, when the council could not be matched', async () => {
    ctrResponse(30, undefined)
    const b = await buildBundle(persona({ postcode: 'BA2' }), ['lost_job'])
    const ctr = allOf(b).find((e) => e.id === 'council_tax_support_working_age')!
    expect(ctr.ctrDetail).toBeUndefined()
    expect(ctr.confidence).toBe('possible')
    expect(ctr.value_note).toContain('rough range')
    expect(ctr.value_note).toContain('full postcode')
  })

  it('marks a middling-confidence council figure as possible', async () => {
    ctrResponse(65, 'Bath and North East Somerset')
    const b = await buildBundle(persona(), ['lost_job'])
    expect(allOf(b).find((e) => e.id === 'council_tax_support_working_age')?.confidence).toBe('possible')
  })

  it('leaves out council tax help already received, under any nation name', async () => {
    ctrResponse(90, 'Bath and North East Somerset')
    const b = await buildBundle(persona({ claimed_benefits: ['universal_credit', 'council_tax_reduction'] }), ['lost_job'])
    expect(allOf(b).map((e) => e.id).filter((id) => id.startsWith('council_tax_support') || id.startsWith('council_tax_reduction'))).toEqual([])
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })
})

describe('what we send for council tax', () => {
  it('sends no earnings for someone with no income, not the band midpoint', () => {
    expect(mapPersonToAnswers(persona()).monthlyEarnings).toBe(0)
  })
})
