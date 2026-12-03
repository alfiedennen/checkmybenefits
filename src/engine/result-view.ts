/**
 * How results are laid out: which part of life each entry belongs to, what to do
 * first, and how a figure is said.
 */
import type { EntitlementBundle, EntitlementResult } from '../types/entitlements.ts'
import { countsTowardsTotal } from './total-rules.ts'

export const GROUPS = [
  { id: 'money', title: 'Regular money', short: 'Money' },
  { id: 'children', title: 'Children and baby', short: 'Children' },
  { id: 'home', title: 'Bills and home', short: 'Bills and home' },
  { id: 'health', title: 'Health and disability', short: 'Health' },
  { id: 'study', title: 'Work and study', short: 'Work and study' },
  { id: 'travel', title: 'Getting about', short: 'Travel' },
  { id: 'once', title: 'One-off and emergency help', short: 'One-off help' },
  // Consumer rights are not benefits, and are shown apart
  { id: 'rights', title: 'Your rights as a customer', short: 'Rights' },
] as const

export type GroupId = (typeof GROUPS)[number]['id']

const BY_GROUP: Record<GroupId, string[]> = {
  money: ['pension_credit', 'attendance_allowance', 'universal_credit', 'carers_allowance', 'carers_credit', 'child_benefit', 'marriage_allowance', 'pip', 'dla_child', 'bereavement_support_payment', 'maternity_allowance', 'ni_voluntary_contributions', 'scottish_child_payment', 'carer_support_payment', 'adult_disability_payment', 'child_disability_payment', 'pension_age_disability_payment', 'young_carer_grant', 'state_pension', 'over_80_pension', 'new_style_esa', 'new_style_jsa', 'married_couples_allowance', 'blind_persons_allowance', 'job_expenses_tax_relief', 'overpaid_tax_refund', 'savings_interest_tax', 'pension_tax_relief', 'low_earner_pension_payment', 'rent_a_room_relief', 'trading_property_allowance', 'qualifying_care_relief', 'lifetime_isa', 'help_to_save', 'help_to_buy_isa', 'child_trust_fund', 'war_pension', 'armed_forces_independence_payment', 'industrial_injuries_benefit', 'guardians_allowance', 'christmas_bonus', 'home_responsibilities_protection', 'ni_credits', 'inherited_state_pension', 'state_pension_deferral', 'scot_kinship_foster_allowance', 'scot_short_term_assistance', 'nir_welfare_supplementary'],
  children: ['tax_free_childcare', 'free_school_meals', 'ehcp_assessment', 'healthy_start', 'free_childcare_15hrs_universal', 'free_childcare_15hrs_disadvantaged', 'free_childcare_30hrs', 'sure_start_maternity_grant', 'childcare_offer_wales', 'flying_start_wales', 'school_essentials_grant_wales', 'best_start_grant', 'best_start_foods', 'school_clothing_grant_scotland', 'statutory_maternity_pay', 'statutory_paternity_pay', 'shared_parental_pay', 'statutory_adoption_pay', 'neonatal_care_pay', 'parental_bereavement_pay', 'free_breakfast_clubs', 'holiday_activities_food', 'school_uniform_help_england', 'free_school_transport', 'care_to_learn', 'music_dance_scheme', 'early_years_pupil_premium', 'disability_access_fund', 'adoption_sg_support_fund', 'disabled_children_short_breaks', 'best_start_family_hubs', 'scot_early_learning', 'scot_early_learning_two', 'scot_baby_box', 'scot_school_transport', 'scot_music_tuition', 'scot_co_ordinated_support_plan', 'scot_child_winter_heating', 'wales_additional_learning_plan', 'nir_childcare_subsidy', 'nir_preschool', 'nir_sure_start', 'nir_uniform_grant', 'nir_sen_statement'],
  home: ['council_tax_support_working_age', 'council_tax_reduction_full', 'warm_home_discount', 'council_tax_single_person_discount', 'council_tax_disability_reduction', 'social_tariff_broadband', 'housing_benefit_legacy', 'support_mortgage_interest', 'winter_fuel_payment', 'tv_licence_concession', 'cold_weather_payment', 'watersure', 'council_tax_reduction_wales', 'help_to_stay_wales', 'welsh_government_fuel_support', 'winter_heating_payment', 'pension_age_winter_heating_payment', 'council_tax_reduction_scotland', 'phone_accessibility_services', 'disabled_facilities_grant', 'water_social_tariff', 'water_meter_option', 'priority_services_energy', 'priority_services_water', 'council_tax_student', 'council_tax_severe_impairment', 'council_tax_live_in_carer', 'council_tax_apprentice', 'council_tax_young_adult', 'council_tax_annexe_exempt', 'council_tax_empty_after_death', 'council_tax_moved_for_care', 'council_tax_in_care_home', 'council_tax_discretionary_reduction', 'council_tax_care_leaver', 'council_tax_band_challenge', 'warm_homes_local_grant', 'boiler_upgrade_scheme', 'energy_saving_vat_zero', 'homelessness_help', 'social_housing_application', 'right_to_buy', 'shared_ownership', 'first_homes', 'scot_water_charges_reduction', 'scot_discretionary_housing', 'scot_home_energy_grant', 'scot_warmer_homes', 'scot_heating_oil', 'scot_adaptation_grant', 'scot_private_water_grant', 'scot_landlord_loan', 'scot_croft_house_grant', 'scot_lbtt_first_time_buyer', 'scot_shared_equity', 'wales_nest', 'wales_water_fuel_vouchers', 'wales_discretionary_housing', 'wales_help_to_buy', 'wales_empty_homes_grant', 'wales_leasing_scheme', 'nir_rate_rebate', 'nir_pension_rate_relief', 'nir_lone_pensioner', 'nir_disabled_rates', 'nir_heating_oil', 'nir_affordable_warmth', 'nir_sustainable_energy', 'nir_discretionary_housing'],
  health: ['free_nhs_prescriptions', 'free_nhs_dental', 'free_nhs_sight_tests', 'nhs_optical_vouchers', 'nhs_low_income_scheme', 'maternity_exemption_cert', 'prescription_prepayment_cert', 'vat_relief_disabled', 'medical_exemption_certificate', 'hrt_prepayment_certificate', 'nhs_health_check', 'nhs_hearing_aids', 'nhs_wheelchair', 'nhs_wigs_fabric_supports', 'nhs_continence_products', 'personal_health_budget', 'care_needs_assessment', 'council_care_funding', 'carers_assessment', 'free_care_equipment', 'intermediate_care', 'nhs_continuing_healthcare', 'nhs_funded_nursing_care', 'deferred_payment_agreement', 'twelve_week_property_disregard', 'section_117_aftercare', 'veterans_nhs_priority', 'war_pensioner_extras', 'scot_young_patients_fund', 'scot_period_products', 'scot_free_personal_care', 'scot_self_directed_support', 'scot_independent_living_fund', 'wales_carers_breaks', 'wales_low_vision', 'wales_hynt', 'wales_period_products'],
  study: ['student_maintenance_loan', 'childcare_grant_students', '16_19_bursary', 'ema_scotland', 'statutory_sick_pay', 'statutory_redundancy_pay', 'insolvent_employer_claim', 'access_to_work', 'transport_help_16_19', 'tuition_fee_loan', 'postgraduate_masters_loan', 'postgraduate_doctoral_loan', 'advanced_learner_loan', 'free_courses_for_jobs', 'free_english_maths_esol', 'disabled_students_allowance', 'parents_learning_allowance', 'adult_dependants_grant', 'nhs_learning_support_fund', 'nhs_bursary_medical_dental', 'social_work_bursary', 'teacher_training_bursary', 'student_travel_grant', 'free_meals_16_19', 'college_accommodation_help', 'dance_drama_awards', 'care_leaver_he_bursary', 'care_leaver_apprenticeship_bursary', 'scot_tuition_fees', 'scot_student_support', 'scot_care_experienced_bursary', 'scot_dsa', 'scot_nursing_bursary', 'scot_lone_parent_grant', 'scot_postgraduate_loans', 'scot_part_time_fee_grant', 'scot_college_bursary', 'wales_ema', 'wales_maintenance_grant', 'wales_student_childcare_grant', 'wales_parents_learning', 'wales_adult_dependant', 'wales_disabled_students', 'wales_loan_cancellation', 'wales_fe_grant', 'wales_masters_loan', 'wales_doctoral_loan', 'wales_personal_learning_account', 'wales_react_plus', 'wales_jobs_growth', 'wales_nhs_bursary', 'wales_social_work_bursary', 'wales_teaching_welsh_incentive', 'nir_ema', 'nir_fe_grant', 'nir_maintenance_grant', 'nir_part_time_support', 'nir_student_childcare_grant', 'nir_parents_learning', 'nir_adult_dependant', 'nir_postgraduate_loan', 'nir_health_bursary'],
  travel: ['blue_badge', 'concessionary_bus_travel', 'vehicle_excise_duty_exemption', 'motability_scheme', 'nhs_travel_costs', 'free_bus_travel_scotland', 'free_hospital_parking', 'nhs_patient_transport', 'disabled_bus_pass', 'london_freedom_pass', 'london_60_oyster', 'tfl_zip_photocard', 'tfl_student_photocard', 'disabled_persons_railcard', 'railcard_16_17', 'veterans_railcard', 'blue_badge_congestion_discount', 'dart_charge_exemption', 'help_with_prison_visits', 'scot_ferry_vouchers', 'scot_air_discount', 'wales_young_bus_fares', 'nir_half_fare_smartpass', 'nir_blind_smartpass', 'nir_war_smartpass'],
  once: ['court_fee_remission', 'funeral_expenses_payment', 'funeral_support_payment', 'discretionary_assistance_fund_wales', 'scottish_welfare_fund', 'armed_forces_compensation', 'dust_disease_lump_sum', 'mesothelioma_payment', 'criminal_injuries_compensation', 'overseas_terrorism_compensation', 'vaccine_damage_payment', 'infected_blood_compensation', 'windrush_compensation', 'horizon_convictions_redress', 'capture_redress', 'horizon_family_redress', 'childrens_funeral_fund', 'budgeting_advance', 'budgeting_loan', 'lpa_fee_reduction', 'public_health_funeral', 'crisis_resilience_fund', 'rent_repayment_order', 'legal_aid', 'police_station_legal_advice', 'housing_loss_prevention_advice', 'breathing_space', 'debt_relief_order', 'scot_childrens_funeral_fees', 'scot_court_fee_exemption', 'scot_poa_fee_exemption', 'scot_redress', 'scot_job_start', 'scot_care_leaver_payment', 'wales_child_funeral', 'nir_discretionary_support', 'nir_new_claim_grant', 'nir_child_funeral'],
  rights: ['delay_repay', 'flight_compensation_uk261', 'section_75_claim', 'voter_authority_certificate', 'free_passport_born_before_1929', 'scot_legal_aid'],
}

