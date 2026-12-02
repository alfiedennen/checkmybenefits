import type { PersonData } from '../types/person.ts'
import type {
  EntitlementBundle,
  EntitlementResult,
  CTRDetail,
  ActionPlanStep,
  EntitlementDefinition,
  DependencyEdge,
  ConflictEdge,
  ClaimingDifficulty,
  ActionPriority,
} from '../types/entitlements.ts'
import type { SituationId } from '../types/conversation.ts'
import { checkEligibility } from './eligibility-rules.ts'
import { resolveCascade } from './cascade-resolver.ts'
import { resolveConflicts } from './conflict-resolver.ts'
import { estimateValue } from './value-estimator.ts'
import { mapPersonToAnswers, calculateBenefits, extractCTR } from '../services/missing-benefit.ts'
import entitlementData from '../data/entitlements.json'
import { fillRatePlaceholders } from '../utils/fill-rate-placeholders.ts'

const allEntitlements = entitlementData.entitlements as EntitlementDefinition[]
const dependencyEdges = entitlementData.dependency_edges as DependencyEdge[]
const conflictEdges = entitlementData.conflict_edges as ConflictEdge[]

const CTR_IDS = new Set([
  'council_tax_support_working_age',
  'council_tax_reduction_full',
  'council_tax_reduction_wales',
  'council_tax_reduction_scotland',
])

/**
 * Fix income for recently-redundant single people.
 * If someone just lost their job and has no partner, their current income is £0 —
 * not their previous salary. The AI often extracts the old salary instead.
 */
function preprocessPersonData(person: PersonData): PersonData {
  if (
    person.recently_redundant &&
    person.employment_status === 'unemployed' &&
    !isCoupleRelationship(person.relationship_status)
  ) {
    return {
      ...person,
      gross_annual_income: 0,
      income_band: 'under_7400',
    }
  }
  return person
}

function isCoupleRelationship(status: PersonData['relationship_status']): boolean {
  return (
    status === 'couple_married' ||
    status === 'couple_civil_partner' ||
    status === 'couple_cohabiting'
  )
}

/**
 * Master orchestrator: eligibility + values + cascade + conflicts → EntitlementBundle
 */
export async function buildBundle(
  personData: PersonData,
  situationIds: SituationId[],
): Promise<EntitlementBundle> {
  const person = preprocessPersonData(personData)

  // 1. Filter by nation availability, then check eligibility
  const nation = person.nation ?? 'england'
  const nationFiltered = allEntitlements.filter(
    (e) => !e.available_in || e.available_in.includes(nation),
  )
  const eligibilityResults = checkEligibility(nationFiltered, person, situationIds)
  const eligibleIds = new Set(eligibilityResults.map((r) => r.id))

  // 2. If CTR is eligible and we have a postcode, call MissingBenefit for precise values
  const hasCTR = eligibilityResults.some((r) => CTR_IDS.has(r.id))
  const ctrEnrichment = hasCTR && person.postcode
    ? await enrichCTR(person)
    : null

  // 3. Build EntitlementResult objects with values
  const entitlementResults: EntitlementResult[] = eligibilityResults.map((er) => {
    const def = allEntitlements.find((e) => e.id === er.id)!
    const value = estimateValue(def, person, null)

    // Enrich CTR entitlements with precise values from MissingBenefit
    if (CTR_IDS.has(er.id) && ctrEnrichment) {
      return {
        id: er.id,
        name: def.name,
        plain_description: fillRatePlaceholders(def.short_description),
        estimated_annual_value: {
          low: ctrEnrichment.annualAmount,
          high: ctrEnrichment.annualAmount,
        },
        confidence: 'likely' as const,
        difficulty: def.claiming_difficulty,
        application_method: formatApplicationMethod(def.application_method),
        application_url: ctrEnrichment.applyUrl ?? def.application_url ?? undefined,
        what_you_need: getWhatYouNeed(def.id),
        timeline: getTimeline(def.id),
        why_this_matters: getWhyThisMatters(def, dependencyEdges, eligibleIds),
        ctrDetail: ctrEnrichment.detail,
      }
    }

    return {
      id: er.id,
      name: def.name,
      plain_description: fillRatePlaceholders(def.short_description),
      estimated_annual_value: value,
      confidence: er.confidence,
      difficulty: def.claiming_difficulty,
      application_method: formatApplicationMethod(def.application_method),
      application_url: def.application_url ?? undefined,
      what_you_need: getWhatYouNeed(def.id),
      timeline: getTimeline(def.id),
      why_this_matters: getWhyThisMatters(def, dependencyEdges, eligibleIds),
    }
  })

  // 4. Resolve cascade groupings
  const cascade = resolveCascade(entitlementResults, allEntitlements, dependencyEdges)

  // 5. Resolve conflicts
  const conflicts = resolveConflicts(eligibleIds, conflictEdges, person, null)

  // 6. Calculate totals (use midpoint for precise CTR values where low === high)
  const allResults = [
    ...cascade.gateway_entitlements,
    ...cascade.cascaded_entitlements.flatMap((g) => g.entitlements),
    ...cascade.independent_entitlements,
  ]
  const totalLow = allResults.reduce((sum, r) => sum + r.estimated_annual_value.low, 0)
  const totalHigh = allResults.reduce((sum, r) => sum + r.estimated_annual_value.high, 0)

  // 7. Build action plan
  const actionPlan = buildActionPlan(cascade, situationIds, person)

  return {
    total_estimated_annual_value: { low: totalLow, high: totalHigh },
    nation: person.nation,
    ...cascade,
    conflicts,
    action_plan: actionPlan,
  }
}

