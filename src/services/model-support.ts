/**
 * The model sometimes fills in what it thinks is likely: a carer whose mother
 * lives with them was recorded as married and living with family. A fact only
 * the model found is kept where the person's own words support it.
 */
import type { PersonData } from '../types/person.ts'
import type { SituationId } from '../types/conversation.ts'
import { onlyAboutOthers } from './clauses.ts'
import { affirms } from './negation.ts'

const RELATIONSHIP: Record<NonNullable<PersonData['relationship_status']>, RegExp> = {
  couple_married: /\b(?:married|wife|husband|hubby|missus|spouse|wed)\b/i,
  couple_civil_partner: /\bcivil partner\w*/i,
  couple_cohabiting: /\b(?:partner|boyfriend|girlfriend|fella|bloke|fianc[eé]e?|other half|couple|living together|we live together)\b/i,
  single: /\b(?:single|lone (?:parent|mum|dad)|alone|on my own|by myself|just me|only me|no partner|not (?:married|with anyone))\b/i,
  separated: /\b(?:separat\w*|divorc\w*|split(?:ting)? up|broke up|breaking up|my ex|left (?:me|him|her)|(?:partner|wife|husband) (?:has )?(?:left|walked out|moved out)|abus\w*|fleeing|relationship (?:ended|broke))/i,
  widowed: /\b(?:widow\w*|died|passed away|passed (?:last|in)|death|funeral|bereave\w*|lost my (?:husband|wife|partner))\b/i,
}

const PARENT_HOME = String.raw`(?:my\s+)?(?:own\s+)?(?:mum|mom|mam|dad|parents?|folks|family|gran|nan|grandparents|brother|sister|in[\s-]laws)(?:'s|s'|s)?`

const TENURE: Record<NonNullable<PersonData['housing_tenure']>, RegExp> = {
  // "On my own" and "my own bills" say nothing about owning a home
  own_outright: /\b(?:outright|own(?:ed|s)?\s+(?:it\b|(?:our|the|my|this|a)\s+(?:own\s+)?(?:home|house|flat|bungalow|property))|paid off|no mortgage|mortgage[\s-]free|home ?owner)/i,
  mortgage: /\b(?:mortgage|buying (?:our|my|the|a) (?:house|home|flat))\b/i,
  rent_social: /\b(?:council(?!\s+tax)|housing association|social(?:ly)?[\s-]+(?:hous\w*|rent\w*|landlord|tenant))\b/i,
  rent_private: /\b(?:rent\w*|landlord|letting|tenant|tenancy|lodg\w*)\b/i,
  // "My mum lives with me" is the other way round, and is not this
  living_with_family: new RegExp(
    String.raw`\b(?:(?:liv\w*|stay\w*|mov\w*|back|kip\w*|crash\w*)\s+(?:back\s+)?(?:home\s+)?(?:at|with|in with)\s+${PARENT_HOME}|(?:at|in)\s+(?:my\s+)?(?:mum|mom|mam|dad|parents?|folks)(?:'s|s'|s)(?:\s+(?:house|home|place|flat|spare room))?(?!\s+(?:with me|doctor|work))\b|living at home)`,
    'i',
  ),
  homeless: /\b(?:homeless\w*|sofa\w*|couch|rough|on the streets?|no fixed|nowhere|hostel|shelter|refuge|temporary accommodation|evict\w*|(?:sleeping|living) in (?:my|a|the) (?:car|van)|b&b|bed and breakfast|(?:mate|friend)'?s)\b/i,
}

const plainly = (value: string) => value.replace(/’/g, "'")

export function supportsRelationship(value: PersonData['relationship_status'], text: string): boolean {
  const words = value ? RELATIONSHIP[value] : undefined
  if (!words) return false
  const t = plainly(text)
  return affirms(t, words) && !onlyAboutOthers(t, words, true)
}

export function supportsTenure(value: PersonData['housing_tenure'], text: string): boolean {
  const words = value ? TENURE[value] : undefined
  if (!words) return false
  // "No mortgage" is how someone says they own outright
  return value === 'own_outright' ? words.test(plainly(text)) : affirms(plainly(text), words)
}

/** Classifications that put a story on someone. The others only shape questions */
const SITUATION: Record<string, RegExp> = {
  child_struggling_school: /\b(?:autis\w*|adhd|ehcp|dyslex\w*|dysprax\w*|special (?:educational )?needs|additional (?:learning )?needs|learning (?:difficult\w*|disab\w*)|developmental|excluded|school (?:refus\w*|keeps|can't cope|problems)|(?:struggl\w*|trouble|problems?|behind) (?:at|with|in) school|struggling at nursery)\b/i,
  lost_job: /\b(?:redundan\w*|laid off|let (?:me )?go|(?:the )?sack(?:ed)?|signing on|(?:don't|do not|haven't got|have no) (?:have )?(?:a )?job|(?:job|role)(?:'s)? (?:has )?gone|(?:company|firm|factory|shop)(?:\s+\w+){0,4}?\s+(?:closed|shut|folded)|(?:can't|cannot|couldn't) (?:find|get) (?:\w+ ){0,2}?(?:job|work)|dismissed|lost (?:\w+\s){0,2}(?:job|work|role)|contract (?:has )?ended|unemployed|out of (?:work|a job)|no (?:work|job)|not working|job ?loss|find (?:\w+\s){0,2}(?:job|work|role)|looking for (?:\w+\s)?(?:job|work)|job ?seek\w*)\b/i,
  separation: /\b(?:separat\w*|divorc\w*|split\w*|broke up|breaking up|my ex|left|leaving|abus\w*|fleeing|moved out|relationship)\b/i,
  bereavement: /\b(?:died|dies|death|passed away|funeral|widow\w*|bereave\w*|lost (?:my|our) (?:husband|wife|partner|mum|mom|dad|mother|father|son|daughter|child|baby|brother|sister))\b/i,
  new_baby: /\b(?:bab(?:y|ies)|pregnan\w*|expecting|new\s*born|due in|birth|born|maternity|paternity|nursery|childcare|\d+\s*[-–]?\s*(?:months?|weeks?))\b/i,
}

export function supportedSituations(situations: SituationId[], text: string): SituationId[] {
  const t = plainly(text)
  return situations.filter((id) => {
    const words = SITUATION[id]
    if (!words) return true
    // Many ways of saying a job is gone are negative already: "I can't find work"
    if (id === 'lost_job') return words.test(t) && !/\b(?:not|never|haven't|hasn't) (?:been )?(?:lost|made redundant|sacked)/i.test(t)
    if (id === 'child_struggling_school' && /\bSEND\b/.test(t)) return true
    return affirms(t, words)
  })
}
