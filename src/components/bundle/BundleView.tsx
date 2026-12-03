import { useState } from 'react'
import type { EntitlementBundle } from '../../types/entitlements.ts'
import type { Fact } from '../../types/conversation.ts'
import { TOPICS, type TopicId } from '../../engine/topics.ts'
import { GROUPS, viewOf, amount, valueText, type GroupId } from '../../engine/result-view.ts'
import { ResultRow, tagClass } from './ResultRow.tsx'
import { ApplyLink } from './ApplyLink.tsx'
import { ConflictCard } from './ConflictCard.tsx'
import { HelpLines } from '../HelpLines.tsx'
import { adviceLines, linesFor } from '../../engine/helplines.ts'
import { PUBLIC_FUNDS_URL } from '../../engine/cautions.ts'

const [immigrationAdviser] = linesFor(['immigration_adviser'])

interface Props {
  bundle: EntitlementBundle
  facts: Fact[]
  topics: string[]
  onCorrect: (fact: Fact) => void
  onAddTopic: (id: TopicId, label: string) => void
  onClaim: (id: string) => void
  busy: boolean
}

export function BundleView({ bundle, facts, topics, onCorrect, onAddTopic, onClaim, busy }: Props) {
  const [filter, setFilter] = useState<GroupId | 'all'>('all')
  const [showRights, setShowRights] = useState(false)
  const { rows, rights, first, counts } = viewOf(bundle)
  const { low, high } = bundle.total_estimated_annual_value
  const present = GROUPS.filter((g) => rows.some((r) => r.group === g.id))
  const shown = present.some((g) => g.id === filter) ? filter : 'all'
  const unticked = TOPICS.filter((t) => !topics.includes(t.id))

  return (
    <div className="bundle-view" aria-label="Your entitlements bundle">
      <div className="results-main">
        {bundle.status_caution && (
          <section className="results-card results-warning" aria-label="Your immigration status">
            <h3>Check before you claim</h3>
            <p>
              You told us about a visa or your immigration status. We have not checked whether your status lets you claim.
              If your visa says "no recourse to public funds", claiming some benefits can break its conditions and affect
              later applications. We have marked those results.
            </p>
            <p><a href={PUBLIC_FUNDS_URL} target="_blank" rel="noopener noreferrer">What counts as public funds, on GOV.UK (opens in new tab)</a></p>
            <p><a href={immigrationAdviser.url} target="_blank" rel="noopener noreferrer">{immigrationAdviser.name} (opens in new tab)</a></p>
          </section>
        )}
        {bundle.nation_assumed && (
          <section className="results-card results-warning" aria-label="Where you live">
            <h3>These results are for England</h3>
            <p>We do not know which part of the UK you live in. Scotland, Wales and Northern Ireland have different help.</p>
            <button type="button" className="result-button" disabled={busy} onClick={() => onCorrect({ id: 'nation', label: 'Where you live', value: 'Not known' })}>Tell us where you live</button>
          </section>
        )}
        <section className="results-card results-summary" aria-label="Summary">
          {high > 0 ? (
            <>
              <p>New regular help you could get</p>
              <h2 className="results-total">{amount(low, high)} a year</h2>
              <p className="results-small">Not counting what you already get, one-off grants, loans or help only paid if needed.</p>
              {bundle.excludes_rent && <p className="results-small">Help with your rent through Universal Credit is not included, and could add much more.</p>}
              {bundle.status_caution && <p className="results-small">This figure assumes you are allowed to claim public funds.</p>}
            </>
          ) : (
            <h2 className="results-total">{rows.length > 0 ? 'Here is what to look at' : 'We did not find anything'}</h2>
          )}
          {rows.length > 0 ? (
            <ul className="results-counts">
              {(['Likely', 'Worth checking', 'Closing soon'] as const).filter((t) => counts[t] > 0).map((t) => (
                <li key={t} className={tagClass(t)}><strong>{counts[t]}</strong> {t.toLowerCase()}</li>
              ))}
            </ul>
          ) : (
            <>
              <p>For a fuller check, these give free advice:</p>
              <HelpLines lines={adviceLines(bundle.nation_assumed ? undefined : bundle.nation)} />
            </>
          )}
          <button type="button" className="result-button print-btn" onClick={() => window.print()}>Print / save as PDF</button>
        </section>

        {bundle.rent_advice && (
          <section className="results-card" aria-label="Help with your rent">
            <h3>{bundle.rent_advice.title}</h3>
            <p>{bundle.rent_advice.text}</p>
            <p><a href={bundle.rent_advice.url} target="_blank" rel="noopener noreferrer">{bundle.rent_advice.link_label} (opens in new tab)</a></p>
          </section>
        )}

        {first.length > 0 && (
          <section aria-label="Do these first">
            <h3 className="results-heading">{first.length === 1 ? 'Do this first' : `Do these ${first.length === 2 ? 'two' : 'three'} first`}</h3>
            <ol className="results-first">
              {first.map(({ entitlement: e, tag }, i) => (
                <li key={e.id} className="results-card results-first-item">
                  <span className="results-number" aria-hidden="true">{i + 1}</span>
                  <div className="results-first-text">
                    <strong>{e.name}</strong>
                    <span>{[valueText(e), tag.toLowerCase()].filter(Boolean).join(' · ')}</span>
                    {e.why_this_matters && <span className="results-small">{e.why_this_matters}</span>}
                    {e.value_note && <span className="results-small">{e.value_note}</span>}
                    {e.caution && <span className="results-small result-caution"><strong>Before you claim:</strong> {e.caution}</span>}
                  </div>
                  <ApplyLink url={e.application_url} method={e.application_method} />
                </li>
              ))}
            </ol>
          </section>
        )}

        {rows.length > 0 && (
          <section aria-label="Everything we found">
            <h3 className="results-heading">Everything we found</h3>
            {present.length > 1 && (
              <div className="results-filters" role="group" aria-label="Show a topic">
                {[{ id: 'all' as const, short: 'All' }, ...present].map((g) => (
                  <button key={g.id} type="button" className="results-chip" aria-pressed={shown === g.id} onClick={() => setFilter(g.id)}>{g.short}</button>
                ))}
              </div>
            )}
            {present.map((g) => {
              const mine = rows.filter((r) => r.group === g.id)
              return (
                <div key={g.id} className={shown === 'all' || shown === g.id ? 'results-group' : 'results-group results-group-hidden'}>
                  <h4>{g.title} <span className="results-small">{mine.length} {mine.length === 1 ? 'item' : 'items'}</span></h4>
                  <ul className="results-list">
                    {mine.map((r) => <ResultRow key={r.entitlement.id} row={r} onClaim={onClaim} busy={busy} />)}
                  </ul>
                </div>
              )
            })}
          </section>
        )}

        {unticked.length > 0 && (
          <section className="results-also" aria-label="Could also apply">
            <h3 className="results-heading">Could also apply</h3>
            <p className="results-small">You didn't tick these, so we haven't asked about them.</p>
            <div className="results-filters">
              {unticked.map((t) => (
                <button key={t.id} type="button" className="results-chip results-chip-add" disabled={busy} onClick={() => onAddTopic(t.id, t.label)}>+ {t.label}</button>
              ))}
            </div>
          </section>
        )}

        {rights.length > 0 && (
          <section className="results-card" aria-label="Your rights as a customer">
            <h3>Your rights as a customer</h3>
            <p className="results-small">Not benefits, and not counted above.</p>
            <button type="button" className="result-button" aria-expanded={showRights} onClick={() => setShowRights(!showRights)}>{showRights ? 'Hide these' : 'Show these'}</button>
            {/* Kept in the page when closed, so that printing includes them */}
            <ul className={showRights ? 'results-list' : 'results-list results-rights-shut'}>{rights.map((r) => <ResultRow key={r.entitlement.id} row={r} onClaim={onClaim} busy={busy} />)}</ul>
          </section>
        )}
      </div>

      <aside className="results-side">
        {facts.length > 0 && (
          <section className="results-card" aria-label="What we used">
            <h3>What we used</h3>
            <p className="results-small">Wrong or missing? Change it and the results update.</p>
            <dl className="results-facts">
              {facts.map((f) => (
                <div key={f.id}>
                  <dt>{f.label}</dt>
                  <dd>{f.value}</dd>
                  <button type="button" className="results-link" disabled={busy} aria-label={`${f.remove ? 'Remove' : 'Change'} ${f.label}`} onClick={() => onCorrect(f)}>{f.remove ? 'Remove' : 'Change'}</button>
                </div>
              ))}
            </dl>
          </section>
        )}
        {bundle.already_claiming && (
          <section className="results-card" aria-label="What you already get" role="status">
            <h3>Already getting</h3>
            <p>{bundle.already_claiming.map((c) => c.name).join(', ')}. We've left these out of your results.</p>
          </section>
        )}
        {bundle.conflicts.length > 0 && (
          <section aria-label="Choices to make">
            <h3 className="results-heading">Choose one</h3>
            {bundle.conflicts.map((conflict, i) => <ConflictCard key={i} conflict={conflict} />)}
          </section>
        )}
      </aside>
    </div>
  )
}
