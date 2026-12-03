/**
 * The app decides what to ask. The model only understands what people say.
 *
 * Left to the model, conversations skipped needed facts, repeated questions and
 * asked irrelevant ones. Here every question exists because an eligibility rule
 * needs the answer, is skipped when the answer is already known, and has its own
 * way of reading the reply.
 */
import type { PersonData, ChildData, IncomeBand } from '../types/person.ts'
import { saysStudying } from '../services/study-text.ts'
import type { QuickReply, SituationId } from '../types/conversation.ts'
import { extractFromMessage, deriveBand, listedAges, notAges } from '../services/message-extractor.ts'
import { affirms } from '../services/negation.ts'
import { ownWords } from '../services/clauses.ts'
import { pensionAgeStatus } from './state-pension-age.ts'
import { nextFollowUp, readFollowUpAnswer, followUpFor, type FollowUpId } from './follow-ups.ts'
import { TOPICS, NO_TOPICS, preTicked, readTicks, ticked, mentionedTopics, nextTopicQuestion, topicQuestion, quickReplies, type TopicQuestionId } from './topics.ts'
import type { TickList } from '../types/conversation.ts'
import { spelledNumbers } from '../services/money.ts'
import { SAVINGS_IGNORED, SAVINGS_LIMIT } from './limits.ts'
import { formatRate } from '../utils/fill-rate-placeholders.ts'

/** Answers to the savings question, which quotes both limits */
const OVER_THE_LIMIT = new RegExp(`\\b(?:over|more than)\\s*£?${SAVINGS_LIMIT / 1000}`)
const BETWEEN_THE_LIMITS = new RegExp(`£?${SAVINGS_IGNORED / 1000},?000\\s*(?:to|-|–|and)`)

export type CoreQuestionId =
  | 'cared_for'
  | 'caring_hours'
  | 'age'
  | 'household'
  | 'partner_age'
  | 'children'
  | 'children_ages'
  | 'employment'
  | 'income'
  | 'housing'
  | 'health'
  | 'daily_help'
  | 'savings'
  | 'postcode'
  | 'nation'

export type QuestionId = CoreQuestionId | 'topics' | TopicQuestionId | FollowUpId

export interface Question {
  id: QuestionId
  message: string
  quickReplies?: QuickReply[]
  tickList?: TickList
}

/** How many times each question has been put to the person. */
export type AskCounts = Partial<Record<QuestionId, number>>

/** A question that gets no usable answer is asked once more, then dropped. */
const MAX_ASKS = 2

const FOLLOW_UPS: ReadonlySet<QuestionId> = new Set<QuestionId>(['existing_claims', 'study', 'partner_study', 'rent_amount', 'rent_help', 'full_postcode'])

export function isFollowUp(id: QuestionId): id is FollowUpId {
  return FOLLOW_UPS.has(id)
}

const replies = (...labels: string[]): QuickReply[] => labels.map((label) => ({ label, value: label }))

function isCouple(person: PersonData): boolean {
  return person.relationship_status?.startsWith('couple') ?? false
}

interface CoreQuestion {
  id: CoreQuestionId
  needed: (person: PersonData, situations: SituationId[]) => boolean
  ask: (person: PersonData, situations: SituationId[]) => Omit<Question, 'id'>
}

const aboutParent = (situations: SituationId[]) => situations.includes('ageing_parent')

const overPensionAge = (person: PersonData) => person.age !== undefined && pensionAgeStatus(person.age) === 'over'

