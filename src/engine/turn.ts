/**
 * One turn of the conversation, shared by the app, the tests and the evals.
 *
 *   reply → understand it (code, plus the model for free text) → ask the next
 *   question, or build the results
 */
import type { PersonData, ChildData, DisabilityBenefitLevel } from '../types/person.ts'
import type { ConversationStage, Extras, SituationId } from '../types/conversation.ts'
import type { EntitlementBundle } from '../types/entitlements.ts'
import type { AIResponse } from '../services/ai.ts'
import { createEmptyPerson } from '../types/person.ts'
import { extractFromMessage, mergeExtraction, ageInYears, CHILD_MINDING } from '../services/message-extractor.ts'
import { onlyAboutOthers, ownWords } from '../services/clauses.ts'
import { readMoney, isOneOf } from '../services/money.ts'
import { extractClaimedBenefits, mergeClaimedBenefits } from '../services/claimed-benefits.ts'
import { affirms } from '../services/negation.ts'
import { supportsRelationship, supportsTenure, supportedSituations } from '../services/model-support.ts'
import { saysStudying } from '../services/study-text.ts'
import { applyHomelessDefaults, looksLikeCompletion } from './critical-fields.ts'
import { nextQuestion, questionFor, isCore, readAnswer, readChildrenMention, isRefusal, isFollowUp, MAX_ASKS_PER_QUESTION, type AskCounts, type Question, type QuestionId } from './questions.ts'
import { mentionedTopics, preTicked, readTicks, saidWhoBirth, ticked, topicQuestion, TOPIC_QUESTIONS, type TopicId } from './topics.ts'
import { describeFacts, forget } from './facts.ts'
import { adviceLines, linesFor, type ShownLine } from './helplines.ts'
import { risksIn, safetyNotes, type Risk } from './safety.ts'
import { mentionsStatus, statusFlagged, withStatus } from './cautions.ts'
import { adviceTopic, isHypothetical, isQuestion, ANSWERS, WHAT_IF, OWN_CASE } from './after-results.ts'

export interface Session {
  person: PersonData
  situations: SituationId[]
  /** The question waiting for an answer */
  pending: Question | null
  asked: AskCounts
  /** No more questions to ask */
  complete: boolean
  /** Results have been shown at least once */
  shown?: boolean
  /** Facts taken back, which only the person's own later words may restore */
  removed?: Array<keyof PersonData>
  /** They asked for results early, so only these questions may still be put */
  only?: QuestionId[]
  /** Crises they have told us about, and been given help lines for */
  safety?: Risk[]
  /** They have been told once that a message could not all be read, and why that matters */
  toldUnread?: boolean
}

export function createSession(): Session {
  return { person: createEmptyPerson(), situations: [], pending: null, asked: {}, complete: false }
}

export interface TurnDeps {
  /** `question` is what the app had just asked, if anything */
  callModel: (text: string, context: { person: PersonData; situations: SituationId[]; stage: ConversationStage; question?: string }) => Promise<AIResponse>
  postcodeDetails: (postcode: string) => Promise<Partial<PersonData>>
  buildBundle: (person: PersonData, situations: SituationId[]) => Promise<EntitlementBundle>
}

export interface TurnResult {
  session: Session
  reply: { content: string } & Extras
  /** Present when results should be shown or refreshed */
  bundle?: EntitlementBundle
  /** Whether the model was consulted this turn */
  usedModel: boolean
}

/** A short reply that answers the question needs no model. */
const SHORT_REPLY_WORDS = 6

/** "My husband works full time" is not someone being looked after */
const PARTNERS_WORK = /\b(?:my|our)\s+(?:husband|wife|partner)\s+(?:works?|is working)\b[^,.;]*?(?=\bbut\b|\band\b|[,.;]|$)/gi
const AGE_WORDS = /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen)\b/i
const NEEDS_HELP = /\bneeds?\s+(?:a lot of\s+)?(?:help|care)\b/i
const NUMBER_WORDS = /\d|\b(?:grand|thousand|hundred|nothing|zero|none|no (?:income|earnings|money)|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)/i
const HEALTH_WORDS = /\b(?:health|disab\w*|condition|ill|illness)\b/i
/** Someone who could be the person being cared for */
const CARED_FOR_WORDS = /\b(?:mum|mom|mam|dad|mother|father|parents?|partner|wife|husband|son|daughter|child|brother|sister|friend|gran|grandad|grandma|grandpa|nan|neighbour|aunt|uncle|care\s+for|caring|carer|look(?:ing)?\s+after)\b/i
/** "I'm old" tells us to ask the age, not to assume one */
const VAGUE_AGE = /\b(?:old|elderly|pensioner|oap)\b/i
const DECADE = /\d|\b(?:sixties|seventies|eighties|nineties)\b/i