const GROUP_OF = new Map(Object.entries(BY_GROUP).flatMap(([group, ids]) => ids.map((id) => [id, group as GroupId])))

export const groupOf = (id: string): GroupId => GROUP_OF.get(id) ?? 'once'
export const isGrouped = (id: string): boolean => GROUP_OF.has(id)

const pounds = (n: number) => '£' + Math.round(n).toLocaleString('en-GB')

const PERIOD: Record<string, string> = { recurring: ' a year', one_off: ' once', time_limited: ' over 39 weeks', conditional: ' if needed', loan: ' as a loan' }

/** A range reads "£300 to £750", never "up to £300 – £750" */
export function amount(low: number, high: number): string {
  if (high <= 0) return ''
  if (Math.round(low) === Math.round(high)) return pounds(high)
  return low <= 0 ? `up to ${pounds(high)}` : `${pounds(low)} to ${pounds(high)}`
}

export function valueText(e: EntitlementResult): string {
  const { low, high } = e.estimated_annual_value
  const figure = amount(low, high)
  return figure && figure + (e.paid_for ? ` ${e.paid_for}` : PERIOD[e.value_type ?? 'recurring'])
}

export type Tag = 'Likely' | 'Worth checking' | 'Closing soon'

/** Three months' notice that an entry is going */
const SOON_DAYS = 90