function formatApplicationMethod(methods: string[]): string {
  const labels: Record<string, string> = {
    online: 'Online at GOV.UK',
    phone: 'By phone',
    paper_form: 'Paper form',
    online_council: 'Online via your council',
    phone_then_paper: 'Phone to request form',
    letter: 'By letter',
    letter_or_online: 'Online or by letter',
    automatic_if_pension_credit: 'Automatic if on Pension Credit',
    apply_to_supplier: 'Apply to your supplier',
    online_provider: 'Online via your provider',
    phone_provider: 'By phone to your provider',
    online_operator_website: 'Online via train operator',
    automatic_if_qualifying: 'Automatic if qualifying',
    exemption_certificate: 'Exemption certificate',
    automatic_at_optician: 'Automatic at optician',
    claim_form_at_hospital: 'Claim form at hospital',
    gp_or_midwife: 'Via your GP or midwife',
    apply_to_school_college: 'Apply to school or college',
    automatic_if_state_pension: 'Automatic with State Pension',
    automatic: 'Automatic',
    apply_to_water_company: 'Apply to your water company',
    apply_via_supplier_or_council: 'Apply via your supplier or council',
  }
  return methods.map((m) => labels[m] || m).join(' / ')
}

function getWhatYouNeed(id: string): string[] {
  const needs: Record<string, string[]> = {
    attendance_allowance: [
      'GP or consultant details',
      'Description of daily care needs',
      'Any relevant medical letters',
    ],
    pension_credit: [
      'National Insurance number',
      'Bank account details',
      'Income and savings information',
      'Housing costs details',
    ],
    universal_credit: [
      'National Insurance number',
      'Bank account details',
      'Proof of identity',
      'Income details',
      'Rent agreement (if renting)',
      'Childcare costs (if applicable)',
    ],
    carers_allowance: [
      'National Insurance number',
      "Cared-for person's details and their disability benefit reference",
      'Your employment details',
      'Bank account details',
    ],
    child_benefit: [
      "Child's birth certificate",
      'Your National Insurance number',
      'Bank account details',
    ],
    ehcp_assessment: [
      'Letter to the local authority requesting assessment',
      "Evidence of your child's needs (school reports, medical letters)",
      'Parental views on your child\'s needs',
    ],
    dla_child: [
      "Child's details and diagnosis (if any)",
      'Description of care needs compared to peers',
      'Medical evidence from GP or specialist',
    ],
    pip: [
      'Details of your health condition',
      'How it affects daily living and mobility',
      'Medical evidence and treatment details',
      'GP and specialist contact details',
    ],
  }
  return needs[id] || ['Contact the administering body for requirements']
}

