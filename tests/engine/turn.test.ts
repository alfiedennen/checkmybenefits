import { describe, it, expect, vi } from 'vitest'
import { createSession, runTurn, acknowledgement, trustedModelData, type Session, type TurnDeps } from '../../src/engine/turn.ts'
import { readAnswer, readIncome, nextQuestion, type QuestionId } from '../../src/engine/questions.ts'
import { buildBundle } from '../../src/engine/bundle-builder.ts'
import { createEmptyPerson } from '../../src/types/person.ts'
import { topicQuestion } from '../../src/engine/topics.ts'
import type { PersonData } from '../../src/types/person.ts'
import type { AIResponse } from '../../src/services/ai.ts'

const person = (overrides: Partial<PersonData> = {}): PersonData => ({ ...createEmptyPerson(), ...overrides })

function deps(model: (text: string) => AIResponse = () => ({ text: '' })) {
  const callModel = vi.fn(async (text: string) => model(text))
  const d: TurnDeps = {
    callModel,
    postcodeDetails: async (p) => ({ nation: 'england', postcode_partial: p.length < 5 || undefined }),
    buildBundle,
  }
  return { d, callModel }
}

/** Hold a conversation, answering whatever the app asks. */
async function converse(opening: string, answers: Partial<Record<QuestionId, string>>, d: TurnDeps) {
  let result = await runTurn(createSession(), opening, d)
  const asked: QuestionId[] = []
  for (let i = 0; i < 20 && result.session.pending; i++) {
    const id = result.session.pending.id
    asked.push(id)
    // Unless a test says otherwise, the tick screen and its questions are passed over
    const reply = answers[id] ?? (id === 'topics' || topicQuestion(id) ? 'Skip' : undefined)
    if (reply === undefined) throw new Error(`No answer prepared for "${id}": ${result.session.pending.message}`)
    result = await runTurn(result.session, reply, d)
  }
  return { ...result, asked }
}

const ids = (r: { bundle?: Awaited<ReturnType<typeof buildBundle>> }) => [
  ...r.bundle!.gateway_entitlements,
  ...r.bundle!.independent_entitlements,
  ...r.bundle!.cascaded_entitlements.flatMap((g) => g.entitlements),
].map((e) => e.id)

const PERSONA = "I'm a software engineer at CTO level, 52, living in Bath. I've been on Universal Credit for 12 months because I can't find a role. My parent owns the house I live in but doesn't live here - they're my landlord and I pay them rent."

describe('a whole conversation, with the model saying nothing useful', () => {
  const answers: Partial<Record<QuestionId, string>> = {
    household: 'I live alone, single, no children',
    income: 'Nothing',
    health: 'No',
    savings: 'No',
    postcode: 'BA2 3PD',
    existing_claims: 'Nothing else',
    rent_help: 'Only part of it',
    full_postcode: 'BA2 3PD',
  }

  it('asks only what is missing, never twice, and reaches the right results', async () => {
    const { d } = deps()
    const r = await converse(PERSONA, answers, d)
    expect(new Set(r.asked).size).toBe(r.asked.length)
    expect(r.asked).not.toContain('age')
    expect(r.asked).not.toContain('employment')
    expect(r.asked).not.toContain('housing')
    expect(r.session.person).toMatchObject({
      age: 52, employment_status: 'unemployed', housing_tenure: 'rent_private', income_band: 'under_7400',
      has_disability_or_health_condition: false, claimed_benefits: ['universal_credit'], rent_help: 'partial',
    })
    expect(ids(r)).not.toContain('universal_credit')
    expect(ids(r)).not.toContain('pip')
    expect(r.bundle!.rent_advice).toBeDefined()
  })

  it('still works when the model cannot be reached', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { d } = deps()
    d.callModel = async () => { throw new Error('down') }
    const r = await converse(PERSONA, answers, d)
    expect(r.bundle).toBeDefined()
    vi.restoreAllMocks()
  })
})

