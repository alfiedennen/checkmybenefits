import type { PersonData } from '../types/person.ts'
import type { EntitlementDefinition } from '../types/entitlements.ts'
import type { PolicyEngineCalculatedBenefits } from '../types/policyengine.ts'
import benefitRates from '../data/benefit-rates.json'
import { estimateUniversalCredit, dependentChildren, incomeLimits } from './universal-credit.ts'
import { childrenWithFreeMeals } from './school-meals.ts'
import { isPensionAge } from './state-pension-age.ts'
import { workFamilyValue } from './work-family-rules.ts'
import { taxSavingsValue } from './tax-savings-rules.ts'
import { harmServiceValue } from './harm-service-rules.ts'
import { otherMoneyValue } from './other-money-rules.ts'
import { nirValue } from './nir-rules.ts'
import { walesValue } from './wales-rules.ts'
import { scotlandValue } from './scotland-rules.ts'
import { homeHousingValue } from './home-housing-rules.ts'
import { educationChildrenValue } from './education-children-rules.ts'
import { healthCareValue } from './health-care-rules.ts'

const rates = benefitRates.rates

interface ValueRange {
  low: number
  high: number
}

const PE_BENEFIT_MAP: Record<string, keyof PolicyEngineCalculatedBenefits> = {
  universal_credit: 'universal_credit',
  pension_credit: 'pension_credit',
  child_benefit: 'child_benefit',
  housing_benefit_legacy: 'housing_benefit',
  council_tax_reduction_full: 'council_tax_support',
  council_tax_support_working_age: 'council_tax_support',
}

/**
 * Calculate estimated annual value ranges for an entitlement
 * based on person data and benefit rates. Uses PolicyEngine values when available.
 */
export function estimateValue(
  entitlement: EntitlementDefinition,
  personData: PersonData,
  peResults?: PolicyEngineCalculatedBenefits | null,
): ValueRange {
  // Try PolicyEngine precise value first
  if (peResults) {
    const peKey = PE_BENEFIT_MAP[entitlement.id]
    if (peKey) {
      const peValue = peResults[peKey]
      if (typeof peValue === 'number' && peValue > 0) {
        return { low: peValue, high: peValue }
      }
    }
  }

  // Try specific heuristic calculation
  const specific = specificEstimate(entitlement.id, personData) ?? workFamilyValue(entitlement.id, personData) ?? taxSavingsValue(entitlement.id, personData) ?? harmServiceValue(entitlement.id, personData) ?? otherMoneyValue(entitlement.id, personData) ?? nirValue(entitlement.id, personData) ?? walesValue(entitlement.id, personData) ?? scotlandValue(entitlement.id, personData) ?? homeHousingValue(entitlement.id, personData) ?? educationChildrenValue(entitlement.id, personData) ?? healthCareValue(entitlement.id, personData)
  if (specific) return specific

  // Fall back to the range from the data model
  if (entitlement.estimated_annual_value_range) {
    return {
      low: entitlement.estimated_annual_value_range[0],
      high: entitlement.estimated_annual_value_range[1],
    }
  }

  return { low: 0, high: 0 }
}

const ENGLISH_CHARGES = new Set(['free_nhs_prescriptions', 'free_nhs_dental', 'free_nhs_sight_tests', 'nhs_optical_vouchers', 'maternity_exemption_cert', 'nhs_funded_nursing_care'])

