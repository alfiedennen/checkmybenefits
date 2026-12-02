import type { EntitlementResult } from '../../types/entitlements.ts'
import { ValueBadge, periodFor } from './ValueBadge.tsx'
import { DifficultyBadge } from './DifficultyBadge.tsx'
import { ConfidenceBadge } from './ConfidenceBadge.tsx'
import { ApplyLink } from './ApplyLink.tsx'
import { WhatYouNeed } from './WhatYouNeed.tsx'

interface Props {
  entitlement: EntitlementResult
  showWhyThisMatters?: boolean
}

export function EntitlementCard({ entitlement, showWhyThisMatters = false }: Props) {
  return (
    <div className="entitlement-card" aria-label={`${entitlement.name} entitlement details`}>
      <div className="entitlement-card-header">
        <h3 className="entitlement-card-name">{entitlement.name}</h3>
        <div className="entitlement-card-badges">
          <ValueBadge
            low={entitlement.estimated_annual_value.low}
            high={entitlement.estimated_annual_value.high}
            period={periodFor(entitlement.value_type)}
          />
          <DifficultyBadge difficulty={entitlement.difficulty} />
          <ConfidenceBadge confidence={entitlement.confidence} />
        </div>
      </div>

      <p className="entitlement-card-description">{entitlement.plain_description}</p>

      {entitlement.ctrDetail && (
        <p className="entitlement-card-council">
          {entitlement.ctrDetail.confidenceScore >= 80
            ? `Based on ${entitlement.ctrDetail.councilName}'s scheme`
            : `An estimate for ${entitlement.ctrDetail.councilName}. Check the figure with your council.`}
        </p>
      )}

      {entitlement.value_note && <p className="entitlement-card-council">{entitlement.value_note}</p>}

      {showWhyThisMatters && entitlement.why_this_matters && (
        <p className="entitlement-card-why">{entitlement.why_this_matters}</p>
      )}

      <div className="entitlement-card-details">
        <p className="entitlement-card-timeline">{entitlement.timeline}</p>
        <WhatYouNeed items={entitlement.what_you_need} />
      </div>

      <div className="entitlement-card-action">
        <ApplyLink url={entitlement.application_url} method={entitlement.application_method} />
      </div>
    </div>
  )
}
