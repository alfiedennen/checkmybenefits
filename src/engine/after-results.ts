/**
 * Questions people ask once they have their results.
 *
 * The ones that can cost someone money or their right to stay get a fixed answer
 * written here, not whatever a language model replies. A "what if" never changes
 * the results: only what has happened does.
 */
import { mentionsStatus } from './cautions.ts'

export type AdviceTopic = 'status' | 'giving_away' | 'moving_to_uc' | 'partner' | 'leaving_work' | 'how_much'

/** "If I…", "should I…": asking about something that has not happened */
const HYPOTHETICAL = /\b(?:what if|what happens if|if (?:i|we|my|he|she|they)\b|should (?:i|we)\b|would (?:i|we|it)\b|suppose|supposing|thinking (?:of|about)|is it worth)\b/i

export const isHypothetical = (text: string): boolean => HYPOTHETICAL.test(text.replace(/’/g, "'"))
export const isQuestion = (text: string): boolean => /\?\s*$/.test(text.trim()) || /^\s*(?:can|could|will|would|should|do|does|is|are|am|how|what|when|why|where|who)\b/i.test(text)

const GIVING_AWAY = /\b(?:giv(?:e|ing)|gift(?:ing)?|transfer(?:ring)?|sign(?:ing)? over|hid(?:e|ing)|mov(?:e|ing)|put(?:ting)?)\b[^.?!]{0,60}\b(?:savings|money|cash|house|home|inheritance|redundancy|it|£\s?\d[\d,]*)\b[^.?!]{0,40}\b(?:to|in(?:to)?)\b[^.?!]{0,30}\b(?:son|daughter|kids?|children|family|mum|dad|brother|sister|friend|partner|someone|names?)\b|\b(?:get(?:ting)? rid of|spend(?:ing)? (?:all )?(?:my|our|the)) (?:savings|money)\b/i
const PARTNER = /\b(?:boyfriend|girlfriend|partner|fella|bloke)\b[^.?!]{0,60}\b(?:stay(?:s|ing)? (?:over|at|here|with)|mov(?:e|es|ed|ing) in|sleeps? (?:over|here)|lives? with me)\b/i
const LEAVING_WORK = /\b(?:leav(?:e|ing)|quit(?:ting)?|resign\w*|giv(?:e|ing) up|pack(?:ing)? in|hand(?:ing)? in my notice)\b[^.?!]{0,30}\b(?:job|work|notice)\b|\b(?:cut|reduc|drop)(?:e|ting|ing|ping)? (?:my |our )?hours\b/i
/** Someone on a benefit Universal Credit replaces, asking about Universal Credit */
const OLDER_BENEFIT = /\b(?:esa|employment and support allowance|jsa|jobseeker'?s allowance|income support|housing benefit|(?:working|child) tax credits?|tax credits?)\b/i
const UNIVERSAL_CREDIT = /\b(?:universal credit|uc)\b/i
const HOW_MUCH = /\bhow much\b[^.?!]{0,60}\b(?:will|would|do|can|could|should|am|are) (?:i|we)\b/i

/** The fixed answer a message after results calls for, if any */
export function adviceTopic(raw: string): AdviceTopic | undefined {
  const text = raw.replace(/’/g, "'")
  const asking = isQuestion(text) || isHypothetical(text)
  if (mentionsStatus(text)) return 'status'
  if (GIVING_AWAY.test(text) && asking) return 'giving_away'
  if (OLDER_BENEFIT.test(text) && UNIVERSAL_CREDIT.test(text) && asking) return 'moving_to_uc'
  if (PARTNER.test(text)) return 'partner'
  if (LEAVING_WORK.test(text) && asking) return 'leaving_work'
  if (HOW_MUCH.test(text)) return 'how_much'
  return undefined
}

export const ANSWERS: Record<AdviceTopic, string> = {
  status:
    'Your immigration status can limit what you are allowed to claim. If your visa says "no recourse to public funds", claiming benefits such as Universal Credit, Child Benefit or help with housing can break its conditions and affect later applications. Benefits earned through National Insurance, such as New Style Jobseeker\'s Allowance, Statutory Sick Pay and Maternity Allowance, do not count as public funds. Please get immigration advice before you claim anything. I have marked the results that count as public funds.',
  giving_away:
    'If you give money away, or spend it, in order to get benefits, the benefits office can treat you as still having it. This is called deprivation of capital. Your claim can be refused, or you can be asked to pay money back. Please get advice before you move any money.',
  moving_to_uc:
    'Claiming Universal Credit ends Housing Benefit, income-related ESA, income-based JSA, Income Support and tax credits, and you cannot go back to them. Some people get less on Universal Credit, and some get more. Unless you have had a letter telling you to move to Universal Credit, please get advice before you claim.',
  partner:
    'You have to tell the office that pays your benefit when your circumstances change, and that includes a partner moving in. Whether you count as a couple depends on several things, such as sharing a home and money, not only on how many nights someone stays. If you are paid too much because a change was not reported, you have to pay it back and may get a penalty. An adviser can tell you where you stand.',
  leaving_work:
    'If you leave a job or cut your hours without a good reason, Universal Credit or Jobseeker\'s Allowance can be reduced or stopped for a time. This is called a sanction. Please get advice before you decide.',
  how_much:
    'The figures in your results are estimates. The exact amount is only worked out when you claim. For a fuller calculation, use one of the independent calculators listed under your results, or ask an adviser.',
}

/** In reply to a "what if" */
export const WHAT_IF = 'I can only check what applies to you now, so I have not changed your results. If something has actually changed for you, tell me that on its own.'
/** Added when their message changed the results but also asked something */
export const OWN_CASE = 'I cannot answer questions about your own case here.'
