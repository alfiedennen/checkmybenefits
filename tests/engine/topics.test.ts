import { describe, it, expect } from 'vitest'
import { createSession, runTurn, trustedModelData, correctFact, addTopic, markClaimed, FINISH, type Session, type TurnDeps } from '../../src/engine/turn.ts'
import { buildBundle } from '../../src/engine/bundle-builder.ts'
import { mentionedTopics, preTicked, readTicks, saidWhoBirth, TOPICS, TOPIC_QUESTIONS } from '../../src/engine/topics.ts'
import { describeFacts, forget } from '../../src/engine/facts.ts'
import { readAnswer, type QuestionId } from '../../src/engine/questions.ts'
import { createEmptyPerson, type PersonData } from '../../src/types/person.ts'

const person = (o: Partial<PersonData> = {}): PersonData => ({ ...createEmptyPerson(), ...o })

let calls = 0
const deps: TurnDeps = {
  callModel: async () => { calls++; return { text: '' } },
  postcodeDetails: async () => ({ nation: 'scotland', local_authority: 'Glasgow City' }),
  buildBundle,
}

const OPENING = "I'm a single mum in Glasgow. I'm 27, my kids are 4 months and 6, I work part time and earn about £8,000 a year. I rent privately, £700 a month."
const ANSWERS: Partial<Record<QuestionId, string>> = { health: 'No', savings: 'No', postcode: 'G12 8QQ', existing_claims: 'Child Benefit', rent_amount: '£700', full_postcode: 'G12 8QQ' }

/** Answers questions until the one named comes up, or until results */
async function until(stop: QuestionId | null, answers = ANSWERS) {
  let r = await runTurn(createSession(), OPENING, deps)
  for (let i = 0; i < 30 && r.session.pending && r.session.pending.id !== stop; i++) {
    r = await runTurn(r.session, answers[r.session.pending.id] ?? 'Skip', deps)
  }
  return r
}

const ids = (r: Awaited<ReturnType<typeof runTurn>>) => [
  ...r.bundle!.gateway_entitlements,
  ...r.bundle!.independent_entitlements,
  ...r.bundle!.cascaded_entitlements.flatMap((g) => g.entitlements),
].map((e) => e.id)

describe('the tick screen', () => {
  it('reads its own labels, and nothing else, as ticks', () => {
    expect(readTicks('Pregnant or a new baby; Looking after someone')).toEqual(['baby', 'care'])
    expect(readTicks('None of these')).toEqual([])
    expect(readTicks("I've got a lot going on")).toBeNull()
    for (const t of TOPICS) expect(readTicks(t.label)).toEqual([t.id])
  })

  it('ticks in advance only what was said', () => {
    expect(preTicked(person({ children: [{ age: 0, has_additional_needs: false, disability_benefit: 'none', in_education: false }] }), [])).toEqual(['baby'])
    expect(preTicked(person({}), [])).toEqual([])
    expect(mentionedTopics('I was in the army and I am behind with my rent')).toEqual(['forces', 'debt'])
    expect(mentionedTopics('I have never served in the forces and I have no debts')).toEqual([])
  })

  it('every topic has at least one question', () => {
    // Ticking the visa line asks nothing more: it marks the results that count as public funds
    for (const t of TOPICS.filter((t) => t.id !== 'visa')) expect(TOPIC_QUESTIONS.some((q) => q.topic === t.id), t.id).toBe(true)
  })

  it('every offered reply can be read', () => {
    const p = person({ cared_for_person: { relationship: 'parent', age: 80, disability_benefit: 'none', needs_help_daily_living: true } })
    for (const q of TOPIC_QUESTIONS) {
      for (const option of q.options) expect(Object.keys(readAnswer(q.id, option, p)), `${q.id}: ${option}`).not.toHaveLength(0)
    }
  })

  it('shows what was picked up from the first message', async () => {
    const r = await runTurn(createSession(), OPENING, deps)
    expect(r.reply.facts?.map((f) => f.id)).toEqual(expect.arrayContaining(['age', 'children', 'income', 'housing']))
  })

  it('comes once, after the basics, with the baby ticked; sending ticks needs no model', async () => {
    const r = await until('topics')
    expect(r.reply.tickList?.selected).toContain('baby')
    const before = calls
    const next = await runTurn(r.session, 'Pregnant or a new baby', deps)
    expect(calls).toBe(before)
    expect(next.session.person.topics).toEqual(['baby'])
    expect(next.session.pending?.id).toBe('who_birth')
  })

  it('asks nothing further about topics left unticked', async () => {
    let r = await until('topics')
    r = await runTurn(r.session, 'None of these', deps)
    expect(TOPIC_QUESTIONS.map((q) => q.id as string)).not.toContain(r.session.pending?.id)
  })
})

