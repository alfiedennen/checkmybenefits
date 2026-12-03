import { useState } from 'react'
import type { TickList as Ticks } from '../../types/conversation.ts'
import { NO_TOPICS } from '../../engine/topics.ts'

interface Props {
  list: Ticks
  onDone: (reply: string) => void
  /** The id of the message that asked, so a screen reader can say what is being answered */
  describedBy?: string
}

export function TickList({ list, onDone, describedBy }: Props) {
  const [on, setOn] = useState(() => new Set(list.selected))
  const toggle = (id: string) => {
    const next = new Set(on)
    if (!next.delete(id)) next.add(id)
    setOn(next)
  }
  const send = () => onDone(list.options.filter((o) => on.has(o.id)).map((o) => o.label).join('; ') || NO_TOPICS)

  return (
    <div className="tick-list" role="group" aria-label="Tick any that apply" aria-describedby={describedBy}>
      {list.options.map((o) => (
        <button key={o.id} type="button" className="tick-option" aria-pressed={on.has(o.id)} onClick={() => toggle(o.id)}>
          <span className="tick-mark" aria-hidden="true">{on.has(o.id) ? '✓' : ''}</span>
          {o.label}
        </button>
      ))}
      <button type="button" className="tick-done" onClick={send}>{on.size > 0 ? 'Continue' : NO_TOPICS}</button>
      {list.canSkip && <button type="button" className="tick-skip" onClick={() => onDone('Skip')}>Skip</button>}
    </div>
  )
}
