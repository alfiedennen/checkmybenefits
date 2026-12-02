import { useReducer, useCallback, useRef } from 'react'
import type { QuickReply } from '../types/conversation.ts'
import type { PersonData } from '../types/person.ts'
import { conversationReducer, createInitialState } from '../engine/state-machine.ts'
import { buildBundle } from '../engine/bundle-builder.ts'
import { createSession, runTurn, type TurnDeps } from '../engine/turn.ts'
import { sendMessage } from '../services/ai.ts'
import { lookupPostcode, countryToNation } from '../services/postcodes.ts'
import { getDeprivationDecile } from '../services/deprivation.ts'

const OPENING_MESSAGE = `What's going on in your life right now? Tell me in your own words, or pick one of these to get started.`

const SITUATION_QUICK_REPLIES: QuickReply[] = [
  { label: "My parent is struggling to cope", value: "My mum can't cope on her own anymore" },
  { label: "We're expecting a baby", value: "We're expecting a baby" },
  { label: "My child is struggling at school", value: "My child is struggling at school" },
  { label: "I've lost my job", value: "I've just lost my job" },
  { label: "I have a health condition", value: "I have a health condition that affects my daily life" },
  { label: "Something else", value: "I need help but my situation doesn't fit these categories" },
]

const OFFLINE_MESSAGE = `You appear to be offline. Please check your internet connection and try again. If you need immediate help, you can call Citizens Advice on 0800 144 8848.`

const BUNDLE_ERROR_MESSAGE = `We couldn't generate your results right now. You can still contact Citizens Advice on 0800 144 8848 or visit citizensadvice.org.uk for a benefits check.`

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

/** Nation, council and deprivation details for a postcode. Defaults to England if the lookup fails. */
async function postcodeDetails(postcode: string): Promise<Partial<PersonData>> {
  try {
    const result = await lookupPostcode(postcode)
    if (!result) return { nation: 'england' }
    const decile = result.lsoa ? getDeprivationDecile(result.lsoa) : null
    return {
      nation: countryToNation(result.country),
      local_authority: result.admin_district,
      lsoa: result.lsoa || undefined,
      deprivation_decile: decile ?? undefined,
      postcode_partial: result.partial || undefined,
    }
  } catch {
    return { nation: 'england' }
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

  const handleSendMessage = useCallback(async (text: string) => {
    dispatch({ type: 'ADD_USER_MESSAGE', content: text })
    dispatch({ type: 'SET_LOADING', isLoading: true })

    // Offline check
    if (!navigator.onLine) {
      dispatch({ type: 'ADD_ASSISTANT_MESSAGE', content: OFFLINE_MESSAGE })
      dispatch({ type: 'SET_LOADING', isLoading: false })
      return
    }

    const history = [...stateRef.current.messages, { id: 'pending', role: 'user' as const, content: text, timestamp: Date.now() }]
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
      const result = await runTurn(sessionRef.current, text, deps)
      sessionRef.current = result.session
      dispatch({ type: 'UPDATE_PERSON_DATA', data: result.session.person })
      dispatch({ type: 'SET_SITUATIONS', situations: result.session.situations })
      dispatch({ type: 'SET_STAGE', stage: result.session.complete ? 'complete' : 'questions' })
      if (result.bundle) dispatch({ type: 'SET_BUNDLE', bundle: result.bundle })
      dispatch({ type: 'ADD_ASSISTANT_MESSAGE', content: result.reply.content, quickReplies: result.reply.quickReplies })
    } catch (error) {
      console.error('Conversation error:', error)
      dispatch({ type: 'ADD_ASSISTANT_MESSAGE', content: BUNDLE_ERROR_MESSAGE })
      dispatch({ type: 'SET_ERROR', error: 'Failed to get response' })
    } finally {
      dispatch({ type: 'SET_LOADING', isLoading: false })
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
  }
}
