import type { ConflictEdge, ConflictResolution } from '../types/entitlements.ts'
import type { PersonData } from '../types/person.ts'
import type { PolicyEngineCalculatedBenefits } from '../types/policyengine.ts'
import { pensionAgeStatus, isPensionAge } from './state-pension-age.ts'
import { TAX_FREE_CHILDCARE_MAX_PER_CHILD, UC_CHILDCARE_PCT } from './limits.ts'
import { formatRate } from '../utils/fill-rate-placeholders.ts'

const NEAR_PENSION_AGE_ADVICE =
  'State Pension age is rising from 66 to 67, so which applies depends on your date of birth. Check yours at gov.uk/state-pension-age.'

/**
 * Walks conflict edges and produces ConflictResolution objects
 * for pairs where both options are in the eligible set.
 */
export function resolveConflicts(
  eligibleIds: Set<string>,
  conflictEdges: ConflictEdge[],
  personData: PersonData,
  peResults?: PolicyEngineCalculatedBenefits | null,
): ConflictResolution[] {
  const resolutions: ConflictResolution[] = []

  for (const edge of conflictEdges) {
    const [idA, idB] = edge.between
    if (!eligibleIds.has(idA) || !eligibleIds.has(idB)) continue

    const resolution = resolveSpecificConflict(idA, idB, edge, personData, peResults)
    if (resolution) {
      resolutions.push(resolution)
    }
  }

  return resolutions
}

function resolveSpecificConflict(
  idA: string,
  idB: string,
  edge: ConflictEdge,
  personData: PersonData,
  peResults?: PolicyEngineCalculatedBenefits | null,
): ConflictResolution | null {
  // Where one is for the person and the other for someone they care for, there is nothing to choose
  const forCaredFor = hasIds(idA, idB, 'pension_credit', 'universal_credit') || hasIds(idA, idB, 'pip', 'attendance_allowance')
  if (forCaredFor && personData.cared_for_person && isPensionAge(personData.cared_for_person.age) &&
      personData.age !== undefined && pensionAgeStatus(personData.age) === 'under') return null

  switch (true) {
    case hasIds(idA, idB, 'tax_free_childcare', 'universal_credit'):
      return resolveTfcVsUc(personData, peResults)

    case hasIds(idA, idB, 'pension_credit', 'universal_credit'):
      return resolvePcVsUc(personData, peResults)

    case hasIds(idA, idB, 'pip', 'attendance_allowance'):
      return resolvePipVsAa(personData)

    case hasIds(idA, idB, 'carers_allowance', 'state_pension'):
      return resolveCaVsSp()

    default:
      return {
        option_a: idA,
        option_a_id: idA,
        option_b: idB,
        option_b_id: idB,
        recommendation: edge.resolution,
        reasoning: edge.resolution,
      }
  }
}

function hasIds(a: string, b: string, id1: string, id2: string): boolean {
  return (a === id1 && b === id2) || (a === id2 && b === id1)
}

const CHILDCARE_REASONING = `These are mutually exclusive — you can only use one. UC childcare element covers ${UC_CHILDCARE_PCT}% of costs (usually better for lower incomes). Tax-Free Childcare adds 20% to your payments (up to ${formatRate(TAX_FREE_CHILDCARE_MAX_PER_CHILD)}/child/year).`