describe('other households', () => {
  it('a family: asks ages when only told there are children', async () => {
    const { d } = deps()
    const r = await converse("I've just lost my job and I have two children", {
      age: '34', household: 'Me and my partner', children_ages: '3 and 7', income: '£12,500 to £25,000',
      housing: 'Rent from council or housing association', health: 'No', savings: 'No', postcode: 'LS1 1BA',
      existing_claims: 'None', rent_amount: '£600', full_postcode: 'Skip',
    }, d)
    expect(r.asked).toContain('rent_amount')
    expect(r.session.person.monthly_rent).toBe(600)
    expect(r.asked).toContain('children_ages')
    expect(r.session.person.children.map((c) => c.age)).toEqual([3, 7])
    expect(ids(r)).toContain('child_benefit')
  })

  it('an ageing parent: asks about the parent first, and not about savings for a pensioner', async () => {
    const { d } = deps((t) => (t.includes('cope') ? { text: 'I am sorry to hear that.', situations: ['ageing_parent'] } : { text: '' }))
    const r = await converse("My mum can't cope on her own anymore", {
      cared_for: "She's 82", caring_hours: '35 or more', age: '68', household: 'Just me', employment: 'Retired',
      income: 'about £9000 a year', housing: 'Own outright', health: 'No', postcode: 'NE1 7RU', existing_claims: 'None',
    }, d)
    expect(r.asked[0]).toBe('cared_for')
    expect(r.asked).not.toContain('savings')
    expect(r.session.person.cared_for_person?.age).toBe(82)
    expect(r.session.person.age).toBe(68)
    expect(ids(r)).toContain('attendance_allowance')
  })

  it('a homeless person is not asked for a postcode, but is asked which nation they are in', async () => {
    const { d } = deps()
    const r = await converse("I'm 24 and sleeping rough, not working", {
      household: 'Just me', children: 'No children', income: 'Nothing', health: 'No', savings: 'No', existing_claims: 'None', nation: 'Scotland',
    }, d)
    expect(r.asked).not.toContain('postcode')
    expect(r.asked).not.toContain('full_postcode')
    expect(r.asked).toContain('nation')
    expect(r.session.person.nation).toBe('scotland')
    expect(r.bundle?.nation).toBe('scotland')
  })
})

describe('details the opening message gives away', () => {
  const start = async (text: string, model: () => AIResponse = () => ({ text: '' })) => (await runTurn(createSession(), text, deps(model).d)).session

  it('knows a single parent or new baby means children', async () => {
    expect((await start("i'm self employed, single parent, autism and adhd")).person.has_children_without_ages).toBe(true)
    expect((await start("just had our second bairn, I'm 30")).person.children.map((c) => c.age)).toEqual([0])
  })

  it('asks an age rather than assuming one from "I\'m old"', async () => {
    const s = await start("I'm old and I need help, I can't manage on my own", () => ({ text: '', personData: { age: 70 } }))
    expect(s.person.age).toBeUndefined()
    expect(s.pending?.id).toBe('age')
  })

  it('ignores a cared-for person the model invents', async () => {
    const s = await start("I can't manage on my own any more", () => ({ text: '', personData: { cared_for_person: { relationship: 'parent', age: 82, disability_benefit: 'none', needs_help_daily_living: true } } }))
    expect(s.person.cared_for_person).toBeUndefined()
  })

  it('keeps the rate of a benefit named in answer to the claims question', () => {
    expect(readAnswer('existing_claims', "I'm on PIP enhanced rate mobility", person())).toMatchObject({ claimed_benefits: ['pip'], disability_benefit_received: 'pip_mobility_enhanced' })
  })
})

describe('replies that are not answers', () => {
  it('asks once more, then moves on', async () => {
    const { d } = deps()
    let r = await runTurn(createSession(), 'I need some help', d)
    const first = r.session.pending!.id
    r = await runTurn(r.session, 'what do you mean by that exactly', d)
    expect(r.session.pending!.id).toBe(first)
    expect(r.reply.content).toContain('Sorry, I did not catch that.')
    r = await runTurn(r.session, 'purple monkey dishwasher', d)
    expect(r.session.pending!.id).not.toBe(first)
  })

  it('does not stack a model apology on top of asking again', async () => {
    const { d } = deps(() => ({ text: 'Sorry, I misunderstood. That is fine.' }))
    let r = await runTurn(createSession(), 'I need some help', d)
    r = await runTurn(r.session, 'purple monkey dishwasher and other such things', d)
    expect(r.reply.content.startsWith('Sorry, I did not catch that.')).toBe(true)
  })

  it('accepts a skip without asking again', async () => {
    const { d } = deps()
    let r = await runTurn(createSession(), 'I need some help', d)
    const first = r.session.pending!.id
    r = await runTurn(r.session, 'Prefer not to say', d)
    expect(r.session.pending!.id).not.toBe(first)
  })
})

describe('short answers mean only what was asked', () => {
  it('does not consult the model, or read "None" as an income', async () => {
    const { d, callModel } = deps()
    const session: Session = { ...createSession(), person: person({ age: 40, relationship_status: 'single' }), pending: { id: 'children', message: '' } }
    const r = await runTurn(session, 'None', d)
    expect(callModel).not.toHaveBeenCalled()
    expect(r.session.person.children_confirmed).toBe(true)
    expect(r.session.person.income_band).toBeUndefined()
  })
})