/** In the order they are asked. */
const CORE_QUESTIONS: CoreQuestion[] = [
  {
    id: 'cared_for',
    // An age of 0 means a relative was mentioned without one
    needed: (p, s) => !p.cared_for_person?.age && (p.is_carer === true || aboutParent(s) || Boolean(p.cared_for_person)),
    ask: (_p, s) => ({
      message: aboutParent(s) ? 'How old is your parent?' : 'How old is the person you look after?',
    }),
  },
  {
    id: 'caring_hours',
    needed: (p) => p.carer_hours_per_week === undefined && p.is_carer !== false && (p.is_carer === true || Boolean(p.cared_for_person)),
    ask: () => ({
      message: 'About how many hours a week do you spend looking after them?',
      quickReplies: replies('None', 'Less than 20', '20 to 34', '35 or more'),
    }),
  },
  {
    id: 'age',
    needed: (p) => p.age === undefined,
    ask: () => ({ message: 'How old are you?' }),
  },
  {
    id: 'household',
    needed: (p) => !p.relationship_status,
    ask: (p) => ({
      // Someone with nowhere to live has no "your home" to be asked about
      message: p.housing_tenure === 'homeless'
        ? 'Is anyone with you? For example, a partner or children.'
        : 'Who lives in your home? For example, just you, you and a partner, or you and children.',
      quickReplies: replies('Just me', 'Me and my partner', 'Me and my children', 'Me, my partner and children'),
    }),
  },
  {
    id: 'partner_age',
    // A couple with one partner under State Pension age claims Universal Credit, not Pension Credit
    needed: (p) => isCouple(p) && p.partner_age === undefined && p.age !== undefined && pensionAgeStatus(p.age) !== 'under',
    ask: () => ({ message: 'How old is your partner?' }),
  },
  {
    id: 'children_ages',
    needed: (p) => Boolean(p.has_children_without_ages) && p.children.length === 0,
    ask: () => ({ message: 'How old are your children? For example: 3 and 7.' }),
  },
  {
    id: 'children',
    needed: (p) => !p.children_confirmed && p.children.length === 0 && !p.has_children_without_ages && !overPensionAge(p),
    ask: () => ({ message: 'Do any children live with you? If so, how old are they?', quickReplies: replies('No children') }),
  },
  {
    id: 'employment',
    needed: (p) => !p.employment_status,
    ask: () => ({
      message: 'What is your work situation?',
      quickReplies: replies('Employed', 'Self-employed', 'Not working', 'Too ill to work', 'Retired', 'Student'),
    }),
  },
  {
    id: 'income',
    needed: (p) => !p.income_band,
    ask: (p) => ({
      message: `Roughly how much ${isCouple(p) ? 'do you and your partner' : 'do you'} get a year before tax, from work or pensions? Do not count benefits.`,
      quickReplies: replies('Nothing', 'Under £7,400', '£7,400 to £12,500', '£12,500 to £25,000', '£25,000 to £50,000', 'Over £50,000'),
    }),
  },
  {
    id: 'housing',
    needed: (p) => !p.housing_tenure,
    ask: () => ({
      message: 'What is your housing situation?',
      quickReplies: replies('Rent privately', 'Rent from council or housing association', 'Mortgage', 'Own outright', 'Live with family', 'No fixed home'),
    }),
  },
  {
    id: 'health',
    needed: (p) => p.has_disability_or_health_condition === undefined && !p.children.some((c) => c.has_additional_needs),
    ask: (p) => ({
      message: p.children.length > 0
        ? 'Do you or your children have a health condition or disability?'
        : 'Do you have a health condition or disability that affects daily life?',
      quickReplies: p.children.length > 0 ? replies('No', 'Yes, me', 'Yes, my child') : replies('No', 'Yes'),
    }),
  },
  {
    id: 'daily_help',
    needed: (p) =>
      p.has_disability_or_health_condition === true &&
      p.needs_help_with_daily_living === undefined &&
      p.age !== undefined &&
      pensionAgeStatus(p.age) !== 'under',
    ask: () => ({ message: 'Do you need help with everyday things, such as washing, dressing or cooking?', quickReplies: replies('Yes', 'No') }),
  },
  {
    id: 'savings',
    needed: (p) =>
      p.household_capital === undefined &&
      !overPensionAge(p) &&
      ['under_7400', 'under_12570', 'under_16000', 'under_25000'].includes(p.income_band ?? ''),
    ask: () => ({ message: `Do you have savings of more than ${formatRate(SAVINGS_IGNORED)}?`, quickReplies: replies('No', `${formatRate(SAVINGS_IGNORED)} to ${formatRate(SAVINGS_LIMIT)}`, `Over ${formatRate(SAVINGS_LIMIT)}`) }),
  },
  {
    id: 'postcode',
    needed: (p) => !p.postcode && p.housing_tenure !== 'homeless',
    ask: () => ({
      message: 'What is your postcode? A full one helps most, for example to work out local help.',
      quickReplies: replies('Skip'),
    }),
  },
  {
    id: 'nation',
    // Each nation has its own benefits, so England is never taken for granted
    needed: (p) => !p.nation,
    ask: () => ({
      message: 'Which part of the UK do you live in? Help is different in each.',
      quickReplies: replies('England', 'Scotland', 'Wales', 'Northern Ireland'),
    }),
  },
]

const TOPICS_MESSAGE = 'Does any of this apply to you or your home? Tick any. I only ask more about the ones you tick.'

