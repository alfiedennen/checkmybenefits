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
import { lookupPostcode, countryToNation } from '../services/postcodes.ts'
import { getDeprivationDecile } from '../services/deprivation.ts'
import { adviceLines, inWords } from '../engine/helplines.ts'

const OPENING_MESSAGE = `What's going on in your life right now? Tell me in your own words, or pick one of these to get started.`

const SITUATION_QUICK_REPLIES: QuickReply[] = [
  { label: "My parent is struggling to cope", value: "My mum can't cope on her own anymore" },
  { label: "We're expecting a baby", value: "We're expecting a baby" },
  { label: "My child is struggling at school", value: "My child is struggling at school" },
  { label: "I've lost my job", value: "I've just lost my job" },
  { label: "I have a health condition", value: "I have a health condition that affects my daily life" },
  { label: "Something else", value: "I need help but my situation doesn't fit these categories" },
]

/** Each nation's free advice line, since these are said before we may know where someone lives */
const ADVICE = adviceLines().map(inWords).join('; ')

const OFFLINE_MESSAGE = `You appear to be offline. Please check your internet connection and try again. If you need help now, you can ring for free advice: ${ADVICE}.`

const BUNDLE_ERROR_MESSAGE = `We couldn't generate your results right now. You can still get a free benefits check by phone: ${ADVICE}.`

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

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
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

  /** Records what the person did, runs one step of the conversation and shows what came of it */
  const step = useCallback(async (said: string, run: (session: Session, deps: TurnDeps) => Promise<TurnResult>, withheld?: string) => {
    if (busyRef.current) return
    busyRef.current = true
    // If this step fails, the question they were on must still be answerable
    const last = [...stateRef.current.messages].reverse().find((m) => m.role === 'assistant')
    const still = { quickReplies: last?.quickReplies, tickList: last?.tickList, canFinish: last?.canFinish }
    dispatch({ type: 'ADD_USER_MESSAGE', content: said, forModel: withheld })
    dispatch({ type: 'SET_LOADING', isLoading: true })

    const history = [...stateRef.current.messages, { id: 'pending', role: 'user' as const, content: said, forModel: withheld, timestamp: Date.now() }]
    const deps: TurnDeps = {
      // Send with timeout + 1 retry
      callModel: async (_text, context) => {
        const send = () => withTimeout(sendMessage(history, context.stage, context.person, context.situations, context.question), API_TIMEOUT_MS)
        try {
          return await send()
        } catch {
          await delay(2000)
          return await send()
        }
      },
      postcodeDetails,
      buildBundle,
    }

    try {
      // Offline check
      if (!navigator.onLine) {
        dispatch({ type: 'ADD_ASSISTANT_MESSAGE', content: OFFLINE_MESSAGE, ...still })
        return
      }
      const result = await run(sessionRef.current, deps)
      sessionRef.current = result.session
      dispatch({ type: 'SET_PERSON', person: result.session.person })
      dispatch({ type: 'SET_SITUATIONS', situations: result.session.situations })
      dispatch({ type: 'SET_STAGE', stage: result.session.complete ? 'complete' : 'questions' })
      if (result.bundle) dispatch({ type: 'SET_BUNDLE', bundle: result.bundle })
      // Results built on a fact being corrected must not stay on screen
      else if (!result.session.complete) dispatch({ type: 'CLEAR_BUNDLE' })
      dispatch({ type: 'ADD_ASSISTANT_MESSAGE', ...result.reply })
    } catch (error) {
      console.error('Conversation error:', error)
      dispatch({ type: 'ADD_ASSISTANT_MESSAGE', content: BUNDLE_ERROR_MESSAGE, ...still })
      dispatch({ type: 'SET_ERROR', error: 'Failed to get response' })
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
      handleSendMessage(reply.label)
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
