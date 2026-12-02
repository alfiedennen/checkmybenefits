/**
 * Questions the app itself asks before showing results. They are asked in code,
 * not left to the model, so they are always asked and the answers are read the
 * same way every time. Each is asked at most once.
 */

import type { PersonData } from '../types/person.ts'
import type { QuickReply } from '../types/conversation.ts'
import { extractClaimedBenefits, mergeClaimedBenefits } from '../services/claimed-benefits.ts'
import { extractFromMessage } from '../services/message-extractor.ts'

export type FollowUpId = 'existing_claims' | 'rent_help' | 'full_postcode'

export interface FollowUp {
  id: FollowUpId
  message: string
  quickReplies?: QuickReply[]
}

const FULL_POSTCODE = /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i

export function isFullPostcode(postcode: string | undefined): boolean {
  return FULL_POSTCODE.test((postcode ?? '').trim())
}

export function isRenting(person: PersonData): boolean {
  return person.housing_tenure === 'rent_private' || person.housing_tenure === 'rent_social'
}

function getsHousingHelp(person: PersonData): boolean {
  const claimed = person.claimed_benefits ?? []
  return claimed.includes('universal_credit') || claimed.includes('housing_benefit_legacy')
}

const reply = (label: string): QuickReply => ({ label, value: label })

export function nextFollowUp(person: PersonData, asked: ReadonlySet<FollowUpId>): FollowUp | null {
  if (!asked.has('existing_claims') && !person.claims_confirmed) {
    const onUc = person.claimed_benefits?.includes('universal_credit')
    return onUc
      ? {
          id: 'existing_claims',
          message: 'Before I show your results: apart from Universal Credit, are you already getting anything else, such as Council Tax Reduction, the single person discount or PIP?',
          quickReplies: [reply('Nothing else'), reply('Council Tax Reduction'), reply('Single person discount'), reply('PIP')],
        }
      : {
          id: 'existing_claims',
          message: 'Before I show your results: are you already getting any benefits, such as Universal Credit, Pension Credit, PIP or Council Tax Reduction? Name any you get.',
          quickReplies: [reply('None'), reply('Universal Credit'), reply('Pension Credit'), reply('PIP')],
        }
  }

  if (!asked.has('rent_help') && isRenting(person) && getsHousingHelp(person) && !person.rent_help) {
    return {
      id: 'rent_help',
      message: 'Does the help you get with housing cover your full rent?',
      quickReplies: [reply('Yes, all of it'), reply('Only part of it'), reply('I get no help with rent')],
    }
  }

  if (!asked.has('full_postcode') && person.housing_tenure !== 'homeless' && !isFullPostcode(person.postcode)) {
    return {
      id: 'full_postcode',
      message: 'Last one: what is your full postcode? It helps work out your council tax. You can skip it.',
      quickReplies: [reply('Skip')],
    }
  }

  return null
}

export function readRentHelp(text: string): PersonData['rent_help'] | undefined {
  const t = text.toLowerCase()
  if (/\b(?:no help|nothing towards|don't get (?:any )?help|do not get (?:any )?help|none of it)\b/.test(t)) return 'none'
  if (/\b(?:part|partly|partially|some|not all|not the (?:full|whole)|short(?:fall)?|top(?:ping)? (?:it )?up|most)\b/.test(t)) return 'partial'
  if (/\b(?:don't know|not sure|unsure|skip)\b/.test(t)) return undefined
  if (/^\s*no\b|\bdoesn't\b|\bdoes not\b/.test(t)) return 'partial'
  if (/\b(?:yes|yeah|yep|all of it|full|fully|covers it)\b/.test(t)) return 'full'
  return undefined
}

/** What the reply to a follow-up question tells us. */
export function readFollowUpAnswer(id: FollowUpId, text: string, person: PersonData): Partial<PersonData> {
  switch (id) {
    case 'existing_claims': {
      const level = extractFromMessage(text).disability_benefit_received
      return {
        ...(level ? { disability_benefit_received: level } : {}),
        claimed_benefits: mergeClaimedBenefits(person.claimed_benefits, extractClaimedBenefits(text, true)),
        claims_confirmed: true,
      }
    }
    case 'rent_help': {
      const help = readRentHelp(text)
      return help ? { rent_help: help } : {}
    }
    case 'full_postcode': {
      const { postcode } = extractFromMessage(text)
      return postcode && isFullPostcode(postcode) ? { postcode } : {}
    }
  }
}