export function topicsQuestion(person: PersonData, situations: SituationId[]): Question {
  return {
    id: 'topics',
    message: TOPICS_MESSAGE,
    tickList: { options: TOPICS.map(({ id, label }) => ({ id, label })), selected: person.topics ?? preTicked(person, situations) },
  }
}

export function isCore(id: QuestionId): id is CoreQuestionId {
  return CORE_QUESTIONS.some((q) => q.id === id)
}

/** Puts one question again, so that an answer can be corrected, whether or not the rules would raise it */
export function questionFor(id: QuestionId, person: PersonData, situations: SituationId[]): Question | undefined {
  if (id === 'topics') return topicsQuestion(person, situations)
  if (id === 'rent_amount' || id === 'existing_claims') return followUpFor(id, person)
  const topic = topicQuestion(id)
  if (topic) return asQuestion(topic, person)
  if (!isCore(id)) return undefined
  const question = CORE_QUESTIONS.find((q) => q.id === id)!
  return { id, ...question.ask(person, situations) }
}

function asQuestion(q: NonNullable<ReturnType<typeof topicQuestion>>, person: PersonData): Question {
  if (q.ticks) return { id: q.id, message: q.message, tickList: { options: q.ticks(person), selected: [], canSkip: true } }
  return { id: q.id, message: q.message, quickReplies: quickReplies([...q.options, 'Skip']) }
}

export function nextQuestion(person: PersonData, situations: SituationId[], counts: AskCounts, only?: QuestionId[]): Question | null {
  const allowed = (id: QuestionId) => !only || only.includes(id)
  for (const q of CORE_QUESTIONS) {
    const asked = counts[q.id] ?? 0
    if (!allowed(q.id) || asked >= MAX_ASKS || !q.needed(person, situations)) continue
    const question = q.ask(person, situations)
    return { id: q.id, ...question, message: asked > 0 ? `Sorry, I did not catch that. ${question.message}` : question.message }
  }
  if (allowed('topics') && !person.topics_confirmed && (counts.topics ?? 0) < MAX_ASKS) {
    const question = topicsQuestion(person, situations)
    return { ...question, message: counts.topics ? `Sorry, I did not catch that. Tick any that apply, or "${NO_TOPICS}".` : question.message }
  }
  const detail = nextTopicQuestion(person, (id) => Boolean(counts[id]) || !allowed(id))
  if (detail) return asQuestion(detail, person)
  const alreadyAsked = new Set(Object.keys(counts).filter((id): id is FollowUpId => isFollowUp(id as QuestionId)))
  // The study topic asks the same thing
  if (counts.study_level) alreadyAsked.add('study')
  // Having asked for a postcode once, don't ask for a fuller one straight after
  if (counts.postcode) alreadyAsked.add('full_postcode')
  for (const id of FOLLOW_UPS) if (!allowed(id)) alreadyAsked.add(id as FollowUpId)
  return nextFollowUp(person, alreadyAsked)
}

export const MAX_ASKS_PER_QUESTION = MAX_ASKS

/** True for "skip", "I'd rather not say" and the like. */
export function isRefusal(text: string): boolean {
  return /^\s*(?:skip|pass|prefer not(?: to say)?|rather not(?: say)?|i(?:'d| would) rather not(?: say)?|(?:i )?(?:don't|do not) know|(?:(?:i'm|i am) )?(?:not sure|unsure)|no idea)\b/i.test(text.replace(/’/g, "'"))
}

// ── Reading replies ────────────────────────────────────

const WORD_NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }

const YES = /^\s*(?:yes|yeah|yep|i do|i am|correct)\b/i
const NO = /^\s*(?:no|nope|none|not really|i don't|i do not|i'm not|i am not)\b/i

function numbers(text: string): number[] {
  return [...text.replace(/(\d),(\d{3})/g, '$1$2').matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0]))
}

function child(age: number): ChildData {
  return { age, has_additional_needs: false, disability_benefit: 'none', in_education: age >= 4 && age <= 18 }
}

const NO_CHILDREN = /\b(?:no|without(?: any)?|don't have(?: any)?|do not have(?: any)?|haven't got(?: any)?)\s+(?:children|kids)\b/i
const MENTIONS_CHILDREN = /\b(?:children|kids|child|son|daughter|sons|daughters|bairns?|weans?)\b/i
/** "single mum" says there are children without using any of those words */
const SINGLE_PARENT = /\b(?:single|lone)[\s-]+(?:mum|mom|dad|mother|father|parent)\b/i
const NEW_BABY = /\b(?:just\s+had|had)\s+(?:a|our|my)\s+(?:\w+\s+)?(?:baby|bairn)\b|\bnew(?:born)?\s+baby\b|\bnewborn\b/i

