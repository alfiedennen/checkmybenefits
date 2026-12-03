import type { Message } from '../../types/conversation.ts'
import { HelpLines } from '../HelpLines.tsx'

interface Props {
  message: Message
}

/** The id a message has on the page, so that its answer buttons can say which question they belong to */
export const messageId = (message: Message) => `message-${message.id}`

export function MessageBubble({ message }: Props) {
  const isUser = message.role === 'user'

  return (
    <div
      id={messageId(message)}
      className={`message-bubble ${isUser ? 'message-user' : 'message-assistant'}`}
      role="article"
      aria-label={`${isUser ? 'You' : 'Check My Benefits'} said`}
      // The keyboard is put here when the buttons someone pressed are replaced: hooks/useFocusAfterTurn.ts
      tabIndex={isUser ? undefined : -1}
    >
      {/* Who can help comes before anything else we have to say */}
      {message.safety?.map((note) => (
        <div key={note.risk} className="safety-note">
          <p>{note.lead}</p>
          <HelpLines lines={note.lines} />
          {note.after && <p>{note.after}</p>}
        </div>
      ))}
      <div className="message-content">{message.content}</div>
      {message.contacts && message.contacts.length > 0 && (
        <div className="message-contacts">
          <p>For free advice on your own situation:</p>
          <HelpLines lines={message.contacts} />
        </div>
      )}
    </div>
  )
}
