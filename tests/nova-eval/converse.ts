/**
 * One scripted conversation with the app: the person says their opening line,
 * then answers whatever they are asked. Shared by the weekly eval, which reads
 * free text with the real model, and by a test that runs it with no model so a
 * question the script cannot answer is caught before the eval is paid for.
 */
import { createSession, runTurn, type Session, type TurnDeps } from '../../src/engine/turn.ts'
import { hasCriticalFields } from '../../src/engine/critical-fields.ts'
import type { PersonData } from '../../src/types/person.ts'
import { simulatedReply } from './simulated-user.ts'

/** More turns than this means the conversation is going round in circles. */
export const MAX_TURNS = 30

export interface Watcher {
  /** Before each message is sent to the app */
  sending?: (message: string) => void
  /** After the app has replied */
  replied?: (exchange: { turn: number; question?: string; userMessage: string; reply: string }) => void
}

export interface Conversation {
  session: Session
  /** True if the app ran out of questions within the turns allowed */
  finished: boolean
  /** Results shown before the facts that shape them were collected */
  prematureCompletes: number
}

export async function converse(opening: string, facts: Partial<PersonData>, deps: TurnDeps, watch: Watcher = {}): Promise<Conversation> {
  let session = createSession()
  let prematureCompletes = 0
  let userMessage: string | undefined = opening
  for (let turn = 0; userMessage !== undefined && turn < MAX_TURNS; turn++) {
    const question = session.pending?.message
    watch.sending?.(userMessage)
    const result = await runTurn(session, userMessage, deps)
    session = result.session
    watch.replied?.({ turn, question, userMessage, reply: result.reply.content })
    if (session.complete && !hasCriticalFields(session.person)) prematureCompletes++
    userMessage = session.pending ? simulatedReply(session.pending.id, facts) : undefined
  }
  return { session, finished: userMessage === undefined, prematureCompletes }
}
