import { rentAreasFor } from '../services/rent-areas.ts'
import { housingElement } from './housing-costs.ts'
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
import { CONSUMER_RIGHTS, valueTypeFor } from './value-types.ts'
import { isFullPostcode, isRenting } from './follow-ups.ts'
import { buildRentAdvice } from './rent-advice.ts'
import { studentClaim } from './students.ts'
import { applyTotalRules, countsTowardsTotal, lowEndOf } from './total-rules.ts'
import { isPensionAge } from './state-pension-age.ts'
import { cautionFor, statusFlagged } from './cautions.ts'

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

export function isOpen(entitlement: { available_until?: string }, today: string): boolean {
  return !entitlement.available_until || today <= entitlement.available_until
}

/**
 * Master orchestrator: eligibility + values + cascade + conflicts → EntitlementBundle
 */
export async function buildBundle(
  personData: PersonData,
  situationIds: SituationId[],
): Promise<EntitlementBundle> {
  const person = preprocessPersonData(personData)
  // The local rent limit has to be known before eligibility: it can be what makes an award
  if (person.housing_tenure === 'rent_private' && person.monthly_rent && person.postcode) {
    person.rent_areas = await rentAreasFor(person.postcode)
  }

  // 1. Filter by nation availability, then check eligibility
  const nation = person.nation ?? 'england'
  const today = new Date().toISOString().slice(0, 10)
  const nationFiltered = allEntitlements.filter(
    (e) => (!e.available_in || e.available_in.includes(nation)) && isOpen(e, today),
  )
  const eligibilityResults = checkEligibility(nationFiltered, person, situationIds)
  const eligibleIds = new Set(eligibilityResults.map((r) => r.id))

  // 2. If CTR is eligible and we have a postcode, call MissingBenefit for precise values
  const hasCTR = eligibilityResults.some((r) => CTR_IDS.has(r.id))
  const claimed = new Set(person.claimed_benefits ?? [])
  const isClaimed = (id: string) => claimed.has(id) || (CTR_IDS.has(id) && claimed.has('council_tax_reduction'))
  const toClaim = eligibilityResults.filter((r) => !isClaimed(r.id))
  const needsCTR = hasCTR && toClaim.some((r) => CTR_IDS.has(r.id))
  // The single person discount is listed on its own, so it must not also sit inside the reduction figure
  const discountShownSeparately =
    eligibleIds.has('council_tax_single_person_discount') || claimed.has('council_tax_single_person_discount')
  // The council lookup works out a figure for a UK or Irish citizen, which may not be this person
  const lookup = needsCTR && person.postcode && !statusFlagged(person)
    ? await enrichCTR(person, discountShownSeparately)
    : null
  const ctrEnrichment = lookup && 'detail' in lookup ? lookup : null
  const refusedBy = lookup && 'refusedBy' in lookup ? lookup.refusedBy : undefined
  const ctrNote = ctrEnrichment ? undefined : refusedBy
    ? `Our lookup suggests ${refusedBy}'s scheme may not give you anything, so this isn't in your total. Check with the council.`
    : ctrFallbackNote(person)

  // 3. Build EntitlementResult objects with values
  const entitlementResults: EntitlementResult[] = toClaim.map((er) => {
    const found = allEntitlements.find((e) => e.id === er.id)!
    const def = { ...found, ...found.nations?.[nation] }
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
        confidence: ctrEnrichment.detail.confidenceScore >= 80 ? 'likely' as const : 'possible' as const,
        value_type: 'recurring' as const,
        difficulty: def.claiming_difficulty,
        application_method: formatApplicationMethod(def.application_method, def.application_url, nation),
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
      confidence: CTR_IDS.has(er.id) && refusedBy ? 'worth_checking' as const : er.confidence,
      value_type: valueTypeFor(er.id),
      value_note: CTR_IDS.has(er.id) ? ctrNote : undefined,
      in_total: CTR_IDS.has(er.id) && refusedBy ? false : undefined,
      difficulty: def.claiming_difficulty,
      application_method: formatApplicationMethod(def.application_method, def.application_url, nation),
      application_url: def.application_url ?? undefined,
      what_you_need: getWhatYouNeed(def.id),
      timeline: getTimeline(def.id),
      why_this_matters: getWhyThisMatters(def, dependencyEdges, eligibleIds),
    }
  })

  for (const r of entitlementResults) {
    const def = allEntitlements.find((e) => e.id === r.id)
    r.closes_on = def?.available_until
    r.paid_for = def?.paid_for
    const caution = cautionFor(r.id, person)
    if (caution) {
      r.caution = caution.text
      if (caution.hold) r.ask_first = true
    }
  }

  applyTotalRules(entitlementResults, person, claimed)

  // 4. Resolve cascade groupings
  const cascade = resolveCascade(entitlementResults, allEntitlements, dependencyEdges)

  // Regular help first: otherwise large one-off or "if needed" sums head the list and the action plan
  const regularFirst = (a: EntitlementResult, b: EntitlementResult) =>
    Number(!countsTowardsTotal(a)) - Number(!countsTowardsTotal(b))
  cascade.independent_entitlements.sort(regularFirst)
  for (const group of cascade.cascaded_entitlements) group.entitlements.sort(regularFirst)

  // 5. Resolve conflicts
  const conflicts = resolveConflicts(eligibleIds, conflictEdges, person, null)
    .filter((c) => !isClaimed(c.option_a_id) && !isClaimed(c.option_b_id))

  // 6. Calculate totals (use midpoint for precise CTR values where low === high)
  const allResults = [
    ...cascade.gateway_entitlements,
    ...cascade.cascaded_entitlements.flatMap((g) => g.entitlements),
    ...cascade.independent_entitlements,
  ]
  // Only new, regular help: grants, loans and "if you need it" help are shown but not added up
  const counted = allResults.filter(countsTowardsTotal)
  const totalLow = Math.round(counted.reduce((sum, r) => sum + lowEndOf(r), 0))
  const totalHigh = Math.round(counted.reduce((sum, r) => sum + r.estimated_annual_value.high, 0))

  // 7. Build action plan
  const rentAdvice = buildRentAdvice(person)
  const actionPlan = buildActionPlan(cascade, situationIds, person)
  if (rentAdvice) {
    const first = actionPlan[0]
    const action = { entitlement_id: 'rent_help', entitlement_name: rentAdvice.title, action: rentAdvice.title, priority: 'important' as ActionPriority }
    if (first) first.actions.unshift(action)
    else actionPlan.push({ week: 'This week', actions: [action] })
  }

  const alreadyClaiming = [...claimed].map((id) => ({
    id,
    name: id === 'council_tax_reduction' ? 'Council Tax Reduction' : allEntitlements.find((e) => e.id === id)?.name ?? id,
  }))

  return {
    total_estimated_annual_value: { low: totalLow, high: totalHigh },
    nation: person.nation,
    status_caution: statusFlagged(person) || undefined,
    ...cascade,
    conflicts,
    action_plan: actionPlan,
    already_claiming: alreadyClaiming.length > 0 ? alreadyClaiming : undefined,
    rent_advice: rentAdvice,
    // Only for Universal Credit we are suggesting: someone already getting it, or
    // Housing Benefit, may have their rent help in place
    excludes_rent: (isRenting(person) && !housingElement(person) && eligibleIds.has('universal_credit') && !claimed.has('universal_credit') && !claimed.has('housing_benefit_legacy')) || undefined,
  }
}

