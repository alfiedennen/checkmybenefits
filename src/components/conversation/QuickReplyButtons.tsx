import type { QuickReply } from '../../types/conversation.ts'

interface Props {
  replies: QuickReply[]
  onSelect: (reply: QuickReply) => void
  disabled?: boolean
  /** The id of the message that asked, so a screen reader can say what is being answered */
  describedBy?: string
}

export function QuickReplyButtons({ replies, onSelect, disabled = false, describedBy }: Props) {
  return (
    <div className="quick-replies" role="group" aria-label="Suggested answers" aria-describedby={describedBy}>
      {replies.map((reply, i) => (
        <button
          key={i}
          type="button"
          className="quick-reply-btn"
          onClick={() => onSelect(reply)}
          disabled={disabled}
        >
          {reply.label}
        </button>
      ))}
    </div>
  )
}