/** Words that show a message is about what someone has coming in. "Paying rent" is not. */
const MONEY_TALK = /£\s*\d|\b\d+(?:\.\d+)?\s*k\b|\b\d{1,3},\d{3}\b|\b\d{4,6}\b|\b(?:grand|thousand|earn\w*|income|salary|wages?|paid|take[\s-]?home|pension|annually|monthly|weekly|hourly|pcm|per annum|(?:a|per|each) (?:year|month|week|hour))\b/i
/** An income of nothing has to be said, not assumed from someone being out of work */
const NO_INCOME = /£\s*0\b|\b(?:nothing|zero|skint|penniless)\b|\bno (?:income|earnings|wages?|salary|money|pay)\b|\b(?:don't|do not|doesn't|does not|not) (?:have |got |get |getting )?(?:any )?(?:earn\w*|income|money|wages?|paid)\b|\b(?:only|just) (?:on |get |getting )?(?:benefits|universal credit|uc)\b/i

function supportsIncome(income: number | undefined, text: string, askedIncome: boolean): boolean {
  const t = text.replace(/’/g, "'")
  // In reply to the income question, any figure will do
  if (askedIncome && NUMBER_WORDS.test(t)) return true
  return income === 0 ? NO_INCOME.test(t.replace(SHORT_OF_MONEY, ' ')) : MONEY_TALK.test(t)
}

/** Out of money for now, or for something: "no money until next week", "skint till Friday". Not the same as no income */
const SHORT_OF_MONEY = /\b(?:no|any|without|out of) money (?:until|till|til|for|to|left|on|this|in|before|after)\b|\b(?:skint|penniless|nothing) (?:until|till|til)\b/gi

const AWARD = /^(?:none|dla_(?:lower|middle|higher)_care|dla_(?:lower|higher)_mobility|pip_(?:daily_living|mobility)_(?:standard|enhanced)|attendance_allowance_(?:lower|higher))$/
const isAward = (value: unknown): value is DisabilityBenefitLevel => typeof value === 'string' && AWARD.test(value)
const hasAge = (value: unknown): boolean => typeof value === 'object' && value !== null && Number.isFinite((value as { age?: unknown }).age)