function resolveTfcVsUc(personData: PersonData, peResults?: PolicyEngineCalculatedBenefits | null): ConflictResolution {
  // If PE gives us UC childcare element, compare directly with TFC cap
  const ucChildcare = peResults?.universal_credit_components?.childcare_element
  if (ucChildcare !== undefined) {
    const numChildren = personData.children.length
    const tfcCap = numChildren * TAX_FREE_CHILDCARE_MAX_PER_CHILD // the most the government adds
    const recommendation = ucChildcare > tfcCap
      ? `UC Childcare Element (£${ucChildcare.toLocaleString()}/yr) is worth more than Tax-Free Childcare (up to £${tfcCap.toLocaleString()}/yr top-up).`
      : `Tax-Free Childcare (up to £${tfcCap.toLocaleString()}/yr top-up) may be worth more than UC Childcare Element (£${ucChildcare.toLocaleString()}/yr).`

    return {
      option_a: 'Tax-Free Childcare',
      option_a_id: 'tax_free_childcare',
      option_b: 'UC Childcare Element',
      option_b_id: 'universal_credit',
      recommendation,
      reasoning:
        CHILDCARE_REASONING,
    }
  }

  // Fallback: heuristic based on income band
  const isLowerIncome =
    personData.income_band === 'under_12570' ||
    personData.income_band === 'under_16000' ||
    personData.income_band === 'under_25000'

  const recommendation = isLowerIncome
    ? `UC Childcare Element is likely better for your income level — it covers ${UC_CHILDCARE_PCT}% of childcare costs.`
    : 'Tax-Free Childcare (20% government top-up) may be better at your income level. Check both.'

  return {
    option_a: 'Tax-Free Childcare',
    option_a_id: 'tax_free_childcare',
    option_b: 'UC Childcare Element',
    option_b_id: 'universal_credit',
    recommendation,
    reasoning:
      CHILDCARE_REASONING,
  }
}

function resolvePcVsUc(personData: PersonData, peResults?: PolicyEngineCalculatedBenefits | null): ConflictResolution {
  const age = personData.age ?? 0

  // If PE gives us both amounts, include them in the recommendation
  const peUc = peResults?.universal_credit
  const pePc = peResults?.pension_credit
  let recommendation: string
  const status = pensionAgeStatus(age)
  if (status === 'borderline') {
    recommendation = NEAR_PENSION_AGE_ADVICE + ' If you have reached it, Pension Credit is the right route; if not, Universal Credit is.'
  } else if (status === 'over' && pePc !== undefined) {
    recommendation = `At your age, Pension Credit is the right route (estimated £${pePc.toLocaleString()}/yr).`
  } else if (status === 'under' && peUc !== undefined) {
    recommendation = `At your age, Universal Credit is the right route (estimated £${peUc.toLocaleString()}/yr).`
  } else {
    recommendation = status === 'over'
      ? 'At your age, Pension Credit is the right route — not Universal Credit.'
      : 'At your age, Universal Credit is the right route — not Pension Credit.'
  }

  return {
    option_a: 'Pension Credit',
    option_a_id: 'pension_credit',
    option_b: 'Universal Credit',
    option_b_id: 'universal_credit',
    recommendation,
    reasoning:
      'These are age-dependent and mutually exclusive. Under state pension age = UC. Over state pension age = Pension Credit. Mixed-age couples (since May 2019) generally claim UC.',
  }
}

function resolvePipVsAa(personData: PersonData): ConflictResolution {
  const age = personData.age ?? 0
  const status = pensionAgeStatus(age)
  const recommendation =
    status === 'borderline'
      ? NEAR_PENSION_AGE_ADVICE + ' If you have reached it, Attendance Allowance is the right route; if not, PIP is.'
      : status === 'over'
        ? 'At your age, Attendance Allowance is the right route.'
        : 'At your age, PIP (Personal Independence Payment) is the right route.'

  return {
    option_a: 'PIP',
    option_a_id: 'pip',
    option_b: 'Attendance Allowance',
    option_b_id: 'attendance_allowance',
    recommendation,
    reasoning:
      'These are age-dependent. Under state pension age = PIP. Over state pension age = Attendance Allowance. Both are not means-tested.',
  }
}

function resolveCaVsSp(): ConflictResolution {
  return {
    option_a: "Carer's Allowance",
    option_a_id: 'carers_allowance',
    option_b: 'State Pension',
    option_b_id: 'state_pension',
    recommendation:
      "Always claim Carer's Allowance even if State Pension is higher — the underlying entitlement triggers carer premiums and passported benefits.",
    reasoning:
      "You can't receive both, but claiming CA (even if you receive SP instead) unlocks Carer's Credit, UC carer element, and council tax discounts.",
  }
}
