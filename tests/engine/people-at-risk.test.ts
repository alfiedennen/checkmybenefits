/**
 * The protections for people a benefits checker can hurt: someone in crisis, someone
 * whose visa a claim could break, someone a claim would leave worse off, and anyone
 * the app would otherwise make a silent guess about.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { createSession, runTurn, correctFact, trustedModelData, type Session, type TurnDeps } from '../../src/engine/turn.ts'
import { questionFor, readAnswer, nextQuestion, type QuestionId } from '../../src/engine/questions.ts'
import { TOPICS, TOPIC_QUESTIONS, topicQuestion } from '../../src/engine/topics.ts'
import { buildBundle } from '../../src/engine/bundle-builder.ts'
import { viewOf } from '../../src/engine/result-view.ts'
import { describeFacts } from '../../src/engine/facts.ts'
import { shareable } from '../../src/engine/private.ts'
import { risksIn, safetyNotes, type Risk } from '../../src/engine/safety.ts'
import { adviceLines, linesFor, inWords, dial } from '../../src/engine/helplines.ts'
import { mentionsStatus, statusFlagged, cautionFor } from '../../src/engine/cautions.ts'
import { adviceTopic, isHypothetical, ANSWERS, WHAT_IF, OWN_CASE } from '../../src/engine/after-results.ts'
import { createEmptyPerson, type PersonData } from '../../src/types/person.ts'
import { hasNumber, numberFindings } from '../../scripts/page-check-helpers.ts'
import helplines from '../../src/data/helplines.json'
import publicFunds from '../../src/data/public-funds.json'
import entitlements from '../../src/data/entitlements.json'
import type { EntitlementBundle } from '../../src/types/entitlements.ts'

const person = (overrides: Partial<PersonData> = {}): PersonData => ({ ...createEmptyPerson(), ...overrides })

function deps(details: Partial<PersonData> = { nation: 'england', local_authority: 'Leeds' }) {
  const callModel = vi.fn(async () => ({ text: 'The model said this.' }))
  const d: TurnDeps = { callModel, postcodeDetails: async () => details, buildBundle }
  return { d, callModel }
}

const BASICS: Partial<Record<QuestionId, string>> = {
  age: '34', household: 'Just me', children: 'No children', employment: 'Not working', income: 'Nothing', housing: 'Rent privately',
  health: 'No', savings: 'No', postcode: 'LS1 1AA', existing_claims: 'None', rent_amount: '600', rent_help: 'No',
}

/** Hold a conversation, answering whatever the app asks */
async function converse(opening: string, answers: Partial<Record<QuestionId, string>>, d: TurnDeps) {
  let result = await runTurn(createSession(), opening, d)
  const first = result
  const asked: QuestionId[] = []
  const messages: Partial<Record<QuestionId, string>> = {}
  for (let i = 0; i < 30 && result.session.pending; i++) {
    const id = result.session.pending.id
    asked.push(id)
    messages[id] = result.reply.content
    const reply = answers[id] ?? (id === 'topics' || topicQuestion(id) ? 'Skip' : undefined)
    if (reply === undefined) throw new Error(`No answer prepared for "${id}": ${result.session.pending.message}`)
    result = await runTurn(result.session, reply, d)
  }
  return { ...result, first, asked, messages }
}

const all = (bundle: EntitlementBundle) => [...bundle.gateway_entitlements, ...bundle.independent_entitlements, ...bundle.cascaded_entitlements.flatMap((g) => g.entitlements)]
const ids = (bundle: EntitlementBundle) => all(bundle).map((e) => e.id)
const names = (lines: Array<{ id: string }>) => lines.map((l) => l.id)

afterEach(() => vi.unstubAllGlobals())