/** Drop anything the model "extracted" that the person's words don't support. */
export function trustedModelData(data: Partial<PersonData> | undefined, text: string, fromCode: Partial<PersonData>, asked?: string): Partial<PersonData> {
  if (!data) return {}
  const result: Partial<PersonData> = { ...data }
  // These come only from the app's own questions and code
  delete result.claimed_benefits
  delete result.claims_confirmed
  delete result.rent_help
  delete result.monthly_rent
  delete result.study
  delete result.partner_study
  delete result.months_since_bereavement
  delete result.rent_areas
  delete result.children_confirmed
  delete result.topics
  delete result.topics_confirmed
  delete result.mentioned_topics
  delete result.details
  delete result.has_children_without_ages
  // A certificate is not something to work out from an illness: code reads it, or the app asks
  delete result.has_medical_exemption
  // These come from looking the postcode up
  delete result.local_authority
  delete result.lsoa
  delete result.deprivation_decile
  delete result.postcode_partial
  if (result.disability_benefit_received !== undefined && !isAward(result.disability_benefit_received)) delete result.disability_benefit_received
  // An unprompted "no" would stop the app asking
  if (result.is_pregnant === false) delete result.is_pregnant
  if (result.recently_redundant === false) delete result.recently_redundant
  // "I used to earn £45,000 but now I make £9,000" is not unemployed
  if (fromCode.employment_status === 'employed' && result.employment_status === 'unemployed') delete result.employment_status
  // "My dad owns the house and I pay him rent" is not owning it
  if (result.housing_tenure === 'own_outright' && /\brent\b/i.test(text) && !/\b(?:i|we)\s+own\b/i.test(text)) delete result.housing_tenure
  // Paying a parent they live with is not a private tenancy, nor is an absent parent's house "living with family"
  if (fromCode.housing_tenure === 'living_with_family' || (fromCode.housing_tenure === 'rent_private' && result.housing_tenure === 'living_with_family')) delete result.housing_tenure
  // The model calls someone too ill to work unemployed
  if (fromCode.employment_status === 'sick_disabled' && result.employment_status === 'unemployed') delete result.employment_status
  // Being short of money is not being out of work: it has to have been said, or the app asks
  if (result.employment_status === 'unemployed' && fromCode.employment_status !== 'unemployed' && asked !== 'employment' && !saysOutOfWork(text)) delete result.employment_status
  if (result.children !== undefined) {
    const listed: unknown[] = Array.isArray(result.children) ? result.children : []
    result.children = listed.filter(hasAge) as ChildData[]
    if (result.children.length === 0) delete result.children
  }
  if (result.cared_for_person !== undefined && !hasAge(result.cared_for_person)) delete result.cared_for_person

  const compact = text.replace(/[\s,]/g, '').toUpperCase()
  // A partner's age decides between Pension Credit and Universal Credit, so it has to have been said
  if (result.partner_age !== undefined && !compact.includes(String(result.partner_age))) delete result.partner_age
  if (result.age !== undefined && fromCode.age === undefined) {
    const said = new RegExp(`\\b${Number(result.age)}\\b`)
    // "She's 80" is not their own age
    if (!compact.includes(String(result.age)) || onlyAboutOthers(text, said)) delete result.age
  }
  // Someone whose partner has died is not still half of a couple, whatever the words "my wife" suggest
  if (fromCode.relationship_status === 'widowed' && result.relationship_status?.startsWith('couple')) delete result.relationship_status
  // A letter or two is not a postcode: the model offers "G" for Glasgow
  if (result.postcode && !/^[A-Z]{1,2}\d/i.test(String(result.postcode).trim())) delete result.postcode
  if (result.postcode && !compact.includes(String(result.postcode).replace(/\s/g, '').toUpperCase())) delete result.postcode
  if (result.income_band !== undefined || result.gross_annual_income !== undefined) {
    if (fromCode.income_band === undefined && !supportsIncome(result.gross_annual_income, text, asked === 'income')) {
      delete result.income_band
      delete result.gross_annual_income
    }
  }
  if (result.household_capital !== undefined && fromCode.household_capital === undefined && !/\bsav/i.test(text)) delete result.household_capital
  if (result.has_disability_or_health_condition && HEALTH_WORDS.test(text) && !affirms(text, HEALTH_WORDS)) delete result.has_disability_or_health_condition
  if (result.cared_for_person && (!result.cared_for_person.age || !CARED_FOR_WORDS.test(text))) delete result.cared_for_person
  if (result.age !== undefined && VAGUE_AGE.test(text) && !DECADE.test(text)) delete result.age
  if (result.children && !NUMBER_WORDS.test(text) && !AGE_WORDS.test(text) && !/\b(?:baby|newborn)\b/i.test(text)) delete result.children
  // "None living here" in reply is not a child of nought
  if (result.children && asked === 'children' && /^\s*(?:no|none|nope)\b/i.test(text)) delete result.children
  // In reply to the question about it, the model may read words we don't list
  if (result.relationship_status !== undefined && asked !== 'household' && result.relationship_status !== fromCode.relationship_status && !supportsRelationship(result.relationship_status, text)) {
    delete result.relationship_status
  }
  if (result.housing_tenure !== undefined && asked !== 'housing' && result.housing_tenure !== fromCode.housing_tenure && !supportsTenure(result.housing_tenure, text)) {
    delete result.housing_tenure
  }
  if (result.children) result.children = childrenInYears(result.children, text, fromCode.children)
  if (result.children === undefined) delete result.children
  dropOthersFacts(result, text)
  // "She needs help washing" says nothing about the person writing
  if (onlyAboutOthers(text, NEEDS_HELP) && !CONDITION_WORDS.test(ownWords(text))) {
    delete result.has_disability_or_health_condition
    delete result.needs_help_with_daily_living
  }
  dropMisreadMoney(result, text, fromCode)
  // The model often gives only an age. A missing disability award must read as
  // none: left blank, the rules took it that there was one
  if (result.children) {
    result.children = result.children.map((c) => ({
      ...c,
      has_additional_needs: c.has_additional_needs ?? false,
      disability_benefit: isAward(c.disability_benefit) ? c.disability_benefit : 'none',
      in_education: c.in_education ?? (c.age >= 4 && c.age <= 18),
    }))
  }
  if (result.cared_for_person) {
    result.cared_for_person = {
      ...result.cared_for_person,
      disability_benefit: isAward(result.cared_for_person.disability_benefit) ? result.cared_for_person.disability_benefit : 'none',
      needs_help_daily_living: result.cared_for_person.needs_help_daily_living ?? false,
    }
  }
  return result
}

