/**
 * What the app believes about the person, in words they can check, and how to
 * take each one back.
 */
import type { PersonData } from '../types/person.ts'
import type { Fact } from '../types/conversation.ts'
import type { QuestionId } from './questions.ts'
import { TOPICS, topicQuestion } from './topics.ts'
import { isCouple } from './universal-credit.ts'
import { SAVINGS_IGNORED, SAVINGS_LIMIT } from './limits.ts'
import { nationName } from './helplines.ts'
import entitlementData from '../data/entitlements.json'

const pounds = (n: number) => '£' + Math.round(n).toLocaleString('en-GB')

const RELATIONSHIP = { single: 'Single', couple_married: 'Married', couple_civil_partner: 'In a civil partnership', couple_cohabiting: 'Living with a partner', separated: 'Separated', widowed: 'Widowed' }
const WORK = { employed: 'Employed', self_employed: 'Self-employed', unemployed: 'Not working', retired: 'Retired', student: 'Student', carer_fulltime: 'Full-time carer', sick_disabled: 'Too ill to work' }
const HOUSING = { own_outright: 'Own your home', mortgage: 'Mortgage', rent_social: 'Council or housing association rent', rent_private: 'Private rent', living_with_family: 'Living with family', homeless: 'No fixed home' }
const BANDS: Record<string, string> = { under_7400: 'Under £7,400', under_12570: '£7,400 to £12,570', under_16000: '£12,570 to £16,000', under_25000: 'Under £25,000', under_50270: '£25,000 to £50,270', under_60000: 'Over £50,000', under_100000: '£60,000 to £100,000', under_125140: '£100,000 to £125,140', over_125140: 'Over £125,140', prefer_not_to_say: 'Rather not say' }

function claimName(id: string): string {
  if (id === 'council_tax_reduction') return 'Council Tax Reduction'
  return entitlementData.entitlements.find((e) => e.id === id)?.name ?? id
}

export function describeFacts(p: PersonData): Fact[] {
  const facts: Fact[] = []
  const add = (id: string, label: string, value: string | undefined, remove?: boolean) => {
    if (value) facts.push({ id, label, value, ...(remove ? { remove } : {}) })
  }

  add('age', 'Your age', p.age === undefined ? undefined : String(p.age))
  add('household', 'Relationship', p.relationship_status && RELATIONSHIP[p.relationship_status])
  add('partner_age', "Your partner's age", p.partner_age === undefined ? undefined : String(p.partner_age))
  const ages = p.children.map((c) => (c.age === 0 ? 'under 1' : String(c.age)))
  add('children', p.children.length > 0 ? "Children's ages" : 'Children', p.children.length > 0
    ? (ages.length > 1 ? `${ages.slice(0, -1).join(', ')} and ${ages.at(-1)}` : ages[0])
    : p.has_children_without_ages ? 'Yes, ages not given' : p.children_confirmed ? 'None' : undefined)
  add('pregnancy', 'Baby', p.is_pregnant ? 'You are pregnant' : p.expecting_first_child ? 'First baby expected' : undefined, true)
  add('work', 'Work', p.employment_status && WORK[p.employment_status])
  add('redundant', 'Recently lost a job', p.recently_redundant ? 'Yes' : undefined, true)
  add('income', isCouple(p) ? 'Income between you' : 'Income', p.gross_annual_income !== undefined ? `${pounds(p.gross_annual_income)} a year` : p.income_band && BANDS[p.income_band])
  add('savings', 'Savings', p.household_capital === undefined ? undefined : p.household_capital === 0 ? `Under ${pounds(SAVINGS_IGNORED)}` : p.household_capital > SAVINGS_LIMIT ? `Over ${pounds(SAVINGS_LIMIT)}` : `About ${pounds(p.household_capital)}`)
  add('housing', 'Housing', p.housing_tenure && HOUSING[p.housing_tenure])
  add('rent', 'Rent', p.monthly_rent ? `${pounds(p.monthly_rent)} a month` : undefined)
  add('health', 'Health condition or disability', p.has_disability_or_health_condition === undefined ? undefined : p.has_disability_or_health_condition ? 'Yes' : 'No')
  add('cared_for', 'Person you look after', p.cared_for_person?.age ? `Aged ${p.cared_for_person.age}` : undefined)
  add('caring', 'Caring', p.carer_hours_per_week ? `About ${p.carer_hours_per_week} hours a week` : undefined)
  add('bereaved', 'Bereavement', p.is_bereaved ? 'Someone close has died' : undefined, true)
  add('postcode', 'Postcode', p.postcode && [p.postcode, p.local_authority].filter(Boolean).join(', '))
  // Where the postcode did not tell us
  add('nation', 'Where you live', p.nation && !p.local_authority ? nationName(p.nation) : undefined)
  add('status', 'Immigration status', p.details?.status === 'said' ? 'You mentioned a visa or your immigration status' : undefined, true)
  add('claims', 'Already getting', p.claims_confirmed || p.claimed_benefits?.length ? (p.claimed_benefits?.map(claimName).join(', ') || 'Nothing') : undefined)
  add('topics', 'Topics ticked', p.topics_confirmed ? (TOPICS.filter((t) => p.topics?.includes(t.id)).map((t) => t.label).join('; ') || 'None') : undefined)
  for (const [id, label] of TICKED_FACTS) add(id, label, tickedValue(p, id))
  return facts
}