describe('noticing a crisis', () => {
  const SAID: Record<Risk, string[]> = {
    suicide: ["I don't want to be here any more", 'i want to die', "I can't go on like this", 'thinking about killing myself', 'I’ve been self-harming', 'feeling suicidal'],
    abuse: ['my husband hits me', 'my partner controls all my money', "he won't let me leave the house", "I'm scared of my ex", 'fleeing domestic abuse', 'my boyfriend is violent'],
    hunger: ["we've got no food in the house", "I haven't eaten for two days", "I can't afford to feed my kids", 'the kids are hungry', 'been using the food bank'],
    roofless: ["I'm sleeping in my car", 'sleeping rough since March', "I've got nowhere to sleep tonight", 'kicked out by my mum', 'sofa surfing at the minute'],
  }

  it('hears each kind in the words people use', () => {
    for (const [risk, lines] of Object.entries(SAID)) for (const line of lines) expect(risksIn(line), line).toContain(risk)
  })

  it('does not take a denial for a disclosure', () => {
    for (const line of ["I'm not suicidal, just skint", 'no thoughts of self harm', 'my husband has never hit me', 'we are not going hungry', 'I am not sleeping rough']) {
      expect(risksIn(line), line).toEqual([])
    }
  })

  it('is not set off by ordinary answers, or by any button or tick the app offers', () => {
    const offered: string[] = ['No money at all', 'Nothing', 'Not working', 'Too ill to work', 'I lost my job last week', 'I have no savings', ...TOPICS.map((t) => t.label)]
    for (const id of ['household', 'employment', 'income', 'housing', 'health', 'savings', 'postcode', 'nation', 'caring_hours'] as QuestionId[]) {
      offered.push(...(questionFor(id, person(), [])?.quickReplies ?? []).map((r) => r.label))
    }
    for (const q of TOPIC_QUESTIONS) {
      offered.push(...q.options, ...(q.ticks?.(person()) ?? []).map((t) => t.label))
    }
    for (const label of offered) {
      expect(risksIn(label).filter((r) => r === 'suicide' || r === 'abuse'), label).toEqual([])
    }
  })
})

describe('the help lines', () => {
  it('gives every line a way to reach it', () => {
    for (const line of helplines.lines) expect(Boolean(line.phone || line.sms || line.url), line.id).toBe(true)
    expect(new Set(helplines.lines.map((l) => l.id)).size).toBe(helplines.lines.length)
  })

  it('names a line that exists for every crisis, in every nation', () => {
    for (const nation of ['england', 'scotland', 'wales', 'northern_ireland', undefined] as const) {
      for (const note of safetyNotes(['suicide', 'abuse', 'hunger', 'roofless'], nation)) {
        expect(note.lines.length, `${note.risk} in ${nation}`).toBeGreaterThan(0)
        expect(note.lead).not.toBe('')
      }
    }
  })

  it('gives the lines for where someone lives, and every nation’s when that is not known', () => {
    expect(names(safetyNotes(['suicide'], 'england')[0].lines)).toEqual(['emergency', 'samaritans', 'shout'])
    expect(names(safetyNotes(['suicide'], 'northern_ireland')[0].lines)).toContain('lifeline_ni')
    expect(names(safetyNotes(['abuse'], 'wales')[0].lines)).toEqual(['emergency', 'abuse_wales', 'mens_advice'])
    const unknown = safetyNotes(['abuse'])[0].lines
    expect(names(unknown)).toEqual(['emergency', 'abuse_england', 'abuse_wales', 'abuse_scotland', 'abuse_ni', 'mens_advice'])
    expect(unknown.find((l) => l.id === 'abuse_scotland')?.where).toBe('Scotland')
    expect(safetyNotes(['roofless'], 'northern_ireland')[0].lead).toContain('Housing Executive')
  })

  it('sends each nation to its own advice line, with a number', () => {
    const numbers = (['england', 'scotland', 'wales', 'northern_ireland'] as const).map((nation) => {
      const lines = adviceLines(nation)
      expect(lines, nation).toHaveLength(1)
      expect(lines[0].phone, nation).toMatch(/^0800 /)
      return lines[0].phone
    })
    expect(new Set(numbers).size).toBe(4)
    expect(adviceLines()).toHaveLength(4)
    expect(inWords(adviceLines('scotland')[0])).toBe('Citizens Advice Scotland on 0800 028 1456')
    expect(dial('0808 2000 247')).toBe('tel:08082000247')
  })

  it('throws on a line that does not exist, so a typo cannot ship', () => {
    expect(() => linesFor(['samaritan'])).toThrow()
  })
})

