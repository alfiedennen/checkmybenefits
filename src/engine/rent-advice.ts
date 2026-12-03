/**
 * What to tell someone who already gets help with housing costs but still has a
 * problem with their rent. Routes checked against official pages, December 2026:
 *  - England: Discretionary Housing Payments were replaced by the Crisis and
 *    Resilience Fund from April 2026
 *  - Wales and Scotland: Discretionary Housing Payments, from the council
 *  - Northern Ireland: Discretionary Housing Payments for private renters, from the Housing Executive
 */
import type { PersonData } from '../types/person.ts'
import type { RentHelpAdvice } from '../types/entitlements.ts'
import { isRenting } from './follow-ups.ts'

export function buildRentAdvice(person: PersonData): RentHelpAdvice | undefined {
  const claimed = person.claimed_benefits ?? []
  const onUc = claimed.includes('universal_credit')
  if (!isRenting(person) || !(onUc || claimed.includes('housing_benefit_legacy'))) return undefined
  if (person.rent_help === 'full') return undefined

  if (person.rent_help === 'none' && onUc) {
    return {
      title: 'Check your Universal Credit includes your rent',
      text: 'You told us you get no help with rent. Universal Credit can include a housing amount: check your payment statement, and report your housing costs in your online account if they are missing. If you rent from a relative who does not live with you, you may be asked to show it is a genuine commercial arrangement.',
      url: 'https://www.gov.uk/housing-and-universal-credit',
      link_label: 'Housing and Universal Credit on GOV.UK',
    }
  }

  const lead = person.rent_help === 'partial'
    ? 'Your help with housing does not cover all your rent.'
    : 'If your help with housing does not cover all your rent, there may be more help.'

  switch (person.nation ?? 'england') {
    case 'england':
      return {
        title: 'Ask your council about your rent shortfall',
        text: `${lead} In England, councils now help through the Crisis and Resilience Fund, which replaced Discretionary Housing Payments in April 2026. Each council sets its own rules.`,
        url: 'https://www.gov.uk/cost-living-help-local-council',
        link_label: 'Find help from your local council',
      }
    case 'wales':
      return {
        title: 'Ask your council for a Discretionary Housing Payment',
        text: `${lead} Your council decides whether to pay, how much and for how long.`,
        url: 'https://www.gov.wales/find-out-about-discretionary-housing-payments',
        link_label: 'Discretionary Housing Payments in Wales',
      }
    case 'scotland':
      return {
        title: 'Ask your council for a Discretionary Housing Payment',
        text: `${lead} Not every kind of shortfall is covered, and your council decides.`,
        url: 'https://www.mygov.scot/discretionary-housing-payment',
        link_label: 'Discretionary Housing Payments in Scotland',
      }
    case 'northern_ireland':
      return person.housing_tenure === 'rent_private'
        ? {
            title: 'Ask the Housing Executive for a Discretionary Housing Payment',
            text: `${lead} The Housing Executive can pay some or all of the difference for private renters. Criteria apply.`,
            url: 'https://www.nidirect.gov.uk/articles/universal-credit-payments-housing',
            link_label: 'Help with rent on nidirect',
          }
        : undefined
    default:
      return undefined
  }
}
