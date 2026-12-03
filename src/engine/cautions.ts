/**
 * Where claiming something can cost the person, the results say so beside it.
 *
 * A benefits checker that only says "you could get this" can do harm: some
 * claims end other benefits, cut someone else's, or break a visa's conditions.
 */
import type { PersonData } from '../types/person.ts'
import { affirms } from '../services/negation.ts'
import { isMixedAgeCouple } from './eligibility-rules.ts'
import publicFunds from '../data/public-funds.json'

export interface Caution {
  text: string
  /** True where they should get advice before claiming, so it is not put among the things to do first */
  hold: boolean
}

const PUBLIC_FUNDS: ReadonlySet<string> = new Set(publicFunds.ids)
export const PUBLIC_FUNDS_URL = publicFunds.source

/** What tells us their right to claim may be limited */
const STATUS_WORDS = /\b(?:visa(?!\s+(?:card|debit|credit))|no recourse|nrpf|asylum|leave to remain|pre-?settled|immigration status|biometric residence|brp|overstay\w*|undocumented|public funds|work permit)\b/i

/** Statuses that carry the same right to claim as a citizen's, so are not a reason to warn */
const SECURE = /\b(?:indefinite leave(?: to remain)?|ilr|refugee status|granted (?:asylum|refugee status)|(?<!pre-|pre )settled status|(?:british|irish) (?:citizen\w*|passport))\b/gi

/** Whether a message says their right to claim may be limited. "I'm not on a visa" does not. */
export const mentionsStatus = (text: string): boolean => affirms(text.replace(/’/g, "'").replace(SECURE, ' '), STATUS_WORDS)

/** The record with their status marked. It is kept out of what the model and the council lookup are sent. */
export const withStatus = (person: PersonData): PersonData => ({ ...person, details: { ...person.details, status: 'said' } })

export const statusFlagged = (person: PersonData): boolean =>
  person.details?.status === 'said' || (person.topics?.includes('visa') ?? false)

/** Benefits that Universal Credit replaces, as far as the app can tell them apart */
const REPLACED_BY_UC = ['housing_benefit_legacy', 'new_style_esa', 'new_style_jsa']
const REPLACED_NAMES: Record<string, string> = { housing_benefit_legacy: 'Housing Benefit', new_style_esa: 'ESA', new_style_jsa: 'JSA' }

const CARING = new Set(['carers_allowance', 'carer_support_payment'])

export function cautionFor(id: string, person: PersonData): Caution | undefined {
  if (statusFlagged(person) && PUBLIC_FUNDS.has(id)) {
    return {
      text: 'This counts as public funds. If your visa says "no recourse to public funds", claiming it can break the conditions of your stay. Get immigration advice before you claim.',
      hold: true,
    }
  }
  if (id === 'universal_credit' && isMixedAgeCouple(person)) {
    return {
      text: 'Because your partner is under State Pension age, the two of you claim Universal Credit together and cannot newly claim Pension Credit. The rules for couples like you are complicated, so get advice before you claim.',
      hold: true,
    }
  }
  if (id === 'universal_credit') {
    const held = REPLACED_BY_UC.filter((b) => person.claimed_benefits?.includes(b))
    if (held.length > 0) {
      const names = held.map((b) => REPLACED_NAMES[b]).join(' and ')
      return {
        text: `You said you get ${names}. Claiming Universal Credit ends Housing Benefit, income-related ESA, income-based JSA, Income Support and tax credits, and you cannot go back to them. Unless you have had a letter telling you to move to Universal Credit, get advice before you claim: you could end up with less.`,
        hold: true,
      }
    }
  }
  if (CARING.has(id)) {
    return {
      text: 'Check with the person you look after first. If they get a severe disability premium or addition with their own benefits, it can stop when you claim this.',
      hold: false,
    }
  }
  return undefined
}