describe('a crisis in the conversation', () => {
  it('answers with who can help before anything else, then offers to carry on', async () => {
    const { d } = deps()
    const r = await runTurn(createSession(), "I don't want to be here any more. I lost my job and I've got no money", d)
    expect(r.reply.safety?.map((n) => n.risk)).toEqual(['suicide'])
    expect(names(r.reply.safety![0].lines)).toContain('samaritans')
    expect(r.reply.content).toContain('When you are ready')
    expect(r.reply.content).toContain('How old are you?')
    // The model's words are not put beside the help lines
    expect(r.reply.content).not.toContain('The model said this')
    expect(r.session.safety).toEqual(['suicide'])
  })

  it('does not treat it as a failed answer to the question that was waiting', async () => {
    const { d } = deps()
    const first = await runTurn(createSession(), 'I need help with money', d)
    expect(first.session.pending?.id).toBe('age')
    const second = await runTurn(first.session, 'my husband controls all my money and he hits me', d)
    expect(second.reply.safety?.map((n) => n.risk)).toEqual(['abuse'])
    expect(second.session.pending?.id).toBe('age')
    expect(second.session.asked.age).toBe(1)
    expect(second.reply.content).not.toContain('Sorry, I did not catch that')
    expect(second.reply.safety![0].after).toContain('browser history')
    const third = await runTurn(second.session, '41', d)
    expect(third.session.person.age).toBe(41)
    expect(third.reply.safety).toBeUndefined()
  })

  it('does not take "my husband hits me" to mean they would claim as a couple: it asks', async () => {
    const { d } = deps()
    const r = await runTurn(createSession(), "My husband hits me and controls all the money. I'm 34 and need to get out", d)
    expect(r.reply.safety?.map((n) => n.risk)).toEqual(['abuse'])
    expect(r.session.person.relationship_status).toBeUndefined()
    expect(r.session.pending?.id).toBe('household')
    // Without the disclosure, the same words about a husband are taken as read
    const plain = await runTurn(createSession(), "My husband has lost his job. I'm 34", d)
    expect(plain.session.person.relationship_status).toBe('couple_married')
  })

  it('does not take being out of money this week to mean no income', () => {
    const nil = { gross_annual_income: 0, income_band: 'under_7400' as const }
    for (const said of [
      'I have no food and no money until next week',
      "I don't have any money for food",
      "I'm skint till Friday",
      'no money left after rent',
    ]) {
      expect(trustedModelData(nil, said, {}).gross_annual_income, said).toBeUndefined()
    }
    for (const said of ['I have no income at all', "I've got no money coming in", 'I have no income and no money for food', 'no money']) {
      expect(trustedModelData(nil, said, {}).gross_annual_income, said).toBe(0)
    }
  })

  it('does not take being short of money to mean out of work', () => {
    const none = { employment_status: 'unemployed' as const }
    for (const said of ['I have no food and no money until next week', "I can't pay my rent this month", 'We are really struggling']) {
      expect(trustedModelData(none, said, {}).employment_status, said).toBeUndefined()
    }
    for (const said of ['I lost my job last month', "I'm out of work", 'I was made redundant', "I don't work", 'the factory closed in March']) {
      expect(trustedModelData(none, said, {}).employment_status, said).toBe('unemployed')
    }
    // In reply to the question about work, the model's reading stands
    expect(trustedModelData(none, 'nothing at the moment', {}, 'employment').employment_status).toBe('unemployed')
  })

  it('answers every time for suicide and abuse, and once for the rest', async () => {
    const { d } = deps()
    let r = await runTurn(createSession(), "I want to die and we've got no food", d)
    expect(r.reply.safety?.map((n) => n.risk)).toEqual(['suicide', 'hunger'])
    r = await runTurn(r.session, "I mean it, I want to die. No food since Monday", d)
    expect(r.reply.safety?.map((n) => n.risk)).toEqual(['suicide'])
  })

  it('still answers after the results are shown, and leaves them alone', async () => {
    const { d } = deps()
    const done = await converse("I'm 34 and I lost my job", BASICS, d)
    expect(done.bundle).toBeDefined()
    const r = await runTurn(done.session, "I can't go on like this", d)
    expect(r.reply.safety?.map((n) => n.risk)).toEqual(['suicide'])
    expect(r.reply.content).toBe('Your results are still below.')
    expect(r.bundle).toBeUndefined()
    expect(r.session.person).toEqual(done.session.person)
  })

  it('tells someone with nowhere to live who has a duty to help, even from a button', async () => {
    const { d } = deps()
    const first = await runTurn(createSession(), "I'm 24 and need help", d)
    const answers: Partial<Record<QuestionId, string>> = { ...BASICS, housing: 'No fixed home', nation: 'Wales' }
    let r = first
    for (let i = 0; i < 12 && r.session.pending?.id !== 'health'; i++) r = await runTurn(r.session, answers[r.session.pending!.id]!, d)
    expect(r.session.person.housing_tenure).toBe('homeless')
    expect(r.reply.safety?.map((n) => n.risk)).toEqual(['roofless'])
    expect(r.reply.safety![0].lead).toContain('duty to help')
  })
})