function specificEstimate(id: string, personData: PersonData): ValueRange | null {
  // Our figures for these are England’s charges and rates, so they say nothing elsewhere
  if ((personData.nation ?? 'england') !== 'england' && ENGLISH_CHARGES.has(id)) return { low: 0, high: 0 }

  switch (id) {
    case 'attendance_allowance':
      return {
        low: rates.attendance_allowance.lower_weekly * 52,
        high: rates.attendance_allowance.higher_weekly * 52,
      }

    case 'pension_credit': {
      // For someone they care for we know nothing about income, so use the general range
      if (personData.cared_for_person && !isPensionAge(personData.age ?? 0)) return null
      const threshold = isCoupleish(personData)
        ? rates.pension_credit.couple_weekly
        : rates.pension_credit.single_weekly
      const [lowest, highest] = incomeLimits(personData)
      const gap = (income: number) => Math.round(Math.max(0, threshold - income / 52) * 52)
      return { low: gap(highest), high: gap(lowest) }
    }

    case 'carers_allowance':
      return {
        low: rates.carers_allowance.weekly * 52,
        high: rates.carers_allowance.weekly * 52,
      }

    case 'child_benefit': {
      // An expected baby is a first child; it only reaches the total once born
      const numChildren = personData.children.length === 0 ? 1 : dependentChildren(personData).length
      if (numChildren === 0) return null
      const annual =
        rates.child_benefit.first_child_weekly * 52 +
        Math.max(0, numChildren - 1) * rates.child_benefit.additional_child_weekly * 52
      return { low: Math.round(annual), high: Math.round(annual) }
    }

    case 'universal_credit': {
      const { low, high } = estimateUniversalCredit(personData)
      return { low, high }
    }

    case 'scottish_child_payment': {
      const eligible = personData.children.filter((c) => c.age < 16).length
      const annual = Math.round(rates.scottish_child_payment_weekly * 52 * eligible)
      return { low: annual, high: annual }
    }

    case 'best_start_foods': {
      const fourWeekly = personData.children.reduce(
        (sum, c) => sum + (c.age < 1 ? rates.scotland.foods_under_1_4_weeks : c.age < 3 ? rates.scotland.foods_1_to_3_4_weeks : 0),
        personData.is_pregnant ? rates.scotland.foods_pregnancy_4_weeks : 0,
      )
      return { low: Math.round(fourWeekly * 13), high: Math.round(fourWeekly * 13) }
    }

    case 'school_essentials_grant_wales': {
      const annual = personData.children
        .filter((c) => c.age >= 4 && c.age <= 16)
        .reduce((sum, c) => sum + (c.age === 11 ? rates.wales_school_essentials_grant_year_7 : rates.wales_school_essentials_grant), 0)
      return { low: annual, high: annual }
    }

    case 'welsh_government_fuel_support':
      return { low: rates.wales_household_energy_payment, high: rates.wales_household_energy_payment }

    case 'school_clothing_grant_scotland': {
      // The national minimums; a council may pay more
      const least = personData.children
        .filter((c) => c.age >= 4 && c.age <= 18 && (c.age <= 15 || c.in_education))
        .reduce((sum, c) => sum + (c.age >= 12 ? rates.scotland.clothing_secondary : rates.school_clothing_grant_scotland_min), 0)
      return { low: least, high: least }
    }

    case 'marriage_allowance':
      return {
        low: rates.marriage_allowance.annual_value,
        high: rates.marriage_allowance.annual_value,
      }

    case 'warm_home_discount':
      return {
        low: rates.warm_home_discount.amount,
        high: rates.warm_home_discount.amount,
      }

    case 'pip':
      return {
        low: rates.pip.daily_living_standard_weekly * 52,
        high: (rates.pip.daily_living_enhanced_weekly + rates.pip.mobility_enhanced_weekly) * 52,
      }

    case 'healthy_start': {
      const weekly = personData.children.reduce(
        (sum, c) => sum + (c.age < 1 ? rates.healthy_start.weekly_under_1 : c.age < 4 ? rates.healthy_start.weekly : 0),
        personData.is_pregnant ? rates.healthy_start.weekly : 0,
      )
      return { low: Math.round(weekly * 52), high: Math.round(weekly * 52) }
    }

    case 'free_school_meals': {
      const annual = rates.free_school_meals.estimated_annual_value * childrenWithFreeMeals(personData).length
      return { low: annual, high: annual }
    }

    case 'free_nhs_prescriptions':
      // Average person gets ~12 prescriptions/year, £9.90 each
      return {
        low: rates.nhs_prescription_charge * 4,
        high: rates.nhs_prescription_charge * 12,
      }

    case 'free_nhs_dental':
      // Band 1 to Band 3
      return {
        low: rates.nhs_dental_band_1,
        high: rates.nhs_dental_band_3,
      }

    case 'free_nhs_sight_tests':
      return {
        low: rates.nhs_sight_test_cost,
        high: rates.nhs_sight_test_cost * 2,
      }

    case 'nhs_optical_vouchers':
      return { low: rates.nhs_optical_voucher_min, high: rates.nhs_optical_voucher_max }

    case 'nhs_low_income_scheme':
      // Aggregate value of all NHS costs it covers
      return { low: 100, high: 500 }

    case 'nhs_travel_costs':
      return { low: 50, high: 500 }

    case 'maternity_exemption_cert':
      // Prescriptions + dental during pregnancy
      return {
        low: rates.nhs_prescription_charge * 4,
        high: rates.nhs_prescription_charge * 12 + rates.nhs_dental_band_2,
      }

    case 'prescription_prepayment_cert':
      // Saving vs pay-per-item: PPC costs £111.60/yr, saves if >12 items
      return {
        low: 0,
        high: Math.round(rates.nhs_prescription_charge * 24 - rates.nhs_ppc_12_month),
      }

    case 'free_childcare_15hrs_universal':
    case 'free_childcare_15hrs_disadvantaged':
      // 15hrs × 38 weeks × hourly rate
      return {
        low: Math.round(15 * 38 * rates.free_childcare_hourly_rate * 0.7),
        high: Math.round(15 * 38 * rates.free_childcare_hourly_rate),
      }

    case 'free_childcare_30hrs':
      // 30hrs × 38 weeks × hourly rate
      return {
        low: Math.round(30 * 38 * rates.free_childcare_hourly_rate * 0.7),
        high: Math.round(30 * 38 * rates.free_childcare_hourly_rate),
      }

    case 'sure_start_maternity_grant':
      return {
        low: rates.sure_start_maternity_grant,
        high: rates.sure_start_maternity_grant,
      }

    case 'childcare_grant_students':
      return {
        low: Math.round(rates.childcare_grant_max_weekly_1_child * 0.3 * 40),
        high: Math.round(rates.childcare_grant_max_weekly_2_plus * 40),
      }

    case '16_19_bursary':
      return {
        low: 100,
        high: rates['16_19_bursary_vulnerable'],
      }

    case 'student_maintenance_loan':
      // The range is England's: we hold no checked figures for the other nations
      return (personData.nation ?? 'england') === 'england' ? { low: 4000, high: 14000 } : { low: 0, high: 0 }

    case 'pension_age_winter_heating_payment': {
      const full = (personData.age ?? 0) >= 80
        ? rates.pension_age_winter_heating_payment_80_plus
        : rates.pension_age_winter_heating_payment_under_80
      return {
        // Lower amounts apply in some shared households
        low: Math.round(rates.pension_age_winter_heating_payment_shared_min),
        high: Math.round(full),
      }
    }

    case 'winter_fuel_payment': {
      // One amount per household
      const amount = (personData.age ?? 0) >= 80 ? rates.winter_fuel_payment_80_plus : rates.winter_fuel_payment_under_80
      return { low: amount, high: amount }
    }

    case 'cold_weather_payment':
      return {
        low: rates.cold_weather_payment_per_period,
        high: rates.cold_weather_payment_per_period * 6,
      }

    case 'housing_benefit_legacy': {
      const rent = personData.monthly_housing_cost ?? 500
      return {
        low: Math.round(rent * 6),
        high: Math.round(rent * 12),
      }
    }

    case 'motability_scheme':
      return { low: 3000, high: 5000 }

    case 'vehicle_excise_duty_exemption':
      return personData.disability_benefit_received === 'pip_mobility_standard' && !personData.children.some((c) => c.disability_benefit === 'dla_higher_mobility') ? { low: 80, high: 100 } : { low: 165, high: 200 }

    case 'concessionary_bus_travel':
      return { low: 200, high: 500 }

    case 'support_mortgage_interest': {
      // Rough estimate: covers interest portion of mortgage
      const mortgage = personData.monthly_housing_cost ?? 800
      return {
        low: Math.round(mortgage * 0.3 * 12),
        high: Math.round(mortgage * 0.6 * 12),
      }
    }

    default:
      return null
  }
}

function isCoupleish(personData: PersonData): boolean {
  return (
    personData.relationship_status === 'couple_married' ||
    personData.relationship_status === 'couple_civil_partner' ||
    personData.relationship_status === 'couple_cohabiting'
  )
}
