/**
 * One turn of the conversation, shared by the app, the tests and the evals.
 *
 *   reply → understand it (code, plus the model for free text) → ask the next
 *   question, or build the results
 */
import type { PersonData } from '../types/person.ts'
import type { ConversationStage, QuickReply, SituationId } from '../types/conversation.ts'
import type { EntitlementBundle } from '../types/entitlements.ts'
import type { AIResponse } from '../services/ai.ts'
import { createEmptyPerson } from '../types/person.ts'
import { extractFromMessage, mergeExtraction, CHILD_MINDING } from '../services/message-extractor.ts'
import { onlyAboutOthers, ownWords } from '../services/clauses.ts'
import { readMoney, isOneOf } from '../services/money.ts'
import { extractClaimedBenefits, mergeClaimedBenefits } from '../services/claimed-benefits.ts'
import { affirms } from '../services/negation.ts'
import { applyHomelessDefaults, looksLikeCompletion } from './critical-fields.ts'
import { nextQuestion, readAnswer, readChildrenMention, isRefusal, isFollowUp, MAX_ASKS_PER_QUESTION, type AskCounts, type Question } from './questions.ts'

export interface Session {
  person: PersonData
  situations: SituationId[]
  /** The question waiting for an answer */
  pending: Question | null
  asked: AskCounts
  complete: boolean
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
  reply: { content: string; quickReplies?: QuickReply[] }
  /** Present when results should be shown or refreshed */
  bundle?: EntitlementBundle
  /** Whether the model was consulted this turn */
  usedModel: boolean
}

/** A short reply that answers the question needs no model. */
const SHORT_REPLY_WORDS = 6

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
  return income === 0 ? NO_INCOME.test(t) : MONEY_TALK.test(t)
}

/** Drop anything the model "extracted" that the person's words don't support. */
export function trustedModelData(data: Partial<PersonData> | undefined, text: string, fromCode: Partial<PersonData>, askedIncome = false): Partial<PersonData> {
  if (!data) return {}
  const result: Partial<PersonData> = { ...data }
  // These come only from the app's own questions and code
  delete result.claimed_benefits
  delete result.claims_confirmed
  delete result.rent_help
  delete result.children_confirmed
  delete result.has_children_without_ages

  const compact = text.replace(/[\s,]/g, '').toUpperCase()
  if (result.age !== undefined && fromCode.age === undefined && !compact.includes(String(result.age))) delete result.age
  if (result.postcode && !compact.includes(String(result.postcode).replace(/\s/g, '').toUpperCase())) delete result.postcode
  if (result.income_band !== undefined || result.gross_annual_income !== undefined) {
    if (fromCode.income_band === undefined && !supportsIncome(result.gross_annual_income, text, askedIncome)) {
      delete result.income_band
      delete result.gross_annual_income
    }
  }
  if (result.household_capital !== undefined && fromCode.household_capital === undefined && !/\bsav/i.test(text)) delete result.household_capital
  if (result.has_disability_or_health_condition && HEALTH_WORDS.test(text) && !affirms(text, HEALTH_WORDS)) delete result.has_disability_or_health_condition
  if (result.cared_for_person && (!result.cared_for_person.age || !CARED_FOR_WORDS.test(text))) delete result.cared_for_person
  if (result.age !== undefined && VAGUE_AGE.test(text) && !DECADE.test(text)) delete result.age
  if (result.children && !NUMBER_WORDS.test(text) && !/\b(?:baby|newborn)\b/i.test(text)) delete result.children
  dropOthersFacts(result, text)
  dropMisreadMoney(result, text, fromCode)
  return result
}