function formatApplicationMethod(methods: string[], url?: string | null, nation?: string): string {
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
  // Only GOV.UK pages are GOV.UK, and Northern Ireland's councils do not run these schemes
  if (url && !url.startsWith('https://www.gov.uk/')) labels.online = 'Online'
  if (nation === 'northern_ireland') labels.online_council = 'Apply to the organisation linked'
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
    ehcp_assessment: 'The council has 20 weeks from your request to give a final plan',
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

/** The council's own scheme, as the lookup reads it, gives them nothing */
interface CTRRefusal {
  refusedBy: string
}

/** Below this, MissingBenefit is guessing (national averages, a default scheme), so we don't show its figure. */
const MIN_CTR_CONFIDENCE = 50

function ctrFallbackNote(person: PersonData): string {
  return isFullPostcode(person.postcode)
    ? "We couldn't get a figure for your council just now, so this is a rough range."
    : "This is a rough range. With your full postcode we can try for a figure from your council."
}

async function enrichCTR(person: PersonData, discountShownSeparately: boolean): Promise<CTREnrichment | CTRRefusal | null> {
  try {
    const answers = mapPersonToAnswers(person)
    const response = await calculateBenefits('/api/ctr', answers)
    if (!response) return null

    const ctr = extractCTR(response)
    if (!ctr?.councilName) return null
    // Pension-age answers follow a national scheme and carry no score
    const national = ctr.confidenceScore === undefined && person.age !== undefined && isPensionAge(person.age) &&
      (ctr.notes ?? []).some((n) => /actual \d{4}-\d{2} Band D/i.test(n))
    if (!national && (ctr.confidenceScore ?? 0) < MIN_CTR_CONFIDENCE) return null
    if (!ctr.eligible) return { refusedBy: ctr.councilName }
    if (ctr.annualAmount <= 0) return null

    const discount = discountShownSeparately
      ? (ctr.breakdown ?? []).find((b) => b.label.trim().toLowerCase() === 'single person discount' && b.amount > 0)?.amount ?? 0
      : 0
    const annualAmount = Math.round((ctr.annualAmount - discount) * 100) / 100
    if (annualAmount <= 0) return null

    return {
      annualAmount,
      applyUrl: ctr.applyUrl,
      detail: {
        councilName: ctr.councilName ?? 'your council',
        // With the discount listed on its own, a total that includes it would read as counting it twice
        breakdown: (ctr.breakdown ?? [])
          .filter((b) => !discount || !/^(?:single person discount|total annual saving|combined annual saving)$/i.test(b.label.trim()))
          .map((b) => ({ label: b.label, amount: b.amount })),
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
    action: gw.id === 'universal_credit' && studentClaim(personData) === 'depends'
      ? `Check whether you can get ${gw.name} as a student`
      : `Apply for ${gw.name} — ${gw.application_method}`,
    priority: (isUrgent ? 'critical' : 'important') as ActionPriority,
  }))
  if (week1Actions.length > 0) {
    steps.push({ week: isUrgent ? 'This week' : 'Week 1', actions: week1Actions })
  }

  // Week 2: Independent entitlements
  const week2Actions = cascade.independent_entitlements.filter((e) => !CONSUMER_RIGHTS.has(e.id)).map((ent) => ({
    entitlement_id: ent.id,
    entitlement_name: ent.name,
    action: `Apply for ${ent.name} — ${ent.application_method}`,
    priority: 'important' as ActionPriority,
  }))
  if (week2Actions.length > 0) {
    const isFirst = steps.length === 0
    steps.push({ week: isUrgent ? (isFirst ? 'This week' : 'Next week') : (isFirst ? 'Week 1' : 'Week 2'), actions: week2Actions })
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
