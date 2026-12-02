import { useState } from 'react'
import type { EntitlementBundle } from '../../types/entitlements.ts'
import { TotalValueBanner } from './TotalValueBanner.tsx'
import { GatewayCard } from './GatewayCard.tsx'
import { CascadeList } from './CascadeList.tsx'
import { EntitlementCard } from './EntitlementCard.tsx'
import { ConflictCard } from './ConflictCard.tsx'

interface Props {
  bundle: EntitlementBundle
}

export function BundleView({ bundle }: Props) {
  // With no "start here" card above it, this list is the main result, so open it
  const [showIndependent, setShowIndependent] = useState(bundle.gateway_entitlements.length === 0)

  const hasResults =
    Boolean(bundle.already_claiming?.length) ||
    bundle.gateway_entitlements.length > 0 ||
    bundle.independent_entitlements.length > 0 ||
    bundle.cascaded_entitlements.length > 0

  if (!hasResults) {
    return (
      <div className="bundle-empty">
        <p>We could not identify specific entitlements based on the information provided.</p>
        <p>
          We recommend checking with{' '}
          <a href="https://www.citizensadvice.org.uk" target="_blank" rel="noopener noreferrer">
            Citizens Advice (opens in new tab)
          </a>{' '}
          for a more detailed assessment.
        </p>
      </div>
    )
  }

  const independentCount = bundle.independent_entitlements.length

  return (
    <div className="bundle-view" aria-label="Your entitlements bundle">
      <div className="bundle-header-row">
        <h2 className="bundle-heading">Based on what you've told us, here's what you may be entitled to:</h2>
        <button className="print-btn" onClick={() => window.print()}>
          Print / save as PDF
        </button>
      </div>

      {bundle.nation === 'northern_ireland' && (
        <div className="bundle-nation-warning" role="alert">
          <strong>Important:</strong> You gave a Northern Ireland postcode. Our results currently cover England, Wales and Scotland. Some benefits shown may differ in Northern Ireland, and some Northern Ireland-specific support is not yet included.
        </div>
      )}

      {bundle.already_claiming && (
        <section className="bundle-section already-claiming" aria-label="What you already get">
          <h3 className="bundle-section-heading">Already getting</h3>
          <p>{bundle.already_claiming.map((c) => c.name).join(', ')}. We've left these out of your results.</p>
        </section>
      )}

      {bundle.rent_advice && (
        <section className="bundle-section rent-advice" aria-label="Help with your rent">
          <h3 className="bundle-section-heading">{bundle.rent_advice.title}</h3>
          <p>{bundle.rent_advice.text}</p>
          <p>
            <a href={bundle.rent_advice.url} target="_blank" rel="noopener noreferrer">
              {bundle.rent_advice.link_label} (opens in new tab)
            </a>
          </p>
        </section>
      )}

      <TotalValueBanner
        low={bundle.total_estimated_annual_value.low}
        high={bundle.total_estimated_annual_value.high}
        excludesRent={bundle.excludes_rent}
      />

      {bundle.gateway_entitlements.length > 0 && (
        <section className="bundle-section" aria-label="Gateway benefits — start here">
          {bundle.gateway_entitlements.map((gw) => (
            <div key={gw.id}>
              <GatewayCard entitlement={gw} />
              {bundle.cascaded_entitlements
                .filter((g) => g.gateway_id === gw.id)
                .map((group) => (
                  <CascadeList key={group.gateway_id} group={group} />
                ))}
            </div>
          ))}
        </section>
      )}

      {independentCount > 0 && (
        <section className="bundle-section" aria-label="Additional entitlements">
          <button
            className="section-toggle"
            onClick={() => setShowIndependent(!showIndependent)}
            aria-expanded={showIndependent}
          >
            <h3 className="bundle-section-heading">Also worth claiming</h3>
            <span className="section-toggle-count">{independentCount} benefit{independentCount !== 1 ? 's' : ''}</span>
            <span className="section-toggle-icon" aria-hidden="true">{showIndependent ? '−' : '+'}</span>
          </button>
          {showIndependent && bundle.independent_entitlements.map((ent) => (
            <EntitlementCard key={ent.id} entitlement={ent} />
          ))}
        </section>
      )}

      {bundle.conflicts.length > 0 && (
        <section className="bundle-section" aria-label="Choices to make">
          <h3 className="bundle-section-heading">Choices to make</h3>
          {bundle.conflicts.map((conflict, i) => (
            <ConflictCard key={i} conflict={conflict} />
          ))}
        </section>
      )}
    </div>
  )
}
