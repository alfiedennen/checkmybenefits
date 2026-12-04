/**
 * Questions the app itself asks before showing results. They are asked in code,
 * not left to the model, so they are always asked and the answers are read the
 * same way every time. Each is asked at most once.
 */

import type { PersonData } from '../types/person.ts'
import type { QuickReply } from '../types/conversation.ts'
import { extractClaimedBenefits, mergeClaimedBenefits } from '../services/claimed-benefits.ts'
import { extractFromMessage } from '../services/message-extractor.ts'
import { pensionAgeStatus } from './state-pension-age.ts'
import { incomeLimits, isCouple } from './universal-credit.ts'
import { BASIC_RATE_LIMIT, SAVINGS_LIMIT } from './limits.ts'
import { studentClaim, isStudying, isFullTimeStudent } from './students.ts'
import { readStudy, readPartnerStudy } from '../services/study-text.ts'

export { readStudy }

export type FollowUpId = 'existing_claims' | 'study' | 'partner_study' | 'rent_amount' | 'rent_help' | 'full_postcode'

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

/** Whether how someone studies could change what Universal Credit we suggest */
function studyMatters(person: PersonData): boolean {
  const age = person.age ?? 30
  return (
    isStudying(person) &&
    incomeLimits(person)[0] < BASIC_RATE_LIMIT &&
    (!person.study || person.study === 'full_time') &&
    !getsHousingHelp(person) &&
    age >= 18 &&
    pensionAgeStatus(age) !== 'over' &&
    (person.household_capital ?? 0) < SAVINGS_LIMIT &&
    studentClaim(person) !== 'can_claim'
  )
}

/** A reply saying they are not studying may also say what they do instead */
function insteadOfStudying(text: string): Partial<PersonData> {
  const t = text.toLowerCase().replace(/’/g, "'")
  if (/\b(?:looking for (?:work|a job)|unemployed|not working|no job)\b/.test(t)) return { employment_status: 'unemployed' }
  if (/\bi(?: am|'m)? (?:now )?(?:work\w*|employed)\b(?! on\b)|\bi(?:'ve got| have(?: got)?) a (?:\w+[\s-])?job\b|\bin a (?:\w+ )?job\b/.test(t)) return { employment_status: 'employed' }
  return {}
}

/** Whether knowing the rent could change what Universal Credit we suggest */
function rentMatters(person: PersonData): boolean {
  const age = person.age ?? 30
  return (
    isRenting(person) &&
    !getsHousingHelp(person) &&
    age >= 18 &&
    pensionAgeStatus(age) !== 'over' &&
    (person.household_capital ?? 0) < SAVINGS_LIMIT &&
    incomeLimits(person)[0] < BASIC_RATE_LIMIT &&
    studentClaim(person) !== 'cannot'
  )
}

/** The two follow-ups that can also be put again on request */
export function followUpFor(id: 'existing_claims' | 'rent_amount', person: PersonData): FollowUp {
  if (id === 'rent_amount') {
    return {
      id,
      message: 'How much is your rent a month? If you share it, give your share. It shows how much help with rent you might get.',
      quickReplies: [reply('Skip')],
    }
  }
  // Northern Ireland has rates, so council tax help is not named there
  if (person.nation === 'northern_ireland') {
    return {
      id,
      message: 'Before I show your results: what are you already getting, such as Universal Credit, Pension Credit, Child Benefit or PIP? Name any you get.',
      quickReplies: [reply('None'), reply('Universal Credit'), reply('Pension Credit'), reply('PIP')],
    }
  }
  if (person.age !== undefined && pensionAgeStatus(person.age) === 'over') {
    return {
      id,
      message: 'Before I show your results: what are you already getting, such as State Pension, Pension Credit, Attendance Allowance or Council Tax Reduction? Name any you get.',
      quickReplies: [reply('None'), reply('State Pension'), reply('State Pension and Pension Credit'), reply('Attendance Allowance')],
    }
  }
  return person.claimed_benefits?.includes('universal_credit')
    ? {
        id,
        message: 'Before I show your results: apart from Universal Credit, are you already getting anything else, such as Council Tax Reduction, the single person discount or PIP?',
        quickReplies: [reply('Nothing else'), reply('Council Tax Reduction'), reply('Single person discount'), reply('PIP')],
      }
    : {
        id,
        message: 'Before I show your results: are you already getting any benefits, such as Universal Credit, Pension Credit, PIP or Council Tax Reduction? Name any you get.',
        quickReplies: [reply('None'), reply('Universal Credit'), reply('Pension Credit'), reply('PIP')],
      }
}

