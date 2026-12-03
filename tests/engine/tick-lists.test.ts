import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSession, runTurn, addTopic, correctFact, type Session, type TurnDeps } from '../../src/engine/turn.ts'
import { describeFacts } from '../../src/engine/facts.ts'
import { checkEligibility } from '../../src/engine/eligibility-rules.ts'
import { buildBundle } from '../../src/engine/bundle-builder.ts'
import { topicQuestion, TOPICS } from '../../src/engine/topics.ts'
import { nextQuestion } from '../../src/engine/questions.ts'
import { forModel, shareable, correctionForModel, WITHHELD } from '../../src/engine/private.ts'
import { buildSystemPrompt } from '../../src/services/system-prompt.ts'
import { sendMessage } from '../../src/services/ai.ts'
import type { PersonData } from '../../src/types/person.ts'
import type { Message } from '../../src/types/conversation.ts'
import type { EntitlementDefinition } from '../../src/types/entitlements.ts'
import data from '../../src/data/entitlements.json'

const entries = data.entitlements as unknown as EntitlementDefinition[]
const found = (p: Partial<PersonData>) =>
  checkEligibility(entries, { children: [], nation: 'england', ...p } as PersonData, []).map((r) => r.id)

const ask = (id: string, p: Partial<PersonData>) => topicQuestion(id)!.ticks!({ children: [], ...p } as PersonData)
const answer = (id: string, text: string, p: Partial<PersonData> = {}) => topicQuestion(id)!.read(text, { children: [], ...p } as PersonData)
const labels = (id: string, p: Partial<PersonData>, ...ids: string[]) => ask(id, p).filter((o) => ids.includes(o.id)).map((o) => o.label).join('; ')

describe('the follow-up tick lists', () => {
  it('shows each nation only the lines that lead somewhere', () => {
    expect(ask('health_ticks', { nation: 'wales', age: 40 }).map((o) => o.id)).toEqual(['hearing', 'memory', 'sight', 'sectioned', 'care_home'])
    expect(ask('health_ticks', { nation: 'scotland' }).map((o) => o.id)).toEqual(['memory'])
    expect(ask('health_ticks', { age: 70 }).map((o) => o.id)).not.toContain('hrt')
    expect(ask('course_ticks', { age: 30, study: 'full_time_further' })).toEqual([])
    expect(ask('course_ticks', { age: 20, study: 'full_time_further' }).map((o) => o.id)).toEqual(['dance'])
  })

  it('records ticks, none, and nothing for a skip', () => {
    const p = { age: 50 }
    expect(answer('health_ticks', labels('health_ticks', p, 'memory', 'sectioned'), p).details).toEqual({ health_ticks: 'memory,sectioned' })
    expect(answer('health_ticks', 'None of these', p).details).toEqual({ health_ticks: 'none' })
    expect(answer('health_ticks', 'Skip', p)).toEqual({})
  })

  it('opens each hidden entry only on its own tick', () => {
    const health = (ticks: string, p: Partial<PersonData> = {}) => found({ age: 50, topics: ['health'], details: { health_ticks: ticks }, ...p })
    expect(health('hearing')).toContain('nhs_hearing_aids')
    expect(health('hrt')).toContain('hrt_prepayment_certificate')
    expect(health('sectioned')).toContain('section_117_aftercare')
    for (const id of ['nhs_hearing_aids', 'hrt_prepayment_certificate', 'section_117_aftercare']) expect(health('none')).not.toContain(id)
    expect(found({ age: 30, topics: ['justice'], details: { justice_which: 'police' } })).toContain('police_station_legal_advice')
    expect(found({ age: 30, topics: ['justice'], details: { justice_which: 'visit' }, claimed_benefits: ['universal_credit'] })).toContain('help_with_prison_visits')
    expect(found({ age: 30, topics: ['justice'], details: { justice_which: 'neither' } })).not.toContain('help_with_prison_visits')
  })

  it('forgets an answer once its topic is unticked', () => {
    expect(found({ age: 50, topics: [], details: { health_ticks: 'sectioned' } })).not.toContain('section_117_aftercare')
  })

  it('keeps what was shown when a list is skipped, and removes it on none', () => {
    const carer: Partial<PersonData> = { age: 55, is_carer: true, carer_hours_per_week: 40, housing_tenure: 'own_outright', topics: ['care'], cared_for_person: { relationship: 'parent', age: 80, disability_benefit: 'attendance_allowance_higher', needs_help_daily_living: true } }
    const ids = ['council_tax_live_in_carer', 'council_tax_annexe_exempt', 'council_tax_in_care_home', 'nhs_funded_nursing_care', 'nhs_continence_products']
    const skipped = found(carer)
    for (const id of ids) expect(skipped, id).toContain(id)
    const none = found({ ...carer, details: { care_ticks: 'none' } })
    for (const id of ids) expect(none, id).not.toContain(id)
    expect(found({ ...carer, details: { care_ticks: 'lives' } })).toContain('council_tax_live_in_carer')
  })

  it('stops offering the single person discount once another adult lives there', () => {
    const base: Partial<PersonData> = { age: 52, relationship_status: 'single', housing_tenure: 'rent_private', is_carer: true, carer_hours_per_week: 40, topics: ['care'], cared_for_person: { relationship: 'parent', age: 78, disability_benefit: 'none', needs_help_daily_living: true } }
    const id = 'council_tax_single_person_discount'
    expect(found(base)).toContain(id)
    expect(found({ ...base, details: { care_ticks: 'none' } })).toContain(id)
    expect(found({ ...base, details: { care_ticks: 'lives' } })).not.toContain(id)
    expect(found({ ...base, details: { care_ticks: 'lives,memory' } })).toContain(id)
  })

  it('narrows course funding to the course', () => {
    const student: Partial<PersonData> = { age: 24, employment_status: 'student', study: 'full_time_advanced', topics: ['study'] }
    const funds = ['nhs_learning_support_fund', 'nhs_bursary_medical_dental', 'social_work_bursary', 'teacher_training_bursary', 'student_travel_grant']
    for (const id of funds) expect(found(student), id).toContain(id)
    for (const id of funds) expect(found({ ...student, details: { course_ticks: 'none' } }), id).not.toContain(id)
    expect(found({ ...student, details: { course_ticks: 'social_work' } }).filter((id) => funds.includes(id))).toEqual(['social_work_bursary'])
  })

  it('takes an apprenticeship as work, not study', () => {
    const read = answer('study_level', 'An apprenticeship', { employment_status: 'student' })
    expect(read).toMatchObject({ study: 'not_studying', employment_status: 'employed', details: { apprentice: 'yes' } })
    expect(found({ age: 19, topics: ['study'], ...read })).toContain('council_tax_apprentice')
    expect(answer('study_level', "I'm not an apprentice, part time", {})).toEqual({ study: 'part_time' })
  })

  it('puts the lists as tick screens that can be skipped', () => {
    const person: PersonData = { children: [], age: 40, relationship_status: 'single', children_confirmed: true, employment_status: 'employed', income_band: 'under_50270', housing_tenure: 'rent_private', has_disability_or_health_condition: true, postcode: 'LS1 1AA', nation: 'england', topics: ['health'], topics_confirmed: true, needs_help_with_daily_living: false, mobility_difficulty: false }
    const question = nextQuestion(person, [], { help_needed: 1, sight: 1, exemption: 1 })
    expect(question?.id).toBe('health_ticks')
    expect(question?.tickList).toMatchObject({ selected: [], canSkip: true })
  })
})

