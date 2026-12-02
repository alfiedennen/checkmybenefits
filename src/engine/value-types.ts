/**
 * What kind of money an entitlement's value is. Only regular ("recurring") help
 * goes into the headline total; adding grants, loans and help that depends on
 * something happening made the total badly overstate what someone would get.
 */
import type { ValueType } from '../types/entitlements.ts'

const NOT_RECURRING: Record<string, Exclude<ValueType, 'recurring'>> = {
  // Paid once, or for a limited event
  sure_start_maternity_grant: 'one_off',
  bereavement_support_payment: 'one_off',
  welsh_government_fuel_support: 'one_off',
  best_start_grant: 'one_off',
  funeral_expenses_payment: 'one_off',
  funeral_support_payment: 'one_off',
  eco_home_insulation: 'one_off',
  help_to_stay_wales: 'one_off',
  section_75_claim: 'one_off',
  flight_compensation_uk261: 'one_off',
  delay_repay: 'one_off',
  // Paid for a fixed number of weeks
  maternity_allowance: 'time_limited',
  // Only worth something if a particular need arises
  free_nhs_prescriptions: 'conditional',
  free_nhs_dental: 'conditional',
  free_nhs_sight_tests: 'conditional',
  nhs_low_income_scheme: 'conditional',
  maternity_exemption_cert: 'conditional',
  prescription_prepayment_cert: 'conditional',
  court_fee_remission: 'conditional',
  nhs_travel_costs: 'conditional',
  nhs_optical_vouchers: 'conditional',
  cold_weather_payment: 'conditional',
  discretionary_assistance_fund_wales: 'conditional',
  scottish_welfare_fund: 'conditional',
  blue_badge: 'conditional',
  motability_scheme: 'conditional',
  // Has to be paid back
  student_maintenance_loan: 'loan',
  support_mortgage_interest: 'loan',
}

export function valueTypeFor(id: string): ValueType {
  return NOT_RECURRING[id] ?? 'recurring'
}
