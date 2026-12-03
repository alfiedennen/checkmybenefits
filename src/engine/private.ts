/**
 * Some answers are about health under the Mental Health Act, memory, bladder
 * control, hormones, contact with the police or immigration status. The app reads
 * them itself, and neither they nor anything recorded from them goes to the AI model.
 */
import type { PersonData } from '../types/person.ts'
import { TOPICS, NO_TOPICS, readTicks, type TopicId } from './topics.ts'
import type { QuestionId } from './questions.ts'

const PRIVATE_QUESTIONS: ReadonlyArray<string> = ['health_ticks', 'care_ticks', 'justice_which']
const PRIVATE_TOPICS: ReadonlyArray<string> = ['justice', 'visa'] satisfies TopicId[]
/** Kept under `details` by the app itself, not as the answer to a question */
const PRIVATE_DETAILS: ReadonlyArray<string> = ['status']

/** Entries only these answers bring up, so marking one as claimed would give the answer away */
const FROM_PRIVATE_ANSWERS: ReadonlyArray<string> = [
  'section_117_aftercare', 'hrt_prepayment_certificate', 'nhs_hearing_aids', 'nhs_continence_products',
  'council_tax_severe_impairment', 'council_tax_live_in_carer', 'council_tax_annexe_exempt', 'council_tax_in_care_home',
  'nhs_funded_nursing_care', 'deferred_payment_agreement', 'twelve_week_property_disregard',
  'police_station_legal_advice', 'help_with_prison_visits',
]

/** What the model is told in place of tapping "Change" on one of these answers */
export function correctionForModel(factId: string): string | undefined {
  return PRIVATE_QUESTIONS.includes(factId) ? 'Change: an answer' : undefined
}

/** What the model is told in place of an answer */
export const WITHHELD = '(answered in the app)'

const isPrivateLabel = (label: string) => TOPICS.some((t) => PRIVATE_TOPICS.includes(t.id) && t.label.toLowerCase() === label.trim().toLowerCase())

/**
 * What may be sent to the model for something the person said in reply to
 * `pending`. Undefined where their words can go as they are.
 */
export function forModel(pending: QuestionId | undefined, text: string): string | undefined {
  if (pending && PRIVATE_QUESTIONS.includes(pending)) return WITHHELD
  if (pending !== 'topics' || !readTicks(text)) return undefined
  const parts = text.split(';')
  const kept = parts.filter((p) => !isPrivateLabel(p))
  if (kept.length === parts.length) return undefined
  return kept.map((p) => p.trim()).join('; ') || NO_TOPICS
}

/** The record without the answers that are kept back */
export function shareable(person: PersonData): PersonData {
  const open = (topics?: string[]) => topics?.filter((t) => !PRIVATE_TOPICS.includes(t))
  const next: PersonData = { ...person }
  if (next.topics) next.topics = open(next.topics)
  if (next.mentioned_topics) next.mentioned_topics = open(next.mentioned_topics)
  if (next.claimed_benefits) next.claimed_benefits = next.claimed_benefits.filter((id) => !FROM_PRIVATE_ANSWERS.includes(id))
  if (next.details) next.details = Object.fromEntries(Object.entries(next.details).filter(([k]) => !PRIVATE_QUESTIONS.includes(k) && !PRIVATE_DETAILS.includes(k)))
  return next
}
