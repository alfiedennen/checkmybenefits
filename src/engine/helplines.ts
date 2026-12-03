/**
 * The phone lines the app points people to, and which of them fit where someone lives.
 * The numbers live in helplines.json, each with the page it was read from.
 */
import data from '../data/helplines.json'

export type Nation = 'england' | 'scotland' | 'wales' | 'northern_ireland'

export interface Line {
  id: string
  name: string
  phone?: string
  /** A number to text, and the word to send */
  sms?: string
  sms_word?: string
  url?: string
  note?: string
  /** Where it serves. Absent means the whole UK */
  nations?: Nation[]
  /** The page the number was read from */
  source?: string
}

/** A line as shown: one that serves part of the UK says which, when we don't know where the person is */
export interface ShownLine extends Line {
  where?: string
}

const LINES = data.lines as Line[]
const NATION_NAMES: Record<Nation, string> = { england: 'England', wales: 'Wales', scotland: 'Scotland', northern_ireland: 'Northern Ireland' }

export const nationName = (nation: Nation): string => NATION_NAMES[nation]

/**
 * These lines, for someone in `nation`. Not knowing where they are, every nation's
 * line is given and labelled, because the wrong one is no use in an emergency.
 */
export function linesFor(ids: string[], nation?: Nation): ShownLine[] {
  const shown: ShownLine[] = []
  for (const id of ids) {
    const line = LINES.find((l) => l.id === id)
    if (!line) throw new Error(`No helpline called ${id}`)
    if (!line.nations) shown.push(line)
    else if (!nation) shown.push({ ...line, where: line.nations.map(nationName).join(' and ') })
    else if (line.nations.includes(nation)) shown.push(line)
  }
  return shown
}

const ADVICE = ['advice_england', 'advice_wales', 'advice_scotland', 'advice_ni']

/** Free, independent benefits advice for where they live */
export const adviceLines = (nation?: Nation): ShownLine[] => linesFor(ADVICE, nation)

export const dial = (phone: string): string => `tel:${phone.replace(/\s/g, '')}`

/** One line in words, for places that can only show text */
export function inWords(line: ShownLine): string {
  const how = line.phone ? `on ${line.phone}` : line.sms ? `by texting ${line.sms_word} to ${line.sms}` : `at ${line.url?.replace(/^https?:\/\/(?:www\.)?/, '').replace(/\/$/, '')}`
  return `${line.name}${line.where ? ` (${line.where})` : ''} ${how}`
}