function getTimeline(id: string): string {
  const timelines: Record<string, string> = {
    attendance_allowance: 'Decision usually within 8 weeks',
    pension_credit: 'Decision usually within 5 weeks',
    universal_credit: '5-week wait before first payment (advance available)',
    carers_allowance: 'Decision usually within 4 weeks',
    child_benefit: 'Usually backdated and paid within 2-3 weeks',
    council_tax_reduction_full: 'Applied to your next bill',
    council_tax_support_working_age: 'Applied to your next bill',
    warm_home_discount: 'Credited to your electricity account',
    free_school_meals: 'Usually confirmed within 2 weeks',
    ehcp_assessment: 'LA must decide to assess within 6 weeks; full process takes up to 20 weeks',
    dla_child: 'Decision usually within 12 weeks',
    pip: 'Typically 3-4 months from application to decision',
    tax_free_childcare: 'Account set up within 2-3 weeks',
    marriage_allowance: 'Applied to your tax code, backdatable 4 years',
    social_tariff_broadband: 'Usually switched within 2-4 weeks',
  }
  return timelines[id] || 'Contact the administering body for timeline'
}

function getWhyThisMatters(
  def: EntitlementDefinition,
  edges: DependencyEdge[],
  eligibleIds: Set<string>,
): string | undefined {
  if (!def.is_gateway) return undefined

  const unlocked = edges
    .filter((e) => e.from === def.id && eligibleIds.has(e.to))
    .map((e) => {
      const targetDef = allEntitlements.find((ent) => ent.id === e.to)
      return targetDef?.name
    })
    .filter(Boolean)

  if (unlocked.length === 0) return undefined
  return `Claiming this first helps you qualify for: ${unlocked.join(', ')}.`
}

interface CTREnrichment {
  annualAmount: number
  applyUrl?: string
  detail: CTRDetail
}

async function enrichCTR(person: PersonData): Promise<CTREnrichment | null> {
  try {
    const answers = mapPersonToAnswers(person)
    const response = await calculateBenefits('/api/ctr', answers)
    if (!response) return null

    const ctr = extractCTR(response)
    if (!ctr || !ctr.eligible || ctr.annualAmount <= 0) return null

    return {
      annualAmount: ctr.annualAmount,
      applyUrl: ctr.applyUrl,
      detail: {
        councilName: ctr.councilName ?? 'your council',
        breakdown: (ctr.breakdown ?? []).map((b) => ({ label: b.label, amount: b.amount })),
        confidenceScore: ctr.confidenceScore ?? 0,
      },
    }
  } catch {
    // Silent fallback — heuristic values will be used
    return null
  }
}

function buildActionPlan(
  cascade: ReturnType<typeof resolveCascade>,
  situationIds: SituationId[],
  personData: PersonData,
): ActionPlanStep[] {
  const isUrgent = situationIds.includes('lost_job') ||
    personData.employment_status === 'unemployed' ||
    personData.recently_redundant === true
  const steps: ActionPlanStep[] = []

  // Week 1: Gateway entitlements
  const week1Actions = cascade.gateway_entitlements.map((gw) => ({
    entitlement_id: gw.id,
    entitlement_name: gw.name,
    action: `Apply for ${gw.name} — ${gw.application_method}`,
    priority: (isUrgent ? 'critical' : 'important') as ActionPriority,
  }))
  if (week1Actions.length > 0) {
    steps.push({ week: isUrgent ? 'This week' : 'Week 1', actions: week1Actions })
  }

  // Week 2: Independent entitlements
  const week2Actions = cascade.independent_entitlements.map((ent) => ({
    entitlement_id: ent.id,
    entitlement_name: ent.name,
    action: `Apply for ${ent.name} — ${ent.application_method}`,
    priority: 'important' as ActionPriority,
  }))
  if (week2Actions.length > 0) {
    steps.push({ week: isUrgent ? 'Next week' : 'Week 2', actions: week2Actions })
  }

  // After gateways awarded: Cascaded entitlements
  for (const group of cascade.cascaded_entitlements) {
    const groupActions = group.entitlements.map((ent) => ({
      entitlement_id: ent.id,
      entitlement_name: ent.name,
      action: `Apply for ${ent.name} — ${ent.application_method}`,
      priority: 'when_ready' as ActionPriority,
    }))
    if (groupActions.length > 0) {
      steps.push({
        week: `After ${group.gateway_name} is awarded`,
        actions: groupActions,
      })
    }
  }

  return steps
}