describe('what the model is allowed to do', () => {
  it('may acknowledge, but not ask questions or name results', () => {
    expect(acknowledgement('I am sorry to hear that. How old is your parent? Their age might matter.')).toBe('I am sorry to hear that. Their age might matter.')
    expect(acknowledgement('Thanks. Could you tell me your postcode.')).toBe('Thanks.')
    expect(acknowledgement('You may be eligible for Universal Credit.')).toBe('')
  })

  it('cannot add facts the words do not support', () => {
    const invented: Partial<PersonData> = { age: 45, postcode: 'SW1A 1AA', income_band: 'under_16000', has_disability_or_health_condition: true, claimed_benefits: ['pip'] }
    expect(trustedModelData(invented, 'No health conditions', {})).toEqual({})
  })

  it('cannot overwrite a known fact the message does not mention', async () => {
    const { d } = deps(() => ({ text: 'Thanks for explaining.', personData: { housing_tenure: 'mortgage', employment_status: 'retired' } }))
    const session: Session = { ...createSession(), person: person({ housing_tenure: 'rent_private', employment_status: 'unemployed' }) }
    const r = await runTurn(session, 'it has been a really hard few months for me honestly', d)
    expect(r.session.person).toMatchObject({ housing_tenure: 'rent_private', employment_status: 'unemployed' })
  })

  it('puts its acknowledgement before the app question', async () => {
    const { d } = deps(() => ({ text: 'That sounds hard. How old is your dog?' }))
    const r = await runTurn(createSession(), 'I need some help with money', d)
    expect(r.reply.content.startsWith('That sounds hard.\n\n')).toBe(true)
    expect(r.reply.content).not.toContain('dog')
  })
})

describe('after results', () => {
  it('rebuilds when something changes and just replies when nothing does', async () => {
    const { d } = deps((t) => ({ text: t.includes('baby') ? 'Congratulations.' : 'You can print the page.' }))
    const done: Session = { ...createSession(), complete: true, person: person({ age: 30, relationship_status: 'single', employment_status: 'employed', income_band: 'under_25000', housing_tenure: 'rent_private', postcode: 'LS1 1BA', nation: 'england' }) }
    const chat = await runTurn(done, 'how do I save these results for later please', d)
    expect(chat.bundle).toBeUndefined()
    expect(chat.reply.content).toBe('You can print the page.')
    const update = await runTurn(done, "I forgot to say we're expecting a baby in the spring", d)
    expect(update.bundle).toBeDefined()
    expect(update.reply.content).toContain('updated')
  })
})

describe('reading replies', () => {
  it('reads incomes in the ways people write them', () => {
    expect(readIncome('Nothing')).toMatchObject({ income_band: 'under_7400', gross_annual_income: 0 })
    expect(readIncome('about 12 grand')).toMatchObject({ gross_annual_income: 12000 })
    expect(readIncome('£800 a month')).toMatchObject({ gross_annual_income: 9600 })
    expect(readIncome('£150 a week')).toMatchObject({ gross_annual_income: 7800 })
    expect(readIncome('9,500')).toMatchObject({ gross_annual_income: 9500 })
    expect(readIncome('£25,000 to £50,000')).toEqual({ income_band: 'under_50270' })
    expect(readIncome('£12,500 to £25,000')).toEqual({ income_band: 'under_25000' })
    expect(readIncome('Under £7,400')).toEqual({ income_band: 'under_7400' })
    expect(readIncome('not much')).toEqual({})
  })

  it('reads quick replies for every multiple-choice question', () => {
    for (const q of ['household', 'employment', 'income', 'housing', 'health', 'savings', 'caring_hours', 'daily_help'] as const) {
      const base = person({ children: q === 'health' ? [{ age: 5, has_additional_needs: false, disability_benefit: 'none', in_education: true }] : [] })
      const situations: string[] = []
      const states: Record<typeof q, Partial<PersonData>> = {
        household: {}, employment: {}, income: {}, housing: {}, health: {},
        savings: { income_band: 'under_7400' }, caring_hours: { is_carer: true, cared_for_person: { relationship: 'parent', age: 80, disability_benefit: 'none', needs_help_daily_living: true } },
        daily_help: { age: 70, has_disability_or_health_condition: true },
      }
      const p = { ...base, ...states[q] }
      const known: Partial<PersonData> = { cared_for_person: p.cared_for_person, age: 70, relationship_status: 'single', children_confirmed: true, employment_status: 'retired', income_band: 'under_7400', housing_tenure: 'own_outright', has_disability_or_health_condition: false, household_capital: 0, postcode: 'E1 6AN' }
      const target: Record<typeof q, keyof PersonData> = { household: 'relationship_status', employment: 'employment_status', income: 'income_band', housing: 'housing_tenure', health: 'has_disability_or_health_condition', savings: 'household_capital', caring_hours: 'carer_hours_per_week', daily_help: 'needs_help_with_daily_living' }
      const asking = { ...person(known), ...p, [target[q]]: undefined, ...(q === 'savings' ? { age: 40 } : {}) } as PersonData
      const question = nextQuestion(asking, situations, {})!
      expect(question.id, q).toBe(q)
      for (const reply of question.quickReplies!) {
        expect(Object.keys(readAnswer(q, reply.label, asking)).length, `${q}: ${reply.label}`).toBeGreaterThan(0)
      }
    }
  })
})

