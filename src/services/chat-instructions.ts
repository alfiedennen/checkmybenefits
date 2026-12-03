/**
 * The model's instructions, as the chat service builds them.
 *
 * The page calls the service without signing in, so anyone can. The service
 * therefore writes the instructions itself and takes from the caller only where
 * the conversation has got to: a stage, the question just asked, and the facts
 * noted so far. All of that is treated as untrusted and cut to plain values
 * before it goes anywhere near the model.
 *
 * `npm run build:chat` bundles this file into lambda/chat/instructions.mjs.
 */
import type { PersonData } from '../types/person.ts'
import type { ConversationStage, SituationId } from '../types/conversation.ts'
import { buildSystemPrompt } from './system-prompt.ts'

export const CONTEXT_LIMITS = {
  /** One word or phrase: a postcode, a council's name, an answer picked from a list */
  textChars: 80,
  questionChars: 300,
  listItems: 20,
  keys: 60,
  /** The deepest the app's own facts go: the rents for each area a postcode falls in */
  depth: 4,
  situations: 12,
  /** The facts for a large household come to about 2,000 characters */
  personChars: 6_000,
}

const STAGES: ConversationStage[] = ['intake', 'classifying', 'questions', 'preliminary', 'refining', 'complete']
const NAME = /^[a-z][a-z0-9_]{0,39}$/
/** Letters, digits and the punctuation of an ordinary sentence. No brackets, quotes or line breaks to build instructions or tags with */
const NOT_PLAIN = /[^\p{L}\p{N} _.,'&()/£%:;?!+-]/gu

const plain = (text: string, chars: number): string => text.replace(NOT_PLAIN, ' ').replace(/\s+/g, ' ').trim().slice(0, chars)

function plainValue(value: unknown, depth: number): unknown {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value === 'string') return plain(value, CONTEXT_LIMITS.textChars)
  if (value === null || typeof value !== 'object' || depth >= CONTEXT_LIMITS.depth) return undefined
  if (Array.isArray(value)) {
    return value
      .slice(0, CONTEXT_LIMITS.listItems)
      .map((item) => plainValue(item, depth + 1))
      .filter((item) => item !== undefined)
  }
  const kept: Record<string, unknown> = {}
  for (const [key, inner] of Object.entries(value).slice(0, CONTEXT_LIMITS.keys)) {
    if (!NAME.test(key)) continue
    const cleaned = plainValue(inner, depth + 1)
    if (cleaned !== undefined) kept[key] = cleaned
  }
  return kept
}

function plainPerson(value: unknown): PersonData {
  const none = { children: [] } as unknown as PersonData
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return none
  const person = plainValue(value, 0) as Record<string, unknown>
  if (JSON.stringify(person).length > CONTEXT_LIMITS.personChars) return none
  if (!Array.isArray(person.children)) person.children = []
  // The lists the instructions read must be lists
  for (const key of ['topics', 'mentioned_topics', 'claimed_benefits']) {
    if (key in person && !Array.isArray(person[key])) delete person[key]
  }
  if ('details' in person && (typeof person.details !== 'object' || Array.isArray(person.details))) delete person.details
  return person as unknown as PersonData
}

export interface ChatContext {
  stage: ConversationStage
  person: PersonData
  situations: SituationId[]
  question?: string
}

/** What a caller sent, cut down to what the instructions may contain */
export function plainContext(input: unknown): ChatContext {
  const sent = (input !== null && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const stage = STAGES.find((s) => s === sent.stage) ?? 'intake'
  const situations = (Array.isArray(sent.situations) ? sent.situations : [])
    .filter((s): s is SituationId => typeof s === 'string' && NAME.test(s))
    .slice(0, CONTEXT_LIMITS.situations)
  const question = typeof sent.question === 'string' ? plain(sent.question, CONTEXT_LIMITS.questionChars) : ''
  return { stage, person: plainPerson(sent.person), situations, ...(question ? { question } : {}) }
}

/** The instructions for a request. Never throws: a request it can't read gets the instructions with no context */
export function instructionsFor(input: unknown): string {
  try {
    const { stage, person, situations, question } = plainContext(input)
    return buildSystemPrompt(stage, person, situations, question)
  } catch {
    return buildSystemPrompt('intake', { children: [] } as unknown as PersonData, [])
  }
}