/** Follow-up answers they can see and change */
const TICKED_FACTS = [
  ['health_ticks', 'Your health ticks'],
  ['care_ticks', 'About the person you look after'],
  ['course_ticks', 'Your course'],
  ['home_ticks', 'About your property'],
  ['justice_which', 'Police or prison'],
] as const

function tickedValue(p: PersonData, id: (typeof TICKED_FACTS)[number][0]): string | undefined {
  const value = p.details?.[id]
  const question = topicQuestion(id)!
  if (value === undefined || !p.topics?.includes(question.topic)) return undefined
  if (value === 'none') return 'None of these'
  if (!question.ticks) return { police: 'The police want to question me', visit: 'I visit someone close in prison', both: 'Both', neither: 'Neither' }[value]
  const lines = question.ticks(p)
  return value.split(',').map((v) => lines.find((l) => l.id === v)?.label).filter(Boolean).join('; ') || undefined
}

interface Undo {
  fields: Array<keyof PersonData>
  /** Keys under `details` to forget */
  details?: string[]
  /** Questions that may be put again */
  asked: QuestionId[]
  /** A topic to untick along with the fact */
  topic?: string
}

const UNDO: Record<string, Undo> = {
  age: { fields: ['age'], asked: ['age'] },
  household: { fields: ['relationship_status', 'partner_age', 'children', 'children_confirmed', 'has_children_without_ages'], asked: ['household', 'partner_age', 'children', 'children_ages'] },
  partner_age: { fields: ['partner_age'], asked: ['partner_age'] },
  nation: { fields: ['nation'], asked: ['nation'] },
  status: { fields: [], details: ['status'], asked: [] },
  children: { fields: ['children', 'children_confirmed', 'has_children_without_ages'], asked: ['children', 'children_ages'] },
  pregnancy: { fields: ['is_pregnant', 'expecting_first_child'], details: ['who_birth', 'baby_when'], asked: [], topic: 'baby' },
  work: { fields: ['employment_status', 'recently_redundant', 'study'], details: ['apprentice', 'course_ticks'], asked: ['employment', 'study', 'study_level', 'course_ticks'] },
  redundant: { fields: ['recently_redundant'], details: ['job_which'], asked: [], topic: 'job' },
  income: { fields: ['income_band', 'gross_annual_income'], asked: ['income'] },
  savings: { fields: ['household_capital'], asked: ['savings'] },
  housing: { fields: ['housing_tenure', 'monthly_rent', 'monthly_housing_cost', 'rent_help', 'rent_areas'], details: ['home_ticks'], asked: ['housing', 'rent_amount', 'rent_help'] },
  rent: { fields: ['monthly_rent', 'monthly_housing_cost', 'rent_areas'], asked: ['rent_amount'] },
  health: { fields: ['has_disability_or_health_condition', 'needs_help_with_daily_living', 'mobility_difficulty', 'has_medical_exemption', 'disability_benefit_received'], details: ['by_tick_health', 'health_ticks'], asked: ['health', 'daily_help', 'help_needed', 'exemption', 'health_ticks'] },
  cared_for: { fields: ['cared_for_person'], details: ['cared_benefit', 'care_ticks', 'cared_lives'], asked: ['cared_for', 'cared_benefit', 'care_ticks'] },
  caring: { fields: ['is_carer', 'carer_hours_per_week'], details: ['by_tick_care'], asked: ['caring_hours'] },
  bereaved: { fields: ['is_bereaved', 'deceased_relationship', 'months_since_bereavement'], details: ['by_tick_death', 'death_who'], asked: [], topic: 'death' },
  postcode: { fields: ['postcode', 'nation', 'local_authority', 'lsoa', 'deprivation_decile', 'postcode_partial'], asked: ['postcode', 'full_postcode', 'nation'] },
  claims: { fields: ['claimed_benefits', 'claims_confirmed'], asked: ['existing_claims'] },
  topics: { fields: ['topics_confirmed'], asked: ['topics'] },
  health_ticks: { fields: [], details: ['health_ticks'], asked: ['health_ticks'] },
  care_ticks: { fields: [], details: ['care_ticks'], asked: ['care_ticks'] },
  course_ticks: { fields: [], details: ['course_ticks'], asked: ['course_ticks'] },
  home_ticks: { fields: [], details: ['home_ticks'], asked: ['home_ticks'] },
  justice_which: { fields: [], details: ['justice_which'], asked: ['justice_which'] },
}

/** The person without one fact, and the questions that can then be asked again */
export function forget(person: PersonData, factId: string): { person: PersonData; asked: QuestionId[] } {
  const undo = UNDO[factId]
  if (!undo) return { person, asked: [] }
  const next: PersonData = { ...person }
  for (const field of undo.fields) delete next[field]
  next.children ??= []
  if (undo.details && next.details) {
    next.details = Object.fromEntries(Object.entries(next.details).filter(([k]) => !undo.details!.includes(k)))
  }
  if (undo.topic) {
    next.topics = next.topics?.filter((t) => t !== undo.topic)
    next.mentioned_topics = next.mentioned_topics?.filter((t) => t !== undo.topic)
  }
  // Widowed says the same thing, so it cannot stand once the death is taken back
  if (factId === 'bereaved' && next.relationship_status === 'widowed') {
    delete next.relationship_status
    return { person: next, asked: ['household'] }
  }
  return { person: next, asked: undo.asked }
}
