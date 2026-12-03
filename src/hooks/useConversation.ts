import { useReducer, useCallback, useRef } from 'react'
import type { QuickReply } from '../types/conversation.ts'
import type { PersonData } from '../types/person.ts'
import { conversationReducer, createInitialState } from '../engine/state-machine.ts'
import { buildBundle } from '../engine/bundle-builder.ts'
import { createSession, runTurn, correctFact, addTopic, markClaimed, type Session, type TurnDeps, type TurnResult } from '../engine/turn.ts'
import { forModel, correctionForModel } from '../engine/private.ts'
import type { TopicId } from '../engine/topics.ts'
import type { Fact } from '../types/conversation.ts'
import { sendMessage } from '../services/ai.ts'
import { createModelCaller } from '../services/model-call.ts'
import { lookupPostcode, countryToNation } from '../services/postcodes.ts'
import { getDeprivationDecile } from '../services/deprivation.ts'
import { adviceLines } from '../engine/helplines.ts'

const OPENING_MESSAGE = `What's going on in your life right now? Tell me in your own words, or pick one of these to get started.`

const SITUATION_QUICK_REPLIES: QuickReply[] = [
  { label: "My parent is struggling to cope", value: "My mum can't cope on her own anymore" },
  { label: "We're expecting a baby", value: "We're expecting a baby" },
  { label: "My child is struggling at school", value: "My child is struggling at school" },
  { label: "I've lost my job", value: "I've just lost my job" },
  { label: "I have a health condition", value: "I have a health condition that affects my daily life" },
  { label: "Something else", value: "I need help but my situation doesn't fit these categories" },
]

/**
 * Said when what the person sent could not be dealt with at all. Their message is
 * taken back and, if they typed it, put back in the box, so nothing has to be
 * typed twice. Each nation's free advice line is shown as a number to tap, since
 * these are said before we may know where someone lives.
 */
export const OFFLINE_MESSAGE = 'You appear to be offline, so that was not sent. Please check your internet connection and try again.'
export const FAILED_MESSAGE = 'Sorry, something went wrong on our side and that did not go through. Please try again in a moment.'
const NOT_SENT = { contacts: adviceLines() }

const API_TIMEOUT_MS = 15_000

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Request timed out')), ms)
    promise.then(
      (val) => { clearTimeout(timer); resolve(val) },
      (err) => { clearTimeout(timer); reject(err) },
    )
  })
}

/**
 * Nation, council and deprivation details for a postcode. If the lookup fails, only
 * a BT postcode tells us the nation: England is not assumed, and the app asks.
 */
async function postcodeDetails(postcode: string): Promise<Partial<PersonData>> {
  const assumed: Partial<PersonData> = /^\s*BT\d/i.test(postcode) ? { nation: 'northern_ireland' } : {}
  try {
    const result = await lookupPostcode(postcode)
    if (!result) return assumed
    const decile = result.lsoa ? getDeprivationDecile(result.lsoa) : null
    return {
      nation: countryToNation(result.country),
      local_authority: result.admin_district,
      lsoa: result.lsoa || undefined,
      deprivation_decile: decile ?? undefined,
      postcode_partial: result.partial || undefined,
    }
  } catch {
    return assumed
  }
}

