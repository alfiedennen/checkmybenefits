/**
 * Work out which benefits someone says they ALREADY receive.
 *
 * Done in code rather than by the model: a false positive hides something the
 * person could claim, so this only counts a benefit when the wording clearly
 * says they get it. The app also asks directly before showing results.
 */

/** A claimable thing a person might already have. "council_tax_reduction" covers every nation's scheme. */
const BENEFIT_PATTERNS: Array<{ id: string; patterns: RegExp[] }> = [
  { id: 'universal_credit', patterns: [/\buniversal\s+credit\b/gi, /\bUC\b/g] },
  { id: 'pension_credit', patterns: [/\bpension\s+credit\b/gi] },
  { id: 'state_pension', patterns: [/\bstate\s+(?:retirement\s+)?pension\b(?!\s+(?:age|credit|forecast))/gi] },
  { id: 'new_style_esa', patterns: [/\bESA\b/g, /\bemployment\s+(?:and\s+)?support\s+allowance\b/gi] },
  { id: 'new_style_jsa', patterns: [/\bJSA\b/g, /\bjob\s?seeker'?s'?\s+allowance\b/gi] },
  { id: 'statutory_sick_pay', patterns: [/\b(?:statutory\s+)?sick\s+pay\b/gi, /\bSSP\b/g] },
  { id: 'statutory_maternity_pay', patterns: [/\b(?:statutory\s+)?maternity\s+pay\b/gi, /\bSMP\b/g] },
  { id: 'child_benefit', patterns: [/\bchild\s+benefit\b/gi] },
  { id: 'pip', patterns: [/\bPIP\b/g, /\bpersonal\s+independence\s+payment\b/gi] },
  { id: 'attendance_allowance', patterns: [/\battendance\s+allowance\b/gi] },
  { id: 'carers_allowance', patterns: [/\bcarer'?s?'?\s+allowance\b/gi] },
  { id: 'council_tax_reduction', patterns: [/\bcouncil\s+tax\s+(?:reduction|support|benefit)\b/gi] },
  { id: 'council_tax_single_person_discount', patterns: [/\bsingle\s+(?:person|occupancy|occupant)'?s?\s+(?:council\s+tax\s+)?discount\b/gi, /\b25%\s+(?:council\s+tax\s+)?discount\b/gi] },
  { id: 'housing_benefit_legacy', patterns: [/\bhousing\s+benefit\b/gi] },
  { id: 'warm_home_discount', patterns: [/\bwarm\s+home\s+discount\b/gi] },
  { id: 'free_school_meals', patterns: [/\bfree\s+school\s+meals\b/gi] },
  { id: 'dla_child', patterns: [/\bDLA\b/g, /\bdisability\s+living\s+allowance\b/gi] },
  { id: 'scottish_child_payment', patterns: [/\bscottish\s+child\s+payment\b/gi] },
  { id: 'adult_disability_payment', patterns: [/\badult\s+disability\s+payment\b/gi] },
  { id: 'social_tariff_broadband', patterns: [/\b(?:broadband\s+social\s+tariff|social\s+(?:broadband\s+)?tariff)\b/gi] },
]

/** Wording that means they receive it. */
const RECEIVING = /\b(?:on|get|gets|getting|got|receive|receives|receiving|claim|claims|claiming|claimed|have|having|receipt\s+of|income\s+is|from\s+(?:my|the)|only|just)\b/i

/** Wording that means they don't, or are only asking about it. */
const NOT_RECEIVING = /\b(?:not|never|no\s+longer|stopped|apply|applying|applied|can\s+i|could\s+i|should|want|like|need|waiting|refused|rejected|used\s+to|eligible|qualify|entitled|if|whether|how|about(?!\s+£?\d)|information|advice|question|lost)\b|n't\b|\bdont\b|\bcant\b/i

/** "No sick pay", or one they have yet to get */
const NONE_OF_IT = /\b(?:no|zero|without(?:\s+any)?)\s+(?:\w+ly\s+)?$|\bwhen\s+(?:do|does|can|will)\b|\bwill\s+(?:i\s+)?(?:get|receive|be\s+getting|start)\b/i

const SOMEONE_ELSE = /\b(?:my|our)\s+(?:mum|mom|dad|mother|father|parents?|son|daughter|child|kid|partner|wife|husband|brother|sister|friend|flatmate)\b|\b(?:he|she|they)\b/i

/**
 * Benefits the text says the person already receives.
 *
 * `answeringDirectly` is used for the reply to "are you already getting any
 * benefits?", where simply naming a benefit means yes.
 */
export function extractClaimedBenefits(text: string, answeringDirectly = false): string[] {
  const found = new Set<string>()
  // The comma in "£11,000" does not end a clause
  const sentences = text.replace(/(\d),(?=\d{3}\b)/g, '$1').split(/[.!?;\n]|\bbut\b/i)

  for (const sentence of sentences) {
    for (const { id, patterns } of BENEFIT_PATTERNS) {
      for (const pattern of patterns) {
        for (const match of sentence.matchAll(pattern)) {
          const before = sentence.slice(0, match.index)
          // The words since the last comma, or since they began again with "and I",
          // are the ones that govern this mention
          const clause = before.split(/,|\b(?:and|so)\s+(?=(?:now\s+)?(?:i|we)\b)/i).pop() ?? ''
          if (SOMEONE_ELSE.test(clause) || NOT_RECEIVING.test(clause) || NONE_OF_IT.test(clause)) continue
          if (!answeringDirectly && !RECEIVING.test(clause)) continue
          found.add(id)
        }
      }
    }
    // In a direct answer, plain "council tax" ("PIP and council tax") means the reduction
    if (
      answeringDirectly &&
      !found.has('council_tax_reduction') &&
      !found.has('council_tax_single_person_discount') &&
      /\bcouncil\s+tax\b/i.test(sentence) &&
      !NOT_RECEIVING.test(sentence)
    ) {
      found.add('council_tax_reduction')
    }
  }

  return [...found]
}

export function mergeClaimedBenefits(...lists: Array<string[] | undefined>): string[] | undefined {
  const merged = [...new Set(lists.flatMap((l) => l ?? []))]
  return merged.length > 0 ? merged : undefined
}