const WORK_WORDS = /\b(?:work\w*|job|employed|unemployed|redundan\w*|student|studying|retired|earn\w*)\b/i
const PREGNANCY_WORDS = /\b(?:pregnan\w*|expecting)\b/i
const CONDITION_WORDS = /\b(?:health|disab\w*|condition|ill|illness|depress\w*|anxiety|dementia|cancer|autis\w*|adhd|diabet\w*|epilep\w*|arthritis|stroke|sclerosis|pip|dla)\b/i
const REDUNDANCY_WORDS = /\b(?:redundant|redundancy(?!\s+(?:money|pay\w*|package))|laid off|lost (?:his|her|their|my|me) job)\b/i
/** Ways of saying a job was taken away */
const JOB_ENDED = /\b(?:redundan\w*|laid off|let (?:me )?go|lost (?:\w+\s){0,2}(?:job|role|post)|(?:job|role|post|position|contract)(?:'s|’s| has| was| is)?\s+(?:been )?(?:ended|gone|went|cut|finished)|(?:company|firm|business|factory|shop|employer)(?:\s+\w+){0,4}?\s+(?:closed|folded|shut|went under|gone under|went bust|gone bust)|(?:closed|shut)(?: down)? the (?:company|firm|business|factory|shop|office|site))\b/i
/** Ways of saying they have no job */
const OUT_OF_WORK = /\b(?:unemployed|jobless|out of (?:work|a job)|not (?:working|in work|employed)|no (?:job|work)|(?:don't|do not|can't|cannot|cant) (?:work|find (?:work|a job)|get (?:work|a job))|stopped work\w*|between jobs|look(?:ing)? for (?:work|a job)|job ?seek\w*|on the dole|sign(?:ing)? on|sacked|fired|dismissed|quit|resigned|left (?:my|the) job|gave up (?:work|my job))\b/i
const saysOutOfWork = (text: string): boolean => {
  const t = text.replace(/’/g, "'")
  return OUT_OF_WORK.test(t) || JOB_ENDED.test(t)
}
/** They describe their own work in words we don't list: "I am a bus driver" */
const OWN_ROLE = /\bi(?:'m| am| work as)\s+an?\s+\w+|\bi (?:do|drive|clean|teach|run)\b|\bmy (?:job|post|role)\b/i

const IN_MONTHS = /\b(\d{1,2})\s*[-–]?\s*(months?|mths?|weeks?|wks?)\b(?!\s*(?:ago|pregnant|gone|along))/gi
/** A span of time rather than anyone's age: "for 12 months", "in the last 6 weeks" */
const SPAN_BEFORE = /\b(?:for|last|past|in|within|after|every|than|over|about to be)\s+(?:(?:the|about|around|nearly|almost)\s+)*$/i
const OF_A_CHILD = /\b(?:kids?|children|child|son|daughter|baby|girl|boy|twins?|youngest|aged?)\b[^.!?;]{0,25}$/i

/** The model records a 4-month-old as 4 */
function childrenInYears(children: ChildData[], text: string, fromCode: ChildData[] | undefined): ChildData[] | undefined {
  const young = [...text.matchAll(IN_MONTHS)].filter((m) => {
    const before = text.slice(0, m.index)
    return !SPAN_BEFORE.test(before) && (OF_A_CHILD.test(before) || /^\s*[-–]?\s*old\b/i.test(text.slice(m.index + m[0].length)))
  })
  if (young.length === 0) return children
  // Code reads these ages properly, so its list stands unless the model found more children
  if (fromCode && fromCode.length >= children.length) return undefined
  const rest = text.replace(IN_MONTHS, ' ')
  return children.map((c) => {
    const found = young.find((m) => Number(m[1]) === c.age)
    return found && !new RegExp(`\\b${c.age}\\b`).test(rest) ? { ...c, age: ageInYears(c.age, found[2]), in_education: false } : c
  })
}

/** Someone else's job, pregnancy or health is not theirs */
function dropOthersFacts(result: Partial<PersonData>, text: string): void {
  if (onlyAboutOthers(text, WORK_WORDS) && !OWN_ROLE.test(ownWords(text))) delete result.employment_status
  if (result.is_pregnant && onlyAboutOthers(text, PREGNANCY_WORDS, true)) {
    delete result.is_pregnant
    delete result.expecting_first_child
  }
  if (onlyAboutOthers(text, CONDITION_WORDS)) {
    delete result.has_disability_or_health_condition
    delete result.disability_benefit_received
    delete result.has_medical_exemption
  }
  // A long spell out of work is not a redundancy: it has to be said
  if (result.recently_redundant && (!JOB_ENDED.test(text) || onlyAboutOthers(text, REDUNDANCY_WORDS) || onlyAboutOthers(text, JOB_ENDED, true) || (REDUNDANCY_WORDS.test(text) && !affirms(text, REDUNDANCY_WORDS)))) {
    delete result.recently_redundant
  }
  const minding = new RegExp(CHILD_MINDING.source, 'i')
  if (result.is_carer && minding.test(text) && !CARED_FOR_WORDS.test(text.replace(CHILD_MINDING, ' ').replace(PARTNERS_WORK, ' '))) delete result.is_carer
  // A new baby is not one still expected
  if (result.expecting_first_child && !/\b(?:expecting|pregnan\w*|due|first)\b/i.test(text)) delete result.expecting_first_child
}

/** A debt, a past wage or a benefit is not pay; a wage is not rent */
function dropMisreadMoney(result: Partial<PersonData>, text: string, fromCode: Partial<PersonData>): void {
  const money = readMoney(text)
  const misread = (value: number | undefined, code: number | undefined, not: number[]) =>
    value !== undefined && (code === undefined || Math.abs(code - value) >= 1) && isOneOf(value, not)

  // Where code has done the sum, its answer stands
  if (money.income !== undefined || misread(result.gross_annual_income, fromCode.gross_annual_income, money.notIncome)) {
    delete result.gross_annual_income
    delete result.income_band
  }
  if (money.housing !== undefined || money.unknownShare || misread(result.monthly_housing_cost, fromCode.monthly_housing_cost, money.notHousing)) {
    delete result.monthly_housing_cost
  }
  if (misread(result.household_capital, fromCode.household_capital, money.notSavings)) delete result.household_capital
}

/** What the safety filter puts in place of a reply it has blocked */
const BLOCKED_NOTICE = /generate a helpful response|try rephrasing/i

/** The model may acknowledge what was said; it may not ask questions or name results. */
export function acknowledgement(text: string): string {
  return (text.match(/[^.!?]+[.!?]*/g) ?? [])
    .map((s) => s.trim())
    // "Here's what I've got" introduces a list that is not there
    .filter((s) => s && !/\bhere(?:'s|’s| is) what\b/i.test(s))
    .filter((s) => s && !s.endsWith('?') && !looksLikeCompletion(s) && !BLOCKED_NOTICE.test(s) && !/^(?:sorry,? i\b|for example)/i.test(s) && !/\b(?:tell me|let me know|could you|can you|first,|next,)\b/i.test(s))
    .slice(0, 2)
    .join(' ')
}

/** Facts we already hold are only changed by what code reads in this message. */
function apply(person: PersonData, incoming: Partial<PersonData>, corrections: Partial<PersonData>): PersonData {
  const next: Record<string, unknown> = { ...person }
  for (const [key, value] of Object.entries(incoming)) {
    if (value === undefined || value === null) continue
    if (key === 'children') {
      if ((value as unknown[]).length > 0 && (person.children.length === 0 || key in corrections)) next[key] = value
      continue
    }
    if (next[key] === undefined || key in corrections) next[key] = value
  }
  return next as unknown as PersonData
}

const defined = (data: Partial<PersonData>): Partial<PersonData> =>
  Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)) as Partial<PersonData>

/** Said every time, not only the first: someone who repeats these must not be passed over */
const NEVER_SKIPPED: Risk[] = ['suicide', 'abuse']
const CARRY_ON = 'When you are ready, I can carry on checking what money and support you could get.'
const STATUS_NOTE = 'Your immigration status can limit what you are allowed to claim. I will mark the results where that matters.'
const REASKED = /^Sorry, I did not catch that\. /

/**
 * One turn, with what must come before anything else: if they have told us they
 * are in danger or in crisis, the reply opens with who can help, in fixed words.
 */
export async function runTurn(before: Session, text: string, deps: TurnDeps): Promise<TurnResult> {
  const result = await takeTurn(before, text, deps)
  const { session, reply } = result

  // The first they have said of their status, part-way through the questions
  const statusNote = session.pending && statusFlagged(session.person) && !statusFlagged(before.person) ? STATUS_NOTE : ''

  const said = risksIn(text)
  if (session.person.housing_tenure === 'homeless' && before.person.housing_tenure !== 'homeless' && !said.includes('roofless')) said.push('roofless')
  const risks = said.filter((r) => NEVER_SKIPPED.includes(r) || !before.safety?.includes(r))

  if (risks.length === 0) {
    // The model's own words about a visa are not wanted beside ours
    if (statusNote) reply.content = `${statusNote}\n\n${session.pending!.message}`
    return result
  }

  session.safety = [...new Set([...(before.safety ?? []), ...risks])]
  reply.safety = safetyNotes(risks, session.person.nation)
  if (session.pending) {
    // What they said was not a failed answer, so the question is put as if for the first time
    if (session.pending.id === before.pending?.id) session.asked[session.pending.id] = before.asked[session.pending.id] ?? 1
    session.pending = { ...session.pending, message: session.pending.message.replace(REASKED, '') }
    reply.content = [CARRY_ON, statusNote, session.pending.message].filter(Boolean).join('\n\n')
  } else {
    reply.content = result.bundle ? 'Your results are below.' : 'Your results are still below.'
  }
  return result
}

/** The advice lines for where they live, or every nation's when we do not know */
const adviceFor = (person: PersonData): ShownLine[] => adviceLines(person.nation)

/**
 * After results, some messages get words written here and never the model's:
 * questions whose wrong answer could cost someone money or their right to stay,
 * and "what if"s, which must not change what the results are based on.
 */
async function fixedAnswer(session: Session, text: string, deps: TurnDeps): Promise<TurnResult | undefined> {
  const topic = adviceTopic(text)
  if (topic === 'status') {
    session.person = withStatus(session.person)
    const contacts = [...linesFor(['immigration_adviser']), ...adviceFor(session.person)]
    return { session, reply: { content: ANSWERS.status, contacts }, bundle: await build(session, deps), usedModel: false }
  }
  if (topic === 'moving_to_uc') {
    // What they already get is a fact, not a "what if", and it puts the warning on their results
    const claimed = mergeClaimedBenefits(session.person.claimed_benefits, extractClaimedBenefits(text))
    const told = claimed !== undefined && claimed.length !== (session.person.claimed_benefits?.length ?? 0)
    if (told) session.person = { ...session.person, claimed_benefits: claimed }
    return { session, reply: { content: ANSWERS[topic], contacts: adviceFor(session.person) }, bundle: told ? await build(session, deps) : undefined, usedModel: false }
  }
  if (topic) return { session, reply: { content: ANSWERS[topic], contacts: adviceFor(session.person) }, usedModel: false }
  if (isHypothetical(text)) return { session, reply: { content: WHAT_IF, contacts: adviceFor(session.person) }, usedModel: false }
  return undefined
}

/** The results for this session. Not knowing which nation they live in, England's are built and marked as a guess. */
async function build(session: Session, deps: Pick<TurnDeps, 'buildBundle'>): Promise<EntitlementBundle> {
  const bundle = await deps.buildBundle({ ...session.person, nation: session.person.nation ?? 'england' }, session.situations)
  return session.person.nation ? bundle : { ...bundle, nation_assumed: true }
}

async function takeTurn(before: Session, text: string, deps: TurnDeps): Promise<TurnResult> {
  const session: Session = { ...before, asked: { ...before.asked } }
  const pending = session.pending
  session.pending = null

  if (pending && text.trim() === FINISH && canFinish(session)) {
    session.only = []
    return respond(session, deps)
  }

  if (session.complete && !pending) {
    const fixed = await fixedAnswer(session, text, deps)
    if (fixed) return fixed
  }

  const read = pending ? readAnswer(pending.id, text, session.person, session.situations) : {}
  // Typing in place of ticking: ask once more, rather than lose the answer
  if (pending && isTicked(pending.id) && Object.keys(read).length === 0 && !isRefusal(text) && (session.asked[pending.id] ?? 1) < MAX_ASKS_PER_QUESTION) {
    session.asked[pending.id] = MAX_ASKS_PER_QUESTION
    session.pending = pending
    const content = `Sorry, I did not catch that. ${pending.message}`
    return { session, reply: { content, quickReplies: pending.quickReplies, tickList: pending.tickList, canFinish: canFinish(session) || undefined }, usedModel: false }
  }
  // Unticking takes facts back, which it does by clearing them
  const answer: Partial<PersonData> = pending?.id === 'topics' ? read : defined(read)
  const ticks = pending?.id === 'topics' ? readTicks(text) : null
  const refused = pending !== null && ticks === null && isRefusal(text)
  const answered = Object.keys(answer).length > 0
  // Follow-ups and topic questions are put once
  const once = pending !== null && (isFollowUp(pending.id) || topicQuestion(pending.id) !== undefined)
  if (pending && (refused || once)) session.asked[pending.id] = MAX_ASKS_PER_QUESTION
  // Passing over the tick screen leaves what was ticked in advance
  if (pending?.id === 'topics' && refused) Object.assign(answer, ticked(session.person, preTicked(session.person, session.situations)))

  if (pending?.id === 'topics' && answer.topics) {
    allow(session, answer.topics.filter((t) => !before.person.topics?.includes(t)) as TopicId[])
  }

  const words = text.trim().split(/\s+/).length
  const answerIsEnough = pending !== null && (answered || refused) && words <= SHORT_REPLY_WORDS

  let modelText = ''
  let usedModel = false
  let modelFailed = false

  if (answerIsEnough || once || ticks !== null) {
    // A short answer means only what the question asked: "None" is not an income
    session.person = { ...session.person, ...answer }
  } else {
    const fromCode = defined(extractFromMessage(text))
    if (VAGUE_AGE.test(text) && !DECADE.test(text)) delete fromCode.age
    let model: AIResponse | undefined
    try {
      model = await deps.callModel(text, {
        person: session.person,
        situations: session.situations,
        stage: session.complete ? 'complete' : pending ? 'questions' : 'intake',
        question: pending?.message,
      })
      usedModel = true
    } catch (err) {
      console.error('Model unavailable, continuing without it:', err)
      modelFailed = true
    }
    const fromModel = trustedModelData(model?.personData, text, fromCode, pending?.id)
    // The model reads the whole history, so it offers again what has been taken back
    for (const field of session.removed ?? []) if (!(field in fromCode)) delete fromModel[field]
    const incoming = defined(mergeExtraction(fromModel, fromCode))
    session.person = apply(session.person, incoming, { ...fromCode, ...answer })
    session.person = { ...session.person, ...answer }
    if (!session.person.children_confirmed) {
      session.person = { ...session.person, ...readChildrenMention(text, session.person.children) }
    }
    const claimed = mergeClaimedBenefits(session.person.claimed_benefits, extractClaimedBenefits(text))
    if (claimed) session.person.claimed_benefits = claimed
    if (model?.situations?.length) session.situations = [...new Set([...session.situations, ...supportedSituations(model.situations, text)])]
    noteTopics(session.person, text)
    noteHousehold(session.person, text)
    modelText = model?.text ?? ''
  }

  if (session.person.study === 'not_studying' && session.person.details?.apprentice !== 'yes' &&
      (saysStudying(text) || (pending?.id === 'employment' && answer.employment_status === 'student'))) {
    session.person.study = undefined
    session.person.employment_status = 'student'
  }

  if (session.person.claimed_benefits?.some((b) => b === 'pip' || b === 'adult_disability_payment')) {
    session.person.has_disability_or_health_condition ??= true
  }

  // "My husband hits me" says who is hurting them, not who they would be claiming with, so that is asked
  if (!before.person.relationship_status && !answer.relationship_status && session.person.relationship_status?.startsWith('couple') && risksIn(text).includes('abuse')) {
    session.person = { ...session.person, relationship_status: undefined }
  }

  // The tick list's own label is not them telling us in words
  if (ticks === null && mentionsStatus(text)) session.person = withStatus(session.person)

  let note = ''
  if (session.person.postcode && session.person.postcode !== before.person.postcode) {
    const details = await deps.postcodeDetails(session.person.postcode)
    // A council or nation from an earlier postcode must not outlive it
    const nation = before.person.local_authority ? undefined : session.person.nation
    session.person = { ...session.person, local_authority: undefined, nation, ...defined(details), postcode_partial: details.postcode_partial }
    if (!details.nation) note = `I could not find the postcode ${session.person.postcode}, so I cannot work out your council or local help.`
  }
  if (modelFailed) {
    // The explanation is given once: after that, only the fact
    note = [session.toldUnread ? UNREAD_AGAIN : UNREAD_NOTE, note].filter(Boolean).join('\n\n')
    session.toldUnread = true
  }

  const changed = JSON.stringify(session.person) !== JSON.stringify(before.person)
  const asking = before.complete && isQuestion(text)
  // After results are shown, a message that changes nothing is just a chat reply
  if (session.complete && !changed) {
    const content = modelText.trim() || (modelFailed
      ? 'Sorry, I cannot reply just now. Your results are still below.'
      : 'Your results are below. Tell me if anything about your situation is different.')
    return { session, reply: { content, contacts: asking ? adviceFor(session.person) : undefined }, usedModel }
  }

  const result = await respond(session, deps, modelText, pending?.id, note)
  // Their question is not answered by new results, so say who can answer it
  if (asking && result.bundle) {
    result.reply.content = `${result.reply.content} ${OWN_CASE}`
    result.reply.contacts = adviceFor(result.session.person)
  }
  // Show what the opening message was taken to mean, so it can be put right at once
  if (!before.pending && !before.shown && Object.keys(before.asked).length === 0 && result.session.pending) {
    result.reply.facts = describeFacts(result.session.person)
  }
  return { ...result, usedModel }
}

/** Questions answered by picking, where a typed reply is easily unreadable */
const isTicked = (id: string) => topicQuestion(id)?.ticks !== undefined || id === 'justice_which'

export const FINISH = 'Show my results now'

/**
 * Said when a typed message could not be sent to the model: it is busy, at its
 * limit for the day, or cannot be reached. The fixed questions carry on without
 * it, but someone who wrote a lot should know that not all of it was read.
 */
export const UNREAD_NOTE = 'I could not read all of that just now, so I may have missed something. I will ask you one thing at a time instead.'
export const UNREAD_AGAIN = 'I could not read all of that just now.'

/** Results without these could offer things their answers would rule out */
const BASICS: QuestionId[] = ['age', 'household', 'partner_age', 'children_ages', 'children', 'employment', 'income', 'housing', 'savings', 'postcode', 'nation']

function canFinish({ person, situations, asked }: Session): boolean {
  const counts = asked.postcode ? { ...asked, postcode: MAX_ASKS_PER_QUESTION } : asked
  return nextQuestion(applyHomelessDefaults({ ...person }), situations, counts, BASICS) === null
}

/** Lets a session that finished early ask about topics ticked since */
function allow(session: Session, topics: TopicId[]): void {
  if (!session.only) return
  const ids: QuestionId[] = TOPIC_QUESTIONS.filter((q) => topics.includes(q.topic)).map((q) => q.id)
  if (topics.includes('care')) ids.push('cared_for', 'caring_hours')
  session.only = [...new Set([...session.only, ...ids])]
}

/** Keeps what their words say about topics, and about who is having a baby */
function noteTopics(person: PersonData, text: string): void {
  const mentioned = mentionedTopics(text)
  if (mentioned.length > 0) person.mentioned_topics = [...new Set([...(person.mentioned_topics ?? []), ...mentioned])]
  const who = saidWhoBirth(text)
  if (!who || person.details?.who_birth) return
  person.details = { ...person.details, who_birth: who }
  if (who === 'partner') {
    person.is_pregnant = false
    if (person.children.length === 0) person.expecting_first_child = true
  }
}

const RELATIVE = 'mum|mom|mam|dad|mother|father|gran|grandad|grandma|nan|brother|sister'

/** Whether the person they look after is said to live with them, not somebody else who does */
function caredLivesWithThem(raw: string): boolean {
  const text = raw.replace(/’/g, "'")
  const cared = [...text.matchAll(/\b(?:care\s+for|look(?:s|ing|ed)?\s+after|caring\s+for|carer\s+(?:for|to|of))\s+(?:my|our)\s+(\w+)/gi)].map((m) => m[1])
  const who = cared.length > 0 ? cared.join('|') : RELATIVE
  // Nothing between that denies it, or brings in somebody else
  const between = String.raw`(?:(?!\b(?:never|not|no longer|my|partner|but)\b|n't)[^.!?;]){0,60}?`
  return new RegExp(String.raw`\b(?:s?he|${who})\b${between}\b(?:(?:lives|living)\s+(?:in\s+)?|moved\s+in\s+)with\s+(?:me|us)\b`, 'i').test(text)
}

/** Facts about who is in the home that would otherwise be asked, or missed */
function noteHousehold(person: PersonData, text: string): void {
  // Asking who else lives there, after "our first baby", reads as not listening
  if (person.expecting_first_child && person.children.length === 0 && !/\btogether\b/i.test(text)) person.children_confirmed = true
  if ((person.cared_for_person || person.is_carer) && caredLivesWithThem(text)) {
    person.details = { ...person.details, cared_lives: 'yes' }
  }
}

/** Ask the next question, or build the results */
async function respond(session: Session, deps: TurnDeps, modelText = '', previous?: QuestionId, note = ''): Promise<TurnResult> {
  const wasComplete = session.complete
  // Someone with no home is still asked about work and income: assuming them is for when they will not say
  const question = session.complete ? null : nextQuestion(session.person, session.situations, session.asked, session.only)

  if (question) {
    session.pending = question
    session.asked[question.id] = (session.asked[question.id] ?? 0) + 1
    // When we are asking again, the question already says so; a second apology reads badly
    const lead = question.id === previous ? '' : acknowledgement(modelText)
    return {
      session,
      reply: {
        content: [note, lead, question.message].filter(Boolean).join('\n\n'),
        quickReplies: question.quickReplies,
        tickList: question.tickList,
        canFinish: canFinish(session) || undefined,
      },
      usedModel: false,
    }
  }

  session.person = applyHomelessDefaults({ ...session.person })
  const bundle = await build(session, deps)
  const thanks = session.shown || wasComplete ? 'Thanks. I have updated your results below.' : 'Thanks. Your results are below.'
  session.complete = true
  session.shown = true
  return { session, reply: { content: [note, thanks].filter(Boolean).join('\n\n') }, bundle, usedModel: false }
}

/** A question set aside by a correction has not had its turn */
function copy(session: Session): Session {
  const asked = { ...session.asked }
  if (session.pending) asked[session.pending.id] = Math.max((asked[session.pending.id] ?? 1) - 1, 0)
  return { ...session, asked, pending: null }
}

const REMOVABLE: Record<string, Array<keyof PersonData>> = {
  pregnancy: ['is_pregnant', 'expecting_first_child'],
  redundant: ['recently_redundant'],
  bereaved: ['is_bereaved', 'deceased_relationship'],
}

/** Takes back one recorded fact and asks for it again, or shows results without it */
export async function correctFact(before: Session, factId: string, deps: TurnDeps): Promise<TurnResult> {
  const session = copy(before)
  const { person, asked } = forget(session.person, factId)
  session.person = person
  if (REMOVABLE[factId]) session.removed = [...new Set([...(session.removed ?? []), ...REMOVABLE[factId]])]
  for (const id of asked) delete session.asked[id]
  session.complete = false
  if (session.only) session.only = [...new Set([...session.only, ...asked])]
  // Ask for the thing they tapped, ahead of anything else still to come
  const wanted = asked.find(isCore) ?? asked[0]
  const question = wanted ? questionFor(wanted, session.person, session.situations) : undefined
  if (question) {
    session.pending = question
    session.asked[question.id] = 1
    return { session, reply: { content: question.message, quickReplies: question.quickReplies, tickList: question.tickList, canFinish: canFinish(session) || undefined }, usedModel: false }
  }
  return respond(session, deps)
}

/** Adds a topic from the results page and asks its questions */
export async function addTopic(before: Session, topic: TopicId, deps: TurnDeps): Promise<TurnResult> {
  const session = copy(before)
  const topics = [...new Set([...((session.person.topics ?? []) as TopicId[]), topic])]
  session.person = { ...session.person, ...ticked(session.person, topics) }
  session.complete = false
  allow(session, [topic])
  return respond(session, deps)
}

/** "I already get this": leaves one entry out of the results */
export async function markClaimed(before: Session, entitlementId: string, deps: Pick<TurnDeps, 'buildBundle'>): Promise<TurnResult> {
  const session: Session = { ...before, asked: { ...before.asked } }
  session.person = { ...session.person, claimed_benefits: [...new Set([...(session.person.claimed_benefits ?? []), entitlementId])] }
  return { session, reply: { content: 'Thanks. I have updated your results below.' }, bundle: await build(session, deps), usedModel: false }
}
