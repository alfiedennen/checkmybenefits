import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSession, runTurn, trustedModelData, acknowledgement } from '../../src/engine/turn.ts'
import { isRefusal } from '../../src/engine/questions.ts'
import { extractFromMessage } from '../../src/services/message-extractor.ts'
import { extractClaimedBenefits } from '../../src/services/claimed-benefits.ts'
import { buildBundle } from '../../src/engine/bundle-builder.ts'
import { createEmptyPerson, type PersonData } from '../../src/types/person.ts'
import type { EntitlementBundle } from '../../src/types/entitlements.ts'

const quiet = { callModel: async () => ({ text: '' }), postcodeDetails: async () => ({}), buildBundle }
const said = async (text: string) => (await runTurn(createSession(), text, quiet)).session.person
const all = (b: EntitlementBundle) => [...b.gateway_entitlements, ...b.cascaded_entitlements.flatMap((g) => g.entitlements), ...b.independent_entitlements]
const person = (facts: Partial<PersonData>): PersonData => ({ ...createEmptyPerson(), nation: 'england', ...facts })

afterEach(() => vi.unstubAllGlobals())

describe('faults found walking the made-up people', () => {
  it('reads a state pension named as income as one they get', () => {
    expect(extractClaimedBenefits('About £11,000 a year from my state pension')).toContain('state_pension')
  })

  it('takes "I\'m not sure" as passing over the question', () => {
    for (const reply of ["I'm not sure", "I don't know", 'Not sure', 'unsure']) expect(isRefusal(reply)).toBe(true)
  })

  it('does not ask who else lives there after a first baby', async () => {
    expect((await said("We're expecting our first baby in April.")).children_confirmed).toBe(true)
  })

  it('hears that illness stops them working', () => {
    expect(extractFromMessage("I have MS and I can't work any more.").employment_status).toBe('sick_disabled')
    expect(extractFromMessage("I can't work nights because of the kids").employment_status).not.toBe('sick_disabled')
    expect(trustedModelData({ employment_status: 'unemployed' }, 'x', { employment_status: 'sick_disabled' }).employment_status).toBeUndefined()
  })

  it('does not take the model\'s word for a medical exemption', () => {
    expect(trustedModelData({ has_medical_exemption: true }, "I've been struggling since my stroke", {}).has_medical_exemption).toBeUndefined()
  })

  it('drops an introduction to a list that is not there', () => {
    expect(acknowledgement("That sounds like a busy household. Here's what I've got from what you've said.")).toBe('That sounds like a busy household.')
  })

  it('is careful about the single person discount when the person cared for lives there', async () => {
    const p = await said("My mum can't cope on her own. She's 80 with dementia and lives with me. I look after her.")
    expect(p.details?.cared_lives).toBe('yes')
    const bundle = await buildBundle(person({ ...p, age: 48, relationship_status: 'single', housing_tenure: 'rent_social' }), [])
    expect(all(bundle).find((e) => e.id === 'council_tax_single_person_discount')?.confidence).toBe('worth_checking')
  })

  const lookup = (ctr: object) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ benefits: [{ id: 'council-tax-reduction', name: 'Council Tax Reduction', monthlyAmount: 0, description: '', ...ctr }] }))))

  it('uses a pension-age council figure, which comes without a score', async () => {
    lookup({ eligible: true, annualAmount: 2013.18, councilName: 'Cardiff', notes: ['Council tax amount is based on the actual 2026-27 Band D rate for Cardiff.'] })
    const bundle = await buildBundle(person({ nation: 'wales', age: 72, relationship_status: 'couple_married', housing_tenure: 'rent_social', employment_status: 'retired', gross_annual_income: 15000, income_band: 'under_16000', postcode: 'CF24 3AA' }), [])
    expect(all(bundle).find((e) => e.id === 'council_tax_reduction_wales')?.estimated_annual_value.high).toBe(2013.18)
  })

  it('keeps a reduction the council scheme refuses out of the total', async () => {
    lookup({ eligible: false, annualAmount: 0, councilName: 'Nottingham', confidenceScore: 85 })
    const bundle = await buildBundle(person({ age: 41, relationship_status: 'couple_married', housing_tenure: 'mortgage', employment_status: 'unemployed', gross_annual_income: 14000, income_band: 'under_16000', household_capital: 9000, postcode: 'NG7 2RD' }), ['lost_job'])
    const ctr = all(bundle).find((e) => e.id === 'council_tax_support_working_age')
    expect(ctr?.in_total).toBe(false)
    expect(ctr?.value_note).toContain('Nottingham')
  })
})
