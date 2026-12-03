import { useId, useState } from 'react'
import { valueText, type Row } from '../../engine/result-view.ts'
import { ApplyLink } from './ApplyLink.tsx'
import { CONSUMER_RIGHTS } from '../../engine/value-types.ts'

interface Props {
  row: Row
  onClaim: (id: string) => void
  busy: boolean
}

export const tagClass = (tag: Row['tag']) => `result-tag result-tag-${tag.split(' ')[0].toLowerCase()}`
/** The id of a result's own button, where the keyboard goes when the result above it is taken out */
export const rowHeadId = (entitlementId: string) => `result-${entitlementId}`

export function ResultRow({ row, onClaim, busy }: Props) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const e = row.entitlement
  const right = CONSUMER_RIGHTS.has(e.id)
  // Where we hold nothing specific, saying "contact them" adds nothing
  const known = (line: string) => !line.startsWith('Contact the administering body')
  const needs = e.what_you_need.filter(known)
  const council = e.ctrDetail && (e.ctrDetail.confidenceScore >= 80
    ? `Based on ${e.ctrDetail.councilName}'s scheme`
    : `An estimate for ${e.ctrDetail.councilName}. Check the figure with your council.`)

  return (
    <li className="result-row">
      <button type="button" className="result-row-head" id={rowHeadId(e.id)} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <span className="result-row-name">
          <strong>{e.name}</strong>
          {row.after && <span className="result-row-after">Opens once you get {row.after}</span>}
          {e.caution && <span className="result-row-after result-row-warn">Read this before you claim</span>}
        </span>
        {!right && <span className={tagClass(row.tag)}>{row.tag}</span>}
        <span className="result-row-value">
          {valueText(e)}
          {e.in_total === false && <span className="result-row-after">not added to the total</span>}
        </span>
        <span className="result-row-sign" aria-hidden="true">{open ? '−' : '+'}</span>
      </button>
      {/* Kept in the page when shut, so that printing includes it */}
      <div id={id} className={open ? 'result-row-detail' : 'result-row-detail result-row-shut'}>
        {e.caution && <p className="result-caution"><strong>Before you claim:</strong> {e.caution}</p>}
        <p>{e.plain_description}</p>
        {council && <p>{council}</p>}
        {e.value_note && <p>{e.value_note}</p>}
        {e.why_this_matters && <p>{e.why_this_matters}</p>}
        {e.closes_on && <p>Closes after {new Date(e.closes_on).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}.</p>}
        {needs.length > 0 && <p><strong>What you need:</strong> {needs.join(', ')}</p>}
        {known(e.timeline) && <p>{e.timeline}</p>}
        <div className="result-row-actions">
          <ApplyLink url={e.application_url} method={e.application_method} label={right ? 'Read how to claim' : undefined} name={e.name} />
          {!right && <button type="button" className="result-button" disabled={busy} aria-label={`I already get this: ${e.name}`} onClick={() => onClaim(e.id)}>I already get this</button>}
        </div>
      </div>
    </li>
  )
}
