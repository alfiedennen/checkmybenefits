/**
 * What a message says about studying. "Student" on its own is not enough: it may
 * be a loan, a daughter, a plan, or something that is over. Where a message has
 * both something past and something current, the current wins.
 */
import type { PersonData } from '../types/person.ts'
import { affirms } from './negation.ts'

const MENTION = /\b(?:student(?!\s+(?:loans?|debts?|finance|overdraft|union|area|house|flat|accommodation|digs|support|services?|advis[eo]r))|studying|(?:at|in)\s+(?:uni|university|college|sixth form))\b/
const OTHERS = '(?:daughter|son|child|children|kid|grandson|granddaughter|grandchild|grandchildren|niece|nephew|cousin|friend|partner|wife|husband|boyfriend|girlfriend|flatmate|housemate|lodger|brother|sister|eldest|youngest|mum|dad|mother|father)'
/** "My daughter is a student", but not "I live with my partner while at uni" */
const THEIR_SUBJECT = new RegExp(String.raw`(?<!\b(?:with|after|for|support|supporting|help|helping)\s)\b(?:(?:my|our)\s+(?:[\w-]+\s+){0,2}?|a\s+(?=lodger)|the\s+(?:kids?'?s?|children's)\s+)${OTHERS}(?:'?s)?\b|\b(?:he|she|they)(?=\s|')`, 'g')
const THEIR_STUDENT = new RegExp(String.raw`^student\s+${OTHERS}s?\b`)
const PLANNED = /\b(?:want(?:s|ing)?|hop(?:e|es|ing)|plan(?:s|ning)?|going|thinking|would like|apply(?:ing)?|might|will)\b(?:\s+\w+)?\s+(?:to|of|about)\b|\bnext (?:year|september)\b/
/** Study at some level that is over, with what was studied. Leaving school is only decisive in reply to our question */
const PLACE = '(?:uni\\w*|college|sixth form|school)'
const STUDIED = '(?:' + PLACE + '|studying|studies|course|degree|masters|phd|pgce|a[\\s-]?levels?)'
const OVER = new RegExp([
  '\\bused to (?:be|study)(?:\\s+an?)?(?:\\s+(?:\\w+\\s+)?student|\\s+at\\s+' + PLACE + ')?',
  '\\b(?:i )?was (?:an? )?(?:\\w+ )?(?:student|studying|at (?:uni|university|college))',
  '\\b(?:former|ex[\\s-])\\s*student',
  '\\bgraduated(?:\\s+from\\s+(?:\\w+\\s+){0,3}?' + PLACE + ')?',
  '\\b(?:finished|left|completed|dropped out(?: of)?|quit|stopped|withdrew from)\\s+(?:(?:my|the|a|at)\\s+)?(?:\\w+\\s+)?' + STUDIED + '\\b(?:\\s+(?:degree|course|studies))?(?:\\s+at\\s+(?:\\w+\\s+){0,2}?' + PLACE + ')?',
].join('|'))
const ONLY_SCHOOL = /\b(?:school|a[\s-]?levels?)$/
const NEGATED = /(?:\bnot\b|\bnever\b|n't\b)(?:\s+\w+){0,2}\s*$/
const WORKPLACE = /\b(?:work\w*|teach\w*|lecturer|cleaner|staff|job|employed)\b[^]*$/

function clauses(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/’/g, "'")
    // "My niece, a student, lives with me"
    .replace(new RegExp(String.raw`\b(my\s+${OTHERS}),\s*(?=an?\s)`, 'g'), '$1 is ')
    // "My daughter, who is 20, is a student"
    .replace(/,\s*(?:who|aged?)\b[^,.;!?]*,/g, ' ')
    .split(/[.!?;,]+|\bbut\b|\band\b/)
}

/** Whether what is at `index` in a clause is said of someone else */
function aboutSomeoneElse(clause: string, index: number): boolean {
  const before = clause.slice(0, index)
  const subject = [...before.matchAll(THEIR_SUBJECT)].pop()
  if (!subject) return false
  return !/\bi\b|\bi'|\bwhil(?:e|st)\b/.test(before.slice(subject.index + subject[0].length))
}

