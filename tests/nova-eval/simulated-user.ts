/**
 * A scripted person for the conversation eval: answers whatever the app asks,
 * from the facts a scenario says are true of them.
 */
import type { PersonData, IncomeBand, HousingTenure, EmploymentStatus } from '../../src/types/person.ts'
import type { CoreQuestionId, QuestionId } from '../../src/engine/questions.ts'
import { NO_TOPICS } from '../../src/engine/topics.ts'

const INCOME: Record<IncomeBand, string> = {
  under_7400: 'Nothing',
  under_12570: 'about £9,000 a year',
  under_16000: 'about £14,000 a year',
  under_25000: 'about £20,000 a year',
  under_50270: 'about £35,000 a year',
  under_60000: 'about £55,000 a year',
  under_100000: 'about £80,000 a year',
  under_125140: 'about £110,000 a year',
  over_125140: 'about £150,000 a year',
  prefer_not_to_say: 'Prefer not to say',
}

const HOUSING: Record<HousingTenure, string> = {
  own_outright: 'Own outright',
  mortgage: 'Mortgage',
  rent_social: 'Rent from council or housing association',
  rent_private: 'Rent privately',
  living_with_family: 'Live with family',
  homeless: 'No fixed home',
}

const EMPLOYMENT: Record<EmploymentStatus, string> = {
  employed: 'Employed',
  self_employed: 'Self-employed',
  unemployed: 'Not working',
  retired: 'Retired',
  student: 'Student',
  carer_fulltime: 'I am a full time carer',
  sick_disabled: 'Too ill to work',
}

export function simulatedReply(id: QuestionId, facts: Partial<PersonData>): string {
  const couple = facts.relationship_status?.startsWith('couple')
  const ages = facts.children?.map((c) => c.age) ?? []
  switch (id) {
    case 'cared_for': return String(facts.cared_for_person?.age ?? 82)
    case 'caring_hours': return facts.carer_hours_per_week ? `${facts.carer_hours_per_week} hours` : 'None'
    case 'age': return String(facts.age ?? 40)
    case 'household': return couple ? 'Me and my partner' : 'Just me'
    case 'partner_age': return String(facts.partner_age ?? facts.age ?? 70)
    case 'nation': return { england: 'England', scotland: 'Scotland', wales: 'Wales', northern_ireland: 'Northern Ireland' }[facts.nation ?? 'england']
    case 'children': return ages.length ? `Aged ${ages.join(' and ')}` : 'No children'
    case 'children_ages': return ages.length ? ages.join(' and ') : '6'
    case 'employment': return EMPLOYMENT[facts.employment_status ?? 'unemployed']
    case 'income': return INCOME[facts.income_band ?? 'under_7400']
    case 'housing': return HOUSING[facts.housing_tenure ?? 'rent_private']
    case 'health': return facts.has_disability_or_health_condition ? 'Yes' : 'No'
    case 'daily_help': return facts.needs_help_with_daily_living ? 'Yes' : 'No'
    case 'savings': return 'No'
    case 'postcode':
    case 'full_postcode': return facts.postcode ?? 'Skip'
    case 'existing_claims': return facts.disability_benefit_received?.startsWith('pip') ? `I'm on ${facts.disability_benefit_received.replaceAll('_', ' ').replace('pip', 'PIP')}` : 'None'
    case 'rent_help': return 'Yes, all of it'
    case 'topics': return NO_TOPICS
    // Follow-up and topic questions can all be passed over. A new core question
    // with no answer above stops the build here
    default: {
      const passedOver: Exclude<QuestionId, CoreQuestionId> = id
      void passedOver
      return 'Skip'
    }
  }
}