describe('who is having the baby', () => {
  it('is taken from their words', () => {
    expect(saidWhoBirth("I'm pregnant")).toBe('me')
    expect(saidWhoBirth('My girlfriend is 5 months pregnant')).toBe('partner')
    expect(saidWhoBirth("We're expecting our first")).toBeUndefined()
  })

  it('a partner is not offered the pregnant person’s help', async () => {
    const p = person({ age: 30, relationship_status: 'couple_cohabiting', is_pregnant: true, expecting_first_child: true })
    const answer = readAnswer('who_birth', 'My partner', p)
    expect(answer.is_pregnant).toBe(false)
    expect(answer.expecting_first_child).toBe(true)
  })
})

describe('results early, and changes afterwards', () => {
  it('offers to show results only once the basics are known', async () => {
    const first = await runTurn(createSession(), "I've lost my job", deps)
    expect(first.reply.canFinish).toBeUndefined()
    const r = await until('topics')
    expect(r.reply.canFinish).toBe(true)
    const done = await runTurn(r.session, FINISH, deps)
    expect(done.bundle).toBeDefined()
    expect(done.session.pending).toBeNull()
  })

  it('a corrected fact is asked again and the results rebuilt', async () => {
    const done = await until(null)
    expect(done.bundle).toBeDefined()
    const asked = await correctFact(done.session, 'age', deps)
    expect(asked.session.pending?.id).toBe('age')
    const again = await runTurn(asked.session, '67', deps)
    expect(again.session.person.age).toBe(67)
    let r = again
    for (let i = 0; i < 10 && r.session.pending; i++) r = await runTurn(r.session, 'Skip', deps)
    expect(ids(r)).not.toContain('universal_credit')
  })

  it('after an early finish, only the corrected thing is asked', async () => {
    const early = await runTurn((await until('topics')).session, FINISH, deps)
    const asked = await correctFact(early.session, 'income', deps)
    expect(asked.session.pending?.id).toBe('income')
    const again = await runTurn(asked.session, '£9,000 a year', deps)
    expect(again.bundle).toBeDefined()
  })

  it('a fact with nothing to ask is simply taken away', () => {
    const { person: p, asked } = forget(person({ recently_redundant: true }), 'redundant')
    expect(p.recently_redundant).toBeUndefined()
    expect(asked).toEqual([])
  })

  it('a topic can be added from the results', async () => {
    const done = await until(null)
    const added = await addTopic(done.session, 'forces', deps)
    expect(added.session.pending?.id).toBe('service_injury')
    const next = await runTurn(added.session, 'No', deps)
    expect(next.bundle).toBeDefined()
  })

  it('"I already get this" leaves it out', async () => {
    const done = await until(null)
    expect(ids(done)).toContain('scottish_child_payment')
    const r = await markClaimed(done.session as Session, 'scottish_child_payment', deps)
    expect(ids(r)).not.toContain('scottish_child_payment')
    expect(r.bundle!.already_claiming?.map((c) => c.id)).toContain('scottish_child_payment')
    expect(describeFacts(r.session.person).find((f) => f.id === 'claims')?.value).toContain('Scottish Child Payment')
  })
})

describe('found by walking it in a browser', () => {
  it('a letter is not a postcode', () => {
    const text = "I'm a single mum in Glasgow"
    expect(trustedModelData({ postcode: 'G' }, text, {}).postcode).toBeUndefined()
    expect(trustedModelData({ postcode: 'G12' }, 'I live in G12', {}).postcode).toBe('G12')
  })

  it('says children’s ages plainly', () => {
    const child = (age: number) => ({ age, has_additional_needs: false, disability_benefit: 'none' as const, in_education: false })
    expect(describeFacts(person({ children: [child(0), child(6)] })).find((f) => f.id === 'children')?.value).toBe('under 1 and 6')
  })
})
