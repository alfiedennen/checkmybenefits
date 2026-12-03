export function TypingIndicator() {
  return (
    // For the eye only. A screen reader is told by the status line in ConversationView
    <div className="typing-indicator" aria-hidden="true">
      <span className="typing-dot" />
      <span className="typing-dot" />
      <span className="typing-dot" />
    </div>
  )
}
