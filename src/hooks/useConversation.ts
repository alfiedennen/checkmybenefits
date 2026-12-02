import { useReducer, useCallback, useRef } from 'react'
import type { QuickReply } from '../types/conversation.ts'
import { conversationReducer, createInitialState } from '../engine/state-machine.ts'
import { buildBundle } from '../engine/bundle-builder.ts'
import { hasCriticalFields, getMissingFields, looksLikeCompletion, applyHomelessDefaults } from '../engine/critical-fields.ts'
import { sendMessage } from '../services/ai.ts'
import { extractFromMessage, mergeExtraction } from '../services/message-extractor.ts'
import { lookupPostcode, countryToNation } from '../services/postcodes.ts'
import { getDeprivationDecile } from '../services/deprivation.ts'
import { extractClaimedBenefits, mergeClaimedBenefits } from '../services/claimed-benefits.ts'
import { nextFollowUp, readFollowUpAnswer, type FollowUpId } from '../engine/follow-ups.ts'
import type { PersonData } from '../types/person.ts'
import type { SituationId } from '../types/conversation.ts'

const OPENING_MESSAGE = `What's going on in your life right now? Tell me in your own words, or pick one of these to get started.`

const SITUATION_QUICK_REPLIES: QuickReply[] = [
  { label: "My parent is struggling to cope", value: "My mum can't cope on her own anymore" },
  { label: "We're expecting a baby", value: "We're expecting a baby" },
  { label: "My child is struggling at school", value: "My child is struggling at school" },
  { label: "I've lost my job", value: "I've just lost my job" },
  { label: "I have a health condition", value: "I have a health condition that affects my daily life" },
  { label: "Something else", value: "I need help but my situation doesn't fit these categories" },
]