function planned(clause: string, index: number): boolean {
  const plan = PLANNED.exec(clause)
  return plan !== null && plan.index < index
}

/** The study that is over, if the clause says so. "I haven't finished" does not */
function over(clause: string): RegExpExecArray | undefined {
  const found = OVER.exec(clause)
  if (!found || NEGATED.test(clause.slice(0, found.index))) return undefined
  if (aboutSomeoneElse(clause, found.index) || planned(clause, found.index)) return undefined
  return found
}

function mention(clause: string): RegExpExecArray | undefined {
  const found = MENTION.exec(clause)
  if (!found) return undefined
  if (aboutSomeoneElse(clause, found.index) || THEIR_STUDENT.test(clause.slice(found.index))) return undefined
  if (/^(?:at|in)\b/.test(found[0]) && WORKPLACE.test(clause.slice(0, found.index))) return undefined
  return found
}

/** A clause with only its finished part taken out: "finished college now at uni" keeps the uni */
function withoutPast(clause: string): string {
  const done = over(clause)
  return done ? clause.slice(0, done.index) + ' ' + clause.slice(done.index + done[0].length) : clause
}

function studyingIn(clause: string): boolean {
  const rest = withoutPast(clause)
  const found = mention(rest)
  return found !== undefined && !planned(rest, found.index) && affirms(rest, MENTION)
}

/** The person says they are studying now */
export function saysStudying(text: string): boolean {
  return clauses(text).some(studyingIn)
}

const JOB = /\b(?:i\s+)?(?:also\s+)?(?:work(?:s|ing)?(?:\s+\d+\s+hours)?\s+(?:a\s+)?(?:part|full)[\s-]*time(?:\s+(?:at|in|for)\s+[^,.;]*)?|(?:part|full)[\s-]*time\s+(?:job|work|worker|role|employed|employment|carer|mum|dad|parent)\b(?:\s+(?:at|in|for)\s+[^,.;]*)?|(?:work(?:s|ing)?|employed|job)\s+(?:(?:part|full)[\s-]*time\b|(?:at|in|for)\s+[^,.;]*))/g
const ELSEWHERE = /\b(?:near|by|next to|opposite|close to)\s+(?:the\s+|a\s+)?(?:uni\w*|college|school)\b/g
const LATER = /\b(?:want(?:s|ing)?|hop(?:e|es|ing)|plan(?:s|ning)?|going|thinking|would like|apply(?:ing)?|might)\b(?:\s+\w+)?\s+(?:to|of|about)\b[^,.;]*/g
const ACCESS = /\baccess(?:\s+to\s+(?:higher\s+education|he|\w+))?\s+course\b|\baccess to (?:higher education|he)\b/g
const ADVANCED = /\b(?:universit\w*|uni|higher(?!s)|degree|undergrad\w*|postgrad\w*|masters?|phd|doctorate|hnd|hnc|pgce|(?:medical|med|law|dental|business) school)\b/
const FURTHER = /\b(?:college|school|sixth form|a[\s-]?levels?|t[\s-]?levels?|btec|further|highers|nvq(?: level)? [123])\b/
/** Words that name a course or somewhere to study. "Full time" alone could be a job */
const COURSE = new RegExp([MENTION.source, ADVANCED.source, FURTHER.source, ACCESS.source, '\\b(?:course|study|apprentic\\w*|part[\\s-]*time (?:student|course|study|degree))\\b'].join('|'))
const OTHER_DAYS = /\b(?:work\w*|employed|job|carer|caring|baby)\b/

/** What is left once the past, plans, jobs and nearby places are taken out */
function current(text: string): string {
  return clauses(text)
    .map((c) => withoutPast(c).replace(JOB, ' ').replace(ELSEWHERE, ' ').replace(LATER, ' ').trim())
    .join(', ')
}

