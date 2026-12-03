import { dial, type ShownLine } from '../engine/helplines.ts'

const site = (url: string) => url.replace(/^https?:\/\/(?:www\.)?/, '').replace(/\/$/, '')

function HelpLine({ line }: { line: ShownLine }) {
  const reached = Boolean(line.phone || line.sms)
  return (
    <li>
      <strong>{line.name}</strong>
      {line.where && ` (${line.where})`}
      {': '}
      {line.phone && <a href={dial(line.phone)}>{line.phone}</a>}
      {line.sms && <>text {line.sms_word} to <a href={`sms:${line.sms}`}>{line.sms}</a></>}
      {line.url && (
        <>
          {reached && ' or '}
          <a href={line.url} target="_blank" rel="noopener noreferrer">{site(line.url)} (opens in new tab)</a>
        </>
      )}
      {line.note && <span className="help-line-note"> ({line.note})</span>}
    </li>
  )
}

/** Phone lines someone can ring or text by tapping them */
export function HelpLines({ lines }: { lines: ShownLine[] }) {
  return (
    <ul className="help-lines">
      {lines.map((line) => <HelpLine key={line.id} line={line} />)}
    </ul>
  )
}
