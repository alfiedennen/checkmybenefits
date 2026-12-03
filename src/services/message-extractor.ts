import { affirms } from './negation.ts'
import { normalise, ownWords, keepClauses } from './clauses.ts'
import { readMoney } from './money.ts'
import { saysStudying, extractStudy, extractPartnerStudy } from './study-text.ts'
import type { PersonData, ChildData, CaredForPerson, IncomeBand } from '../types/person.ts'

/**
 * Deterministic code-based extraction from user message text.
 * Catches fields that the LLM may skip. Used as a fallback layer —
 * model-extracted values always take precedence.
 */
export function extractFromMessage(text: string): Partial<PersonData> {
  const result: Partial<PersonData> = {}

  // Order matters: some extractions inform others
  const postcode = extractPostcode(text)
  if (postcode) result.postcode = postcode

  const age = extractAge(text)
  if (age !== undefined) result.age = age

  const money = readMoney(text)
  const income = money.income ?? extractIncome(money.payText)
  if (income !== undefined) {
    result.gross_annual_income = income
    result.income_band = deriveBand(income)
  }

  const housingCost = money.housing ?? extractHousingCost(money.housingText)
  if (housingCost !== undefined) result.monthly_housing_cost = housingCost

  // Their own rent, as their share where code has worked that out
  const rent = money.unknownShare ? undefined : extractRent(text)
  if (rent !== undefined) result.monthly_rent = money.housing ?? rent

  const savings = extractSavings(money.savingsText)
  // What they say about themselves, and about their household
  const own = ownWords(text)
  const ownOrPartner = ownWords(text, true)
  if (savings !== undefined) result.household_capital = savings

  const relationship = extractRelationship(text)
  if (relationship) result.relationship_status = relationship

  const housing = extractHousingTenure(keepClauses(text, (c) => !GONE_HOME.test(c.text)))
  if (housing) result.housing_tenure = housing

  const employment = extractEmployment(own)
  // Whose studying it is needs the whole message: "My niece, a student, lives with me"
  if (employment && (employment.status !== 'student' || saysStudying(text))) {
    result.employment_status = employment.status
    if (employment.recentlyRedundant) result.recently_redundant = true
  }

  const nation = extractHomeNation(own)
  if (nation) result.nation = nation

  const study = extractStudy(text)
  if (study) result.study = study

  const partnerStudy = extractPartnerStudy(text)
  if (partnerStudy) result.partner_study = partnerStudy

  const pregnancy = extractPregnancy(ownOrPartner)
  if (pregnancy) {
    result.is_pregnant = pregnancy.isPregnant || undefined
    result.expecting_first_child = pregnancy.firstChild || undefined
  }

  const children = extractChildren(text)
  if (children.length > 0) result.children = children

  const caredFor = extractCaredForPerson(text)
  if (caredFor) result.cared_for_person = caredFor

  const carer = extractCarer(text)
  if (carer) {
    result.is_carer = true
    if (carer.hoursPerWeek !== undefined) result.carer_hours_per_week = carer.hoursPerWeek
  }

  if (extractDisabilityOrHealthCondition(own)) {
    result.has_disability_or_health_condition = true
  }

  if (extractMobilityDifficulty(text)) {
    result.mobility_difficulty = true
  }

  if (extractNeedsHelpDailyLiving(text)) {
    result.needs_help_with_daily_living = true
  }

  const bereavement = extractBereavement(text)
  if (bereavement) {
    result.is_bereaved = true
    if (bereavement.relationship) result.deceased_relationship = bereavement.relationship
    const since = monthsSinceDeath(text)
    if (since !== undefined) result.months_since_bereavement = since
    // "My wife passed away" mentions a wife, but not a living one
    if (bereavement.widowed && !/\b(?:re-?married|new (?:partner|husband|wife)|(?:partner|husband|wife) and i)\b/i.test(text)) {
      result.relationship_status = 'widowed'
    }
  }

  const disabilityBenefit = extractDisabilityBenefitReceived(text)
  if (disabilityBenefit) {
    result.disability_benefit_received = disabilityBenefit
  }

  if (extractMedicalExemption(own)) {
    result.has_medical_exemption = true
  }

  if (extractWaterMeter(text)) {
    result.on_water_meter = true
  }

  const ucMonths = extractMonthsOnUC(text)
  if (ucMonths !== undefined) {
    result.months_on_uc = ucMonths
  }

  return result
}

/**
 * Merge model-extracted data with code-extracted data.
 * Model values always win. Code only fills gaps.
 */
export function mergeExtraction(
  modelData: Partial<PersonData> | undefined,
  codeData: Partial<PersonData>,
): Partial<PersonData> {
  const merged = mergeSources(modelData, codeData)
  // Whenever there is an amount, the band follows from it: the model has filed
  // £28,000 as "under £25,000"
  if (merged.gross_annual_income === undefined) return merged
  return { ...merged, income_band: deriveBand(merged.gross_annual_income) }
}

function mergeSources(
  modelData: Partial<PersonData> | undefined,
  codeData: Partial<PersonData>,
): Partial<PersonData> {
  if (!modelData || Object.keys(modelData).length === 0) {
    return codeData
  }
  if (Object.keys(codeData).length === 0) {
    return modelData
  }

  const merged: Partial<PersonData> = { ...codeData }

  // Model values override code values
  for (const [key, value] of Object.entries(modelData)) {
    if (value !== undefined && value !== null) {
      // Special handling for children: only override if model has a non-empty array
      if (key === 'children') {
        const modelChildren = value as ChildData[]
        if (modelChildren.length > 0) {
          (merged as Record<string, unknown>)[key] = value
        }
        continue
      }
      (merged as Record<string, unknown>)[key] = value
    }
  }

  return merged
}

// ── Individual extractors ─────────────────────────────

const HOME_CITIES: Array<[NonNullable<PersonData['nation']>, string]> = [
  ['wales', 'wales|cardiff|swansea|wrexham'],
  ['scotland', 'scotland|glasgow|edinburgh|aberdeen|dundee|inverness'],
  ['northern_ireland', 'northern ireland|belfast|derry|londonderry'],
]