describe('typed replies, claims and changes', () => {
  const deps: TurnDeps = { callModel: async () => ({ text: '' }) as never, postcodeDetails: async () => ({}), buildBundle: async () => ({}) as never }
  const waiting = async (): Promise<Session> =>
    (await addTopic({ ...createSession(), person: { children: [], age: 40, nation: 'england', relationship_status: 'single', children_confirmed: true, employment_status: 'employed', income_band: 'under_50270', housing_tenure: 'own_outright', household_capital: 0, postcode: 'LS1 1AA', has_disability_or_health_condition: false, claims_confirmed: true, claimed_benefits: [], topics: [], topics_confirmed: true } }, 'justice', deps)).session

  it('asks once more when a typed reply cannot be read, then moves on', async () => {
    const first = await runTurn(await waiting(), 'my brother was released from prison last month', deps)
    expect(first.reply.content).toBe('Sorry, I did not catch that. Which fits?')
    expect(first.session.pending?.id).toBe('justice_which')
    const second = await runTurn(first.session, 'it is complicated', deps)
    expect(second.session.pending?.id).not.toBe('justice_which')
  })

  it('reads both things said at once', () => {
    expect(answer('justice_which', 'The police want to question me and I visit my dad in prison').details).toEqual({ justice_which: 'both' })
    expect(answer('justice_which', 'My son is in prison').details).toEqual({ justice_which: 'visit' })
    expect(answer('justice_which', 'I was released from prison last month')).toEqual({})
    expect(answer('health_ticks', 'No, none of those', { age: 40 }).details).toEqual({ health_ticks: 'none' })
  })

  it('shows each answer so that it can be changed', async () => {
    const done = (await runTurn(await waiting(), 'Both', deps)).session
    expect(describeFacts(done.person).find((f) => f.id === 'justice_which')).toMatchObject({ label: 'Police or prison', value: 'Both' })
    const again = await correctFact(done, 'justice_which', deps)
    expect(again.session.pending?.id).toBe('justice_which')
    expect(again.session.person.details?.justice_which).toBeUndefined()
    expect(correctionForModel('justice_which')).toBe('Change: an answer')
    expect(correctionForModel('age')).toBeUndefined()
  })

  it('keeps claims that would give an answer away', () => {
    const person: PersonData = { children: [], claimed_benefits: ['section_117_aftercare', 'police_station_legal_advice', 'universal_credit'] }
    expect(shareable(person).claimed_benefits).toEqual(['universal_credit'])
  })

  it('keeps an apprentice at college out of the student rules', async () => {
    const start: Session = { ...createSession(), person: { children: [], age: 19, topics: ['study'], topics_confirmed: true }, pending: { id: 'study_level', message: '' } }
    const after = await runTurn(start, "I'm doing an apprenticeship and studying at college one day a week", deps)
    expect(after.session.person).toMatchObject({ study: 'not_studying', details: { apprentice: 'yes' } })
    expect(after.session.person.employment_status).not.toBe('student')
  })

  it('sells no HRT certificate to someone whose prescriptions are free', () => {
    const base: Partial<PersonData> = { age: 45, topics: ['health'], details: { health_ticks: 'hrt' } }
    expect(found(base)).toContain('hrt_prepayment_certificate')
    expect(found({ ...base, claimed_benefits: ['universal_credit'], gross_annual_income: 0 })).not.toContain('hrt_prepayment_certificate')
  })
})