const FALLBACK_MESSAGE = `I'm sorry, I'm having trouble connecting right now. In the meantime, you can contact Citizens Advice on 0800 144 8848 or visit citizensadvice.org.uk for help with benefits and entitlements.`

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

  const askedRef = useRef(new Set<FollowUpId>())
  const pendingRef = useRef<{ id: FollowUpId; person: PersonData; situations: SituationId[] } | null>(null)

  /** Ask the next outstanding question, or build and show the results. */
  const askOrBuild = useCallback(async (person: PersonData, situations: SituationId[]): Promise<boolean> => {
    const followUp = nextFollowUp(person, askedRef.current)
    if (followUp) {
      askedRef.current.add(followUp.id)
      pendingRef.current = { id: followUp.id, person, situations }
      dispatch({ type: 'ADD_ASSISTANT_MESSAGE', content: followUp.message, quickReplies: followUp.quickReplies })
      return false
    }
    try {
      const bundle = await buildBundle(person, situations)
      dispatch({ type: 'SET_STAGE', stage: 'complete' })
      dispatch({ type: 'SET_BUNDLE', bundle })
      return true
    } catch (err) {
      console.error('Bundle build error:', err)
      dispatch({ type: 'ADD_ASSISTANT_MESSAGE', content: BUNDLE_ERROR_MESSAGE })
      return false
    }
  }, [])

  const handleSendMessage = useCallback(
    async (text: string) => {
      dispatch({ type: 'ADD_USER_MESSAGE', content: text })
      dispatch({ type: 'SET_LOADING', isLoading: true })

      // Offline check
      if (!navigator.onLine) {
        dispatch({ type: 'ADD_ASSISTANT_MESSAGE', content: OFFLINE_MESSAGE })
        dispatch({ type: 'SET_LOADING', isLoading: false })
        return
      }

      try {
        // A reply to one of the app's own questions is read in code, without the model
        const pending = pendingRef.current
        if (pending) {
          pendingRef.current = null
          const answer = readFollowUpAnswer(pending.id, text, pending.person)
          const extra = answer.postcode ? await postcodeDetails(answer.postcode) : {}
          const person = { ...pending.person, ...answer, ...extra }
          dispatch({ type: 'UPDATE_PERSON_DATA', data: { ...answer, ...extra } })
          if (await askOrBuild(person, pending.situations)) {
            dispatch({ type: 'ADD_ASSISTANT_MESSAGE', content: 'Thanks. Your results are below.' })
          }
          return
        }

        const current = stateRef.current
        // Build messages list including the new user message
        const allMessages = [
          ...current.messages,
          {
            id: 'pending',
            role: 'user' as const,
            content: text,
            timestamp: Date.now(),
          },
        ]

        // Send with timeout + 1 retry
        let response
        try {
          response = await withTimeout(
            sendMessage(allMessages, current.stage, current.personData, current.situations),
            API_TIMEOUT_MS,
          )
        } catch {
          // Retry once after a short delay
          await delay(2000)
          response = await withTimeout(
            sendMessage(allMessages, current.stage, current.personData, current.situations),
            API_TIMEOUT_MS,
          )
        }

        // Apply person data updates — merge model extraction with code-based fallback
        const codeExtracted = extractFromMessage(text)
        const mergedPersonData = mergeExtraction(response.personData, codeExtracted)
        // Existing claims are only taken from the person's own words, read in code
        delete mergedPersonData.claimed_benefits
        const claimed = mergeClaimedBenefits(stateRef.current.personData.claimed_benefits, extractClaimedBenefits(text))
        if (claimed) mergedPersonData.claimed_benefits = claimed
        const hasPersonData = Object.keys(mergedPersonData).length > 0

        if (hasPersonData) {
          dispatch({ type: 'UPDATE_PERSON_DATA', data: mergedPersonData })

        }

        // If a postcode was provided, look up nation and local authority
        let postcodeInfo: Partial<PersonData> = {}
        if (mergedPersonData.postcode) {
          postcodeInfo = await postcodeDetails(mergedPersonData.postcode)
          dispatch({ type: 'UPDATE_PERSON_DATA', data: postcodeInfo })
        }

        // Apply situation classifications (now supports multiple)
        if (response.situations && response.situations.length > 0) {
          const currentSituations = stateRef.current.situations
          const merged = [...new Set([...currentSituations, ...response.situations])]
          dispatch({ type: 'SET_SITUATIONS', situations: merged })
        }

        // Completion: either the model's tag, or completion wording without the tag
        // (Nova sometimes says "Take a look below" and forgets it).
        const wantsResults =
          response.stageTransition === 'complete' ||
          (!response.stageTransition && looksLikeCompletion(response.text))

        if (wantsResults) {
          const person = applyHomelessDefaults({ ...stateRef.current.personData, ...mergedPersonData, ...postcodeInfo })
          if (!hasCriticalFields(person)) {
            dispatch({
              type: 'ADD_ASSISTANT_MESSAGE',
              content: `I just need a bit more information before I can show your results. Could you tell me ${getMissingFields(person)}?`,
            })
            return
          }
          // Default nation for homeless users without a postcode
          if (!person.nation) person.nation = 'england'
          const situations = [...new Set([...stateRef.current.situations, ...(response.situations ?? [])])]
          if (await askOrBuild(person, situations)) {
            dispatch({ type: 'ADD_ASSISTANT_MESSAGE', content: response.text.trim() || 'Thanks. Your results are below.' })
          }
          return
        }

        if (response.stageTransition) {
          dispatch({ type: 'SET_STAGE', stage: response.stageTransition })
        }

        dispatch({
          type: 'ADD_ASSISTANT_MESSAGE',
          content: response.text,
          quickReplies: response.quickReplies,
        })
      } catch (error) {
        console.error('Conversation error:', error)
        dispatch({
          type: 'ADD_ASSISTANT_MESSAGE',
          content: FALLBACK_MESSAGE,
        })
        dispatch({ type: 'SET_ERROR', error: 'Failed to get response' })
      } finally {
        dispatch({ type: 'SET_LOADING', isLoading: false })
      }
    },
    [askOrBuild],
  )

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