export function nextFollowUp(person: PersonData, asked: ReadonlySet<FollowUpId>): FollowUp | null {
  if (!asked.has('existing_claims') && !person.claims_confirmed) return followUpFor('existing_claims', person)

  if (!asked.has('study') && studyMatters(person)) {
    return {
      id: 'study',
      message: 'Are you studying full time or part time? If full time, is it at university or higher, or at a college or school? It decides whether you can get Universal Credit.',
      quickReplies: [reply('Full time at university or higher'), reply('Full time at college or school'), reply('Part time'), reply("I'm not studying")],
    }
  }

  if (!asked.has('partner_study') && isFullTimeStudent(person) && isCouple(person) && (!person.partner_study || person.partner_study === 'full_time')) {
    const known = person.partner_study === 'full_time'
    return {
      id: 'partner_study',
      message: known
        ? "Is your partner's course at university or higher, or at a college or school? It decides what a couple of students can get."
        : 'Is your partner a full-time student too? If so, at university or higher, or at a college or school? It changes help with household bills and Universal Credit.',
      quickReplies: [reply('Yes, at university or higher'), reply('Yes, at college or school'), ...(known ? [] : [reply('No')])],
    }
  }

  if (!asked.has('rent_amount') && !person.monthly_rent && rentMatters(person)) return followUpFor('rent_amount', person)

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
      message: 'Last one: what is your full postcode? It helps work out local help and any local rent limit. You can skip it.',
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

const EVERY = '(?:(?:a|per|each|every)\\s+|/\\s*)?'
const r4 = '(?:for\\s+)?' + EVERY + '(?:4|four)[\\s-]*(?:weeks?|weekly|wks?)\\b'
const r2 = '(?:for\\s+)?' + EVERY + '(?:2|two)[\\s-]*(?:weeks?|weekly|wks?)\\b|every other week\\b|' + EVERY + '(?:fortnight(?:ly)?|bi-?weekly)\\b'
const rWeek = '(?:(?:a|per|each|every)\\s+|/\\s*|p/?)(?:week|wk|w)\\b|weekly\\b'
const rMonth = '(?:(?:a|per|each|every)\\s+|/\\s*)(?:month|mth|mo)\\b|monthly\\b|pcm\\b|p/?m\\b'
const rYear = '(?:(?:a|per|each|every)\\s+|/\\s*)(?:year|yr|annum)\\b|yearly\\b|annually\\b|p\\.?a\\b'

/** How often, as written straight after a figure. Longer periods first: "4 weekly" is not weekly. */
const PERIODS: Array<[string, number]> = [
  [r4, 13 / 12],
  [r2, 26 / 12],
  [rWeek, 52 / 12],
  [rMonth, 1],
  [rYear, 1 / 12],
]

function periodIn(text: string, anchored: boolean): number | undefined {
  const start = anchored ? '^\\s*' : ''
  return PERIODS.find(([pattern]) => new RegExp(start + '(?:' + pattern + ')').test(text))?.[1]
}

/** A rent given in reply to our question, as pounds a month */
export function readRent(text: string): number | undefined {
  const t = text.toLowerCase().replace(/(\d),(\d{3})/g, '$1$2')
  const figures = [...t.matchAll(/(£\s*)?(\d+(?:\.\d+)?)(k\b)?/g)]
  const value = (m: RegExpMatchArray) => Number(m[2]) * (m[3] ? 1000 : 1)
  // Their share if they give it; otherwise the first sum of money, passing over "2 bed" and "4 weekly"
  const share = /\b(?:my )?(?:share|half|part) (?:is |of it is )?(?=£?\s*\d)/.exec(t)
  const found =
    (share && figures.find((m) => m.index >= share.index)) ||
    figures.find((m) => m[1]) ||
    figures.find((m) => value(m) >= 50)
  if (!found) return undefined

  const rest = t.slice(found.index + found[0].length).replace(/^\s*(?:in |for )?(?:the |my )?rent\b/, '')
  if (/^\s*(?:(?:a|per|each|every)\s+)?(?:quarter|term|night|day)/.test(rest)) return undefined
  const amount = value(found)
  // A period elsewhere in the reply is often about something else ("I get paid
  // weekly"), so it only counts for a small figure with nothing to confuse it
  const elsewhere = amount < 300 && figures.length === 1 && !/\b(?:get|gets|earn\w*|income|plus|ago|moved|due|(?:am|are|i'm|we're) paid)\b/.test(t)
  // "Weekly rent is £320", "weekly: £300", "it's weekly, £325"
  const before = /\b(weekly|fortnightly|monthly)\b(?:\s+rent)?(?:\s+is)?\s*[:,]?\s*(?:about\s+|around\s+)?$/.exec(t.slice(0, found.index))?.[1]
  // "£350, paid weekly". A large figure said that way may be the month's rent paid in parts, so we don't guess
  const paid = /^\s*,?\s*(?:(?:it'?s|which is)\s+)?paid\s+(weekly|fortnightly)\b/.exec(rest)?.[1]
  if (paid && amount >= 600) return undefined
  const stated = before ?? paid
  const factor = periodIn(rest, true) ?? (stated ? periodIn(stated, true) : elsewhere ? periodIn(t, false) : undefined)
  // A bare small figure could be weekly or a slip, so it is not guessed at
  if (factor === undefined && amount < 150) return undefined
  const monthly = amount * (factor ?? 1)
  return monthly >= 50 && monthly <= 10000 ? Math.round(monthly) : undefined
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
    case 'study': {
      const study = readStudy(text)
      if (study === 'not_studying') return { study, ...insteadOfStudying(text) }
      return study ? { study } : {}
    }
    case 'partner_study': {
      const partner = readPartnerStudy(text)
      return partner ? { partner_study: partner } : {}
    }
    case 'rent_amount': {
      const rent = readRent(text)
      return rent ? { monthly_rent: rent } : {}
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