export function tagOf(e: EntitlementResult, today: Date): Tag {
  if (e.closes_on && (Date.parse(e.closes_on) - today.getTime()) / 86_400_000 <= SOON_DAYS) return 'Closing soon'
  return e.confidence === 'likely' ? 'Likely' : 'Worth checking'
}

export interface Row {
  entitlement: EntitlementResult
  group: GroupId
  tag: Tag
  /** The benefit that has to come first, for those that open through another */
  after?: string
}

export interface ResultView {
  rows: Row[]
  rights: Row[]
  first: Row[]
  counts: Record<Tag, number>
}

export function viewOf(bundle: EntitlementBundle, today = new Date()): ResultView {
  const row = (entitlement: EntitlementResult, after?: string): Row => ({ entitlement, group: groupOf(entitlement.id), tag: tagOf(entitlement, today), after })
  const gateways = bundle.gateway_entitlements.map((e) => row(e))
  const others = bundle.independent_entitlements.map((e) => row(e))
  const opened = bundle.cascaded_entitlements.flatMap((g) => g.entitlements.map((e) => row(e, g.gateway_name)))
  const all = [...gateways, ...others, ...opened]
  const rows = all.filter((r) => r.group !== 'rights')

  // What opens other help comes first, then new regular money, surest and largest first
  // Nothing they should take advice on before claiming is put forward as a first step
  const worthDoing = (r: Row) => r.group !== 'rights' && !r.entitlement.ask_first && countsTowardsTotal(r.entitlement) && r.entitlement.estimated_annual_value.high > 0
  const ranked = others.filter(worthDoing).sort((a, b) =>
    Number(b.entitlement.confidence === 'likely') - Number(a.entitlement.confidence === 'likely') ||
    b.entitlement.estimated_annual_value.high - a.entitlement.estimated_annual_value.high)
  const first = [...gateways.filter(worthDoing), ...ranked].slice(0, 3)

  const counts: Record<Tag, number> = { Likely: 0, 'Worth checking': 0, 'Closing soon': 0 }
  for (const r of rows) counts[r.tag]++
  return { rows, rights: all.filter((r) => r.group === 'rights'), first, counts }
}
