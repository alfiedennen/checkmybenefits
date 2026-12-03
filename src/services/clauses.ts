/**
 * Whose fact is it? "My brother lost his job" and "my friend is pregnant" say
 * nothing about the person asking. Messages are read a clause at a time, and a
 * clause belongs to the person, their partner, or someone else.
 */

export type Who = 'self' | 'partner' | 'other'

export interface Clause {
  text: string
  /** What separated it from the clause before */
  before: string
  who: Who
}

const OTHERS = 'brother|sister|friend|mate|mum|mom|mam|dad|mother|father|parents?|gran|grandad|grandma|grandpa|nan|son|daughter|child|children|kids?|eldest|youngest|flatmate|housemate|lodger|neighbour|aunt|uncle|cousin|niece|nephew|grandson|granddaughter|ex'
const PARTNERS = 'partner|wife|husband|boyfriend|girlfriend|fianc[eé]e?|other half'
const LEAD = String.raw`^\s*(?:(?:also|now|then|though|unfortunately|well|actually|because|while|whilst|when|since)\s+)*`
const THIRD = new RegExp(`${LEAD}(?:my|our)\\s+(?:[\\w-]+\\s+){0,2}?(${OTHERS}|${PARTNERS})\\b`, 'i')
const PRONOUN = new RegExp(`${LEAD}(?:he|she|they)(?:'s|'re|'ve)?\\b`, 'i')
const SELF = /\bi\b|\bi'(?:m|ve|d|ll)\b|^\s*(?:me|we|we're|we've)\b|\bmy (?:job|work|own|wages?|salary|income)\b/i
/** After a comma, only words that cannot follow a missing "I" carry on about someone else */
const CARRIES_ON = /^\s*(?:(?:also|now|currently|then)\s+)?(?:has|is|gets|works|earns|makes|suffers|needs|receives|claims|who|lives)\b/i
/** After "and" the subject is the one before: "lost his job and was signed off" */
const AND_CARRIES_ON = /^\s*(?:(?:also|now|currently|then)\s+)?(?:has|is|was|gets|works|earns|makes|lost|got|can't|cannot|suffers|needs|receives|claims|signed|been|who|moved|lives|moving)\b/i

export function normalise(text: string): string {
  return text.replace(/’/g, "'").replace(/(\d),(?=\d{3}\b)/g, '$1')
}

export function clauses(text: string): Clause[] {
  const parts = normalise(text).split(/([.!?;]+(?=\s|$)|,|\bbut\b|\band\b|\bso\b|\bbecause\b|\s+(?=i(?:'m|'ve|'d|'ll)?\s))/i)
  const result: Clause[] = []
  let who: Who = 'self'
  for (let i = 0; i < parts.length; i += 2) {
    const clause = parts[i]
    const before = parts[i - 1] ?? ''
    if (/[.!?;]/.test(before)) who = 'self'
    const third = THIRD.exec(clause)
    if (third) who = /\bex\b/i.test(third[0]) || !new RegExp(`^(?:${PARTNERS})$`, 'i').test(third[1]) ? 'other' : 'partner'
    // "She earns 12 grand" with nobody named is most likely a partner
    else if (PRONOUN.test(clause)) who = who === 'self' ? 'partner' : who
    else if (SELF.test(clause) || !(/^and$/i.test(before) ? AND_CARRIES_ON : CARRIES_ON).test(clause)) who = 'self'
    result.push({ text: clause, before, who })
  }
  return result
}

/** The message with the clauses we don't want taken out */
export function keepClauses(text: string, wanted: (clause: Clause) => boolean): string {
  return clauses(text)
    .map((c) => (wanted(c) ? c.before + c.text : '. '))
    .join('')
}

/** What the person says about themselves, optionally with what they say about their partner */
export function ownWords(text: string, withPartner = false): string {
  return keepClauses(text, (c) => c.who === 'self' || (withPartner && c.who === 'partner'))
}

/** True where something is mentioned, but only about other people */
export function onlyAboutOthers(text: string, pattern: RegExp, withPartner = false): boolean {
  const plain = new RegExp(pattern.source, pattern.flags.replace('g', ''))
  return plain.test(normalise(text)) && !plain.test(ownWords(text, withPartner))
}
