import { useState, useRef, useEffect } from 'react'

interface Props {
  /** Answers false if the message could not be dealt with: it is then put back in the box */
  onSend: (text: string) => Promise<boolean | void> | boolean | void
  /** An answer is on its way. The box stays usable, so the keyboard keeps its place, but nothing is sent */
  busy?: boolean
  placeholder?: string
}

export function TextInput({ onSend, busy = false, placeholder = 'Type your message...' }: Props) {
  const [text, setText] = useState('')
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    // The box's own edges are part of its height, and left out it grows a scrollbar
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`
  }, [text])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = text.trim()
    if (!trimmed || busy) return
    setText('')
    // Pressing Send with a mouse or by touch leaves the keyboard on a button that is now switched off
    textareaRef.current?.focus({ preventScroll: true })
    void Promise.resolve(onSend(trimmed)).then((taken) => {
      // Not dealt with: give it back, unless they have begun something else
      if (taken === false) setText((now) => now || trimmed)
    })
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    // While a word is being put together (predictive text, or an input method), Enter chooses it
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      handleSubmit(e)
    }
  }

  return (
    <>
      <form className="text-input-form" onSubmit={handleSubmit}>
        <label htmlFor="message-input" className="sr-only">Your message</label>
        <textarea
          id="message-input"
          ref={textareaRef}
          className="text-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          enterKeyHint="send"
          aria-describedby="message-hint"
          rows={1}
        />
        <button
          type="submit"
          className="text-input-send"
          disabled={busy || !text.trim()}
          aria-label="Send message"
        >
          Send
        </button>
      </form>
      {/* Shown where there is a keyboard to do it with */}
      <p id="message-hint" className="text-input-hint">Press Enter to send. Hold Shift and press Enter for a new line.</p>
    </>
  )
}
