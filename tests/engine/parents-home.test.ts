import { describe, expect, it } from 'vitest'
import { createSession, runTurn } from '../../src/engine/turn.ts'
import { checkEligibility } from '../../src/engine/eligibility-rules.ts'
import { extractFromMessage } from '../../src/services/message-extractor.ts'

const quiet = { callModel: async () => ({ text: '' }), postcodeDetails: async () => ({}), buildBundle: async () => ({}) as never }
const offered = (id: string, person: Parameters<typeof checkEligibility>[1]) => checkEligibility([{ id } as never], person, []).length > 0

describe('living in a parent\'s home', () => {
  it.each([
    "I'm 52, I lost my job a year ago and I live with my dad who owns the house, I pay him rent.",
    "I'm 52 and living at my parents' home and paying rent",
    'Living at parents home and paying rent',
    "I'm 30 and I live with my mum",
    'I am 24 and still living with my parents',
    "I've moved back in with my mum and dad",
  ])('has no council tax bill of their own: %s', async (text) => {
    let { session } = await runTurn(createSession(), text, quiet)
    ;({ session } = await runTurn(session, 'Just me', quiet))
    expect(session.person.housing_tenure).toBe('living_with_family')
    expect(offered('council_tax_single_person_discount', session.person)).toBe(false)
    expect(offered('council_tax_support_working_age', session.person)).toBe(false)
  })

  it('treats a parent who lives elsewhere as a landlord', () => {
    expect(extractFromMessage('My dad owns the house but is not there, he lives abroad, and I pay him rent').housing_tenure).toBe('rent_private')
    expect(extractFromMessage("No, my parent owns the house but isn't present and is a landlord").housing_tenure).toBe('rent_private')
  })

  it.each([
    'My mum lives with me in my flat, which I rent',
    'I rent privately and my dad lives with us',
    "I don't live with my parents, I rent privately",
    'I used to live with my mum but now I rent a flat',
    'I own my house and I live with my mum',
  ])('is not read from: %s', (text) => expect(extractFromMessage(text).housing_tenure).not.toBe('living_with_family'))
})