export function useConversation() {
  const [state, dispatch] = useReducer(conversationReducer, undefined, () => {
    const initial = createInitialState()
    return {
      ...initial,
      messages: [
        {
          id: 'msg-0',
          role: 'assistant' as const,
          content: OPENING_MESSAGE,
          timestamp: Date.now(),
          quickReplies: SITUATION_QUICK_REPLIES,
        },
      ],
    }
  })

  // Use ref to always read latest state inside async callbacks
  const stateRef = useRef(state)
  stateRef.current = state

  const sessionRef = useRef(createSession())

  const busyRef = useRef(false)

  // Decides when the chat service is tried again and when it is left alone
  const callerRef = useRef(createModelCaller())

  /**
   * Records what the person did, runs one step of the conversation and shows what came of it.
   * Answers whether it was dealt with: if not, what they sent is still theirs to send again.
   */
  const step = useCallback(async (said: string, run: (session: Session, deps: TurnDeps) => Promise<TurnResult>, withheld?: string): Promise<boolean> => {
    if (busyRef.current) return false
    // If this step fails, the question they were on must still be answerable
    const last = [...stateRef.current.messages].reverse().find((m) => m.role === 'assistant')
    const still = { quickReplies: last?.quickReplies, tickList: last?.tickList, canFinish: last?.canFinish }
    if (!navigator.onLine) {
      dispatch({ type: 'ADD_ASSISTANT_MESSAGE', content: OFFLINE_MESSAGE, ...still, ...NOT_SENT })
      return false
    }
    busyRef.current = true
    dispatch({ type: 'ADD_USER_MESSAGE', content: said, forModel: withheld })
    dispatch({ type: 'SET_LOADING', isLoading: true })

    const history = [...stateRef.current.messages, { id: 'pending', role: 'user' as const, content: said, forModel: withheld, timestamp: Date.now() }]
    const deps: TurnDeps = {
      callModel: (_text, context) =>
        callerRef.current(() => withTimeout(sendMessage(history, context.stage, context.person, context.situations, context.question), API_TIMEOUT_MS)),
      postcodeDetails,
      buildBundle,
    }

    try {
      const result = await run(sessionRef.current, deps)
      sessionRef.current = result.session
      dispatch({ type: 'SET_PERSON', person: result.session.person })
      dispatch({ type: 'SET_SITUATIONS', situations: result.session.situations })
      dispatch({ type: 'SET_STAGE', stage: result.session.complete ? 'complete' : 'questions' })
      if (result.bundle) dispatch({ type: 'SET_BUNDLE', bundle: result.bundle })
      // Results built on a fact being corrected must not stay on screen
      else if (!result.session.complete) dispatch({ type: 'CLEAR_BUNDLE' })
      dispatch({ type: 'ADD_ASSISTANT_MESSAGE', ...result.reply })
      return true
    } catch (error) {
      console.error('Conversation error:', error)
      // Nothing was changed by it, so their message is taken back rather than left as if it had been read
      dispatch({ type: 'TAKE_BACK_USER_MESSAGE' })
      dispatch({ type: 'ADD_ASSISTANT_MESSAGE', content: FAILED_MESSAGE, ...still, ...NOT_SENT })
      dispatch({ type: 'SET_ERROR', error: 'Failed to get response' })
      return false
    } finally {
      busyRef.current = false
      dispatch({ type: 'SET_LOADING', isLoading: false })
    }
  }, [])

  const handleSendMessage = useCallback(
    (text: string) => step(text, (session, deps) => runTurn(session, text, deps), forModel(sessionRef.current.pending?.id, text)),
    [step],
  )

  const handleCorrect = useCallback(
    (fact: Fact) => step(`${fact.remove ? 'Remove' : 'Change'}: ${fact.label}`, (session, deps) => correctFact(session, fact.id, deps), correctionForModel(fact.id)),
    [step],
  )

  const handleAddTopic = useCallback(
    (id: TopicId, label: string) => step(`Also check: ${label}`, (session, deps) => addTopic(session, id, deps), forModel('topics', label) === undefined ? undefined : 'Also check: another topic'),
    [step],
  )

  // Done in place: adding to the conversation would scroll them away from the results
  const handleClaim = useCallback(async (id: string) => {
    if (busyRef.current) return
    busyRef.current = true
    try {
      const result = await markClaimed(sessionRef.current, id, { buildBundle })
      sessionRef.current = result.session
      dispatch({ type: 'SET_PERSON', person: result.session.person })
      if (result.bundle) dispatch({ type: 'SET_BUNDLE', bundle: result.bundle })
    } catch (error) {
      console.error('Could not update the results:', error)
    } finally {
      busyRef.current = false
    }
  }, [])

  const handleQuickReply = useCallback(
    (reply: QuickReply) => {
      void handleSendMessage(reply.label)
    },
    [handleSendMessage],
  )

  return {
    state,
    handleSendMessage,
    handleQuickReply,
    handleCorrect,
    handleAddTopic,
    handleClaim,
  }
}
