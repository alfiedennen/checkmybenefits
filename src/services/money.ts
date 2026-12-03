/**
 * What each amount in a message is. A figure may be pay, rent, savings, debt, a
 * benefit, something from the past or somebody else's money, and only the words
 * around it say which. Where they don't, nothing is recorded.
 */
import { clauses, type Clause } from './clauses.ts'

type Period = 'hour' | 'week' | 'month' | 'year'
type Label = 'pay' | 'housing' | 'debt' | 'savings' | 'benefit' | 'cost' | 'change'

interface Amount {
  value: number
  period?: Period
  label?: Label
  clause: Clause
}

const AMOUNT = /£\s?(\d+(?:\.\d+)?)(?:\s?(k|grand|thousand)\b)?|\b(\d+(?:\.\d+)?)\s?(k|grand|thousand|quid|pounds)\b/gi
const PERIODS: [Period, RegExp][] = [
  ['hour', /^[^£\d]{0,20}?(?:\b(?:an|a|per|each) hour\b|\/\s?h(?:ou)?r\b|\bhourly\b|\bph\b)/i],
  ['week', /^[^£\d]{0,20}?(?:\b(?:a|per|each|every) week\b|\/\s?w(?:ee)?k\b|\bweekly\b|\bpw\b)/i],
  ['month', /^[^£\d]{0,20}?(?:\b(?:a|per|each|every) month\b|\/\s?mo(?:nth)?\b|\bmonthly\b|\bpcm\b|\bpm\b)/i],
  ['year', /^[^£\d]{0,20}?(?:\b(?:a|per|each|every) year\b|\bannually\b|\bper annum\b|\bpa\b)/i],
]

export const PAST = /\b(?:used to|previously|formerly|(?:was|were|had been) (?:earning|making|getting|paying|renting|on)|had (?:a|our|my) mortgage|(?:sold|paid off) (?:a|our|my|the) \w*\s?mortgage|earned|my (?:old|previous|last) (?:job|salary|wage))\b/i