describe('someone with no home', () => {
  it('is asked about work, income and which nation they are in, and never for a postcode', async () => {
    const { d } = deps()
    const r = await converse("I'm 24 and sleeping in my car", { ...BASICS, nation: 'Wales' }, d)
    expect(r.session.person.housing_tenure).toBe('homeless')
    expect(r.asked).toEqual(expect.arrayContaining(['employment', 'income', 'nation']))
    expect(r.asked).not.toContain('postcode')
    expect(r.asked).not.toContain('housing')
    expect(r.bundle?.nation).toBe('wales')
    expect(r.bundle?.nation_assumed).toBeUndefined()
  })

  it('is not asked who lives in their home', async () => {
    const { d } = deps()
    const r = await converse("I'm 24 and sleeping in my car", { ...BASICS, nation: 'Wales' }, d)
    expect(r.messages.household).toContain('Is anyone with you?')
    expect(r.messages.household).not.toContain('your home')
  })

  it('has work and income assumed only when they will not say, and can see that it was', async () => {
    const { d } = deps()
    const r = await converse("I'm 24 and sleeping rough", { ...BASICS, employment: 'Skip', income: 'Skip', nation: 'England' }, d)
    expect(r.session.person.employment_status).toBe('unemployed')
    const facts = describeFacts(r.session.person)
    expect(facts.find((f) => f.id === 'work')?.value).toBe('Not working')
    expect(facts.find((f) => f.id === 'income')?.value).toBe('£0 a year')
  })
})

describe('which nation someone lives in', () => {
  it('is asked when the postcode cannot be found, and the person is told why', async () => {
    const { d } = deps({})
    const r = await converse("I'm 34 and I lost my job", { ...BASICS, postcode: 'ZZ99 9ZZ', nation: 'Scotland' }, d)
    expect(r.asked).toContain('nation')
    expect(r.messages.nation).toContain('I could not find the postcode ZZ99 9ZZ')
    expect(r.session.person.nation).toBe('scotland')
    expect(ids(r.bundle!)).toContain('council_tax_reduction_scotland')
  })

  it('is not asked when the postcode gave it', async () => {
    const { d } = deps()
    expect((await converse("I'm 34 and I lost my job", BASICS, d)).asked).not.toContain('nation')
  })

  it('is asked when the postcode is skipped', async () => {
    const { d } = deps()
    const r = await converse("I'm 34 and I lost my job", { ...BASICS, postcode: 'Skip', nation: 'Northern Ireland' }, d)
    expect(r.session.person.nation).toBe('northern_ireland')
  })

  it('is never quietly taken to be England: the results say it was a guess and offer to put it right', async () => {
    const { d } = deps({})
    const r = await converse("I'm 34 and I lost my job", { ...BASICS, postcode: 'Skip', nation: 'Skip' }, d)
    expect(r.session.person.nation).toBeUndefined()
    expect(r.bundle?.nation).toBe('england')
    expect(r.bundle?.nation_assumed).toBe(true)
    const again = await correctFact(r.session, 'nation', d)
    expect(again.session.pending?.id).toBe('nation')
    const fixed = await runTurn(again.session, 'Wales', d)
    expect(fixed.bundle?.nation).toBe('wales')
    expect(fixed.bundle?.nation_assumed).toBeUndefined()
  })

  it('reads the four answers', () => {
    expect(readAnswer('nation', 'Northern Ireland', person())).toEqual({ nation: 'northern_ireland' })
    expect(readAnswer('nation', 'scotland', person())).toEqual({ nation: 'scotland' })
    expect(readAnswer('nation', 'I live in Wales', person())).toEqual({ nation: 'wales' })
    expect(readAnswer('nation', 'England', person())).toEqual({ nation: 'england' })
    expect(readAnswer('nation', 'London', person())).toEqual({})
  })
})

