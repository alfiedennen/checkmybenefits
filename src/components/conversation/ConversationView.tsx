import { useEffect, useRef } from 'react'
import type { Message, QuickReply, Fact } from '../../types/conversation.ts'
import { FINISH } from '../../engine/turn.ts'
import { TickList } from './TickList.tsx'
import { MessageBubble } from './MessageBubble.tsx'
import { QuickReplyButtons } from './QuickReplyButtons.tsx'
import { TextInput } from './TextInput.tsx'
import { TypingIndicator } from './TypingIndicator.tsx'

interface Props {
  messages: Message[]
  isLoading: boolean
  onSendMessage: (text: string) => void
  onQuickReply: (reply: QuickReply) => void
  onCorrect: (fact: Fact) => void
}

const GAP = 12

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
  if (distance !== 0) window.scrollBy?.({ top: distance, behavior: 'smooth' })
}

export function ConversationView({ messages, isLoading, onSendMessage, onQuickReply, onCorrect }: Props) {
  const viewRef = useRef<HTMLDivElement>(null)
  // Get quick replies from the last assistant message
  const lastAssistantMessage = [...messages].reverse().find((m) => m.role === 'assistant')
  const quickReplies = lastAssistantMessage?.quickReplies

  useEffect(() => {
    // The greeting alone leaves the page where it opened
    if (messages.length > 1 && viewRef.current) followConversation(viewRef.current)
  }, [messages, isLoading])

  return (
    <div className="conversation-view" ref={viewRef}>
      <div className="conversation-messages" role="log" aria-label="Conversation" aria-live="polite">
        {messages.map((msg) => (
          <MessageBubble key={msg.id} message={msg} />
        ))}
        {!isLoading && lastAssistantMessage?.facts && lastAssistantMessage.facts.length > 0 && (
          <div className="picked-up" role="group" aria-label="What I picked up">
            <p>Here is what I picked up. Tap anything that is wrong.</p>
            {lastAssistantMessage.facts.map((f) => (
              <button key={f.id} type="button" className="results-chip" aria-label={`${f.remove ? 'Remove' : 'Change'} ${f.label}: ${f.value}`} onClick={() => onCorrect(f)}>
                {f.label}: {f.value}
              </button>
            ))}
          </div>
        )}
        {isLoading && <TypingIndicator />}
        <div className="sr-only" role="status" aria-live="polite">
          {isLoading ? 'Looking up what you may be entitled to...' : ''}
        </div>
      </div>

      {quickReplies && quickReplies.length > 0 && !isLoading && (
        <QuickReplyButtons replies={quickReplies} onSelect={onQuickReply} disabled={isLoading} />
      )}

      {lastAssistantMessage?.tickList && !isLoading && (
        <TickList key={lastAssistantMessage.id} list={lastAssistantMessage.tickList} onDone={onSendMessage} />
      )}

      <TextInput onSend={onSendMessage} disabled={isLoading} />

      {lastAssistantMessage?.canFinish && !isLoading && (
        <button type="button" className="results-link finish-now" onClick={() => onSendMessage(FINISH)}>{FINISH}</button>
      )}
    </div>
  )
}
