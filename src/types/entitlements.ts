export type ClaimingDifficulty = 'automatic' | 'easy' | 'moderate' | 'complex' | 'adversarial'
export type ConfidenceTier = 'likely' | 'possible' | 'worth_checking'
export type ActionPriority = 'critical' | 'important' | 'when_ready'
export type DependencyType = 'gateway' | 'strengthens' | 'qualifies' | 'enables_for_carer' | 'triggers'

export type ValueType = 'recurring' | 'one_off' | 'time_limited' | 'conditional' | 'loan'

export interface CTRDetail {
  councilName: string
  breakdown: Array<{ label: string; amount: number }>
  confidenceScore: number
}

export interface EntitlementResult {
  id: string
  name: string
  plain_description: string
  estimated_annual_value: { low: number; high: number }
  confidence: ConfidenceTier
  difficulty: ClaimingDifficulty
  application_method: string
  application_url?: string
  what_you_need: string[]
  timeline: string
  why_this_matters?: string
  ctrDetail?: CTRDetail
  /** Defaults to 'recurring'. Only recurring values count towards the total. */
  value_type?: ValueType
  /** False for regular help that must not be added to the total (see total-rules) */
  in_total?: boolean
  /** Plain-English caveat about the figure shown */
  value_note?: string
  /** The last day someone can apply */
  closes_on?: string
  /** How long a time-limited payment runs, such as "over up to 28 weeks" */
  paid_for?: string
  /** A warning that claiming this can cost them, or someone else, something */
  caution?: string
  /** True where they should get advice before claiming, so it is never among the things to do first */
  ask_first?: boolean
}

export interface AlreadyClaiming {
  id: string
  name: string
}

export interface RentHelpAdvice {
  title: string
  text: string
  url: string
  link_label: string
}

export interface CascadedGroup {
  gateway_id: string
  gateway_name: string
  entitlements: EntitlementResult[]
}

export interface ConflictResolution {
  option_a: string
  option_a_id: string
  option_b: string
  option_b_id: string
  recommendation: string
  reasoning: string
  value_difference?: number
}

export interface ActionPlanStep {
  week: string
  actions: ActionItem[]
}

export interface ActionItem {
  entitlement_id: string
  entitlement_name: string
  action: string
  priority: ActionPriority
  deadline?: string
}

export interface EntitlementBundle {
  /** True when the figures leave out help with rent that this person may be able to get */
  excludes_rent?: boolean
  total_estimated_annual_value: { low: number; high: number }
  nation?: 'england' | 'scotland' | 'wales' | 'northern_ireland'
  gateway_entitlements: EntitlementResult[]
  cascaded_entitlements: CascadedGroup[]
  independent_entitlements: EntitlementResult[]
  conflicts: ConflictResolution[]
  action_plan: ActionPlanStep[]
  already_claiming?: AlreadyClaiming[]
  rent_advice?: RentHelpAdvice
  /** They told us about a visa or their immigration status, so the results carry a warning */
  status_caution?: boolean
  /** We never found out which part of the UK they live in, and used England */
  nation_assumed?: boolean
}

// Raw data model types (matching entitlement-engine-data-model.json)

export interface EntitlementDefinition {
  id: string
  name: string
  short_description: string
  /** The last day someone can apply. The entry drops out afterwards */
  available_until?: string
  /** Where a nation needs other words or another page */
  nations?: Partial<Record<'england' | 'scotland' | 'wales' | 'northern_ireland', { name?: string; short_description?: string; application_url?: string; application_method?: string[] }>>
  admin_body: string
  application_method: string[]
  application_url?: string | null
  estimated_annual_value_range: [number, number] | null
  value_note?: string
  paid_for?: string
  /** Other pages the facts were checked on, watched for changes with the application page */
  verified_on?: string[]
  /** A date by which someone must look again, for changes announced but not yet made */
  review_by?: string
  claiming_difficulty: ClaimingDifficulty
  is_gateway: boolean
  eligibility: Record<string, unknown>
  unlocks: string[]
  conflicts_with: string[]
  critical_note?: string
  conflict_note?: string
  available_in?: Array<'england' | 'scotland' | 'wales' | 'northern_ireland'>
}

export interface DependencyEdge {
  from: string
  to: string
  type: DependencyType
  note?: string
  condition?: string
  auto?: boolean
  critical?: boolean
}

export interface ConflictEdge {
  between: [string, string]
  type: string
  resolution: string
}

export interface SituationDefinition {
  id: string
  trigger_phrases: string[]
  primary_entitlements: string[]
  secondary_entitlements: string[]
  optimal_claiming_order?: string[]
  decision_points?: Array<{
    id: string
    description: string
    factors: string[]
  }>
  time_critical?: boolean
  sensitive?: boolean
}

export interface EntitlementDataModel {
  entitlements: EntitlementDefinition[]
  dependency_edges: DependencyEdge[]
  conflict_edges: ConflictEdge[]
  situations: SituationDefinition[]
}
