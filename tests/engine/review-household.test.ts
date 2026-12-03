import { describe, expect, it } from 'vitest'
import { createSession, runTurn } from '../../src/engine/turn.ts'
import { checkEligibility } from '../../src/engine/eligibility-rules.ts'
import { createEmptyPerson, type PersonData } from '../../src/types/person.ts'

const quiet = { callModel: async () => ({ text: '' }), postcodeDetails: async () => ({}), buildBundle: async () => ({ gateway_entitlements: [], cascaded_entitlements: [], independent_entitlements: [] }) as never }
const said = async (text: string) => (await runTurn(createSession(), text, quiet)).session.person

describe('who lives with them', () => {
  it.each([
    'I care for my mum. My brother lives with me but mum has her own flat',
    'I am a carer for my nan but she never lives with me',
    'I look after my mum and she lives next door. My partner works and lives with me',
    'I look after my mum. My brother lives with me',
  ])('is not the person cared for: %s', async (text) => expect((await said(text)).details?.cared_lives).toBeUndefined())

  it.each([
    'I look after my mum who is 82 and lives with me',
    "My mum can't cope on her own. She's 80 with dementia and lives with me. I look after her.",
    "I'm caring for my dad and he lives with us",
  ])('is the person cared for: %s', async (text) => expect((await said(text)).details?.cared_lives).toBe('yes'))

  it('keeps the single person discount for a parent whose cared-for child lives with them', () => {
    const person: PersonData = {
      ...createEmptyPerson(), nation: 'england', age: 35, relationship_status: 'single', housing_tenure: 'rent_private', is_carer: true,
      children: [{ age: 7, has_additional_needs: true, disability_benefit: 'dla_middle_care' as never, in_education: true }],
      details: { care_ticks: 'lives' },
    }
    const result = checkEligibility([{ id: 'council_tax_single_person_discount' } as never], person, [])
    expect(result[0]).toMatchObject({ eligible: true, confidence: 'likely' })
  })
})