/** Somewhere they have left, don't live, or only work */
const NOT_HOME = /\bused\s+to\b|\bany\s?more\b|\bpreviously\b|(?:\bnot|n't|\bnever)\s+(?:\w+\s+)?(?:live|living|rent\w*|based|in)\b/i

/** Where they say they live. A postcode, once given, has the last word */
function extractHomeNation(text: string): PersonData['nation'] | undefined {
  const sentences = text.replace(/’/g, "'").split(/[.!?;]+/).filter((s) => !NOT_HOME.test(s))
  const found = HOME_CITIES.filter(([, places]) => {
    const home = new RegExp(
      `\\b(?:i|we)(?:'m|'re| am| are)?\\b(?:(?!\\bbut\\b|\\bengland\\b).){0,60}?\\b(?:live|living|rent\\w*|based|flat|house|home)\\b(?:(?!\\bwork|\\bbut\\b|\\bengland\\b).){0,60}?\\bin\\s+(?:${places})\\b(?!\\s+(?:hill|road|street)\\b|\\s*,\\s*(?:essex|england))`,
      'i',
    )
    return sentences.some((s) => home.test(s))
  })
  return found.length === 1 ? found[0][0] : undefined
}

function extractPostcode(text: string): string | undefined {
  const match = text.match(/\b([A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2})\b/i)
  return match ? match[1].toUpperCase().replace(/\s+/, ' ') : undefined
}

function extractAge(text: string): number | undefined {
  // "I'm 34" / "I am 42" / "aged 34"
  const numericPatterns = [
    /(?:I'm|I am|i'm|i am)\s+(\d{1,3})\b/,
    /\b(\d{1,3})\s+years?\s+old\b/i,
    /\baged?\s+(\d{1,3})\b/i,
    // "CTO level software engineer, 52, living in Bath"
    /(?:^|[.!?]\s+)[^.!?]*\b(?:i'm|i am)\b[^.!?0-9£]{0,60},\s*(\d{2})\s*,/i,
  ]
  for (const p of numericPatterns) {
    const match = text.match(p)
    if (match) {
      const age = parseInt(match[1], 10)
      // Sanity check: must be plausible person age, not a child's age in context
      if (age >= 16 && age <= 110) return age
    }
  }

  const lower = text.toLowerCase()

  // Decade ranges: "in my seventies" → 75 (midpoint), "early" → low, "late" → high
  const decadePatterns: Array<[RegExp, number]> = [
    [/\bin\s+(?:my|his|her|their)\s+late\s+sixties\b/, 67],
    [/\bin\s+(?:my|his|her|their)\s+early\s+sixties\b/, 62],
    [/\bin\s+(?:my|his|her|their)\s+sixties\b/, 65],
    [/\bin\s+(?:my|his|her|their)\s+late\s+seventies\b/, 77],
    [/\bin\s+(?:my|his|her|their)\s+early\s+seventies\b/, 72],
    [/\bin\s+(?:my|his|her|their)\s+seventies\b/, 75],
    [/\bin\s+(?:my|his|her|their)\s+late\s+eighties\b/, 87],
    [/\bin\s+(?:my|his|her|their)\s+early\s+eighties\b/, 82],
    [/\bin\s+(?:my|his|her|their)\s+eighties\b/, 85],
    [/\bin\s+(?:my|his|her|their)\s+late\s+nineties\b/, 97],
    [/\bin\s+(?:my|his|her|their)\s+early\s+nineties\b/, 92],
    [/\bin\s+(?:my|his|her|their)\s+nineties\b/, 95],
  ]
  for (const [p, age] of decadePatterns) {
    if (p.test(lower)) return age
  }

  // Qualitative age: "old" / "elderly" / "pensioner" / "OAP" → 70
  if (/\b(?:i'?m|i\s+am)\s+(?:old|elderly)\b/.test(lower)) return 70
  if (/\b(?:elderly|pensioner|oap)\b/.test(lower) && /\b(?:i'?m|i\s+am|i\b)\b/.test(lower)) return 70

  return undefined
}

/** "Nothing" on its own, or said of what they earn. Not "nothing from him" or "nothing else" */
const NIL_INCOME = /\bnothing coming in\b|\b(?:wages?|salary) (?:is|are) (?:now )?(?:nothing|zero)\b|^\s*i (?:have|get|earn) nothing\b(?!\s+(?:from|else|to|but))|^\s*(?:(?:currently|absolutely|literally|just)\s+)?(?:nothing|none|zero|nil|£?0)(?=\s*(?:$|[,.!]|at (?:all|the moment|present)\b|right now\b|currently\b|since\b|income\b|coming in\b|i\b|i'))|\b(?:no|zero|0)\s+income\b|\b(?:earn\w*|income(?:\s+is)?|get(?:ting)?|make|making|paid)\s+(?:(?:absolutely|about|literally)\s+)?(?:nothing|zero|£0)\b(?!\s+(?:from|else|for|but|extra|more|back|towards?))/

function extractIncome(text: string): number | undefined {
  // Zero / no income: "none", "nothing", "no income", "£0", "zero"
  const lower = normalise(text).toLowerCase()
  if (NIL_INCOME.test(lower)) return 0

  // "earning about £12,000" / "earns £12k" / "income of £25,000"
  const annualPatterns = [
    /(?:earn|earning|earns|income|salary)\s*(?:of|is|about|around|roughly)?\s*£([\d,]+)/i,
    /£([\d,]+)\s*(?:a\s*year|per\s*annum|annually|pa)\b/i,
  ]
  for (const p of annualPatterns) {
    const match = text.match(p)
    if (match) {
      const amount = parseAmount(match[1])
      if (amount && amount >= 100) return amount // Avoid matching tiny numbers
    }
  }

  // "about 12 grand" / "twelve grand" / "30k" / "£45k"
  const informalPatterns = [
    /(?:about|around|roughly|earning|earns?)\s*(?:£)?([\d,]+)\s*(?:grand|k)\b/i,
    /£([\d,]+)\s*k\b/i,
  ]
  for (const p of informalPatterns) {
    const match = text.match(p)
    if (match) {
      const amount = parseAmount(match[1])
      if (amount) return amount * 1000
    }
  }

  // "twelve grand" / "twelve thousand" / "eight thousand a year"
  const wordPatterns: Array<[RegExp, number]> = [
    [/\b(?:about|around|roughly)?\s*five\s*(?:grand|thousand)\b/i, 5000],
    [/\b(?:about|around|roughly)?\s*six\s*(?:grand|thousand)\b/i, 6000],
    [/\b(?:about|around|roughly)?\s*seven\s*(?:grand|thousand)\b/i, 7000],
    [/\b(?:about|around|roughly)?\s*eight\s*(?:grand|thousand)\b/i, 8000],
    [/\b(?:about|around|roughly)?\s*nine\s*(?:grand|thousand)\b/i, 9000],
    [/\b(?:about|around|roughly)?\s*ten\s*(?:grand|thousand)\b/i, 10000],
    [/\b(?:about|around|roughly)?\s*eleven\s*(?:grand|thousand)\b/i, 11000],
    [/\b(?:about|around|roughly)?\s*twelve\s*(?:grand|thousand)\b/i, 12000],
    [/\b(?:about|around|roughly)?\s*thirteen\s*(?:grand|thousand)\b/i, 13000],
    [/\b(?:about|around|roughly)?\s*fourteen\s*(?:grand|thousand)\b/i, 14000],
    [/\b(?:about|around|roughly)?\s*fifteen\s*(?:grand|thousand)\b/i, 15000],
    [/\b(?:about|around|roughly)?\s*sixteen\s*(?:grand|thousand)\b/i, 16000],
    [/\b(?:about|around|roughly)?\s*seventeen\s*(?:grand|thousand)\b/i, 17000],
    [/\b(?:about|around|roughly)?\s*eighteen\s*(?:grand|thousand)\b/i, 18000],
    [/\b(?:about|around|roughly)?\s*nineteen\s*(?:grand|thousand)\b/i, 19000],
    [/\b(?:about|around|roughly)?\s*twenty\s*(?:grand|thousand)\b/i, 20000],
    [/\b(?:about|around|roughly)?\s*twenty[\s-]*five\s*(?:grand|thousand)\b/i, 25000],
    [/\b(?:about|around|roughly)?\s*thirty\s*(?:grand|thousand)\b/i, 30000],
    [/\b(?:about|around|roughly)?\s*thirty[\s-]*five\s*(?:grand|thousand)\b/i, 35000],
    [/\b(?:about|around|roughly)?\s*forty\s*(?:grand|thousand)\b/i, 40000],
    [/\b(?:about|around|roughly)?\s*forty[\s-]*five\s*(?:grand|thousand)\b/i, 45000],
    [/\b(?:about|around|roughly)?\s*fifty\s*(?:grand|thousand)\b/i, 50000],
  ]
  for (const [p, val] of wordPatterns) {
    if (p.test(text)) return val
  }

  // "about £11,000" / "around £14,000" / "roughly £9,000" (standalone with qualifier)
  const standaloneQualifiedMatch = text.match(
    /(?:about|around|roughly|approximately)\s*£([\d,]+)/i,
  )
  if (standaloneQualifiedMatch) {
    const amount = parseAmount(standaloneQualifiedMatch[1])
    if (amount && amount >= 3000) return amount // ≥£3k is likely annual income
  }

  // "£14,000 between them" / "£11,000" standalone (large amounts likely income)
  const standaloneMatch = text.match(/£([\d,]+)/)
  if (standaloneMatch) {
    const amount = parseAmount(standaloneMatch[1])
    if (amount && amount >= 3000 && amount <= 200000) return amount
  }

  // Monthly → annual: "£1200 a month" (only in income context)
  const monthlyMatch = text.match(
    /(?:earn|earning|earns|income|salary|paid|get|gets)\s*(?:about|around|roughly)?\s*£([\d,]+)\s*(?:a\s*month|monthly|per\s*month)/i,
  )
  if (monthlyMatch) {
    const monthly = parseAmount(monthlyMatch[1])
    if (monthly && monthly >= 100) return monthly * 12
  }

  return undefined
}

function extractHousingCost(text: string): number | undefined {
  // "mortgage is £2000 a month" / "rent of £600/month" / "£950 a month" near housing words
  const patterns = [
    /(?:mortgage|rent|housing)\s*(?:is|of|about|around|costs?)?\s*£([\d,]+)\s*(?:a\s*month|monthly|per\s*month|\/month|\/mo|pm)\b/i,
    /£([\d,]+)\s*(?:a\s*month|monthly|per\s*month|\/month|\/mo|pm)\b/i,
    /(?:mortgage|rent)\s*.*?£([\d,]+)/i,
    /£([\d,]+)\s*.*?(?:mortgage|rent)/i,
  ]
  for (const p of patterns) {
    const match = text.match(p)
    if (match) {
      const amount = parseAmount(match[1])
      if (amount && amount >= 50 && amount <= 10000) return amount
    }
  }
  return undefined
}

/** In the same sentence, these mean the figure is not what this person pays */
const NOT_THEIR_SHARE = /\b(?:split\w*|flatmate|housemate|my share|lodger|rent(?:s|ing)? (?:it |a room )?out|shar(?:e|ed|ing) (?:it )?(?:with|between))\b/
/** In the same clause, these mean the figure is not simply their rent */
const NOT_THEIR_RENT = /\b(?:arrears|owe|short|cover\w*|afford|housing benefit|was|used to|could|would|if)\b|\b(?:mum|mom|dad|parent|friend|son|daughter|partner)'?s rent\b|\b(?:his|her|their) rent\b/

/** Only a plain statement of their own rent: other monthly amounts are too easily mistaken for it */
function extractRent(text: string): number | undefined {
  const t = text.toLowerCase().replace(/’/g, "'").replace(/(\d),(\d{3})/g, '$1$2')
  const figure = '£\\s*(\\d+(?:\\.\\d+)?)\\s*'
  const period = '(a month|per month|monthly|pcm|a week|per week|weekly|pw)\\b'
  const about = '(?:(?:actually|now|about|around|roughly|just)\\s+)*'
  const patterns = [
    new RegExp("(?:^|\\b(?:my|our|the|pay|paying) )rent(?:'s| is| of| costs?| (?:has )?(?:went|gone) up to)?\\s+" + about + figure + period),
    new RegExp("(?:^|\\b(?:i|we) pay |\\b(?:i'm|i am|we're|we are) paying )" + about + figure + period + ' (?:in |for (?:the |my )?)?rent\\b'),
  ]
  for (const sentence of t.split(/(?<=[.!?;])\s+/)) {
    if (NOT_THEIR_SHARE.test(sentence) || /^\s*if\b/.test(sentence)) continue
    for (const clause of sentence.split(/[!?;,]\s*|\.(?:\s+|$)|\s+(?:and|but|so)\s+/)) {
      if (NOT_THEIR_RENT.test(clause)) continue
      const found = patterns.map((p) => p.exec(clause.trim())).find(Boolean)
      if (!found) continue
      const monthly = /w/.test(found[2]) ? (Number(found[1]) * 52) / 12 : Number(found[1])
      if (monthly >= 50 && monthly <= 10000) return Math.round(monthly)
    }
  }
  return undefined
}

function extractSavings(text: string): number | undefined {
  const patterns = [
    /(?:savings?|saved?|put\s+away)\s*(?:of|about|around|roughly)?\s*£([\d,]+)/i,
    /£([\d,]+)\s*(?:in\s*savings?|saved?)/i,
    /(?:about|around|roughly)\s*£([\d,]+)\s*(?:in\s*savings?|saved?)/i,
  ]
  for (const p of patterns) {
    const match = text.match(p)
    if (match) {
      const amount = parseAmount(match[1])
      if (amount !== undefined) return amount
    }
  }
  return undefined
}

function extractRelationship(
  text: string,
): PersonData['relationship_status'] | undefined {
  const lower = text.toLowerCase()
  if (/\bmy\s+wife\b/.test(lower) || /\bmy\s+husband\b/.test(lower)) return 'couple_married'
  if (affirms(lower, /\bmarried\b/)) return 'couple_married'
  if (/\bmy\s+partner\b/.test(lower)) return 'couple_cohabiting'
  if (/\b(?:i'm|i am)\s+(?:\d+\s*,?\s*)?single\b/.test(lower)) return 'single'
  if (/\bsingle\b/.test(lower) && !/single\s+person\s+discount/.test(lower)) return 'single'
  if (/\bon\s+my\s+own\b/.test(lower) || /\bjust\s+me\b/.test(lower)) return 'single'
  if (/\bwidow(?:ed|er)?\b/.test(lower)) return 'widowed'
  if (/\bseparated\b/.test(lower)) return 'separated'
  if (/\bdivorce[d]?\b/.test(lower)) return 'separated'
  return undefined
}

const PARENTS = String.raw`(?:mum|mom|mam|mother|dad|father|parents?|folks)`
/** "I live with my dad", "living at my parents' home". Not "my mum lives with me" */
const IN_PARENTS_HOME = new RegExp(
  String.raw`(?:^|[.!?;,]\s*|\b(?:i|i'm|i am|i've|i have|we|we're|we've|and|now|currently|am)\s+)(?:\d+\s+and\s+)?(?:(?:still|currently|now|back)\s+)*` +
  String.raw`(?:live|living|stay|staying|moved(?:\s+back)?)\s+(?:back\s+)?(?:in\s+)?(?:home\s+)?` +
  String.raw`(?:with\s+(?:my\s+)?${PARENTS}\b|(?:at|in)\s+(?:my\s+)?${PARENTS}(?:'s|s'|')?\s+(?:home|house|place|flat)\b|(?:at|with)\s+(?:my\s+)?${PARENTS}(?:'s|s')(?!\s+\w))`,
)
const PARENTS_OWN_IT = new RegExp(String.raw`\bmy\s+${PARENTS}(?:\s+and\s+(?:my\s+)?${PARENTS})?\s+owns?\s+(?:the|this|our)\s+(?:house|home|flat|property)\b`)
/** The parent is the landlord and lives somewhere else */
const PARENT_ELSEWHERE = /(?:\bnot|n't)\s+(?:\w+\s+)?(?:present|there|here)\b|(?:\bnot|n't|\bnever)\s+(?:\w+\s+)?lives?\s+(?:there|here|with)\b|\blives?\s+(?:elsewhere|abroad|somewhere else)\b/
const OWN_HOME = /\b(?:i|we)\s+(?:own|have\s+a\s+mortgage|pay\s+(?:the|a|our)\s+mortgage)\b|\b(?:my|our)\s+(?:own\s+)?(?:house|flat|mortgage|tenancy)\b/

/** Whose home it is, where a parent comes into it. A parent in the home pays its bills, rent or no rent */
function parentsHome(lower: string): PersonData['housing_tenure'] | undefined {
  const said = lower.replace(/’/g, "'")
  const theirs = PARENTS_OWN_IT.test(said)
  if (theirs && PARENT_ELSEWHERE.test(said)) return /\brent\w*\b|\blandlord\b/.test(said) ? 'rent_private' : undefined
  if (OWN_HOME.test(said) || /\bused\s+to\b|\bany\s?more\b/.test(said)) return undefined
  return affirms(said, IN_PARENTS_HOME) ? 'living_with_family' : undefined
}

function extractHousingTenure(text: string): PersonData['housing_tenure'] | undefined {
  const lower = text.toLowerCase()
  const family = parentsHome(lower)
  if (family) return family
  if (/\bmortgage\b/.test(lower)) return 'mortgage'
  if (/\b(?:rent|renting)\s*(?:from\s*)?(?:the\s*)?council\b/.test(lower)) return 'rent_social'
  if (/\bcouncil\s+(?:flat|house|property)\b/.test(lower)) return 'rent_social'
  if (/\bsocial\s+(?:housing|rent)\b/.test(lower)) return 'rent_social'
  if (/\brent\s+private(?:ly)?\b/.test(lower)) return 'rent_private'
  if (/\bprivate(?:ly)?\s+rent(?:ing|ed)?\b/.test(lower)) return 'rent_private'
  if (/\brent(?:ing)?\b/.test(lower) && !/council|social|housing\s+association/.test(lower)) return 'rent_private'
  if (/\bcouncil\s+gaff\b/.test(lower)) return 'rent_social'
  if (/\bhousing\s+association\b/.test(lower)) return 'rent_social'
  if (/\b(?:sleeping|sleep)\s+rough\b/.test(lower)) return 'homeless'
  if (/\bsofa\s+surf(?:ing)?\b/.test(lower)) return 'homeless'
  if (/\brough\s+sleep(?:ing|er)?\b/.test(lower)) return 'homeless'
  if (/\b(?:sleeping|living)\s+in\s+(?:my|the|a|our)\s+(?:car|van|tent)\b/.test(lower)) return 'homeless'
  if (/\bnowhere\s+to\s+sleep\b/.test(lower)) return 'homeless'
  if (/\bhomeless\b/.test(lower)) return 'homeless'
  if (/\bnowhere\s+to\s+(?:go|live|stay)\b/.test(lower)) return 'homeless'
  if (/\bon\s+the\s+streets?\b/.test(lower)) return 'homeless'
  if (/\bno\s+(?:fixed\s+)?(?:address|home)\b/.test(lower)) return 'homeless'
  if (/\b(?:staying|stay)\s+(?:at|with)\s+(?:my\s+)?(?:a\s+)?(?:mum|dad|parent|family|mam)\b/.test(lower))
    return 'living_with_family'
  if (/\b(?:staying|stay)\s+(?:at|with)\s+(?:my\s+)?(?:a\s+)?(?:mate|friend)\b/.test(lower))
    return 'homeless'
  if (/\bliving\s+with\s+(?:my\s+)?(?:parents?|family|mum|dad|mam)\b/.test(lower))
    return 'living_with_family'
  if (/\bown\s+(?:our\s+)?(?:house|home|flat|property)\s+outright\b/.test(lower)) return 'own_outright'
  if (/\bown\s+outright\b/.test(lower)) return 'own_outright'
  // "we own our home" / "I own my flat" (without "outright") — assume own_outright
  if (/\b(?:we|i)\s+own\s+(?:our|my|the)\s+(?:house|home|flat|property)\b/.test(lower)) return 'own_outright'
  return undefined
}

interface EmploymentResult {
  status: PersonData['employment_status']
  recentlyRedundant?: boolean
}

const GONE_HOME = /\b(?:used to (?:own|rent|have a mortgage)|had (?:a|our|my) mortgage|(?:sold|paid off) (?:a|our|my|the) (?:\w+\s)?mortgage)\b/i

const NEW_JOB = /\b(?:started|got|found|landed)\s+(?:(?:a|an|my)\s+)?(?:new\s+)?(?:(?:full|part)[\s-]*time\s+)?(?:new\s+)?job\b(?!\s+(?:offer|interview|search|seek|centre|hunt))/

/** "I've just started a job", but not "if I got a job" or "I started a job and lost it" */
function startedWork(lower: string): boolean {
  return lower.split(/[.!?;]+/).some((s) =>
    affirms(s, NEW_JOB) && !/\b(?:if|when|once|until|unless|hop\w+|want\w*|need\w*|lost|redundant|ago)\b/.test(s))
}

const OTHER_REASON = /\bchild\s?care\b|\bnursery\b|\bvisa\b|\btransport\b|\bnot\s+why\b/
const HEALTH_REASON = /\b(?:health|illness|ill|sick|condition|disab\w*|depress\w*|anxiety|arthritis|pain|back|injur\w*)\b/

/** "I can't work because of my back", but not "I can't work Sundays" or "my childcare fell through" */
function tooIllToWork(lower: string): boolean {
  const said = /\b(?:can'?t|cannot|unable to)\s+work\b([^.!?;]*)/.exec(lower)
  if (!said || OTHER_REASON.test(lower)) return false
  const rest = said[1]
  if (/^\s*(?:any\s*more|at all|now|at the moment|currently|right now)?\s*(?:$|,|\band\b)/.test(rest)) return true
  const reason = /\b(?:because|due to|with)\b(.*)/.exec(rest)
  return reason !== null && (HEALTH_REASON.test(reason[1]) || extractDisabilityOrHealthCondition(`i have ${reason[1]}`) === true)
}

/** Sentences that state something, leaving out questions, supposing, no hours and unpaid work */
function statements(lower: string): string {
  return (lower.match(/[^.!?;]+[.!?;]*/g) ?? [])
    .filter((s) => !/\?|\b(?:if|can i|could i|would|should|how many|whether)\b|\b0\s+hours\b|\bunpaid\b|\bcaring\s+for\b|\blooking\s+after\b|\bvolunteer\w*\b/.test(s))
    .join(' ')
}

function extractEmployment(text: string): EmploymentResult | undefined {
  const lower = text.toLowerCase().replace(/’/g, "'")
  if (startedWork(lower) && !/\bstudent\b|\bself[\s-]*employed\b/.test(lower)) return { status: 'employed' }
  if (/\b(?:chose|decided)\s+to\s+retire\b/.test(lower)) return { status: 'retired' }
  if (affirms(lower, /\b(?:made|been)\s+redundant\b|\bredundancy\b/)) {
    return { status: 'unemployed', recentlyRedundant: true }
  }
  if (/\blost\s+(?:my|his|her|their)\s+job\b/.test(lower)) {
    return { status: 'unemployed' }
  }
  if (tooIllToWork(lower) && extractDisabilityOrHealthCondition(ownWords(text))) {
    return { status: 'sick_disabled' }
  }
  if (/\b(?:can'?t|cannot)\s+work\b/.test(lower) || /\blet\s+(?:me\s+)?go\b/.test(lower)) {
    return { status: 'unemployed' }
  }
  if (/\bgave?\s+up\s+(?:my\s+)?(?:work|job)\b/.test(lower) || /\bhad\s+to\s+give\s+up\s+work\b/.test(lower) ||
    /\bi\s+(?:have\s+)?(?:stopped|gave\s+up)(?:\s+work(?:ing)?)?\s+to\s+(?:look\s+after|care\s+for)\b/.test(lower)) {
    return { status: 'unemployed' }
  }
  if (/\bstudent\b/.test(lower) && saysStudying(lower)) {
    return { status: 'student' }
  }
  if (/\bretired\b/.test(lower)) {
    return { status: 'retired' }
  }
  // "I'm old/elderly/pensioner/OAP" → retired
  if (/\b(?:i'?m|i\s+am)\s+(?:an?\s+)?(?:old|elderly)\b/.test(lower)) {
    return { status: 'retired' }
  }
  if (/\b(?:i'?m|i\s+am)\s+(?:an?\s+)?(?:pensioner|oap)\b/.test(lower)) {
    return { status: 'retired' }
  }
  // "on the state pension" / "just my pension" → retired
  if (/\b(?:state\s+pension|my\s+pension|on\s+(?:a\s+)?pension)\b/.test(lower)) {
    return { status: 'retired' }
  }
  // "not working" / "no job" / "never worked" / "no work" → unemployed
  if (/\bnot\s+work(?:ing)?\b/.test(lower)) return { status: 'unemployed' }
  if (/\bno\s+job\b/.test(lower)) return { status: 'unemployed' }
  if (/\bnever\s+worked\b/.test(lower)) return { status: 'unemployed' }
  if (/\bno\s+work\b/.test(lower)) return { status: 'unemployed' }
  if (/\bunemployed\b/.test(lower)) return { status: 'unemployed' }
  if (/\b(?:can'?t|cannot|can’t|unable to)\s+find\s+(?:a\s+|another\s+)?(?:job|role|work|position)\b/.test(lower)) return { status: 'unemployed' }
  if (/\bon\s+the\s+(?:dole|streets)\b/.test(lower)) return { status: 'unemployed' }
  // "housewife" / "homemaker" / "stay at home mum/dad" → unemployed
  // (useConversation or AI may upgrade to 'retired' if age >= 66)
  if (/\b(?:housewife|homemaker|stay[\s-]*at[\s-]*home\s+(?:mum|mom|dad|parent))\b/.test(lower)) {
    return { status: 'unemployed' }
  }
  // "self-employed" / "self employed", or work described as their own
  if (/\bself[\s-]*employed\b/.test(lower) ||
    /\bi\s+(?:now\s+)?(?:run|own|have)\s+(?:my\s+own|a)\s+(?:small\s+)?business\b|\bi\s+work\s+for\s+myself\b|\b(?:i'm|i am)\s+a\s+(?:sole\s+trader|freelancer)\b/.test(lower)) {
    return { status: 'self_employed' }
  }
  const stated = statements(lower)
  // "I work at" / "work part-time" / "I'm employed" — but NOT "lost my job at"
  if (
    /\b(?:i\s+)?work\s+(?:at|for|part[\s-]*time|full[\s-]*time)\b/.test(stated) ||
    /\b(?:i'm|i am)\s+employed\b/.test(stated) ||
    /\bworking\s+(?:as|at|for)\b/.test(stated)
  ) {
    return { status: 'employed' }
  }
  // Pay they describe as theirs, now: "I earn £11,000", "I work 20 hours a week", "I work in a cafe"
  if (
    affirms(stated, /\bi\s+(?:now\s+|only\s+|just\s+)*(?:earn|make)\s+(?:about\s+|around\s+)?£\s?[1-9]/) ||
    affirms(stated, /\bi\s+work\s+(?:[1-9]\d*\s+hours|in\s+(?:a|an|the)\b)/) ||
    affirms(stated, /\bi(?:'m| am)?\s+(?:get\s+)?paid\b[^.!?]{0,40}\b(?:from\s+my\s+(?:\w+\s+)?job)\b/)
  ) {
    return { status: 'employed' }
  }
  // "We're both working", "we both work", "I have a job" — but not "working on my CV"
  const inWork = [
    /\b(?:i'm|i am|we're|we are)\s+(?:both\s+)?(?:currently\s+|still\s+)?working\b(?!\s+(?:on|out|towards?|with|through|to)\b)/,
    /\bboth\s+(?:of\s+us\s+)?(?:(?:are\s+)?(?:currently\s+|still\s+)?working|work|have\s+(?:a\s+)?jobs?)\b(?!\s+(?:on|out|towards?|with|through|to)\b)/,
    /\bi(?:\s+have|\s+have\s+got|'ve\s+got)\s+a\s+(?:part[\s-]*time\s+|full[\s-]*time\s+)?job\b/,
  ]
  if (inWork.some((p) => affirms(lower, p))) return { status: 'employed' }
  return undefined
}

interface PregnancyResult {
  isPregnant?: boolean
  firstChild?: boolean
}

function extractPregnancy(text: string): PregnancyResult | undefined {
  const lower = text.toLowerCase()
  const isPregnant =
    affirms(lower, /\bpregnant\b/) ||
    affirms(lower, /\bexpecting\s+(?:a\s+)?(?:baby|child)\b/) ||
    affirms(lower, /\bwe're\s+expecting\b/) ||
    affirms(lower, /\bbaby\s+(?:is\s+)?(?:due|on\s+the\s+way)\b/)

  if (!isPregnant) return undefined

  const firstChild =
    /\bfirst\s+(?:baby|child)\b/.test(lower) || /\bour\s+first\b/.test(lower)

  return { isPregnant: true, firstChild: firstChild || undefined }
}

const AGE_ITEM = String.raw`\d{1,2}(?!\d)(?:\s*(?:months?|mths?|weeks?|wks?|years?|yrs?)\b(?:\s*old\b)?)?`
const CHILD_AGE_LIST = new RegExp(
  String.raw`\b(?:kids?|children|child)\s*,?\s*(?:are\s+(?:aged\s+)?|aged?\s+|ages\s+)` +
  `(${AGE_ITEM}(?:\\s*(?:,\\s*(?:and\\s+)?|\\band\\s+|&\\s*)(?:an?\\s+)?${AGE_ITEM})*)` +
  String.raw`(?!\s*(?:days?|hours?|nights?|times|miles|%))`,
  'i',
)

/** An age given in months or weeks, as whole years */
export function ageInYears(value: number, unit?: string): number {
  if (!unit || /^y/i.test(unit)) return value
  return /^w/i.test(unit) ? 0 : Math.floor(value / 12)
}

/** Takes out numbers that sit beside ages: "3 months behind", "2 months ago", "and 1 has ADHD" */
export function notAges(text: string): string {
  return text
    .replace(/\b\d+\s*(?:days?|months?|mths?|weeks?|wks?|years?|yrs?)\s+(?:pregnant|ago|behind|late|overdue|in\s+arrears)\b/gi, ' ')
    .replace(/(\d[^.!?\d]{0,20}\band\s+\d+\s*(?:,\s*(?:and\s+)?|\s+and\s+))\d+\s+(?:of\s+them\s+)?(?:has|have)\b/gi, '$1 ')
    .replace(/(\d\s*(?:,|and)\s*\d+)\s*,\s*\d+\s+(?:of\s+them\s+)?(?:has|have)\b/gi, '$1, ')
}

/** The ages in a list such as "4 months and 6" */
export function listedAges(list: string, oldest = 18): number[] {
  const joined = list.replace(/(\d+)\s*(?:years?|yrs?)(?:\s*old)?\s*(?:and\s+)?\d+\s*(?:months?|mths?)/gi, '$1 years')
  return [...joined.matchAll(/(\d+)(?:\s*[-–]?\s*(months?|mths?|weeks?|wks?)\b)?/gi)]
    .map((m) => ageInYears(Number(m[1]), m[2]))
    .filter((age) => age <= oldest)
}

function extractChildren(text: string): ChildData[] {
  const children: ChildData[] = []
  const lower = text.toLowerCase()

  // Check for additional needs keywords anywhere in the text
  const hasNeedsKeywords =
    /\b(?:autism|autistic|adhd|sen\b|ehcp|special\s+needs|additional\s+needs|learning\s+difficult|developmental\s+delay)/i.test(
      text,
    )

  // "twins aged 6 and a 2 year old"
  const twins = text.match(/\btwins?\s*,?\s*(?:who\s+are|are|aged?)\s+(?:aged\s+)?(\d{1,2})\b(?!\s*(?:months?|weeks?|days?|and\s+\d))/i)
    ?? text.match(/\b(\d{1,2})[\s-]*year[\s-]*old\s+twins\b/i)
  if (twins && Number(twins[1]) <= 18) {
    const others = extractChildren(text.replace(twins[0], ' '))
    return [makeChild(Number(twins[1]), false), makeChild(Number(twins[1]), false), ...others]
  }

  // Pattern 1: "3 kids aged 14, 9, and 5" / "my kids are 4 months and 6"
  const groupMatch = CHILD_AGE_LIST.exec(notAges(text))
  if (groupMatch) {
    children.push(...listedAges(groupMatch[1]).map((age) => makeChild(age, false)))
  }
  const rest = groupMatch ? text.replace(groupMatch[0], ' ') : text

  // Pattern 2: "my 7 year old", "a 4 month old". Years only where no list gave the ages
  for (const m of rest.matchAll(/\b(\d{1,2})\s*[-–]?\s*(year|month|week)s?[\s-]*old\b/gi)) {
    const inYears = m[2].toLowerCase() === 'year'
    if (inYears && groupMatch) continue
    const age = ageInYears(Number(m[1]), inYears ? undefined : m[2])
    if (age <= 18) children.push(makeChild(age, false))
  }

  // Pattern 3: specific ages near child context — "son is 14", "daughter's 9", "baby is 8 months"
  if (children.length === 0) {
    const familyMatches = [
      ...text.matchAll(
        /\b(?:son|daughter|boy|girl|child|kid|baby|youngest|eldest|oldest)\s*(?:is|'s|’s|aged?)\s*(\d{1,2})(?!\d)(?:\s*(months?|mths?|weeks?|wks?)\b)?(?!(?:\s*(?:months?|mths?|weeks?|wks?))?\s*(?:pregnant|gone|along|ago)\b)/gi,
      ),
    ]
    for (const m of familyMatches) {
      const age = ageInYears(Number(m[1]), m[2])
      if (age <= 18) {
        children.push(makeChild(age, false))
      }
    }
  }

  // Pattern 5: "just had a baby" / "new baby" / "newborn" → age 0
  if (children.length === 0) {
    if (/\b(?:just\s+had\s+a\s+baby|new\s*born|new\s+baby|baby\s+(?:boy|girl|daughter|son))\b/i.test(lower)) {
      children.push(makeChild(0, false))
    }
  }

  // Mark additional needs on the youngest or the child mentioned near needs keywords
  if (children.length > 0 && hasNeedsKeywords) {
    // Try to identify which child: "youngest has autism" → youngest
    if (/\byoungest\b/i.test(text)) {
      const youngest = children.reduce((a, b) => (a.age < b.age ? a : b))
      youngest.has_additional_needs = true
    } else if (children.length === 1) {
      // Only one child mentioned, it's them
      children[0].has_additional_needs = true
    } else {
      // Find the child mentioned closest to the needs keyword
      // Simple heuristic: mark the last-mentioned child
      children[children.length - 1].has_additional_needs = true
    }
  }

  return children
}

function makeChild(age: number, hasNeeds: boolean): ChildData {
  return {
    age,
    has_additional_needs: hasNeeds,
    disability_benefit: 'none',
    in_education: age >= 4 && age <= 18,
  }
}

function extractCaredForPerson(text: string): CaredForPerson | undefined {
  const lower = text.toLowerCase()

  // Check for parent/elderly relative mention. "I'm a single mum" is about the
  // person writing, not a parent of theirs.
  const parent = /(?<!\b(?:a|am|i'm|im|single|lone|young|new|teenage|working|full[- ]time|stay[- ]at[- ]home|first[- ]time)\s)\b(?:mum|mom|mother|dad|father|parent)/.source
  const parentPatterns = [
    new RegExp(`${parent}\\s*(?:'s|is)\\s*(\\d{2,3})\\b`, 'i'),
    new RegExp(`${parent}\\s+(?:who's|who\\s+is)\\s+(\\d{2,3})\\b`, 'i'),
    new RegExp(`${parent}\\s+aged?\\s+(\\d{2,3})\\b`, 'i'),
  ]

  let relationship: string | undefined
  let age: number | undefined

  for (const p of parentPatterns) {
    const match = text.match(p)
    if (match) {
      age = parseInt(match[1], 10)
      // Determine specific relationship
      const context = match[0].toLowerCase()
      if (/mum|mom|mother/.test(context)) relationship = 'parent'
      else if (/dad|father/.test(context)) relationship = 'parent'
      else relationship = 'parent'
      break
    }
  }

  // Also check without age: "my dad who's 85 and needs help". The need has to be
  // in the same sentence, with no "I" in between to take it over
  if (!relationship) {
    const noAgeMatch = new RegExp(
      `${parent}\\b(?:(?!\\bi\\b)[^.!?])*?(?:can't\\s+cope|needs?\\s+help|struggling|frail|unwell|\\bill\\b|disabled)`,
    ).exec(lower.replace(/\u2019/g, "'"))
    if (noAgeMatch) {
      relationship = 'parent'
    }
  }

  if (!relationship) return undefined

  // Check for needs
  const needsHelp =
    /\bcan'?t\s+cope\b/i.test(text) ||
    /\bneeds?\s+help\s+with\b/i.test(text) ||
    /\bhelp\s+with\s+(?:everything|washing|cooking|dressing|medication|tablets)/i.test(text) ||
    /\bstrugg(?:le|ling)\b/i.test(lower) ||
    /\bfrail\b/i.test(lower)

  return {
    relationship,
    age: age ?? 0,
    disability_benefit: 'none',
    needs_help_daily_living: needsHelp,
  }
}

interface CarerResult {
  hoursPerWeek?: number
}

export const CHILD_MINDING = /\blook(?:ing|s|ed)?\s+after\s+(?:(?:my|our|the)\s+)?(?:(?:new|young|little|two|three)\s+(?:born\s+)?)*(?:baby|babies|newborn|kids|children|toddler)\b(?!\s+(?:who|with)\b)/gi

function extractCarer(text: string): CarerResult | undefined {
  const lower = text.toLowerCase().replace(CHILD_MINDING, ' ')

  const isCarer =
    affirms(lower, /\bcaring\s+for\b/) ||
    affirms(lower, /\blook(?:ing)?\s+after\b/) ||
    affirms(lower, /\bgo\s+over\s+every\s+day\b/) ||
    affirms(lower, /\b(?:i'm|i am)\s+(?:a\s+)?carer\b/) ||
    (/\bhours?\s+a\s+week\b/.test(lower) && !/\b(?:work|works|working|job|employed|shift|study|studying|volunteer|volunteering|childcare|nursery)\b/.test(lower))

  if (!isCarer) return undefined

  // Extract hours
  const hoursMatch = text.match(
    /(?:about|around|roughly|probably)?\s*(\d{1,3})\s*hours?\s*(?:a|per)\s*week/i,
  )
  const hours = hoursMatch ? parseInt(hoursMatch[1], 10) : undefined

  return { hoursPerWeek: hours }
}

function extractDisabilityOrHealthCondition(text: string): boolean {
  const lower = text.toLowerCase()
  return affirms(text, /\b(?:disabilit(?:y|ies)|disabled|health\s+condition|long[\s-]term\s+(?:sick|ill|condition)|MS\b|multiple\s+sclerosis|cancer|arthritis|COPD|diabetes|epilepsy|fibromyalgia|chronic\s+pain|mental\s+health|depression|anxiety|bipolar|schizophrenia|stroke|heart\s+condition|parkinson'?s|dementia|blind|deaf|wheelchair|cerebral\s+palsy|chronic\s+(?:fatigue|illness))/i) ||
    /\bcan'?t\s+work\s+(?:because|due\s+to)\b/.test(lower)
}

function extractMobilityDifficulty(text: string): boolean {
  return affirms(text, /\b(?:can'?t\s+walk|struggle\s+to\s+walk|wheelchair|mobility\s+scooter|mobility\s+problems?|walking\s+stick|crutches|can'?t\s+get\s+around|housebound|struggle\s+to\s+get\s+out|can'?t\s+leave\s+the\s+house|difficulty\s+(?:walking|getting\s+around|moving))/i)
}

function extractNeedsHelpDailyLiving(text: string): boolean {
  return affirms(text, /\b(?:need\s+help\s+with\s+(?:washing|dressing|cooking|eating|daily)|can'?t\s+cook|can'?t\s+manage|need\s+(?:help|care)\s+daily|need\s+personal\s+care|help(?:s\s+me)?\s+with\s+(?:everything|daily\s+(?:tasks|living))|struggle\s+with\s+daily)/i)
}

interface BereavementResult {
  relationship?: string
  widowed?: boolean
}

function extractBereavement(text: string): BereavementResult | undefined {
  const lower = text.toLowerCase()

  // Partner/spouse death
  if (/\b(?:widow(?:ed|er)?)\b/.test(lower)) {
    return { relationship: 'partner', widowed: true }
  }
  if (/\b(?:partner|husband|wife|spouse)\s+(?:died|passed\s+away|passed)\b/.test(lower) ||
      /\b(?:lost\s+my\s+(?:partner|husband|wife|spouse))\b/.test(lower)) {
    return { relationship: 'partner', widowed: true }
  }

  // Parent death
  if (/\b(?:mum|dad|mother|father)\s+(?:died|passed\s+away|passed)\b/.test(lower) ||
      /\b(?:lost\s+my\s+(?:mum|dad|mother|father))\b/.test(lower)) {
    return { relationship: 'parent' }
  }

  // General bereavement
  if (affirms(lower, /\b(?:bereaved|bereavement)\b/)) {
    return {}
  }

  return undefined
}

const COUNT = '(\\d{1,2}|a|an|one|two|three|four|five|six|seven|eight|nine|ten|several|many|a few|a couple of)'
const SPAN = COUNT + '\\s+(years?|months?)\\s+ago'
const PARTNER_DEATH = '(?:(?:partner|husband|wife|spouse)\\s+(?:sadly\\s+|suddenly\\s+)?(?:died|passed\\s+away)|lost\\s+my\\s+(?:partner|husband|wife|spouse)|widowed)'
/** The date has to belong to the partner's death: another death, or another event, may be dated too */
const AGO_AFTER = new RegExp(PARTNER_DEATH + '(?:\\s+(?:about|around|nearly|almost|over|just|suddenly|of cancer))*\\s+' + SPAN, 'i')
const AGO_BEFORE = new RegExp('\\b' + SPAN + '\\s*,?\\s+(?:my\\s+' + PARTNER_DEATH.replace('|widowed', '') + '|i\\s+(?:was\\s+)?(?:widowed|lost\\s+my\\s+(?:partner|husband|wife|spouse)))', 'i')
const HOW_MANY: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, 'a couple of': 2, 'a few': 3, several: 3, many: 5 }

/** How long since a partner died, where the same words say */
function monthsSinceDeath(text: string): number | undefined {
  const found = AGO_AFTER.exec(text) ?? AGO_BEFORE.exec(text)
  if (!found) return undefined
  const count = HOW_MANY[found[1].toLowerCase()] ?? Number(found[1])
  return /^y/i.test(found[2]) ? count * 12 : count
}

function extractDisabilityBenefitReceived(text: string): PersonData['disability_benefit_received'] | undefined {
  const lower = text.toLowerCase()

  if (affirms(lower, /\b(?:pip\s+enhanced\s+(?:rate\s+)?mobility|pip\s+mobility\s+enhanced|enhanced\s+(?:rate\s+)?mobility)\b/))
    return 'pip_mobility_enhanced'
  if (affirms(lower, /\b(?:pip\s+(?:standard\s+)?mobility|standard\s+(?:rate\s+)?mobility)\b/))
    return 'pip_mobility_standard'
  if (affirms(lower, /\b(?:pip\s+enhanced\s+(?:rate\s+)?daily\s+living|pip\s+daily\s+living\s+enhanced|enhanced\s+(?:rate\s+)?daily\s+living)\b/))
    return 'pip_daily_living_enhanced'
  if (affirms(lower, /\b(?:pip\s+(?:standard\s+)?daily\s+living|on\s+pip|getting\s+pip|receive\s+pip)\b/))
    return 'pip_daily_living_standard'
  if (affirms(lower, /\b(?:dla\s+higher\s+(?:rate\s+)?mobility)\b/))
    return 'dla_higher_mobility'
  if (affirms(lower, /\b(?:dla\s+higher\s+(?:rate\s+)?care)\b/))
    return 'dla_higher_care'
  if (affirms(lower, /\b(?:getting\s+dla|receive\s+dla|on\s+dla)\b/))
    return 'dla_middle_care'
  if (affirms(lower, /\b(?:attendance\s+allowance)\b/))
    return 'attendance_allowance_lower'

  return undefined
}

function extractWaterMeter(text: string): boolean {
  return affirms(text, /\b(?:water\s+meter|metered\s+water|on\s+a\s+meter)\b/i)
}

function extractMonthsOnUC(text: string): number | undefined {
  // "on UC for a year" / "been on universal credit for 18 months"
  const yearMatch = text.match(/\b(?:on\s+(?:UC|universal\s+credit)\s+(?:for\s+)?(?:about\s+|around\s+|over\s+)?(?:a\s+year|one\s+year|1\s+year|twelve\s+months|12\s+months))\b/i)
  if (yearMatch) return 12
  const monthMatch = text.match(/\b(?:on\s+(?:UC|universal\s+credit)\s+(?:for\s+)?(?:about\s+|around\s+|over\s+)?(\d{1,2})\s+months?)\b/i)
  if (monthMatch) return parseInt(monthMatch[1], 10)
  // "lost my job 10 months ago" + mentions UC → infer months on UC
  const jobLossMatch = text.match(/\b(?:lost\s+(?:my\s+)?job|made\s+redundant|been\s+unemployed)\s+(?:about\s+|around\s+|over\s+)?(\d{1,2})\s+months?\s+ago\b/i)
  if (jobLossMatch && /\b(?:UC|universal\s+credit)\b/i.test(text)) {
    return parseInt(jobLossMatch[1], 10)
  }
  return undefined
}

function extractMedicalExemption(text: string): boolean {
  // Medical conditions that qualify for free NHS prescriptions
  return affirms(text, /\b(?:diabetes|diabetic|hypothyroid|hyperthyroid|thyroid\s+(?:condition|problem)|epilepsy|epileptic|addison'?s|myasthenia\s+gravis|hypoparathyroidism|on\s+(?:lots\s+of|regular|daily)\s+(?:medication|prescriptions?|tablets|pills)|(?:lots\s+of|regular|monthly)\s+prescriptions?|free\s+prescriptions?|medical\s+exemption|exemption\s+cert(?:ificate)?)/i)
}

// ── Helpers ─────────────────────────────────────────

function parseAmount(str: string): number | undefined {
  const cleaned = str.replace(/,/g, '')
  const num = parseInt(cleaned, 10)
  return isNaN(num) ? undefined : num
}

export function deriveBand(income: number): IncomeBand {
  if (income <= 7400) return 'under_7400'
  if (income <= 12570) return 'under_12570'
  if (income <= 16000) return 'under_16000'
  if (income <= 25000) return 'under_25000'
  if (income <= 50270) return 'under_50270'
  if (income <= 60000) return 'under_60000'
  if (income <= 100000) return 'under_100000'
  if (income <= 125140) return 'under_125140'
  return 'over_125140'
}