function saysSomethingCurrent(text: string): boolean {
  if (saysStudying(text)) return true
  // "I haven't finished my degree" is current, though it has a "not" in it
  if (clauses(text).some((c) => { const f = OVER.exec(c); return f !== null && NEGATED.test(c.slice(0, f.index)) })) return true
  return current(text).split(', ').some((c) => {
    const found = COURSE.exec(c)
    return found !== null && !aboutSomeoneElse(c, found.index) && affirms(c, COURSE)
  })
}

/** The person says their studying is over, or that they are not a student */
export function saysNotStudying(text: string, answering = false): boolean {
  if (saysSomethingCurrent(text)) return false
  const parts = clauses(text)
  const denied = parts.some((c) => {
    const rest = withoutPast(c)
    const found = mention(rest)
    return found !== undefined && !planned(rest, found.index) && !affirms(rest, MENTION)
  })
  if (denied) return true
  // "Graduated, now full time at Tesco" is clear enough only if we can tell what the full time is
  if (/\bfull\b/.test(current(text)) && !OTHER_DAYS.test(text.toLowerCase())) return false
  return parts.some((c) => {
    const done = over(c)
    return done !== undefined && (answering || !ONLY_SCHOOL.test(done[0]))
  })
}

/** In reply to our question, a bare "No" or "I finished in June" needs no mention of what. "No idea" does */
const STOPPED = /^\s*(?:(?:no|nope|neither|not any ?more)\s*(?:$|[.!]|,?\s*(?=(?:i(?:'ve| have)? )?(?:just )?(?:finished|left|graduated|dropped|stopped|quit|not (?:studying|any ?more))))|(?:i'?ve |i have |i )?(?:just )?(?:finished|left|graduated|dropped out|stopped|quit)(?=\s*(?:$|[,.!]|it\b|last\b|in\b)))/

/** How someone studies, from a reply to our question about it */
export function readStudy(text: string): PersonData['study'] | undefined {
  const reply = text.toLowerCase().replace(/’/g, "'")
  const stopped = STOPPED.test(reply) && !saysSomethingCurrent(text) && !/\bfull\b/.test(current(text))
  if (saysNotStudying(text, true) || stopped) return 'not_studying'
  if (!saysSomethingCurrent(text) && clauses(text).some((c) => over(c))) return undefined
  let t = current(text)
  const notFull = /\bnot\s+(?:a\s+)?full[\s-]*time\b/.test(t)
  t = t.replace(/\bnot\s+(?:a\s+)?(?:full|part)[\s-]*time\b/g, ' ')
  const part = /\bpart[\s-]*time\b/.test(t)
  const full = /\bfull\b/.test(t)
  if (part && full) return undefined
  if (part || (notFull && !full)) return 'part_time'

  const access = new RegExp(ACCESS.source).test(t)
  t = t.replace(ACCESS, ' ').replace(/\buniversity college\b/g, 'university')
  const advanced = ADVANCED.test(t)
  const further = access || FURTHER.test(t.replace(/\b(?:medical|med|law|dental|business) school\b/g, ' '))
  if (advanced && !further) return 'full_time_advanced'
  if (further && !advanced) return 'full_time_further'
  return advanced || full ? 'full_time' : undefined
}

/** How they study, from free text: only where the words plainly describe a course, not a job */
export function extractStudy(text: string): PersonData['study'] | undefined {
  if (saysNotStudying(text)) return 'not_studying'
  const t = current(text)
  const course = '(?:(?:university|uni|college|degree|masters|phd|pgce|undergraduate|postgraduate) )?(?:student|course|degree|study|masters|pgce)'
  const place = '(?:uni|university|college)'
  const mode = (time: string) => new RegExp(
    '\\b' + time + '[\\s-]*time (?:' + course + '|(?:at|in) ' + place + ')\\b|\\bstudy(?:ing)? ' + time + '[\\s-]*time\\b|\\b(?:' + course + '|(?:at|in) ' + place + '),? ' + time + '[\\s-]*time\\b')
  const found = mode('part').test(t) ? 'part' : mode('full').test(t) ? 'full' : undefined
  if (!found || (!saysStudying(text) && !/\b(?:degree|course|masters|pgce)\b/.test(t))) return undefined
  if (found === 'part') return 'part_time'
  const level = readStudy(t)
  return level === 'full_time_advanced' || level === 'full_time_further' ? level : 'full_time'
}

const PARTNER = '(?:partner|wife|husband|boyfriend|girlfriend|fianc[eé]e?|other half)'
const COURSE_OF = '(?:\\s+at (?:uni\\w*|college)\\b)?'
/** "A student", "studying" or "full time at uni". "At college" alone may be an evening class */
const STUDIES = '(?:(?:a|an)\\s+)?(?:(?:(?:full|part)[\\s-]*time\\s+)?(?:(?:\\w+\\s+)?student\\b(?!\\s+(?:loan|debt|finance|nurse))|studying(?:\\s+(?:full|part)[\\s-]*time)?)(?:\\s+(?:full|part)[\\s-]*time)?' + COURSE_OF + '|(?:full|part)[\\s-]*time at (?:uni\\w*|college)\\b|at (?:uni\\w*|college)\\s+(?:full|part)[\\s-]*time)'
const PARTNER_STUDIES = new RegExp('\\b(?:my|our)\\s+' + PARTNER + "(?:'s|\\s+is|,?\\s+who(?:'s| is))\\s+(?:also\\s+)?" + STUDIES)
const BOTH_STUDY = new RegExp("\\b(?:we(?:'re| are)|both of us (?:are)?)\\s*(?:both\\s+)?(?:(?:full|part)[\\s-]*time\\s+)?(?:(?:\\w+\\s+)?students\\b|studying|at (?:uni\\w*|college)\\b)(?:\\s+(?:full|part)[\\s-]*time)?" + COURSE_OF)
const OCCASIONAL = /^[^.!?;,]{0,30}\b(?:(?:one|two|an?) (?:evening|night|day)|open days?)\b/

/** Whether a partner studies too, where the words say how much */
export function extractPartnerStudy(text: string): PersonData['partner_study'] | undefined {
  const t = text.toLowerCase().replace(/’/g, "'")
  const both = BOTH_STUDY.exec(t)
  const found = PARTNER_STUDIES.exec(t) ?? (both && /\bboth\b/.test(both[0]) ? both : null)
  if (!found || OCCASIONAL.test(t.slice(found.index + found[0].length))) return undefined
  const said = found[0]
  if (/\bpart[\s-]*time\b/.test(said)) return 'not_studying'
  if (/\buni\w*\b/.test(said) || ADVANCED.test(said)) return 'full_time_advanced'
  if (FURTHER.test(said)) return 'full_time_further'
  return /\bfull[\s-]*time\b/.test(said) ? 'full_time' : undefined
}

/** In reply to our question about a partner's studies */
export function readPartnerStudy(text: string): PersonData['partner_study'] | undefined {
  const t = text.toLowerCase().replace(/’/g, "'")
  if (/\b(?:no idea|not sure|dunno|don't know|unsure|skip)\b/.test(t)) return undefined
  if (/^\s*(?:no|nope)\b/.test(t)) return 'not_studying'
  // A job alongside the course says nothing about the course
  const course = t.replace(/\b(?:works?|working)(?:\s+(?:part|full)[\s-]*time)?(?:\s+(?:at |on )?week\w+)?|\b(?:part|full)[\s-]*time (?:job|work)\b/g, ' ')
  if (/\bnot (?:a )?(?:full[\s-]*time )?(?:student|studying)\b/.test(course)) return 'not_studying'
  if (/\bpart[\s-]*time\b/.test(course) && !/\bfull\b/.test(course)) return 'not_studying'
  if (ADVANCED.test(course) && !FURTHER.test(course)) return 'full_time_advanced'
  if (FURTHER.test(course) && !ADVANCED.test(course)) return 'full_time_further'
  if (/\b(?:yes|yeah|yep|full|student|studying|studies)\b/.test(course)) return 'full_time'
  return /\bwork/.test(t) ? 'not_studying' : undefined
}
