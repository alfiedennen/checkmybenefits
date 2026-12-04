/**
 * Help with rent inside Universal Credit.
 *
 * Private renters get their rent up to the Local Housing Allowance for their
 * area and the number of bedrooms the rules allow them. Council and housing
 * association tenants get their rent, less 14% for one spare bedroom or 25%
 * for two or more. We don't ask about bedrooms or other adults in the home, so
 * the answer is a range.
 *
 * https://www.gov.uk/guidance/universal-credit-housing-costs
 */
import benefitRates from '../data/benefit-rates.json'
import type { PersonData } from '../types/person.ts'

export interface HousingElement {
  /** £ a month */
  low: number
  high: number
}

const SPARE_ROOM_REDUCTION = benefitRates.rates.housing_benefit_spare_rooms_pct / 100
const MAX_BEDROOMS = 4
/** Disability awards that lift the shared room rate, or give a child a room of their own */
const LIFTS_SHARED_RATE = /^(?:pip_daily_living|dla_middle_care|dla_higher_care|attendance_allowance)/
const OWN_ROOM = /^dla_(?:middle|higher)_care/

const isCouple = (person: PersonData) => person.relationship_status?.startsWith('couple') ?? false

/**
 * Bedrooms allowed: one for the adult or couple, one for each child of 16 or
 * over, and the younger ones sharing. Under-10s share whatever their sex; from
 * 10 to 15 only with the same sex, which we don't ask, so we allow for both.
 */
export function bedroomsAllowed(person: PersonData): [number, number] {
  const ages = person.children.map((c) => c.age)
  const grown = ages.filter((a) => a >= 16).length
  const older = ages.filter((a) => a >= 10 && a < 16).length
  const young = ages.filter((a) => a < 10).length
  const fewest = Math.ceil((older + young) / 2)
  const most = older + Math.ceil(young / 2)
  // A child with a higher care award who would have to share, but can't, gets another room
  const disabledYoung = person.children.filter((c) => c.age < 10 && OWN_ROOM.test(c.disability_benefit)).length
  const ownRoom = Math.min(disabledYoung, older + young - most)
  const cap = (rooms: number) => Math.min(1 + grown + rooms, MAX_BEDROOMS)
  return [cap(fewest), cap(most + ownRoom)]
}

/** Places in a Local Housing Allowance list: 0 is a room in a shared home, then 1 to 4 bedrooms */
export function rentLimitCategories(person: PersonData): [number, number] {
  if (person.children.length > 0) return bedroomsAllowed(person)
  if (isCouple(person)) return [1, 1]
  if ((person.age ?? 35) >= 35) return [1, 1]
  // Single, under 35 and no children: the shared rate, unless an exemption applies
  if (LIFTS_SHARED_RATE.test(person.disability_benefit_received ?? 'none')) return [1, 1]
  // PIP counts only with its daily living part, which they may not have told us
  const mayBeExempt = person.claimed_benefits?.some((b) => b === 'pip' || b === 'adult_disability_payment') &&
    (person.disability_benefit_received ?? 'none') === 'none'
  return mayBeExempt ? [0, 1] : [0, 0]
}

/** Null when there is no rent to help with, or we can't tell what the help would be */
export function housingElement(person: PersonData): HousingElement | null {
  const rent = person.monthly_rent
  if (!rent) return null

  if (person.housing_tenure === 'rent_social') {
    // Northern Ireland usually makes up the spare bedroom reduction
    if (person.nation === 'northern_ireland') return { low: rent, high: rent }
    return { low: rent * (1 - SPARE_ROOM_REDUCTION), high: rent }
  }

  if (person.housing_tenure !== 'rent_private') return null
  const areas = person.rent_areas
  if (!areas || areas.length === 0) return null
  const [fewest, most] = rentLimitCategories(person)
  const lowest = Math.min(...areas.map((area) => area.monthly[fewest]))
  const highest = Math.max(...areas.map((area) => area.monthly[most]))
  return { low: Math.min(rent, lowest), high: Math.min(rent, highest) }
}
