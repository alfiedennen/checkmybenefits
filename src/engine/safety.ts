/**
 * What to say first when someone tells us they are in danger or in crisis.
 *
 * This is decided here, in code, and the words are fixed: a person who says they
 * want to die must never be answered with the next question on the list, and must
 * never depend on what a language model happens to reply.
 */
import { linesFor, type Nation, type ShownLine } from './helplines.ts'

export type Risk = 'suicide' | 'abuse' | 'hunger' | 'roofless'

export interface SafetyNote {
  risk: Risk
  lead: string
  lines: ShownLine[]
  /** Said after the lines */
  after?: string
}

const WORDS: Record<Risk, RegExp> = {
  suicide: /\b(?:suicid\w*|kill(?:ing)? myself|end(?:ing)? (?:my (?:own )?life|it all)|tak(?:e|ing) my (?:own )?life|want(?:ed)? to die|wish i (?:was|were) dead|better off (?:dead|without me)|(?:do not|don't|dont) want to (?:be here|be alive|live|go on|carry on|wake up)|(?:can't|cannot|cant) (?:go on|carry on|do this any ?more)|no (?:point|reason) (?:in )?(?:living|going on|carrying on)|(?:do not|don't|dont) see (?:the|any) point in (?:anything|living|going on|carrying on)|self[\s-]?harm\w*|hurt(?:ing)? myself|harm(?:ing)? myself)\b/i,
  abuse: /\b(?:(?:hits?|beats?|punch(?:es|ed)?|kicks?|strangl\w+|chok(?:es|ed)|hurts?|attack(?:s|ed)?|rap(?:es|ed)) me|domestic (?:abuse|violence)|(?:abusive|violent|controlling) (?:partner|husband|wife|boyfriend|girlfriend|ex|relationship|marriage)|(?:partner|husband|wife|boyfriend|girlfriend|ex)\b[^.!?]{0,30}\b(?:is|was|gets?|got) (?:abusive|violent|controlling)|(?:scared|afraid|frightened|terrified) of (?:my (?:partner|husband|wife|boyfriend|girlfriend|ex)|him|her)|controls? (?:all )?(?:my|the|our) (?:money|bank|phone|benefits)|(?:won't|will not|wont|doesn't|does not) let me (?:leave|go out|out|see|have|work)|threaten(?:s|ed|ing)? (?:me|to (?:kill|hurt))|flee(?:ing)?\b[^.!?]{0,30}\b(?:partner|husband|wife|boyfriend|girlfriend|ex|abuse|violence)|coercive control)\b/i,
  hunger: /\b(?:no food|nothing to eat|(?:can't|cannot|cant) (?:afford (?:to eat|food|to feed)|feed)|(?:haven't|have not|havent|hasn't|has not|not) eaten|no money (?:for|to buy) food|going hungry|(?:kids?|children|child|baby|we|i) (?:are|is|am|'re|'m)? ?(?:hungry|starving)|food ?banks?|no (?:gas|electric|electricity|heating) (?:and|or) no money|no money (?:left|until))\b/i,
  roofless: /\b(?:sleeping (?:rough|in (?:my|the|a) (?:car|van|tent)|on the streets?|outside)|nowhere to (?:go|sleep|stay|live)|no ?where (?:safe )?to (?:sleep|stay)|on the streets?|(?:kicked|thrown|chucked) out|been made homeless|(?:evicted|homeless) (?:today|tonight|tomorrow|this week)|(?:being|getting) evicted (?:today|tomorrow|this week)|sofa[\s-]?surfing)\b/i,
}

/** "I'm not suicidal" and "I've never been hit" are not disclosures */
const DENIED = /\b(?:not|never|no longer|isn't|wasn't|aren't|don't have|no thoughts of)\b[^.!?]{0,25}$/i

/** The crises a message tells us about */
export function risksIn(raw: string): Risk[] {
  const text = raw.replace(/’/g, "'")
  return (Object.keys(WORDS) as Risk[]).filter((risk) => {
    const found = text.match(WORDS[risk])
    if (!found || found.index === undefined) return false
    // Their own refusals to live ("don't want to go on") carry the negative themselves
    return risk === 'suicide' && /\b(?:do not|don't|dont|can't|cannot|cant|no)\b/i.test(found[0]) ? true : !DENIED.test(text.slice(0, found.index))
  })
}

const LINES: Record<Risk, string[]> = {
  suicide: ['emergency', 'samaritans', 'shout', 'lifeline_ni'],
  abuse: ['emergency', 'abuse_england', 'abuse_wales', 'abuse_scotland', 'abuse_ni', 'mens_advice'],
  hunger: ['hardship', 'daf_wales', 'welfare_fund_scotland', 'discretionary_ni'],
  roofless: ['shelter_england', 'shelter_cymru', 'shelter_scotland', 'housing_ni'],
}

function lead(risk: Risk, nation?: Nation): string {
  switch (risk) {
    case 'suicide':
      return 'I am so sorry you are feeling like this. You do not have to cope with it alone. These people will listen:'
    case 'abuse':
      return 'I am sorry this is happening to you. You deserve to be safe. These helplines are confidential and can help you work out what to do:'
    case 'hunger':
      return 'I am sorry things are this hard. You can get emergency help with food and money now, without waiting for a benefit claim:'
    case 'roofless': {
      const who = nation === 'northern_ireland' ? 'the Housing Executive has' : nation ? 'your council has' : 'your council (in Northern Ireland, the Housing Executive) has'
      return `I am sorry you are in this position. If you have nowhere safe to stay, ${who} a duty to help. Contact them today and say you are homeless. These can also help:`
    }
  }
}

const AFTER: Partial<Record<Risk, string>> = {
  abuse: 'If someone else uses this phone or computer, this site may show in the browser history. Nothing you type here is saved on the device.',
  hunger: 'Your council may also give emergency help. Your results will list what applies to you.',
}

/** What to show for each crisis, with the lines that serve where they live */
export function safetyNotes(risks: Risk[], nation?: Nation): SafetyNote[] {
  return risks.map((risk) => ({ risk, lead: lead(risk, nation), lines: linesFor(LINES[risk], nation), after: AFTER[risk] }))
}