/**
 * What any message says about children: that there are none, their ages, or that
 * there are some whose ages we still need.
 */
export function readChildrenMention(raw: string, extracted: ChildData[] | undefined): Partial<PersonData> {
  const text = raw.replace(/’/g, "'")
  if (extracted && extracted.length > 0) return { children: extracted, children_confirmed: true, has_children_without_ages: false }
  if (NO_CHILDREN.test(text) || /\b(?:live|living) (?:alone|on my own|by myself)\b/i.test(text)) return { children_confirmed: true }
  if (affirms(text, NEW_BABY)) return { children: [child(0)], children_confirmed: true, has_children_without_ages: false }
  if (affirms(text, SINGLE_PARENT)) return { has_children_without_ages: true }
  if (affirms(text, MENTIONS_CHILDREN) && /\b(?:my|our|me and (?:the|my|\d+|two|three|four)|have|got)\b/i.test(text))
    return { has_children_without_ages: true }
  return {}
}

function readHousehold(text: string): Partial<PersonData> {
  const result: Partial<PersonData> = {}
  const extracted = extractFromMessage(text)
  const partner = affirms(text, /\b(?:partner|wife|husband|spouse|married|couple|both of us)\b/i)
  if (partner) result.relationship_status = /\b(?:wife|husband|spouse|married)\b/i.test(text) ? 'couple_married' : 'couple_cohabiting'
  else if (extracted.relationship_status) result.relationship_status = extracted.relationship_status
  else if (/\b(?:just me|only me|alone|on my own|by myself|me and (?:my )?(?:\w+ )?(?:children|kids|child|son|daughter)|single|mum|dad|parents?|flatmates?|friends?)\b/i.test(text))
    result.relationship_status = 'single'
  if (!result.relationship_status) return result

  Object.assign(result, readChildrenMention(text, extracted.children))
  // "Just me" answers the children question too
  if (/\b(?:just|only) me\b/i.test(text) || /^\s*me and my partner\s*$/i.test(text)) result.children_confirmed = true
  return result
}

function readAges(text: string): ChildData[] {
  const lower = notAges(text.toLowerCase())
  const ages = numbers(lower).filter((n) => Number.isInteger(n) && n <= 19)
  if (/\b(?:months?|mths?|weeks?|wks?)\b/.test(lower)) {
    const mixed = listedAges(lower, 19)
    if (mixed.length > 0) return mixed.map(child)
  }
  if (ages.length > 0) return ages.map(child)
  if (/\b(?:newborn|baby)\b/.test(lower)) return [child(0)]
  const words = lower.split(/\W+/).map((w) => WORD_NUMBERS[w]).filter((n): n is number => n !== undefined)
  return words.map(child)
}

const INCOME_RANGES: Array<[RegExp, IncomeBand]> = [
  [/^\s*under\s*£?7,?400/i, 'under_7400'],
  [/^\s*£?7,?400\s*(?:to|-|–)/i, 'under_12570'],
  [/^\s*£?12,?500\s*(?:to|-|–)/i, 'under_25000'],
  [/^\s*£?25,?000\s*(?:to|-|–)/i, 'under_50270'],
  [/^\s*over\s*£?50,?000/i, 'under_60000'],
]

export function readIncome(raw: string): Partial<PersonData> {
  const text = raw.toLowerCase().replace(/’/g, "'")
  for (const [pattern, band] of INCOME_RANGES) if (pattern.test(text)) return { income_band: band }

  const amount = text.replace(/(\d),(\d{3})/g, '$1$2').match(/£?\s*(\d+(?:\.\d+)?)\s*(k\b|grand|thousand)?/)
  if (amount) {
    let value = Number(amount[1]) * (amount[2] ? 1000 : 1)
    if (/\b(?:a|per|each)\s+week\b|\bweekly\b|\bpw\b/.test(text)) value *= 52
    else if (/\b(?:a|per|each)\s+month\b|\bmonthly\b|\bpcm\b/.test(text)) value *= 12
    // A bare small number is ambiguous ("2 of us"), so only accept believable incomes
    if (value === 0 || value >= 500) return { gross_annual_income: Math.round(value), income_band: deriveBand(value) }
  }
  if (/^\s*(?:nothing|none|zero|no|nil)\b|\bno (?:income|earnings|wage)\b|\bnot earning\b|\b(?:only|just) (?:benefits|universal credit|uc)\b/.test(text))
    return { gross_annual_income: 0, income_band: 'under_7400' }
  const spelled = extractFromMessage(raw)
  return spelled.income_band ? { gross_annual_income: spelled.gross_annual_income, income_band: spelled.income_band } : {}
}

