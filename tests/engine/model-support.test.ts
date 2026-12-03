import { describe, it, expect } from 'vitest'
import { trustedModelData } from '../../src/engine/turn.ts'
import { extractFromMessage } from '../../src/services/message-extractor.ts'
import { supportedSituations, supportsRelationship, supportsTenure } from '../../src/services/model-support.ts'
import { readAnswer } from '../../src/engine/questions.ts'
import { createEmptyPerson } from '../../src/types/person.ts'

const check = (text: string, data: Parameters<typeof trustedModelData>[0], asked?: string) =>
  trustedModelData(data, text, extractFromMessage(text), asked)
const ages = (text: string) => extractFromMessage(text).children?.map((c) => c.age)

describe('ages given in months', () => {
  it.each([
    ["I'm 27, my kids are 4 months and 6", [0, 6]],
    ['I have a 6 year old and a 4 month old', [6, 0]],
    ['my son is 8 months', [0]],
    ['my daughter is 18 months old', [1]],
    ['two kids aged 5 and 8', [5, 8]],
    ['3 kids aged 14, 9, and 5', [14, 9, 5]],
    ['my children are 5 and 8 and I work 20 hours a week', [5, 8]],
  ])('%s', (text, expected) => {
    expect(ages(text)).toEqual(expected)
  })

  it('does not take days a week for an age', () => {
    expect(ages('the kids are 3 days a week at nursery')).toBeUndefined()
  })

  it('reads them in reply to the ages question', () => {
    expect(readAnswer('children_ages', '4 months and 6', createEmptyPerson(), []).children?.map((c) => c.age)).toEqual([0, 6])
  })

  it('prefers what code read to the model', () => {
    const model = { children: [{ age: 4, has_additional_needs: false, disability_benefit: 'none' as const, in_education: true }] }
    expect(check('my kids are 4 months and 6', model).children).toBeUndefined()
  })
})

describe('a story the model made up', () => {
  const carer = "My mum can't cope on her own anymore. She's 80 with dementia and lives with me."

  it('is not a marriage or a move back home', () => {
    const result = check(carer, { relationship_status: 'couple_married', housing_tenure: 'living_with_family' })
    expect(result.relationship_status).toBeUndefined()
    expect(result.housing_tenure).toBeUndefined()
  })

  it('is not a redundancy', () => {
    expect(check("I've been on Universal Credit for 12 months and can't find a role", { recently_redundant: true })).toEqual({})
  })

  it('is not a child struggling at school', () => {
    expect(supportedSituations(['child_struggling_school', 'new_baby'], "I'm a single mum, my kids are 4 months and 6")).toEqual(['new_baby'])
    expect(supportedSituations(['child_struggling_school'], 'my youngest has autism')).toEqual(['child_struggling_school'])
  })

  it.each([
    ['couple_married', 'My husband and I rent'],
    ['couple_cohabiting', 'me and my boyfriend'],
    ['separated', 'my partner left me last month'],
    ['widowed', 'My husband died last month'],
    ['single', "I'm a single mum"],
  ] as const)('keeps %s when said', (value, text) => {
    expect(supportsRelationship(value, text)).toBe(true)
  })

  it.each([
    ['couple_married', 'My brother is married'],
    ['widowed', 'my dad died'],
    ['couple_cohabiting', "I don't have a partner"],
  ] as const)('drops %s: %s', (value, text) => {
    expect(supportsRelationship(value, text)).toBe(false)
  })

  it.each([
    ['living_with_family', 'I live with my parents'],
    ['living_with_family', "I'm staying at my mum's"],
    ['own_outright', 'no mortgage, it is all ours'],
    ['rent_social', 'we are in a council flat'],
    ['rent_private', 'my landlord is putting it up'],
    ['homeless', 'sleeping on a mate\'s sofa'],
  ] as const)('keeps %s: %s', (value, text) => {
    expect(supportsTenure(value, text)).toBe(true)
  })

  it.each([
    ['living_with_family', 'my mum lives with me'],
    ['rent_social', 'I cannot pay my council tax'],
  ] as const)('drops %s: %s', (value, text) => {
    expect(supportsTenure(value, text)).toBe(false)
  })

  it('trusts the model in reply to the question about it', () => {
    expect(check('me and Sam', { relationship_status: 'couple_cohabiting' }, 'household').relationship_status).toBe('couple_cohabiting')
  })
})
