import type { Message } from '../../types/conversation.ts'
import { HelpLines } from '../HelpLines.tsx'

interface Props {
  message: Message
}

export function MessageBubble({ message }: Props) {
  const isUser = message.role === 'user'

  return (
    <div
      className={`message-bubble ${isUser ? 'message-user' : 'message-assistant'}`}
      role="article"
      aria-label={`${isUser ? 'You' : 'Check My Benefits'} said`}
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
