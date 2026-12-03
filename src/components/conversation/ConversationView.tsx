import { useEffect, useRef } from 'react'
import type { Message, QuickReply, Fact } from '../../types/conversation.ts'
import { FINISH } from '../../engine/turn.ts'
import { scrollBehavior } from '../../utils/focus.ts'
import { TickList } from './TickList.tsx'
import { MessageBubble, messageId } from './MessageBubble.tsx'
import { QuickReplyButtons } from './QuickReplyButtons.tsx'
import { TextInput } from './TextInput.tsx'
import { TypingIndicator } from './TypingIndicator.tsx'

interface Props {
  messages: Message[]
  isLoading: boolean
  /** Answers false if the message could not be dealt with, so that it can be given back */
  onSendMessage: (text: string) => Promise<boolean> | boolean | void
  onQuickReply: (reply: QuickReply) => void
  onCorrect: (fact: Fact) => void
}

const GAP = 12
/** Said to a screen reader while an answer is on its way. The answer itself is read out when it arrives */
export const WORKING = 'Working on it'
/** What someone does to move the page themselves, as against the page moving under them */
const OWN_SCROLLING = ['wheel', 'touchmove', 'keydown'] as const

/**
 * Brings the answer controls into view below the newest message. Where both
 * won't fit, as with a long tick list, the message stays at the top.
 */
function followConversation(view: HTMLElement): void {
  const newest = [...view.querySelectorAll('.message-bubble')].at(-1)
  if (!newest) return
  const header = document.querySelector('.header')?.getBoundingClientRect().height ?? 0
  const below = view.getBoundingClientRect().bottom - window.innerHeight
  const room = newest.getBoundingClientRect().top - header - GAP
  const distance = Math.min(Math.max(below, 0), room)
  if (distance !== 0) window.scrollBy?.({ top: distance, behavior: scrollBehavior() })
}

export function ConversationView({ messages, isLoading, onSendMessage, onQuickReply, onCorrect }: Props) {
  const viewRef = useRef<HTMLDivElement>(null)
  // Whether they have moved the page themselves since they last sent something
  const lookedAway = useRef(false)
  // Get quick replies from the last assistant message
  const lastAssistantMessage = [...messages].reverse().find((m) => m.role === 'assistant')
  const quickReplies = lastAssistantMessage?.quickReplies
  const asked = lastAssistantMessage ? messageId(lastAssistantMessage) : undefined

  // Someone who scrolls off to read while we answer is not pulled back when the answer comes
  useEffect(() => {
    if (!isLoading) return
    lookedAway.current = false
    const note = () => { lookedAway.current = true }
    for (const type of OWN_SCROLLING) window.addEventListener(type, note, { passive: true })
    return () => { for (const type of OWN_SCROLLING) window.removeEventListener(type, note) }
  }, [isLoading])

  useEffect(() => {
    // The greeting alone leaves the page where it opened
    if (messages.length > 1 && viewRef.current && !lookedAway.current) followConversation(viewRef.current)
  }, [messages, isLoading])

  return (
    <div className="conversation-view" ref={viewRef}>
      {/* Only the messages are in the log: a log reads out whatever is added to it */}
      <div className="conversation-messages" role="log" aria-label="Conversation">
        {messages.map((msg) => (
          <MessageBubble key={msg.id} message={msg} />
        ))}
        {isLoading && <TypingIndicator />}
      </div>
      <p className="sr-only" role="status">{isLoading ? WORKING : ''}</p>

      {!isLoading && lastAssistantMessage?.facts && lastAssistantMessage.facts.length > 0 && (
        <div className="picked-up" role="group" aria-labelledby="picked-up-label">
          <p id="picked-up-label">Here is what I picked up. Tap anything that is wrong.</p>
          {lastAssistantMessage.facts.map((f) => (
            <button key={f.id} type="button" className="results-chip" aria-label={`${f.remove ? 'Remove' : 'Change'} ${f.label}: ${f.value}`} onClick={() => onCorrect(f)}>
              {f.label}: {f.value}
            </button>
          ))}
        </div>
      )}

      {quickReplies && quickReplies.length > 0 && !isLoading && (
        <QuickReplyButtons replies={quickReplies} onSelect={onQuickReply} describedBy={asked} />
      )}

      {lastAssistantMessage?.tickList && !isLoading && (
        <TickList key={lastAssistantMessage.id} list={lastAssistantMessage.tickList} onDone={onSendMessage} describedBy={asked} />
      )}

      <TextInput onSend={onSendMessage} busy={isLoading} />

      {lastAssistantMessage?.canFinish && !isLoading && (
        <button type="button" className="results-link finish-now" onClick={() => onSendMessage(FINISH)}>{FINISH}</button>
      )}
    </div>
  )
}