function readEmployment(text: string): PersonData['employment_status'] | undefined {
  const t = text.toLowerCase().replace(/’/g, "'")
  if (/\bretired\b|\bpensioner\b/.test(t)) return 'retired'
  if (/\btoo (?:ill|sick|unwell)\b|\bunable to work\b|\bcan(?:'t|not) work\b|\bsick(?:ness)? leave\b|\boff sick\b/.test(t)) return 'sick_disabled'
  if (/\bself[\s-]*employed\b|\bfreelanc|\bown business\b/.test(t)) return 'self_employed'
  if (/\bi\s+(?:have\s+)?(?:stopped|gave\s+up)(?:\s+work(?:ing)?)?\s+to\s+(?:look\s+after|care\s+for)\b/.test(t)) return 'unemployed'
  if (saysStudying(t)) return 'student'
  if (/\b(?:full[\s-]*time carer|carer full[\s-]*time)\b/.test(t)) return 'carer_fulltime'
  if (/\bnot (?:currently )?(?:working|employed)\b|\bunemployed\b|\bno (?:job|work)\b|\blooking for (?:work|a job)\b|\bredundan|\blost my job\b|\bjob ?seek|\bcan(?:'t|not) find\b/.test(t)) return 'unemployed'
  if (/\b(?:employed|working|work|job|part[\s-]*time|full[\s-]*time|yes)\b/.test(t)) return 'employed'
  return undefined
}

function readHousing(text: string): PersonData['housing_tenure'] | undefined {
  const t = text.toLowerCase()
  if (extractFromMessage(text).housing_tenure === 'living_with_family') return 'living_with_family'
  if (/\bno fixed\b|\bhomeless\b|\bsofa\b|\brough\b/.test(t)) return 'homeless'
  if (/\bcouncil\b|\bhousing association\b|\bsocial\b/.test(t)) return 'rent_social'
  if (/\bmortgage\b/.test(t)) return 'mortgage'
  if (/\boutright\b|^\s*(?:i |we )?own\b/.test(t)) return 'own_outright'
  if (/\brent/.test(t)) return 'rent_private'
  if (/\b(?:family|parents?|mum|dad)\b/.test(t)) return 'living_with_family'
  return extractFromMessage(text).housing_tenure
}

function readNation(text: string): PersonData['nation'] | undefined {
  const t = text.toLowerCase()
  if (/\bnorthern ireland\b|\bulster\b|\bni\b/.test(t)) return 'northern_ireland'
  if (/\bscotland\b|\bscottish\b/.test(t)) return 'scotland'
  if (/\bwales\b|\bwelsh\b|\bcymru\b/.test(t)) return 'wales'
  if (/\bengland\b|\benglish\b/.test(t)) return 'england'
  return undefined
}

function readHours(text: string): number | undefined {
  const t = text.toLowerCase()
  if (/^\s*(?:none|no|0\b|i don't|i do not)/.test(t)) return 0
  if (/\bless than 20\b|\bunder 20\b/.test(t)) return 10
  if (/\b35 or more\b|\bover 35\b|\bmore than 35\b|\bfull[\s-]*time\b|\ball the time\b|\b24\/7\b/.test(t)) return 35
  const found = numbers(t)
  if (found.length === 0) return undefined
  return /\ba day\b|\bdaily\b|\bper day\b/.test(t) ? Math.min(found[0] * 7, 168) : found[0]
}

function readHealth(text: string, person: PersonData): Partial<PersonData> {
  const t = text.toLowerCase().replace(/’/g, "'")
  if (/\b(?:my )?(?:child|son|daughter|kids?)\b/.test(t) && !NO.test(t) && person.children.length > 0) {
    return {
      has_disability_or_health_condition: /\b(?:me|i)\b/.test(t) && /\band\b/.test(t),
      children: person.children.map((c, i) => (i === 0 ? { ...c, has_additional_needs: true } : c)),
    }
  }
  if (extractFromMessage(text).has_disability_or_health_condition) return { has_disability_or_health_condition: true }
  if (YES.test(t)) return { has_disability_or_health_condition: true }
  if (NO.test(t)) return { has_disability_or_health_condition: false }
  return {}
}

/**
 * What a reply to a particular question tells us. Returns an empty object when
 * the reply can't be read as an answer.
 */
export function readAnswer(id: QuestionId, text: string, person: PersonData, situations: SituationId[] = []): Partial<PersonData> {
  if (isFollowUp(id)) return readFollowUpAnswer(id, text, person)
  const detail = topicQuestion(id)
  if (detail) return detail.read(text, person)
  switch (id) {
    case 'topics': {
      // Ticks come as their labels. Words typed instead add to what is already ticked
      const ticks = readTicks(text)
      if (ticks) return ticked(person, ticks)
      const found = mentionedTopics(text)
      return found.length > 0 ? ticked(person, [...new Set([...preTicked(person, situations), ...found])]) : {}
    }
    case 'age': {
      const age = extractFromMessage(text).age ?? numbers(text).find((n) => Number.isInteger(n) && n >= 16 && n <= 110)
      return age === undefined ? {} : { age }
    }
    case 'cared_for': {
      const age = numbers(text).find((n) => Number.isInteger(n) && n >= 1 && n <= 115)
      if (age === undefined) return {}
      const known = person.cared_for_person
      return { cared_for_person: { disability_benefit: 'none', needs_help_daily_living: true, ...known, relationship: known?.relationship ?? (aboutParent(situations) ? 'parent' : 'other'), age } }
    }
    case 'caring_hours': {
      const hours = readHours(text)
      return hours === undefined ? {} : { carer_hours_per_week: hours, is_carer: hours > 0 }
    }
    case 'household':
      return readHousehold(text)
    case 'partner_age': {
      const age = numbers(text).find((n) => Number.isInteger(n) && n >= 16 && n <= 110)
      return age === undefined ? {} : { partner_age: age }
    }
    case 'nation': {
      const nation = readNation(text)
      return nation ? { nation } : {}
    }
    case 'children': {
      if (NO.test(text) || NO_CHILDREN.test(text)) return { children_confirmed: true }
      const children = extractFromMessage(text).children ?? readAges(text)
      if (children.length > 0) return { children, children_confirmed: true }
      return YES.test(text) ? { has_children_without_ages: true } : {}
    }
    case 'children_ages': {
      const children = readAges(text)
      return children.length > 0 ? { children, children_confirmed: true, has_children_without_ages: false } : {}
    }
    case 'employment': {
      // "My husband works but I stopped": only their own words say what they do
      const status = readEmployment(ownWords(text))
      return status ? { employment_status: status } : {}
    }
    case 'income':
      return readIncome(text)
    case 'housing': {
      const tenure = readHousing(text)
      return tenure ? { housing_tenure: tenure } : {}
    }
    case 'health':
      return readHealth(text, person)
    case 'daily_help': {
      if (NO.test(text)) return { needs_help_with_daily_living: false }
      return YES.test(text) || extractFromMessage(text).needs_help_with_daily_living ? { needs_help_with_daily_living: true } : {}
    }
    case 'savings': {
      const t = text.toLowerCase()
      if (OVER_THE_LIMIT.test(t)) return { household_capital: 20000 }
      if (BETWEEN_THE_LIMITS.test(t)) return { household_capital: 10000 }
      // "Not really, a couple of hundred" is a figure
      const said = spelledNumbers(t)
      const hundreds = /\bhundred\b/.test(t) ? numbers(said)[0] : undefined
      if (hundreds !== undefined && hundreds < SAVINGS_IGNORED) return { household_capital: hundreds }
      if (said !== t && (hundreds ?? numbers(said)[0] ?? 0) >= SAVINGS_IGNORED) return { household_capital: numbers(said)[0] }
      if (NO.test(t) || /\b(?:nothing|hardly any|no savings|less than|under)\b/.test(t)) return { household_capital: 0 }
      const amount = numbers(t).find((n) => n >= 100)
      if (amount !== undefined) return { household_capital: amount }
      return YES.test(t) ? { household_capital: 10000 } : {}
    }
    case 'postcode': {
      const full = extractFromMessage(text).postcode
      if (full) return { postcode: full }
      const outcode = text.match(/\b([A-Z]{1,2}\d[A-Z\d]?)\b/i)
      return outcode ? { postcode: outcode[1].toUpperCase() } : {}
    }
    default:
      return {}
  }
}