describe('immigration status', () => {
  it('is heard, and a secure status or a denial is not', () => {
    for (const said of ["I'm on a skilled worker visa", 'I have no recourse to public funds', 'does my visa matter?', "I'm an asylum seeker", 'I have limited leave to remain', 'I have pre-settled status', 'not sure about my immigration status']) {
      expect(mentionsStatus(said), said).toBe(true)
    }
    for (const said of ["I'm not on a visa", "I don't have a visa, I'm British", 'I have indefinite leave to remain', 'I have settled status', 'I have refugee status', 'I am a British citizen', 'I paid on my Visa card', 'I lost my job']) {
      expect(mentionsStatus(said), said).toBe(false)
    }
  })

  it('every entry on the public funds list is in the catalogue', () => {
    const known = new Set(entitlements.entitlements.map((e) => e.id))
    for (const id of publicFunds.ids) expect(known.has(id), id).toBe(true)
    expect(publicFunds.source).toMatch(/^https:\/\/www\.gov\.uk\//)
  })

  it('said at the start: is acknowledged, marks the public funds and keeps them out of the first steps', async () => {
    const { d } = deps()
    const r = await converse("I'm on a skilled worker visa and I've just lost my job, I'm 30", BASICS, d)
    expect(r.first.reply.content).toContain('Your immigration status can limit what you are allowed to claim')
    // The model is not left to say anything about a visa beside it
    expect(r.first.reply.content).not.toContain('The model said this')
    expect(statusFlagged(r.session.person)).toBe(true)
    expect(r.bundle?.status_caution).toBe(true)
    const uc = all(r.bundle!).find((e) => e.id === 'universal_credit')
    expect(uc?.caution).toContain('public funds')
    expect(uc?.ask_first).toBe(true)
    expect(viewOf(r.bundle!).first.map((row) => row.entitlement.id)).not.toContain('universal_credit')
    // Benefits earned through National Insurance are not public funds
    for (const e of all(r.bundle!)) if (!publicFunds.ids.includes(e.id)) expect(e.caution, e.id).toBeUndefined()
  })

  it('can be ticked instead of typed', () => {
    const label = TOPICS.find((t) => t.id === 'visa')!.label
    const read = readAnswer('topics', label, person())
    expect(read.topics).toEqual(['visa'])
    expect(statusFlagged(person(read))).toBe(true)
    // Ticking is not the same as saying it in words, so unticking takes it back
    expect(statusFlagged(person({ topics: [] }))).toBe(false)
  })

  it('is kept from the model and from the council lookup', async () => {
    const flagged = person({ age: 30, nation: 'england', relationship_status: 'single', employment_status: 'unemployed', income_band: 'under_7400', gross_annual_income: 0, housing_tenure: 'rent_private', postcode: 'LS1 1AA', details: { status: 'said' }, topics: ['visa'] })
    expect(shareable(flagged).details).toEqual({})
    expect(shareable(flagged).topics).toEqual([])

    const fetched = vi.fn(async () => new Response('{}', { status: 500 }))
    vi.stubGlobal('fetch', fetched)
    const calls = () => fetched.mock.calls.filter(([url]) => String(url).includes('ctr')).length
    await buildBundle(flagged, [])
    expect(calls()).toBe(0)
    // The same person without the mark is looked up, so the check above has teeth
    await buildBundle({ ...flagged, details: {}, topics: [] }, [])
    expect(calls()).toBeGreaterThan(0)
  })

  it('asked about after results: gets the fixed answer and marked results, with no model', async () => {
    const { d, callModel } = deps({ nation: 'scotland', local_authority: 'Glasgow' })
    const done = await converse("I'm 34 and I lost my job", BASICS, d)
    callModel.mockClear()
    const r = await runTurn(done.session, 'Does my visa affect this?', d)
    expect(callModel).not.toHaveBeenCalled()
    expect(r.reply.content).toBe(ANSWERS.status)
    expect(names(r.reply.contacts!)).toEqual(['immigration_adviser', 'advice_scotland'])
    expect(r.bundle?.status_caution).toBe(true)
    expect(describeFacts(r.session.person).find((f) => f.id === 'status')?.remove).toBe(true)
    // And they can take it back
    const undone = await correctFact(r.session, 'status', d)
    expect(undone.bundle?.status_caution).toBeUndefined()
  })
})

describe('questions after the results', () => {
  const after = async (d: TurnDeps): Promise<Session> => (await converse("I'm 34 and I lost my job", BASICS, d)).session

  it('knows the questions that need a fixed answer', () => {
    expect(adviceTopic('What if I give my savings to my daughter?')).toBe('giving_away')
    expect(adviceTopic('should I put the house in my son’s name')).toBe('giving_away')
    expect(adviceTopic('my boyfriend stays over three nights a week')).toBe('partner')
    expect(adviceTopic('should I quit my job?')).toBe('leaving_work')
    expect(adviceTopic('would I be better off cutting my hours?')).toBe('leaving_work')
    expect(adviceTopic('how much will I get exactly?')).toBe('how_much')
    expect(adviceTopic('am I allowed to claim on a student visa')).toBe('status')
    // Telling us something that has happened is not asking
    expect(adviceTopic('I left my job last week')).toBeUndefined()
    expect(adviceTopic('I gave my daughter a lift')).toBeUndefined()
    expect(isHypothetical('what happens if I move to Wales?')).toBe(true)
    expect(isHypothetical('I moved to Wales last month')).toBe(false)
  })

  it('answers them in fixed words, with the advice line for where they live, and changes nothing', async () => {
    const { d, callModel } = deps({ nation: 'wales', local_authority: 'Cardiff' })
    const session = await after(d)
    callModel.mockClear()
    for (const [said, topic] of [['What if I give my savings to my daughter?', 'giving_away'], ['my boyfriend stays over 3 nights a week, do I have to tell them?', 'partner'], ['should I quit my job?', 'leaving_work'], ['how much will I get exactly?', 'how_much']] as const) {
      const r = await runTurn(session, said, d)
      expect(r.reply.content, said).toBe(ANSWERS[topic])
      expect(names(r.reply.contacts!), said).toEqual(['advice_wales'])
      expect(r.bundle, said).toBeUndefined()
      expect(r.session.person, said).toEqual(session.person)
    }
    expect(callModel).not.toHaveBeenCalled()
  })

  it('tells someone on an older benefit what moving to Universal Credit ends, and marks their results', async () => {
    const { d, callModel } = deps()
    const session = await after(d)
    callModel.mockClear()
    const said = 'I get ESA and housing benefit at the moment. Should I claim Universal Credit instead?'
    expect(adviceTopic(said)).toBe('moving_to_uc')
    const r = await runTurn(session, said, d)
    expect(r.reply.content).toBe(ANSWERS.moving_to_uc)
    expect(callModel).not.toHaveBeenCalled()
    // That they get them is a fact, so the warning now sits on Universal Credit in the results
    expect(r.session.person.claimed_benefits).toEqual(expect.arrayContaining(['housing_benefit_legacy', 'new_style_esa']))
    expect(all(r.bundle!).find((e) => e.id === 'universal_credit')?.ask_first).toBe(true)
    // Asking about Universal Credit alone is not this
    expect(adviceTopic('what is universal credit?')).toBeUndefined()
  })

  it('does not let a "what if" change what the results are based on', async () => {
    const { d, callModel } = deps()
    const session = await after(d)
    callModel.mockClear()
    const r = await runTurn(session, "what if I get a job paying £40,000 and I'm 67?", d)
    expect(r.reply.content).toBe(WHAT_IF)
    expect(r.bundle).toBeUndefined()
    expect(r.session.person).toEqual(session.person)
    expect(callModel).not.toHaveBeenCalled()
  })

  it('points to an adviser for any other question, whether or not the message changed the results', async () => {
    const { d } = deps()
    const session = await after(d)
    const general = await runTurn(session, 'what is council tax reduction?', d)
    expect(general.reply.content).toBe('The model said this.')
    expect(names(general.reply.contacts!)).toEqual(['advice_england'])

    const changed = await runTurn(session, "actually I'm 67, can I still get this?", d)
    expect(changed.bundle).toBeDefined()
    expect(changed.reply.content).toContain(OWN_CASE)
    expect(names(changed.reply.contacts!)).toEqual(['advice_england'])

    // Something that is not a question gets no list of advisers
    const told = await runTurn(session, 'thanks, that helps', d)
    expect(told.reply.contacts).toBeUndefined()
  })
})

describe('where claiming can cost', () => {
  it('warns a carer about the other person’s severe disability premium', () => {
    expect(cautionFor('carers_allowance', person())?.text).toContain('severe disability premium')
    expect(cautionFor('carer_support_payment', person())?.hold).toBe(false)
  })

  it('warns that Universal Credit ends the benefits it replaces, and holds it back from the first steps', async () => {
    const getting = person({ claimed_benefits: ['housing_benefit_legacy', 'new_style_esa'] })
    const caution = cautionFor('universal_credit', getting)
    expect(caution?.text).toContain('Housing Benefit and ESA')
    expect(caution?.text).toContain('cannot go back')
    expect(caution?.hold).toBe(true)
    expect(cautionFor('universal_credit', person())).toBeUndefined()

    const { d } = deps()
    const r = await converse("I'm 45, I look after my mum who is 80, 40 hours a week. I get ESA and housing benefit.", { ...BASICS, employment: 'Too ill to work', health: 'Yes', existing_claims: 'ESA and housing benefit' }, d)
    const uc = all(r.bundle!).find((e) => e.id === 'universal_credit')
    expect(uc?.ask_first).toBe(true)
    expect(viewOf(r.bundle!).first.map((row) => row.entitlement.id)).not.toContain('universal_credit')
    expect(all(r.bundle!).find((e) => e.id === 'carers_allowance')?.caution).toContain('person you look after')
  })
})

describe('a couple where one is over State Pension age', () => {
  const couple = { ...BASICS, household: 'Me and my partner', employment: 'Retired', income: '£9,000', housing: 'Own outright' }

  it('is asked the partner’s age, and a younger couple is not', async () => {
    const { d } = deps()
    expect((await converse("I'm 68, retired, married", { ...couple, partner_age: '61' }, d)).asked).toContain('partner_age')
    expect((await converse("I'm 40, married", { ...couple, employment: 'Employed' }, d)).asked).not.toContain('partner_age')
    expect(nextQuestion(person({ age: 68, relationship_status: 'single' }), [], {})?.id).not.toBe('partner_age')
    expect(readAnswer('partner_age', "she's 61", person())).toEqual({ partner_age: 61 })
  })

  it('with a younger partner is sent to Universal Credit, with a warning, not to Pension Credit', async () => {
    const { d } = deps()
    const r = await converse("I'm 68, retired, married", { ...couple, partner_age: '61' }, d)
    expect(ids(r.bundle!)).not.toContain('pension_credit')
    expect(ids(r.bundle!)).not.toContain('housing_benefit_legacy')
    const uc = all(r.bundle!).find((e) => e.id === 'universal_credit')
    expect(uc?.caution).toContain('under State Pension age')
    expect(uc?.confidence).toBe('worth_checking')
    expect(viewOf(r.bundle!).first.map((row) => row.entitlement.id)).not.toContain('universal_credit')
    expect(describeFacts(r.session.person).find((f) => f.id === 'partner_age')?.value).toBe('61')
  })

  it('with a partner also over it is still shown Pension Credit', async () => {
    const { d } = deps()
    const r = await converse("I'm 68, retired, married", { ...couple, partner_age: '70' }, d)
    expect(ids(r.bundle!)).toContain('pension_credit')
    expect(ids(r.bundle!)).not.toContain('universal_credit')
  })
})

describe('keeping the help lines right', () => {
  it('finds a number however the page spaces it, and not inside a longer one', () => {
    expect(hasNumber('Call 0808 2000 247 free', '0808 2000 247')).toBe(true)
    expect(hasNumber('Call 0808-200-0247 free', '0808 2000 247')).toBe(true)
    expect(hasNumber('Text SHOUT to 85258.', '85258')).toBe(true)
    expect(hasNumber('Ref 1852589', '85258')).toBe(false)
    expect(hasNumber('Call 0808 2000 248', '0808 2000 247')).toBe(false)
  })

  it('reports a number that has left its page, or a page that cannot be read', () => {
    const lines = [{ id: 'a', phone: '0800 111 222', source: 'https://x/a' }, { id: 'b', sms: '85258', source: 'https://x/b' }, { id: 'c', phone: '999' }, { id: 'd', phone: '0800 333 444', source: 'https://x/d' }]
    const found = numberFindings(lines, { 'https://x/a': 'Ring 0800 111 222', 'https://x/b': 'Text 12345' }, { 'https://x/d': '404' })
    expect(found.map((f) => [f.kind, f.entries[0]])).toEqual([['number', 'help line b'], ['gone', 'help line d']])
  })

  it('gives every line with a number, bar 999, a page to check it against', () => {
    for (const line of helplines.lines) {
      if ((line.phone || line.sms) && line.id !== 'emergency') expect(line.source, line.id).toMatch(/^https:\/\//)
    }
  })
})
