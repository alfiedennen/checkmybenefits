import type { PersonData, IncomeBand, HousingTenure } from './person.ts'
import type { EntitlementBundle } from './entitlements.ts'
import type { SafetyNote } from '../engine/safety.ts'
import type { ShownLine } from '../engine/helplines.ts'

export type SituationId = string

export type ConversationStage =
  | 'intake'
  | 'classifying'
  | 'questions'
  | 'preliminary'
  | 'refining'
  | 'complete'

export interface Message {
  id: string
  role: 'user' | 'assistant'
  content: string
  /** Sent to the model in place of `content`, for answers it is not to see */
  forModel?: string
  timestamp: number
  quickReplies?: QuickReply[]
  tickList?: TickList
  facts?: Fact[]
  canFinish?: boolean
  safety?: SafetyNote[]
  contacts?: ShownLine[]
}

export interface TickList {
  options: Array<{ id: string; label: string }>
  /** Ticked in advance, from what they have said */
  selected: string[]
  /** Whether the list may be passed over without saying none apply */
  canSkip?: boolean
}

/** One thing the app believes about the person, which they can correct */
export interface Fact {
  id: string
  label: string
  value: string
  /** True where correcting it means taking it away, with nothing to ask */
  remove?: boolean
}

export interface Extras {
  quickReplies?: QuickReply[]
  tickList?: TickList
  /** What was picked up from their opening message */
  facts?: Fact[]
  /** Whether they can skip to the results now */
  canFinish?: boolean
  /** Said before anything else, when they have told us they are in danger or in crisis */
  safety?: SafetyNote[]
  /** Free advice lines, shown under the message */
  contacts?: ShownLine[]
}

export interface QuickReply {
  label: string
  value: string | boolean | Record<string, unknown>
}

export interface ConversationAnswers {
  household_composition?: { type: string; children_ages?: number[] }
  postcode?: string
  local_authority?: string
  income_band?: IncomeBand
  housing_tenure?: HousingTenure
  [key: string]: unknown
}

export interface ConversationState {
  stage: ConversationStage
  situations: SituationId[]
  personData: PersonData
  answers: ConversationAnswers
  bundle: EntitlementBundle | null
  messages: Message[]
  isLoading: boolean
  error: string | null
}

export type ConversationAction =
  | { type: 'ADD_USER_MESSAGE'; content: string; forModel?: string }
  /** Takes back the person's message when nothing could be done with it, so that sending it again does not show it twice */
  | { type: 'TAKE_BACK_USER_MESSAGE' }
  | ({ type: 'ADD_ASSISTANT_MESSAGE'; content: string } & Extras)
  | { type: 'CLEAR_BUNDLE' }
  /** The whole record, so that a fact taken away goes too */
  | { type: 'SET_PERSON'; person: PersonData }
  | { type: 'SET_STAGE'; stage: ConversationStage }
  | { type: 'SET_SITUATIONS'; situations: SituationId[] }
  | { type: 'UPDATE_PERSON_DATA'; data: Partial<PersonData> }
  | { type: 'UPDATE_ANSWERS'; answers: Partial<ConversationAnswers> }
  | { type: 'SET_BUNDLE'; bundle: EntitlementBundle }
  | { type: 'SET_LOADING'; isLoading: boolean }
  | { type: 'SET_ERROR'; error: string | null }
