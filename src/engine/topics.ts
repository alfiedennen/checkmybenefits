/**
 * The tick screen: which parts of life apply, and the few questions that follow
 * each one. Only ticked topics are asked about, so the catalogue can grow without
 * the conversation growing with it.
 */
import type { PersonData, DisabilityBenefitLevel, ChildData } from '../types/person.ts'
import type { QuickReply, SituationId } from '../types/conversation.ts'
import { affirms } from '../services/negation.ts'
import { readStudy } from '../services/study-text.ts'
import benefitRates from '../data/benefit-rates.json'
import { formatRate } from '../utils/fill-rate-placeholders.ts'

/** The most you can owe and still get a Debt Relief Order. The answer ids below keep their names if it moves */
const DEBT_LIMIT = benefitRates.rates.home_housing.dro_debt

export const TOPICS = [
  { id: 'health', label: 'A health condition or disability' },
  { id: 'care', label: 'Looking after someone' },
  { id: 'baby', label: 'Pregnant or a new baby' },
  { id: 'job', label: 'Lost a job, or off sick' },
  { id: 'study', label: 'Studying or training' },
  { id: 'death', label: 'Someone close has died' },
  { id: 'forces', label: 'Served in the armed forces' },
  { id: 'repairs', label: 'Home is cold or needs repairs' },
  { id: 'debt', label: 'Struggling with bills or debt' },
  { id: 'losing', label: 'Could lose your home' },
  { id: 'leaver', label: "Left care, fostering, or raising a relative's child" },
  { id: 'harm', label: 'Harmed by a public scandal, crime or accident' },
  { id: 'justice', label: 'Police, courts or prison' },
  { id: 'tax', label: 'Work costs, savings or a pension (tax back)' },
  { id: 'buy', label: 'Buying a first home' },
  { id: 'visa', label: 'Here on a visa, or unsure of your immigration status' },
] as const

export type TopicId = (typeof TOPICS)[number]['id']

export const NO_TOPICS = 'None of these'

