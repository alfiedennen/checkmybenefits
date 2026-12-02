/**
 * Keyword matching that respects "no". Looking for "health condition" alone
 * recorded one for "No health conditions", and recommended disability benefits.
 */

const NEGATOR = String.raw`(?:\bno\b|\bnot\b|\bnever\b|\bwithout\b|\bnone\b|\bnor\b|\bneither\b|n't\b|\b(?:dont|doesnt|havent|hasnt|isnt|arent|aint)\b)`

/**
 * Words that may sit between the "no" and what it rules out. Anything else
 * breaks the link, so "I don't work because of my depression" still counts.
 */
const FILLER = String.raw`(?:a|an|any|the|of|have|has|had|having|got|currently|really|actually|ever|been|being|longer|am|is|are|registered|classed|as|diagnosed|with|health|long|term|serious|known|physical|mental|medical|other|condition|conditions|disability|disabilities|disabled|benefit|benefits|problem|problems|issue|issues|or|receive|receives|receiving|get|gets|getting|claim|claiming|on|use|uses|using|need|needs|take|taking)`

const NEGATED_BEFORE = new RegExp(`${NEGATOR}(?:[\\s-]+${FILLER})*[\\s-]*$`, 'i')

/** "no diabetes or epilepsy": the "no" carries across "or" to the next item. */
const OR_LINK = /^\s*,?\s*(?:or|nor)\s+(?:(?:a|an|any)\s+)?$/i

/** True if the pattern appears at least once without being ruled out. */
export function affirms(text: string, pattern: RegExp): boolean {
  const t = text.replace(/’/g, "'")
  const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`
  let negatedUpTo: number | undefined

  for (const match of t.matchAll(new RegExp(pattern.source, flags))) {
    const start = match.index
    const carried = negatedUpTo !== undefined && OR_LINK.test(t.slice(negatedUpTo, start))
    if (carried || NEGATED_BEFORE.test(t.slice(0, start))) {
      // Skip the rest of the word, so "disabilit|ies" links to what follows
      const rest = /^\w*/.exec(t.slice(start + match[0].length))![0]
      negatedUpTo = start + match[0].length + rest.length
      continue
    }
    return true
  }
  return false
}
