import type { Message, QuickReply, ConversationStage, SituationId } from '../types/conversation.ts'
import type { PersonData } from '../types/person.ts'
import { shareable } from '../engine/private.ts'

export interface AIResponse {
  text: string
  personData?: Partial<PersonData>
  quickReplies?: QuickReply[]
  situations?: SituationId[]
  stageTransition?: ConversationStage
}

/** The chat service answered, but would not or could not take the message */
export class ChatRefused extends Error {
  readonly status: number
  constructor(status: number) {
    super(`API error: ${status}`)
    this.name = 'ChatRefused'
    this.status = status
  }
  /** Too many requests, or the day's limit reached: asking again at once only adds to it */
  get mustWait(): boolean {
    return this.status === 429
  }
  /** A fault on the service's side may pass. A request it turned down will be turned down again */
  get worthRetrying(): boolean {
    return this.status >= 500
  }
}

export async function sendMessage(
  messages: Message[],
  stage: ConversationStage,
  personData: PersonData,
  situations: SituationId[],
  question?: string,
): Promise<AIResponse> {
  // Cut to what the service keeps, so one long paste can't make every later request too large
  const apiMessages = messages
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .slice(-40)
    .map((m) => ({
      role: m.role,
      content: (m.forModel ?? m.content).slice(0, 4000),
    }))

  // The service writes the model's instructions itself (chat-instructions.ts). It is
  // told only where the conversation has got to, and never the answers kept private
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: apiMessages, stage, person: shareable(personData), situations, question }),
  })

  if (!response.ok) {
    throw new ChatRefused(response.status)
  }

  const data = await response.json()
  const rawText = data.content?.[0]?.text ?? ''

  return parseAIResponse(rawText)
}

export function parseAIResponse(raw: string): AIResponse {
  let text = raw

  // Extract ALL <person_data> blocks and merge them
  let personData: Partial<PersonData> | undefined
  const personDataMatches = [...text.matchAll(/<person_data>([\s\S]*?)<\/person_data>/g)]
  for (const match of personDataMatches) {
    try {
      const parsed = JSON.parse(match[1])
      personData = personData ? { ...personData, ...parsed } : parsed
    } catch {
      // Ignore malformed JSON
    }
  }
  text = text.replace(/<person_data>[\s\S]*?<\/person_data>/g, '')

  // Extract <quick_replies> JSON array
  let quickReplies: QuickReply[] | undefined
  const qrMatch = text.match(/<quick_replies>([\s\S]*?)<\/quick_replies>/)
  if (qrMatch) {
    try {
      quickReplies = JSON.parse(qrMatch[1])
    } catch {
      // Ignore malformed JSON
    }
    text = text.replace(/<quick_replies>[\s\S]*?<\/quick_replies>/g, '')
  }

  // Extract ALL <situation> tags — support comma-separated and multiple tags
  const situations: SituationId[] = []
  const sitMatches = [...text.matchAll(/<situation>([\s\S]*?)<\/situation>/g)]
  for (const match of sitMatches) {
    const value = match[1].trim()
    // Support comma-separated: <situation>ageing_parent, lost_job</situation>
    const ids = value.split(/[,\s]+/).filter(Boolean) as SituationId[]
    situations.push(...ids)
  }
  text = text.replace(/<situation>[\s\S]*?<\/situation>/g, '')

  // Extract <stage_transition>
  let stageTransition: ConversationStage | undefined
  const stageMatch = text.match(/<stage_transition>([\s\S]*?)<\/stage_transition>/)
  if (stageMatch) {
    stageTransition = stageMatch[1].trim() as ConversationStage
    text = text.replace(/<stage_transition>[\s\S]*?<\/stage_transition>/g, '')
  }

  // Clean up the text — remove any remaining XML-like tags and trim whitespace
  text = text.replace(/<[^>]+>[\s\S]*?<\/[^>]+>/g, '').trim()

  return {
    text,
    personData,
    quickReplies,
    situations: situations.length > 0 ? situations : undefined,
    stageTransition,
  }
}