describe('answers kept from the model', () => {
  afterEach(() => vi.unstubAllGlobals())

  const police = TOPICS.find((t) => t.id === 'justice')!.label

  it('withholds the replies, and the police topic among the ticks', () => {
    expect(forModel('health_ticks', 'Trouble hearing')).toBe(WITHHELD)
    expect(forModel('care_ticks', 'anything typed at all')).toBe(WITHHELD)
    expect(forModel('justice_which', 'Both')).toBe(WITHHELD)
    expect(forModel('topics', `Studying or training; ${police}`)).toBe('Studying or training')
    expect(forModel('topics', police)).toBe('None of these')
    expect(forModel('topics', 'Studying or training')).toBeUndefined()
    expect(forModel(undefined, 'I was sectioned last year')).toBeUndefined()
  })

  it('leaves the recorded answers out of what the model is told', () => {
    const person: PersonData = { children: [], age: 40, topics: ['health', 'justice'], mentioned_topics: ['justice'], details: { health_ticks: 'sectioned', care_ticks: 'memory', justice_which: 'police', bills: 'water' } }
    expect(shareable(person)).toMatchObject({ topics: ['health'], mentioned_topics: [], details: { bills: 'water' } })
    const prompt = buildSystemPrompt('complete', person, [])
    for (const word of ['sectioned', 'health_ticks', 'care_ticks', 'justice']) expect(prompt, word).not.toContain(word)
  })

  it('sends none of it in a later message, through a whole conversation', async () => {
    const sent: string[] = []
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      sent.push(init.body)
      return { ok: true, json: async () => ({ content: [{ text: 'Thank you.' }] }) }
    })
    const history: Message[] = []
    let session: Session = {
      ...createSession(),
      person: { children: [], age: 40, nation: 'england', relationship_status: 'single', children_confirmed: true, employment_status: 'employed', income_band: 'under_50270', housing_tenure: 'rent_private', has_disability_or_health_condition: true, postcode: 'LS1 1AA', needs_help_with_daily_living: false, mobility_difficulty: false, claims_confirmed: true, claimed_benefits: [], monthly_rent: 700, topics: ['health', 'justice'], topics_confirmed: true },
    }
    const deps: TurnDeps = {
      callModel: (_t, c) => sendMessage(history, c.stage, c.person, c.situations, c.question),
      postcodeDetails: async () => ({}),
      buildBundle,
    }
    const say = async (text: string) => {
      history.push({ id: String(history.length), role: 'user', content: text, forModel: forModel(session.pending?.id, text), timestamp: 0 })
      const result = await runTurn(session, text, deps)
      session = result.session
      history.push({ id: String(history.length), role: 'assistant', content: result.reply.content, timestamp: 0 })
      return result
    }
    session = (await addTopic(session, 'justice', deps)).session
    for (let i = 0; session.pending && i < 12; i++) {
      const id = session.pending.id
      await say(id === 'health_ticks' ? session.pending.tickList!.options.find((o) => o.id === 'sectioned')!.label : id === 'justice_which' ? 'The police want to question me' : 'Skip')
    }
    expect(session.person.details).toMatchObject({ health_ticks: 'sectioned', justice_which: 'police' })
    await say('Actually can you tell me a bit more about what I might get with my rent please')
    expect(sent.length).toBeGreaterThan(0)
    const body = sent.join('\n')
    for (const word of ['Mental Health Act', 'sectioned', 'police want', 'health_ticks', 'justice']) expect(body, word).not.toContain(word)
  })
})

describe('who can tax a vehicle for less', () => {
  const id = 'vehicle_excise_duty_exemption'
  it('includes a disabled child and the armed forces awards', () => {
    expect(found({ age: 40, children: [{ age: 8, has_additional_needs: true, disability_benefit: 'dla_higher_mobility', in_education: true }] })).toContain(id)
    expect(found({ age: 40, claimed_benefits: ['armed_forces_independence_payment'] })).toContain(id)
    expect(found({ age: 40, claimed_benefits: ['war_pension'] })).toContain(id)
    expect(found({ age: 40 })).not.toContain(id)
  })
})
