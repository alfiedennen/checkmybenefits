import { describe, it, expect } from 'vitest'
import { trustedModelData } from '../../src/engine/turn.ts'
import { checkEligibility } from '../../src/engine/eligibility-rules.ts'
import { extractFromMessage } from '../../src/services/message-extractor.ts'
import { extractPartnerStudy, readPartnerStudy } from '../../src/services/study-text.ts'
import { supportedSituations, supportsTenure, supportsRelationship } from '../../src/services/model-support.ts'
import entitlements from '../../src/data/entitlements.json'
import { createEmptyPerson, type PersonData } from '../../src/types/person.ts'
import type { EntitlementDefinition } from '../../src/types/entitlements.ts'

const child = (age: number) => ({ age, has_additional_needs: false, disability_benefit: 'none' as const, in_education: age >= 4 && age <= 18 })
const modelAges = (text: string, ages: number[]) => {
  const fromCode = extractFromMessage(text)
  const result = trustedModelData({ children: ages.map(child) }, text, fromCode).children ?? fromCode.children
  return result?.map((c) => c.age)
}

describe('months that are not a child’s age', () => {
  it.each([
    ["I've been on Universal Credit for 12 months. I have three children, 8, 11 and my youngest is 3.", [8, 11, 3]],
    ['I have a 15 year old, and a girl aged 10. I lost my job 3 weeks ago.', [15, 10]],
    ["I've been out of work for 12 months and my kids are 12 and 7", [12, 7]],
  ])('%s', (text, ages) => {
    expect(modelAges(text, ages)).toEqual(ages)
  })

  it('a pregnancy in weeks is not a baby', () => {
    expect(extractFromMessage('My daughter is 18 weeks pregnant and lives with me').children).toBeUndefined()
  })
})

describe('whose death is dated', () => {
  it.each(['My husband died last month. My mum died two years ago', "My dad died 3 years ago and I've just lost my husband", 'My wife passed away last week, we married 30 years ago'])('%s', (text) => {
    expect(extractFromMessage(text).months_since_bereavement).toBeUndefined()
  })

  it('hears a date put first', () => {
    expect(extractFromMessage('Two years ago my wife died').months_since_bereavement).toBe(24)
  })
})

describe('a partner’s studies', () => {
  it.each([
    ['Yes, at university, and she works weekends', 'full_time_advanced'],
    ['Yes, she works part time and studies full time at uni', 'full_time_advanced'],
    ["Yes, at college, she's also working", 'full_time_further'],
    ['She works', 'not_studying'],
    ['No', 'not_studying'],
    ['No idea', undefined],
  ])('reads the reply: %s', (text, expected) => {
    expect(readPartnerStudy(text)).toBe(expected)
  })

  it.each(["I'm a full time student and my wife is at college one evening a week", "My daughter's boyfriend is at uni", 'My partner is at uni open days with our son'])('is not taken from a passing mention: %s', (text) => {
    expect(extractPartnerStudy(text)).toBeUndefined()
  })
})

describe('true facts the model may find', () => {
  it.each(["My job's gone", 'They closed the factory where I worked', 'The shop I worked in shut down'])('a redundancy: %s', (text) => {
    expect(trustedModelData({ recently_redundant: true }, text, {}).recently_redundant).toBe(true)
  })

  it.each(["I can't find work", "I couldn't find a job after college", "I haven't got a job", 'I got the sack'])('a lost job: %s', (text) => {
    expect(supportedSituations(['lost_job'], text)).toEqual(['lost_job'])
  })

  it('owning is about a home', () => {
    expect(supportsTenure('own_outright', 'I live on my own')).toBe(false)
    expect(supportsTenure('own_outright', 'help with my own bills')).toBe(false)
    expect(supportsTenure('own_outright', 'I own my own home')).toBe(true)
    expect(supportsTenure('living_with_family', "I'm in my mum's spare room")).toBe(true)
    expect(supportsTenure('mortgage', 'we are buying our house')).toBe(true)
    expect(supportsRelationship('couple_married', 'me and the hubby')).toBe(true)
  })

  it('"send" is not special educational needs', () => {
    expect(supportedSituations(['child_struggling_school'], 'Can you send me information')).toEqual([])
  })
})

describe('older people in Scotland and Wales', () => {
  const all = entitlements.entitlements as unknown as EntitlementDefinition[]
  it.each(['wales', 'scotland'] as const)('can still check a council tax reduction in %s', (nation) => {
    for (const data of [{}, { income_band: 'under_50270' as const }] satisfies Partial<PersonData>[]) {
      const person = { ...createEmptyPerson(), nation, age: 75, housing_tenure: 'rent_social' as const, relationship_status: 'single' as const, ...data }
      const found = checkEligibility(all.filter((e) => e.id === `council_tax_reduction_${nation}`), person, [])
      expect(found[0]?.confidence).toBe('worth_checking')
    }
  })
})

describe('whose fact it is', () => {
  const model = (text: string, data: Partial<PersonData>) => trustedModelData(data, text, extractFromMessage(text))

  it('a parent’s age is not the carer’s', () => {
    const text = "My mum can't cope on her own anymore. She's 80 with dementia and lives with me. I look after her about 40 hours a week."
    expect(model(text, { age: 80 }).age).toBeUndefined()
    expect(model('I was a CTO, 52, living in Bath', { age: 52 }).age ?? extractFromMessage('I was a CTO, 52, living in Bath').age).toBe(52)
  })

  it('someone whose wife has died is widowed', () => {
    const text = "I'm 68 and I live on my own in Belfast. My wife passed away two years ago."
    expect(extractFromMessage(text).relationship_status).toBe('widowed')
    expect(model(text, { relationship_status: 'couple_married' }).relationship_status).toBeUndefined()
  })
})

describe('a pregnancy that was said', () => {
  it('is not cancelled by the model', () => {
    const text = "We're expecting our first baby in April."
    expect(trustedModelData({ is_pregnant: false }, text, extractFromMessage(text)).is_pregnant).toBeUndefined()
  })
})