const WORK_WORDS = /\b(?:work\w*|job|employed|unemployed|redundan\w*|student|studying|retired|earn\w*)\b/i
const PREGNANCY_WORDS = /\b(?:pregnan\w*|expecting)\b/i
const CONDITION_WORDS = /\b(?:health|disab\w*|condition|ill|illness|depress\w*|anxiety|dementia|cancer|autis\w*|adhd|diabet\w*|epilep\w*|arthritis|stroke|sclerosis|pip|dla)\b/i
const REDUNDANCY_WORDS = /\b(?:redundant|redundancy(?!\s+(?:money|pay\w*|package))|laid off|lost (?:his|her|their|my|me) job)\b/i
/** They describe their own work in words we don't list: "I am a bus driver" */
const OWN_ROLE = /\bi(?:'m| am| work as)\s+an?\s+\w+|\bi (?:do|drive|clean|teach|run)\b|\bmy (?:job|post|role)\b/i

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
  if (result.recently_redundant && (onlyAboutOthers(text, REDUNDANCY_WORDS) || (REDUNDANCY_WORDS.test(text) && !affirms(text, REDUNDANCY_WORDS)))) {
    delete result.recently_redundant
  }
  const minding = new RegExp(CHILD_MINDING.source, 'i')
  if (result.is_carer && minding.test(text) && !CARED_FOR_WORDS.test(text.replace(CHILD_MINDING, ' '))) delete result.is_carer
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

export async function runTurn(before: Session, text: string, deps: TurnDeps): Promise<TurnResult> {
  const session: Session = { ...before, asked: { ...before.asked } }
  const pending = session.pending
  session.pending = null

  const answer = pending ? defined(readAnswer(pending.id, text, session.person, session.situations)) : {}
  const refused = pending !== null && isRefusal(text)
  const answered = Object.keys(answer).length > 0
  if (pending && (refused || isFollowUp(pending.id))) session.asked[pending.id] = MAX_ASKS_PER_QUESTION

  const words = text.trim().split(/\s+/).length
  const answerIsEnough = pending !== null && (answered || refused) && words <= SHORT_REPLY_WORDS

  let modelText = ''
  let usedModel = false
  let modelFailed = false

  if (answerIsEnough || (pending && isFollowUp(pending.id))) {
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
    const fromModel = trustedModelData(model?.personData, text, fromCode, pending?.id === 'income')
    const incoming = defined(mergeExtraction(fromModel, fromCode))
    session.person = apply(session.person, incoming, { ...fromCode, ...answer })
    session.person = { ...session.person, ...answer }
    if (!session.person.children_confirmed) {
      session.person = { ...session.person, ...readChildrenMention(text, session.person.children) }
    }
    const claimed = mergeClaimedBenefits(session.person.claimed_benefits, extractClaimedBenefits(text))
    if (claimed) session.person.claimed_benefits = claimed
    if (model?.situations?.length) session.situations = [...new Set([...session.situations, ...model.situations])]
    modelText = model?.text ?? ''
  }

  if (session.person.claimed_benefits?.some((b) => b === 'pip' || b === 'adult_disability_payment')) {
    session.person.has_disability_or_health_condition ??= true
  }

  if (session.person.postcode && session.person.postcode !== before.person.postcode) {
    const details = await deps.postcodeDetails(session.person.postcode)
    session.person = { ...session.person, ...details, postcode_partial: details.postcode_partial }
  }

  const changed = JSON.stringify(session.person) !== JSON.stringify(before.person)
  const question = session.complete ? null : nextQuestion(applyHomelessDefaults({ ...session.person }), session.situations, session.asked)

  if (question) {
    session.pending = question
    session.asked[question.id] = (session.asked[question.id] ?? 0) + 1
    // When we are asking again, the question already says so; a second apology reads badly
    const lead = question.id === pending?.id ? '' : acknowledgement(modelText)
    return {
      session,
      reply: { content: lead ? `${lead}\n\n${question.message}` : question.message, quickReplies: question.quickReplies },
      usedModel,
    }
  }

  // After results are shown, a message that changes nothing is just a chat reply
  if (session.complete && !changed) {
    const content = modelText.trim() || (modelFailed
      ? 'Sorry, I cannot reply just now. Your results are still below.'
      : 'Your results are below. Tell me if anything about your situation is different.')
    return { session, reply: { content }, usedModel }
  }

  const person = applyHomelessDefaults({ ...session.person })
  person.nation ??= 'england'
  session.person = person
  const bundle = await deps.buildBundle(person, session.situations)
  const content = session.complete ? 'Thanks. I have updated your results below.' : 'Thanks. Your results are below.'
  session.complete = true
  return { session, reply: { content }, bundle, usedModel }
}