describe('income the model reports', () => {
  const zero: Partial<PersonData> = { gross_annual_income: 0, income_band: 'under_7400' }

  it('is dropped when it is nothing and the message never says so', () => {
    const text = "I'm a software engineer, 52, on Universal Credit for 12 months and can't find a role. I get help with paying rent. BA1 5LR"
    expect(trustedModelData(zero, text, {})).toEqual({})
  })

  it.each(['I have no money coming in at all', "I don't earn anything just now", 'We are only on benefits', 'I’ve got nothing since the job went'])('is kept when the message says there is none: %s', (text) => {
    expect(trustedModelData(zero, text, {})).toEqual(zero)
  })

  it('is dropped when the only numbers are ages', () => {
    expect(trustedModelData({ gross_annual_income: 20000 }, 'I am 52 with kids aged 4 and 10', {})).toEqual({})
  })

  it.each(['I make about 2,000 a month', 'my salary is thirty', 'I am on 28k'])('is kept when the message talks about money: %s', (text) => {
    expect(trustedModelData({ gross_annual_income: 24000 }, text, {})).toEqual({ gross_annual_income: 24000 })
  })

  it('accepts a bare figure in reply to the income question', () => {
    expect(trustedModelData({ gross_annual_income: 28000 }, 'roughly 28 between the two of us I think', {}, 'income')).toEqual({ gross_annual_income: 28000 })
  })

  it('takes its band from the amount, not from the model', async () => {
    const { d } = deps(() => ({ text: '', personData: { gross_annual_income: 28000, income_band: 'under_25000' } }))
    const r = await runTurn(createSession(), "We're both working, we earn about £28,000", d)
    expect(r.session.person.income_band).toBe('under_50270')
  })

  it('asks about income when the model has only guessed it', async () => {
    const { d } = deps(() => ({ text: '', personData: { ...zero, age: 52, employment_status: 'unemployed', relationship_status: 'single' } }))
    const r = await runTurn(createSession(), "I'm 52, single, and can't find a role. I get help with paying rent.", d)
    expect(r.session.person.income_band).toBeUndefined()
  })
})

describe('acknowledgement', () => {
  it('drops the model apologising for not understanding', () => {
    expect(acknowledgement('Sorry, I did not follow. That sounds hard.')).toBe('That sounds hard.')
  })
})

describe('a reply the safety filter blocked', () => {
  it('is not passed on ahead of the next question', () => {
    expect(acknowledgement("I wasn't able to generate a helpful response. Please try rephrasing your question about benefits.")).toBe('')
  })

  it('leaves the notice about the message itself', () => {
    expect(acknowledgement('I can only help with questions about UK benefits and entitlements. Please rephrase your question.')).toContain('UK benefits')
  })
})

describe('details the model leaves out', () => {
  it('reads a child with no disability award as having none', () => {
    const bare = { children: [{ age: 3 }, { age: 17 }], cared_for_person: { relationship: 'parent', age: 80 } } as unknown as Partial<PersonData>
    const trusted = trustedModelData(bare, 'My kids are 3 and 17 and I care for my mum who is 80', {})
    expect(trusted.children).toEqual([
      { age: 3, has_additional_needs: false, disability_benefit: 'none', in_education: false },
      { age: 17, has_additional_needs: false, disability_benefit: 'none', in_education: true },
    ])
    expect(trusted.cared_for_person?.disability_benefit).toBe('none')
  })
})

describe('model data that breaks the shape', () => {
  const text = 'My kids are 5 and 8'
  it.each<[string, unknown]>([['a number', 2], ['a null entry', [null]], ['bare ages', [5, 8]], ['empty entries', [{}]]])('ignores children given as %s', (_what, children) => {
    expect(trustedModelData({ children } as unknown as Partial<PersonData>, text, {}).children).toBeUndefined()
  })

  it('treats an unknown award as none, and drops what only a postcode lookup may set', () => {
    const odd = { children: [{ age: 5, disability_benefit: '' }], disability_benefit_received: 'yes', local_authority: 'Hackney' } as unknown as Partial<PersonData>
    const trusted = trustedModelData(odd, text, {})
    expect(trusted.children?.[0].disability_benefit).toBe('none')
    expect(trusted.disability_benefit_received).toBeUndefined()
    expect(trusted.local_authority).toBeUndefined()
  })
})