const MENTIONS: Partial<Record<TopicId, RegExp>> = {
  forces: /\b(?:army|royal navy|raf|royal marines|veteran|armed forces|served in the (?:forces|military))\b/i,
  repairs: /\b(?:boiler|insulation|damp|mould|repairs?|cold (?:house|home|flat))\b/i,
  debt: /\b(?:debts?|arrears|bailiffs?|behind (?:on|with)|(?:can't|cannot|struggling to) (?:afford|pay))\b/i,
  losing: /\b(?:evict\w*|repossess\w*|section 21|notice to (?:quit|leave)|homeless|losing (?:my|our) (?:home|house|flat))\b/i,
  leaver: /\b(?:care leaver|left care|(?:was|grew up) in care\b(?! homes?\b)|foster\w*|kinship|raising my (?:grand\w+|niece|nephew))\b/i,
  harm: /\b(?:infected blood|windrush|horizon scandal|vaccine damage|assaulted|victim of (?:a )?(?:crime|violence)|asbestos|mesothelioma)\b/i,
  tax: /\b(?:uniform|tools for work|own car for work|mileage|professional (?:fees|subscriptions?))\b/i,
  justice: /\b(?:in prison|prison visits?|visit\w* (?:\w+ ){0,3}in prison|arrested|police (?:interview|station)|on remand)\b/i,
  buy: /\b(?:first[- ]time buyer|first home|buying (?:a|our|my) (?:first )?(?:house|home|flat)|lifetime isa)\b/i,
}

/** Topics a message brings up that no recorded fact would show */
export function mentionedTopics(raw: string): TopicId[] {
  const text = raw.replace(/’/g, "'")
  return (Object.entries(MENTIONS) as Array<[TopicId, RegExp]>).filter(([, words]) => affirms(text, words)).map(([id]) => id)
}

/** What is ticked before the person touches the screen: only what they have already told us */
export function preTicked(person: PersonData, situations: SituationId[]): TopicId[] {
  const ticked = new Set<TopicId>(person.mentioned_topics as TopicId[] | undefined)
  if (person.has_disability_or_health_condition || person.children.some((c) => c.has_additional_needs)) ticked.add('health')
  if (person.is_carer || person.cared_for_person) ticked.add('care')
  if (person.is_pregnant || person.expecting_first_child || person.children.some((c) => c.age === 0)) ticked.add('baby')
  if (person.recently_redundant || person.employment_status === 'sick_disabled' || situations.includes('lost_job')) ticked.add('job')
  if (person.employment_status === 'student') ticked.add('study')
  if (person.is_bereaved) ticked.add('death')
  if (person.housing_tenure === 'homeless') ticked.add('losing')
  return TOPICS.map((t) => t.id).filter((id) => ticked.has(id))
}

/** The ticks as sent by the screen: labels separated by semicolons. Null for anything else */
export function readTicks(text: string): TopicId[] | null {
  const parts = text.split(';').map((p) => p.trim().toLowerCase()).filter(Boolean)
  if (parts.length === 1 && /^(?:none of these|none|no|nothing)$/.test(parts[0])) return []
  const found = parts.map((p) => TOPICS.find((t) => t.label.toLowerCase() === p)?.id)
  return parts.length > 0 && found.every(Boolean) ? (found as TopicId[]) : null
}

/** What a tick alone states, and what hangs off it */
const STATES: Array<{ topic: TopicId; fact: 'has_disability_or_health_condition' | 'is_carer' | 'is_bereaved'; with: Array<keyof PersonData>; unsaid: (p: PersonData) => boolean }> = [
  { topic: 'health', fact: 'has_disability_or_health_condition', with: ['needs_help_with_daily_living', 'mobility_difficulty', 'has_medical_exemption'], unsaid: (p) => p.has_disability_or_health_condition !== true && !p.children.some((c) => c.has_additional_needs) },
  { topic: 'care', fact: 'is_carer', with: ['carer_hours_per_week', 'cared_for_person'], unsaid: (p) => p.is_carer === undefined },
  { topic: 'death', fact: 'is_bereaved', with: ['deceased_relationship', 'months_since_bereavement'], unsaid: (p) => !p.is_bereaved },
]

export const byTick = (topic: TopicId) => `by_tick_${topic}`

/** The facts that ticking a topic states outright, and the removal of any that unticking takes back */
export function ticked(person: PersonData, topics: TopicId[]): Partial<PersonData> {
  const result: Partial<PersonData> = { topics, topics_confirmed: true }
  const details = { ...person.details }
  for (const rule of STATES) {
    const key = byTick(rule.topic)
    if (topics.includes(rule.topic)) {
      if (!rule.unsaid(person)) continue
      Object.assign(result, { [rule.fact]: true })
      details[key] = 'yes'
    } else if (details[key]) {
      for (const field of [rule.fact, ...rule.with]) Object.assign(result, { [field]: undefined })
      delete details[key]
    }
  }
  if (Object.keys(details).length > 0 || person.details) result.details = details
  return result
}

export type TopicQuestionId =
  | 'help_needed' | 'sight' | 'exemption' | 'health_ticks'
  | 'cared_benefit' | 'care_ticks'
  | 'baby_when' | 'who_birth' | 'worked_recently'
  | 'job_which' | 'ni_recent' | 'job_length' | 'employer_closed'
  | 'study_level' | 'course_ticks'
  | 'death_who' | 'death_when'
  | 'service_injury' | 'service_when'
  | 'heating' | 'adaptations' | 'home_ticks'
  | 'bills' | 'debt_amount'
  | 'home_risk' | 'notice'
  | 'care_link' | 'care_left_age'
  | 'harm_kind' | 'justice_which'
  | 'work_costs' | 'pension_saving'
  | 'first_home_isa'

interface TickOption {
  id: string
  label: string
}

interface TopicQuestion {
  id: TopicQuestionId
  topic: TopicId
  message: string
  options: string[]
  /** For a list where any number may be ticked: the lines this person is shown */
  ticks?: (person: PersonData) => TickOption[]
  needed: (person: PersonData) => boolean
  /** Empty when the reply can't be read */
  read: (text: string, person: PersonData) => Partial<PersonData>
}

const YES = /^\s*(?:yes|yeah|yep|i do|i am|i have)\b/i
const NO = /^\s*(?:no|nope|none|not really|i don't|i do not|i haven't|i have not|i'm not|i am not)\b/i

const DENIAL = /\b(?:not|don't|do not|doesn't|does not|never|haven't|isn't)\b/i

const detail = (person: PersonData, key: string, value: string): Partial<PersonData> => ({ details: { ...person.details, [key]: value } })
const unknown = (key: string) => (person: PersonData) => person.details?.[key] === undefined

/** A question answered by picking one of a few things, kept under `details` */
function choice(
  id: TopicQuestionId,
  topic: TopicId,
  message: string,
  choices: Array<[label: string, value: string, words: RegExp]>,
  needed: (person: PersonData) => boolean = () => true,
): TopicQuestion {
  return {
    id,
    topic,
    message,
    options: choices.map(([label]) => label),
    needed: (p) => unknown(id)(p) && needed(p),
    read: (text, person) => {
      const t = text.trim().replace(/’/g, "'")
      const exact = choices.find(([label]) => label.toLowerCase() === t.toLowerCase())
      if (exact) return detail(person, id, exact[1])
      const found = choices.find(([, , words]) => words.test(t))
      // "I don't have a Lifetime ISA" names a choice only to rule it out
      if (!found || (DENIAL.test(t) && !['unsure', 'neither', 'at_risk'].includes(found[1]))) return {}
      return detail(person, id, found[1])
    },
  }
}

/** Reads a stated figure ahead of the words: null when the figure doesn't settle it */
function measured(question: TopicQuestion, figure: (text: string) => string | null | undefined): TopicQuestion {
  return {
    ...question,
    read: (text, person) => {
      if (question.options.some((o) => o.toLowerCase() === text.trim().toLowerCase())) return question.read(text, person)
      const value = figure(text)
      if (value === undefined) return question.read(text, person)
      return value === null ? {} : detail(person, question.id, value)
    },
  }
}

const yesNo = (id: TopicQuestionId, topic: TopicId, message: string, needed?: (person: PersonData) => boolean) =>
  choice(id, topic, message, [['Yes', 'yes', YES], ['No', 'no', NO], ['Not sure', 'unsure', /\b(?:not sure|don't know)\b/i]], needed)

const NONE_TICKED = /^\s*(?:no[,.]?\s+)?(?:none of (?:these|those|them|the above)|none|no|nothing|neither)[.!]?\s*$/i

/** A follow-up where any number of lines may be ticked, kept under `details` as ids, or "none" */
function tickQuestion(id: TopicQuestionId, topic: TopicId, message: string, ticks: (person: PersonData) => TickOption[], needed: (person: PersonData) => boolean = () => true): TopicQuestion {
  return {
    id,
    topic,
    message,
    options: [],
    ticks,
    needed: (p) => unknown(id)(p) && ticks(p).length > 0 && needed(p),
    read: (text, person) => {
      if (NONE_TICKED.test(text)) return detail(person, id, 'none')
      const parts = text.split(';').map((part) => part.trim().toLowerCase()).filter(Boolean)
      const found = parts.map((part) => ticks(person).find((o) => o.label.toLowerCase() === part)?.id)
      return parts.length > 0 && found.every(Boolean) ? detail(person, id, found.join(',')) : {}
    },
  }
}

type Line = TickOption & { shown?: (person: PersonData) => boolean; wales?: boolean; scotland?: boolean; ni?: boolean; notEngland?: boolean }

/** The lines for where they live. Most entries behind them are for England, many for Wales or Scotland too */
const lines = (all: Line[]) => (p: PersonData): TickOption[] => {
  const nation = p.nation ?? 'england'
  return all
    .filter((l) => ((nation === 'england' && !l.notEngland) || (nation === 'wales' && l.wales) || (nation === 'scotland' && l.scotland) || (nation === 'northern_ireland' && l.ni)) && (l.shown?.(p) ?? true))
    .map(({ id, label }) => ({ id, label }))
}

const HEALTH_LINES = lines([
  { id: 'hearing', wales: true, label: 'Trouble hearing' },
  { id: 'memory', wales: true, scotland: true, label: 'A condition that permanently and severely affects memory or understanding, such as dementia or a severe learning disability' },
  { id: 'sight', wales: true, ni: true, notEngland: true, label: 'Sight loss that glasses do not put right' },
  { id: 'bladder', label: 'Bladder or bowel control problems' },
  { id: 'hrt', label: 'Taking HRT', shown: (p) => (p.age ?? 30) < 60 && !p.has_medical_exemption && !p.is_pregnant },
  { id: 'sectioned', wales: true, label: 'Been kept in hospital for treatment under the Mental Health Act ("sectioned"), and since left' },
  { id: 'care_home', wales: true, label: 'Living in a care home, or may need to move into one' },
])

const CARE_LINES = lines([
  { id: 'lives', wales: true, scotland: true, label: 'They live with me' },
  { id: 'annexe', wales: true, label: 'They live in an annexe or separate part of my home' },
  { id: 'care_home', wales: true, label: 'They are in a care home, or may need to move into one' },
  { id: 'memory', wales: true, scotland: true, label: 'They have dementia, a severe learning disability or similar' },
  { id: 'hearing', label: 'They have trouble hearing' },
  { id: 'bladder', label: 'They have bladder or bowel control problems' },
  { id: 'sectioned', wales: true, label: 'They have been sectioned under the Mental Health Act, and since left hospital' },
])

const HOME_LINES = lines([
  { id: 'adapted', ni: true, notEngland: true, label: 'My home has already been adapted for a disabled person who lives here, such as an extra bathroom or space for a wheelchair', shown: (p) => Boolean(p.has_disability_or_health_condition || p.children.some((c) => c.has_additional_needs) || p.cared_for_person) },
  { id: 'landlord', scotland: true, wales: true, notEngland: true, label: 'I also let out a property to tenants' },
  { id: 'empty_home', wales: true, notEngland: true, label: 'I own, or am buying, a home that has stood empty for a year or more' },
  { id: 'private_water', scotland: true, notEngland: true, label: 'My water comes from a private supply, such as a well or spring' },
])

const university = (p: PersonData) => p.study !== 'full_time_further'
const COURSE_LINES = lines([
  { id: 'nhs', scotland: true, wales: true, ni: true, label: 'Nursing, midwifery or another NHS health course', shown: university },
  { id: 'postgrad', scotland: true, wales: true, ni: true, notEngland: true, label: 'A master\u2019s, doctorate or other postgraduate course', shown: university },
  { id: 'medicine', wales: true, ni: true, label: 'Medicine or dentistry', shown: university },
  { id: 'social_work', wales: true, label: 'Social work', shown: university },
  { id: 'teaching', wales: true, label: 'Teacher training', shown: university },
  { id: 'abroad', label: 'It includes study or a placement abroad', shown: university },
  { id: 'dance', label: 'Dance, drama or musical theatre', shown: (p) => p.age !== undefined && p.age >= 16 && p.age <= 23 },
])

const baby = (): ChildData => ({ age: 0, has_additional_needs: false, disability_benefit: 'none', in_education: false })
const expecting = (p: PersonData) => Boolean(p.is_pregnant || p.expecting_first_child)
const hasBaby = (p: PersonData) => p.children.some((c) => c.age === 0)

const CARED_AWARDS: Array<[string, DisabilityBenefitLevel, RegExp]> = [
  ['Attendance Allowance', 'attendance_allowance_lower', /\battendance\b/i],
  ['PIP daily living', 'pip_daily_living_standard', /\bpip\b|daily living/i],
  ['DLA care, middle or higher', 'dla_middle_care', /\bdla\b/i],
]

const POLICE = /\bpolice\b|question(?:ed|ing)? me/i
/** Being in prison once is not visiting someone there */
const PRISON_VISIT = /\bvisit\w*\b|\b(?:my|our) [a-z' ]{1,25}?(?:\bis|'s) in (?:prison|jail)\b/i

export const TOPIC_QUESTIONS: TopicQuestion[] = [
  {
    id: 'help_needed',
    topic: 'health',
    message: 'Do you need help with everyday things, such as washing or cooking, or with getting about?',
    options: ['Everyday things', 'Getting about', 'Both', 'Neither'],
    needed: (p) => p.has_disability_or_health_condition !== false && p.needs_help_with_daily_living === undefined && p.mobility_difficulty === undefined,
    read: (text) => {
      const t = text.trim().toLowerCase().replace(/’/g, "'")
      if (/^both\b/.test(t)) return { needs_help_with_daily_living: true, mobility_difficulty: true }
      if (/^(?:neither|no|none|nope)[.!]?$/.test(t)) return { needs_help_with_daily_living: false, mobility_difficulty: false }
      // Only a part of the reply that asks for help counts: "I can wash fine" does not
      const wanted = t.split(/[,.;!]|\bbut\b/).filter((c) =>
        (c.trim().split(/\s+/).length <= 3 || /\b(?:need|help|struggl\w*|can't|cannot|difficult\w*|hard)\b/.test(c)) &&
        !/\bfine\b|\b(?:don't|do not|doesn't|never|no)\s+(?:\w+\s+){0,2}(?:need|help|struggl)/.test(c))
      const everyday = wanted.some((c) => /\b(?:everyday|wash\w*|dress\w*|cook\w*)\b/.test(c))
      const getting = wanted.some((c) => /\b(?:getting about|walk\w*|mobility)\b/.test(c))
      return everyday || getting ? { needs_help_with_daily_living: everyday, mobility_difficulty: getting } : {}
    },
  },
  yesNo('sight', 'health', 'Are you registered blind or partially sighted?', (p) => p.has_disability_or_health_condition !== false),
  {
    id: 'exemption',
    topic: 'health',
    message: 'Do you take medicine for diabetes, epilepsy, an underactive thyroid or cancer?',
    options: ['Yes', 'No'],
    // Only England charges for most prescriptions
    needed: (p) => p.has_disability_or_health_condition !== false && p.has_medical_exemption === undefined && (p.nation ?? 'england') === 'england',
    read: (text) => (YES.test(text) ? { has_medical_exemption: true } : NO.test(text) ? { has_medical_exemption: false } : {}),
  },
  tickQuestion('health_ticks', 'health', 'Do any of these apply to you? Tick any, or skip.', HEALTH_LINES, (p) => p.has_disability_or_health_condition !== false),
  {
    id: 'cared_benefit',
    topic: 'care',
    message: 'Does the person you look after get any of these?',
    options: [...CARED_AWARDS.map(([label]) => label), 'None of them, or not sure'],
    needed: (p) => p.cared_for_person?.disability_benefit === 'none' && p.details?.cared_benefit === undefined,
    read: (text, person) => {
      if (!person.cared_for_person) return {}
      const t = text.replace(/’/g, "'")
      // Refused, awaited, doubted, or a part that doesn't count
      const without = /^\s*(?:no|none|not sure)\b|\b(?:not|don't|doesn't|isn't|never|turned down|refused|applied|waiting)\b|\bmobility (?:only|part)\b|\bonly (?:the )?mobility\b|\blower\b.*\bcare\b/i.test(t) && !/^daily living/i.test(t)
      const award = without ? undefined : CARED_AWARDS.find(([, , words]) => words.test(t))
      if (award) return { cared_for_person: { ...person.cared_for_person, disability_benefit: award[1] }, ...detail(person, 'cared_benefit', award[1]) }
      return without || /\b(?:no|none|not sure|don't know)\b/i.test(t) ? detail(person, 'cared_benefit', 'none') : {}
    },
  },
  tickQuestion('care_ticks', 'care', 'About the person you look after. Tick any, or skip.', CARE_LINES, (p) => p.is_carer !== false),
  {
    id: 'baby_when',
    topic: 'baby',
    message: 'Is the baby still due, or already born?',
    options: ['Still due', 'Born in the last 12 months'],
    needed: (p) => !expecting(p) && !hasBaby(p) && p.details?.baby_when === undefined,
    read: (text, person) => {
      const t = text.replace(/’/g, "'")
      if (/\b(?:miscarr\w*|still[- ]?born|stillbirth|lost|died)\b|\bnot (?:pregnant|expecting)\b/i.test(t)) return {}
      const due = { expecting_first_child: person.children.length === 0 || undefined, ...detail(person, 'baby_when', 'due') }
      if (/\bnot (?:yet )?(?:been )?born\b|n't (?:been )?born\b|\bnot yet\b|\byet to be born\b/i.test(t)) return due
      if (/\bborn\b|\barrived\b|\bhad (?:the|our|my|a) baby\b|\b(?:[1-9]|1[01]) (?:weeks?|months?) old\b/i.test(t)) return { children: [...person.children, baby()], children_confirmed: true, ...detail(person, 'baby_when', 'born') }
      return /\b(?:due|expecting|pregnant)\b/i.test(t) ? due : {}
    },
  },
  {
    id: 'who_birth',
    topic: 'baby',
    message: 'Who is pregnant, or who gave birth?',
    options: ['Me', 'My partner', 'We are adopting or using a surrogate', 'Someone else'],
    needed: (p) => p.details?.who_birth === undefined,
    read: (text, person) => {
      const t = text.trim().replace(/’/g, "'")
      const self = /^(?:it's )?(?:me|myself|i am|i'm|i did|i will|i gave birth|i have)\b/i.test(t) && !/\b(?:not|dad|father)\b/i.test(t)
      const who = self ? 'me'
        : /\b(?:partner|wife|girlfriend|she)\b|\b(?:the|a) (?:dad|father)\b/i.test(t) && !/\b(?:sister|friend|daughter)\b/i.test(t) ? 'partner'
        : /\b(?:sister|friend|daughter)\b/i.test(t) ? 'other'
        : /\b(?:adopt\w*|surroga\w*)\b/i.test(t) ? 'adopting'
        : /\bsomeone else\b/i.test(t) ? 'other' : undefined
      if (!who) return {}
      const due = !hasBaby(person) || person.details?.baby_when === 'due'
      const first = due && person.children.length === 0
      return { is_pregnant: who === 'me' && due, ...(first ? { expecting_first_child: true } : {}), ...detail(person, 'who_birth', who) }
    },
  },
  yesNo('worked_recently', 'baby', 'Have you been working, employed or self-employed, in the past year or so?', (p) => p.employment_status !== 'employed' && p.employment_status !== 'self_employed'),
  choice('job_which', 'job', 'Which is it?', [['I lost a job', 'lost', /\b(?:lost|redundan\w*|laid off)\b/i], ['I am off sick', 'sick', /\b(?:sick|ill|unwell)\b/i], ['Both', 'both', /\bboth\b/i]], (p) => !p.recently_redundant && p.employment_status !== 'sick_disabled'),
  yesNo('ni_recent', 'job', 'In the last 2 or 3 years, have you worked as an employee and paid National Insurance?'),
  measured(choice('job_length', 'job', 'How long were you in that job?', [['Under 2 years', 'under_2', /\bunder\b|\bless\b/i], ['2 years or more', '2_plus', /\bmore\b|\bover\b|\byears\b/i]], (p) => Boolean(p.recently_redundant || p.details?.job_which === 'lost' || p.details?.job_which === 'both')), (t) => {
    const found = /\b(\d{1,2})\s*(month|year)s?\b/i.exec(t)
    if (!found) return undefined
    const months = Number(found[1]) * (found[2].toLowerCase() === 'year' ? 12 : 1)
    if (/\b(?:under|less than)\b/i.test(t)) return months <= 24 ? 'under_2' : null
    if (/\b(?:over|more than)\b/i.test(t)) return months >= 24 ? '2_plus' : null
    return months >= 24 ? '2_plus' : 'under_2'
  }),
  yesNo('employer_closed', 'job', 'Did the employer go out of business?', (p) => Boolean(p.recently_redundant || p.details?.job_which === 'lost' || p.details?.job_which === 'both')),
  {
    id: 'study_level',
    topic: 'study',
    message: 'Are you studying full time or part time? If full time, is it at university or higher, or at a college or school?',
    options: ['Full time at university or higher', 'Full time at college or school', 'Part time', 'An apprenticeship', "I'm not studying"],
    needed: (p) => (!p.study || p.study === 'full_time') && p.details?.apprentice === undefined,
    read: (text, person) => {
      // An apprentice is working, and is not a student for any of these rules
      if (affirms(text.replace(/’/g, "'"), /\bapprentic(?:e|eship)\b/i)) {
        return { study: 'not_studying', ...(person.employment_status === 'student' ? { employment_status: 'employed' as const } : {}), ...detail(person, 'apprentice', 'yes') }
      }
      const study = readStudy(text)
      return study ? { study } : {}
    },
  },
  tickQuestion('course_ticks', 'study', 'Is your course any of these? Tick any, or skip.', COURSE_LINES, (p) => p.study !== 'not_studying' && (p.study !== undefined || p.employment_status === 'student')),
  {
    id: 'death_who',
    topic: 'death',
    message: 'Who was it?',
    options: ['My partner', 'My child', 'Someone else'],
    needed: (p) => !p.deceased_relationship,
    read: (text) => {
      // "My partner's mum" and "my ex-husband" are not their partner
      if (/\b(?:partner|wife|husband|spouse|son|daughter|child)(?:'|’)s\s+\w|\bex\b/i.test(text)) return { deceased_relationship: 'other' }
      if (/\b(?:partner|wife|husband|spouse)\b/i.test(text)) return { deceased_relationship: 'partner' }
      if (/\b(?:child|son|daughter|baby)\b/i.test(text)) return { deceased_relationship: 'child' }
      return /\b(?:someone else|mum|dad|mother|father|parent|friend|brother|sister|gran\w*)\b/i.test(text) ? { deceased_relationship: 'other' } : {}
    },
  },
  {
    id: 'death_when',
    topic: 'death',
    message: 'How long ago did they die?',
    options: ['In the last 3 months', '3 to 6 months ago', '6 to 21 months ago', 'Longer ago'],
    needed: (p) => p.months_since_bereavement === undefined,
    read: (text) => {
      if (/^in the last 3 months$/i.test(text.trim())) return { months_since_bereavement: 1 }
      if (/^3 to 6 months ago$/i.test(text.trim())) return { months_since_bereavement: 4 }
      if (/^6 to 21 months ago$/i.test(text.trim())) return { months_since_bereavement: 12 }
      if (/^longer ago$/i.test(text.trim())) return { months_since_bereavement: 36 }
      const found = /\b(\d{1,2})\s*(week|month|year)s?\b/i.exec(text)
      if (!found) return {}
      const n = Number(found[1])
      return { months_since_bereavement: found[2].toLowerCase() === 'week' ? Math.floor(n / 4) : found[2].toLowerCase() === 'year' ? n * 12 : n }
    },
  },
  yesNo('service_injury', 'forces', 'Were you injured or made ill by your service?'),
  choice('service_when', 'forces', 'Was that before or after April 2005?', [['Before April 2005', 'before', /\bbefore\b/i], ['April 2005 or later', 'after', /\bafter\b|\blater\b|\bsince\b/i], ['Both', 'both', /\bboth\b/i]], (p) => p.details?.service_injury === 'yes'),
  choice('heating', 'repairs', 'How is your home mainly heated?', [['Gas', 'gas', /\bgas\b/i], ['Electricity', 'electric', /\belectric/i], ['Oil or bottled gas', 'oil', /\boil\b|\blpg\b|bottled/i], ['Something else', 'other', /\b(?:else|other|coal|wood|none)\b/i]]),
  tickQuestion('home_ticks', 'repairs', 'Do either of these apply? Tick any, or skip.', HOME_LINES, (p) => p.housing_tenure === 'own_outright' || p.housing_tenure === 'mortgage' || (p.housing_tenure !== 'homeless' && (p.nation === 'wales' || p.nation === 'scotland' || p.nation === 'northern_ireland'))),
  yesNo('adaptations', 'repairs', 'Does your home need changes because of a disability, such as a ramp or a walk-in shower?', (p) => Boolean(p.has_disability_or_health_condition || p.children.some((c) => c.has_additional_needs) || p.cared_for_person)),
  choice('bills', 'debt', 'Which are you struggling with most?', [['Energy', 'energy', /\b(?:energy|gas|electric\w*|heating)\b/i], ['Water', 'water', /\bwater\b/i], ['Council tax or rates', 'council_tax', /\bcouncil tax\b|\brates\b/i], ['Rent or mortgage', 'housing', /\b(?:rent|mortgage)\b/i], ['Other debts', 'debts', /\b(?:debts?|loans?|cards?)\b/i]]),
  measured(choice('debt_amount', 'debt', 'Roughly how much do you owe in total, not counting a mortgage?', [[`Under ${formatRate(DEBT_LIMIT)}`, 'under_50000', /\bunder\b|\bless\b/i], [`${formatRate(DEBT_LIMIT)} or more`, 'over_50000', /\bmore\b|\bover\b/i], ['Not sure', 'unsure', /\bnot sure\b|don't know/i]]), (t) => {
    const found = /(\d+(?:\.\d+)?)\s*(k\b|grand|thousand)?/i.exec(t.replace(/(\d),(\d{3})/g, '$1$2'))
    if (!found) return undefined
    const amount = Number(found[1]) * (found[2] ? 1000 : 1)
    if (/\b(?:over|more than)\b/i.test(t)) return amount >= DEBT_LIMIT ? 'over_50000' : null
    if (/\b(?:under|less than)\b/i.test(t)) return amount <= DEBT_LIMIT ? 'under_50000' : null
    return amount >= DEBT_LIMIT ? 'over_50000' : 'under_50000'
  }),
  choice('home_risk', 'losing', 'Are you without a home now, or at risk of losing it?', [['Without a home now', 'homeless', /^(?!.*\b(?:might|may|could|risk|soon|losing)\b).*\b(?:homeless|without|sofa|rough)\b/i], ['At risk of losing it', 'at_risk', /\b(?:risk|losing|might|may)\b/i]], (p) => p.housing_tenure !== 'homeless'),
  yesNo('notice', 'losing', 'Have you had a notice to leave, or a court date?', (p) => p.details?.home_risk === 'at_risk'),
  choice('care_link', 'leaver', 'Which of these?', [['I left care', 'leaver', /\bleft care\b|care leaver|\b(?:was|grew up) in care\b(?! homes?\b)/i], ['I am a foster carer', 'foster', /\bfoster/i], ["I am raising a relative's child", 'kinship', /\b(?:relative|kinship|grand\w+|niece|nephew)\b/i]]),
  {
    id: 'care_left_age',
    topic: 'leaver',
    message: 'How old were you when you left care?',
    options: [],
    needed: (p) => p.details?.care_link === 'leaver' && p.details?.care_left_age === undefined,
    read: (text, person) => {
      const age = /\b(1[0-9]|2[0-5])\b/.exec(text)?.[1]
      return age ? detail(person, 'care_left_age', age) : {}
    },
  },
  choice('harm_kind', 'harm', 'Which of these fits best?', [['Infected blood', 'infected_blood', /\bblood\b/i], ['Windrush', 'windrush', /\bwindrush\b/i], ['Post Office Horizon', 'horizon', /\b(?:horizon|post office|capture)\b/i], ['Vaccine damage', 'vaccine', /\bvaccin/i], ['Violent crime', 'crime', /\b(?:crime|violen\w*|assault\w*|attack\w*|domestic abuse)\b/i], ['A disease or injury from work', 'work', /\b(?:work|asbestos|mesothelioma|industrial)\b/i], ['Abuse while in care', 'abuse', /^(?=.*\babus)(?=.*\b(?:care|foster\w*|children'?s home|orphanage|residential school)\b)/i]]),
  measured(choice('justice_which', 'justice', 'Which fits?', [['The police want to question me', 'police', POLICE], ['I visit someone close in prison', 'visit', PRISON_VISIT], ['Both', 'both', /\bboth\b/i], ['Neither', 'neither', /\b(?:neither|none)\b/i]]),
    // Saying both things must not be read as only the first
    (t) => (POLICE.test(t) && PRISON_VISIT.test(t) && !DENIAL.test(t) ? 'both' : undefined)),
  yesNo('work_costs', 'tax', 'Have you paid for any of these for work yourself: uniform or tools, professional fees, using your own car, or working from home before April 2026?'),
  yesNo('pension_saving', 'tax', 'Do you pay into a pension?'),
  choice('first_home_isa', 'buy', 'Do you have a Lifetime ISA or a Help to Buy ISA?', [['Lifetime ISA', 'lifetime', /\blifetime\b/i], ['Help to Buy ISA', 'help_to_buy', /\bhelp to buy\b/i], ['Neither', 'neither', /\b(?:neither|no|none)\b/i]]),
]

export function topicQuestion(id: string): TopicQuestion | undefined {
  return TOPIC_QUESTIONS.find((q) => q.id === id)
}

export const quickReplies = (labels: string[]): QuickReply[] => labels.map((label) => ({ label, value: label }))

/** The next question for a ticked topic that hasn't been put yet */
export function nextTopicQuestion(person: PersonData, asked: (id: TopicQuestionId) => boolean): TopicQuestion | undefined {
  const topics = new Set(person.topics)
  return TOPIC_QUESTIONS.find((q) => topics.has(q.topic) && !asked(q.id) && q.needed(person))
}

/** Words in the opening message that already answer who is pregnant */
export function saidWhoBirth(raw: string): 'me' | 'partner' | undefined {
  const text = raw.replace(/’/g, "'")
  if (affirms(text, /\bmy (?:partner|wife|girlfriend) (?:is|'s) (?:\d+ \w+ )?(?:pregnant|expecting)\b/i)) return 'partner'
  return affirms(text, /\b(?:i'm|i am) (?:\d+ \w+ )?(?:pregnant|expecting)\b|\bi(?:'ve| have)? (?:just )?(?:gave birth|given birth)\b/i) ? 'me' : undefined
}