const WORDS: [Label, string][] = [
  ['debt', String.raw`owe[sd]?|owing|debts?|arrears|loans?|credit cards?|overdraft|behind (?:with|on)|repay\w*`],
  ['savings', String.raw`sav(?:ed|ings?)|in the bank|inheritance|isa`],
  ['benefit', String.raw`pip|dla|universal credit|uc|benefits?|allowance|pension credit|maintenance`],
  ['cost', String.raw`childcare|nursery|council tax|bills?|food|gas|electric\w*|car|van|phone`],
  ['housing', String.raw`rent\w*|mortgage|landlord|housing`],
  ['pay', String.raw`earn\w*|wages?|salary|income|paid|make|makes|making|pension|job|work\w*|hours?|take[\s-]?home`],
]
/** "Car mechanic", "nursery nurse", "housing officer": a job, not a cost */
const JOB_TITLE = /\bas an? (?:[\w-]+\s+){0,2}[\w-]+|\b(?:car|van|food|phone|gas|nursery|benefits?|housing|debt|savings)\s+(?:mechanic|driver|factory|engineer|nurse|adviser|advisor|officer|bank|shop|worker|assistant|manager|fitter|collector)\b/gi
const HOUSING = /\b(?:rent\w*|mortgage|landlord|housing(?!\s+(?:officer|manager|adviser|advisor|assistant|worker)))\b/i
/** A difference or a payment into something, not what comes in or goes on rent */
const CHANGE_BEFORE = /\b(?:dropped|reduced|cut|gone (?:up|down)|went (?:up|down)|increased|decreased|risen|rose|fallen|fell) by\s*$/i
const CHANGE_AFTER = /^\s*(?:(?:a|per|each) (?:week|month|year)\s*)?(?:less|more|extra|into|towards?)\b/i
const MY_SHARE = /\bmy (?:share|half|part|bit)\b/i
/** They pay half of a figure already given. Half the bills or the phone is not half the rent */
const PAYS_HALF = /\b(?:(?:i|we) (?:only )?pay half(?=\s*(?:$|[.,!;]|(?:of )?(?:it|that|the rent|the mortgage)\b))|(?:pay|paying|we're) half each|half each|(?:i|we) go halves)/i
const SPLIT = /\bsplit(?:s|ting)? (?:it|the rent|the mortgage|between|\w+ ways)\b/i

const UNIT = 'one|two|three|four|five|six|seven|eight|nine'
const TEEN = 'ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen'
const TY = 'twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety'
const NUMBERS = [...UNIT.split('|'), ...TEEN.split('|')]
const BELOW_100 = `(?:(?:${TY})(?:[\\s-]+(?:${UNIT}))?|${TEEN}|${UNIT})`
const COUPLE = '(?:a\\s+)?couple\\s+of'
// After the hundreds: "and fifteen", or "fifty" without the "and"
const REST = `(?:\\s+and\\s+${BELOW_100}|\\s+(?:(?:${TY})(?:[\\s-]+(?:${UNIT}))?|${TEEN}))?`
const HUNDRED = `(?:${COUPLE}|a|${UNIT})\\s+hundred${REST}`
const SMALL_HUNDRED = `(?:\\s+(?:and\\s+)?(?:${COUPLE}|a|${UNIT})\\s+hundred${REST}|\\s+and\\s+${BELOW_100})`
const SPELLED = new RegExp(
  [
    // "five hundred grand", "twenty thousand five hundred"
    `\\b(?:${HUNDRED}|${COUPLE}|${BELOW_100})\\s+(?:thousand|grand)\\b(?:${SMALL_HUNDRED})?`,
    `\\ba\\s+thousand\\b(?:${SMALL_HUNDRED})?`,
    // "12 thousand five hundred"
    `(?<![\\d.,])\\d{1,3}\\s+(?:thousand|grand)${SMALL_HUNDRED}`,
    `\\b${HUNDRED}\\b`,
  ].join('|'),
  'gi',
)

function valueOf(phrase: string): number {
  let total = 0
  let run = 0
  for (const word of phrase.toLowerCase().split(/[\s-]+/)) {
    if (word === 'hundred') run = (run || 1) * 100
    else if (word === 'thousand' || word === 'grand') {
      total += (run || 1) * 1000
      run = 0
    } else if (word === 'couple') run += 2
    else if (/^\d+$/.test(word)) run += Number(word)
    else if (NUMBERS.includes(word)) run += NUMBERS.indexOf(word) + 1
    else if (TY.split('|').includes(word)) run += (TY.split('|').indexOf(word) + 2) * 10
  }
  return total + run
}

/** "Two hundred and fifty pounds" is £250, and "one thousand five hundred" is £1,500 */
export function spelledNumbers(text: string): string {
  // Plain thousands ("eight thousand") are left for the readers that already know them
  return text.replace(SPELLED, (phrase) => (/hundred/i.test(phrase) ? String(valueOf(phrase)) : phrase))
}

/** "I get about £900": the figure is what they receive. Not "getting charged" or "I get it for" */
const THEY_RECEIVE = /(?:\b(?:i|we)(?:'m|'re| am| are)?|\band|[,;.]|^)\s*(?:(?:also|only|just|currently|now)\s+)?(?:get|gets|getting|receive|receives|receiving)(?:\s+(?:about|around|roughly|approximately|just|only|under|over))*\s*$/i

const NOT_EARNED = /\b(?:pip|dla|esa|jsa|allowance|payments?|credits?|benefits?|jobseekers?'?|disability living|maintenance)\b|\b(?:off|from)\s+(?:my|our)\s+(?:mum|mom|mam|dad|parents?|family|ex|son|daughter|brother|sister|gran|grandad|nan)\b/i

/** What the words just after, or else the nearest words before, say a figure is */
function labelOf(before: string, after: string): Label | undefined {
  if (CHANGE_BEFORE.test(before) || CHANGE_AFTER.test(after)) return 'change'
  const blank = (s: string) => s.replace(JOB_TITLE, (m) => ' '.repeat(m.length))
  const next = blank(after)
  for (const [label, words] of WORDS) {
    const linked = new RegExp(String.raw`^\s*(?:(?:(?:a|an|per|each|every) (?:week|month|year|hour)|weekly|monthly|pcm)\s*)?(?:(?:in|on|of|for|from)\s+)?(?:(?:my|the|a|an)\s+)?(?:\w+\s+)?(?:${words})\b`, 'i')
    if (linked.test(next)) return label
  }
  const said = before.replace(/’/g, "'")
  // Money from a benefit or from family is not pay, however its name is put
  if (THEY_RECEIVE.test(said) && NOT_EARNED.test(next)) return 'benefit'
  if (THEY_RECEIVE.test(said) && !/\b(?:rent|mortgage),?\s+(?:is\s+)?getting\b|,\s*getting\b/i.test(said)) return 'pay'
  const prior = blank(before)
  let nearest: { label: Label; end: number } | undefined
  for (const [label, words] of WORDS) {
    for (const m of prior.matchAll(new RegExp(String.raw`\b(?:${words})\b`, 'gi'))) {
      const end = m.index + m[0].length
      if (!nearest || end > nearest.end) nearest = { label, end }
    }
  }
  return nearest?.label
}

function amountsIn(clause: Clause): Amount[] {
  const text = clause.text
  const found = [...text.matchAll(AMOUNT)]
  return found.map((m, i) => {
    const scale = m[2] ?? m[4]
    const value = Number(m[1] ?? m[3]) * (scale && /^(?:k|grand|thousand)$/i.test(scale) ? 1000 : 1)
    const from = i === 0 ? 0 : found[i - 1].index + found[i - 1][0].length
    const before = text.slice(from, m.index)
    const after = text.slice(m.index + m[0].length, found[i + 1]?.index)
    let label = labelOf(before, after)
    // "Rent and bills come to £900", "rent including council tax is £750"
    if (label === 'cost' && HOUSING.test(text.slice(0, m.index))) label = 'housing'
    return { value, period: PERIODS.find(([, p]) => p.test(text.slice(m.index + m[0].length)))?.[0], label, clause }
  })
}

const isPast = (c: Clause) => PAST.test(c.text)
const couldBePay = (a: Amount) => !isPast(a.clause) && a.clause.who !== 'other' && (a.label === 'pay' || a.label === undefined)
// A year's figure is not a month's rent unless the words say it is rent
const couldBeHousing = (a: Amount) => !isPast(a.clause) && (a.label === 'housing' || (a.label === undefined && a.period !== 'year'))

export interface Money {
  /** Annual pay worked out from a weekly, monthly or hourly figure, or two partners' pay added up */
  income?: number
  /** Monthly housing cost worked out from a weekly figure, a half share or a changed rent */
  housing?: number
  /** Their share of the housing cost can't be worked out */
  unknownShare: boolean
  /** The message with everything that can't be current pay taken out */
  payText: string
  /** The message with everything that can't be a current housing cost taken out */
  housingText: string
  savingsText: string
  /** Figures that are not their current pay */
  notIncome: number[]
  notHousing: number[]
  notSavings: number[]
}

function annual(amount: Amount): number | undefined {
  if (amount.period === 'week') return Math.round(amount.value * 52)
  if (amount.period === 'month') return Math.round(amount.value * 12)
  if (amount.period !== 'hour') return amount.value
  const text = amount.clause.text
  // "20 to 30 hours" is not a number of hours
  if (/\d\s*(?:-|to|or)\s*\d+(?:\.\d+)?\s*hours?/i.test(text)) return undefined
  const hours = /(?<![\d.])(\d{1,2}(?:\.\d+)?)\s*(?:hours?|hrs?)\b/i.exec(text)
  return hours ? Math.round(amount.value * Number(hours[1]) * 52) : undefined
}

export function readMoney(message: string): Money {
  message = spelledNumbers(message)
    // One name for one benefit, which "and" would otherwise cut in two
    .replace(/\bemployment and support allowance\b/gi, 'ESA allowance')
  // "Rent and bills come to £900" is one figure for both
  const text = message.replace(/\brent and (?:the )?bills\b/gi, 'rent including bills')
  const all = clauses(text)
  const figures = all.flatMap(amountsIn)
  /** The message keeping only clauses where every figure passes */
  const keep = (wanted: (c: Clause) => boolean) => all.map((c) => (wanted(c) ? c.before + c.text : '. ')).join('')
  const only = (passes: (a: Amount) => boolean) => (c: Clause) => !isPast(c) && amountsIn(c).every(passes)

  const compared = figures.some((a) => a.label === 'change')
  const pay = figures.filter((a) => couldBePay(a) && (a.label === 'pay' || /\b(?:earn\w*|wages?|salary|income|paid|work\w*|job|pension)\b/i.test(a.clause.text)))
  let income: number | undefined
  if (!compared && pay.length === 1 && pay[0].period && pay[0].period !== 'year') income = annual(pay[0])
  if (!compared && pay.length === 2 && pay.filter((p) => p.clause.who === 'partner').length === 1) {
    const [first, second] = pay.map(annual)
    if (first !== undefined && second !== undefined) income = first + second
  }

  const whole = all.map((c) => c.before + c.text).join('')
  const aboutHousing = HOUSING.test(whole)
  const rent = aboutHousing ? figures.filter(couldBeHousing) : []
  const stated = MY_SHARE.test(whole)
  const half = !stated ? PAYS_HALF.exec(whole) : null
  // "I pay half of it" refers back to a total; "I pay half, which is £450" gives the share
  const halving = half !== null && /\d/.test(whole.slice(0, half.index))
  const unknownShare = aboutHousing && !stated && !half && SPLIT.test(whole)
  let housing: number | undefined
  if (rent.length === 1 && !compared) {
    const { value, period } = rent[0]
    const monthly = period === 'week' ? Math.round((value * 52) / 12) : period === 'year' ? Math.round(value / 12) : value
    const changed = figures.some((a) => isPast(a.clause)) && /\bnow\b/i.test(rent[0].clause.text)
    if (halving) housing = Math.round(monthly / 2)
    else if (period === 'week' || period === 'year' || changed) housing = monthly
  }

  const bare = text.trim().split(/\s+/).length <= 6

  return {
    income,
    housing,
    unknownShare,
    // A figure given by the week, month or hour must not be read again as a year's pay
    payText: keep(only((a) => couldBePay(a) && (!a.period || a.period === 'year'))),
    housingText: unknownShare || (!aboutHousing && !bare) ? '' : keep(only(couldBeHousing)),
    savingsText: keep((c) => !isPast(c) && amountsIn(c).every((a) => a.label !== 'debt')),
    notIncome: figures.filter((a) => !couldBePay(a)).map((a) => a.value),
    notHousing: figures.filter((a) => !couldBeHousing(a)).map((a) => a.value),
    notSavings: figures.filter((a) => a.label === 'debt').map((a) => a.value),
  }
}

/** Whether a figure is one of these, as given or turned into a month's or a year's worth */
export function isOneOf(value: number, figures: number[]): boolean {
  return figures.some((f) => [f, f * 12, f * 52].some((x) => Math.abs(x - value) < 1))
}
