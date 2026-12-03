import { describe, expect, it } from 'vitest'
import { checkEligibility } from '../../src/engine/eligibility-rules.ts'
import type { PersonData } from '../../src/types/person.ts'
import type { EntitlementDefinition } from '../../src/types/entitlements.ts'
import data from '../../src/data/entitlements.json'

const entries = data.entitlements as unknown as EntitlementDefinition[]
const found = (p: Partial<PersonData>) =>
  checkEligibility(entries, { children: [], nation: 'england', ...p } as PersonData, []).map((r) => r.id)

describe('health and housing review findings', () => {
  const widow: Partial<PersonData> = { age: 78, relationship_status: 'widowed', housing_tenure: 'own_outright', has_disability_or_health_condition: true, needs_help_with_daily_living: true, mobility_difficulty: true }

  it('offers nothing that turns on a fact we never ask', () => {
    const ids = found(widow)
    for (const id of ['section_117_aftercare', 'hrt_prepayment_certificate', 'nhs_hearing_aids', 'nhs_funded_nursing_care', 'deferred_payment_agreement', 'twelve_week_property_disregard', 'council_tax_in_care_home', 'council_tax_severe_impairment', 'nhs_continence_products']) {
      expect(ids, id).not.toContain(id)
    }
    expect(ids).toContain('care_needs_assessment')
  })

  it('does not treat a medical exemption as free wigs', () => {
    expect(found({ age: 30, has_disability_or_health_condition: true, has_medical_exemption: true, employment_status: 'employed' })).not.toContain('nhs_wigs_fabric_supports')
  })

  it('offers the health check to people who told us of no condition', () => {
    expect(found({ age: 50, has_disability_or_health_condition: false })).toContain('nhs_health_check')
    expect(found({ age: 50, has_disability_or_health_condition: true })).not.toContain('nhs_health_check')
  })

  it('lets a grandparent living with a grandchild count as a live-in carer', () => {
    const carer = (relationship: string) => found({ age: 60, is_carer: true, carer_hours_per_week: 40, cared_for_person: { relationship, age: 10, disability_benefit: 'dla_higher_care', needs_help_daily_living: true } })
    expect(carer('grandchild')).toContain('council_tax_live_in_carer')
    expect(carer('son')).not.toContain('council_tax_live_in_carer')
  })
})

describe('education and cash review findings', () => {
  const student = { employment_status: 'student' as const, study: 'full_time_advanced' as const, relationship_status: 'couple_cohabiting' as const }

  it("counts an unmarried partner for the dependants' grant by the student's age", () => {
    expect(found({ ...student, age: 20, partner_age: 30 })).not.toContain('adult_dependants_grant')
    expect(found({ ...student, age: 30, partner_age: 22 })).toContain('adult_dependants_grant')
  })

  it('offers pension record protection before pension age where caring is likely', () => {
    expect(found({ age: 62, is_carer: true })).toContain('home_responsibilities_protection')
    expect(found({ age: 30 })).not.toContain('home_responsibilities_protection')
  })
})
