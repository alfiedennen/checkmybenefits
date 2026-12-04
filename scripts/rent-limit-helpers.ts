/**
 * The pure part of the rent limit update, kept apart so it can be tested without
 * a network. GOV.UK publishes the Local Housing Allowance rates for each tax
 * year as one spreadsheet each for England, Scotland and Wales.
 */

export interface RentArea {
  name: string
  /** £ a month: a room in a shared home, then 1 to 4 bedrooms */
  monthly: number[]
}

export interface RentLimits {
  tax_year: string
  source: string
  note: string
  areas: RentArea[]
}

export const NATIONS = ['England', 'Scotland', 'Wales'] as const

/** "2026-27" is published at an address ending "2026-to-2027" */
export function publicationUrl(taxYear: string): string {
  const from = Number(taxYear.slice(0, 4))
  return `https://www.gov.uk/government/publications/universal-credit-local-housing-allowance-rates-${from}-to-${from + 1}`
}

/** The spreadsheets are saved from Excel, so they may not be UTF-8: a lone £ byte shows which */
export function decodeCsv(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

/** Rows of cells. A quoted cell may hold commas, as "£1,097.80" does */
function cells(csv: string): string[][] {
  return csv.split(/\r?\n/).filter((line) => line.trim()).map((line) =>
    [...line.matchAll(/(?:^|,)("(?:[^"]|"")*"|[^,]*)/g)].map((m) => m[1].replace(/^"|"$/g, '').replace(/""/g, '"').trim()))
}

const money = (cell: string | undefined): number => Number((cell ?? '').replace(/[£,\s]/g, '') || NaN)

/** The areas in one nation's spreadsheet. Throws rather than guess at a layout it does not know */
export function parseRentCsv(csv: string): RentArea[] {
  const [head, ...rows] = cells(csv)
  const columns = ['BRMA', 'SAR', '1 Bed', '2 Bed', '3 Bed', '4 Bed']
  if (!head || columns.some((name, i) => !head[i]?.includes(name))) throw new Error(`columns are not ${columns.join(', ')}: ${head?.join(' | ')}`)
  return rows.filter((row) => row[0]).map((row) => {
    const monthly = [1, 2, 3, 4, 5].map((i) => money(row[i]))
    if (monthly.some((n) => !(n > 0))) throw new Error(`${row[0]}: not five amounts (${row.slice(1).join(' | ')})`)
    return { name: row[0], monthly }
  })
}

/** A rise or fall bigger than this is more likely a misread than a new rate */
const MOST_RISE = 0.4
const MOST_FALL = 0.15
const SIZES = ['shared room', '1 bedroom', '2 bedrooms', '3 bedrooms', '4 bedrooms']

export interface RentUpdate {
  /** The new file, or nothing if a person has to look first */
  next?: RentLimits
  changes: string[]
  problems: string[]
}

/** The spreadsheets write "and" where we write "&", and space a "/" now and then */
const same = (name: string): string => name.toLowerCase().replace(/&/g, 'and').replace(/ ?\/ ?/g, '/').replace(/\s+/g, ' ').trim()

/**
 * The file as it would be with the published figures. Areas keep their places,
 * because rent-areas.json points at them by position, so the published list must
 * name exactly the areas we hold.
 */
export function updateRentLimits(current: RentLimits, published: RentArea[], taxYear: string): RentUpdate {
  const byName = new Map(published.map((a) => [same(a.name), a.monthly]))
  const held = new Set(current.areas.map((a) => same(a.name)))
  const problems = [
    ...(byName.size !== published.length ? ['an area is listed twice'] : []),
    ...current.areas.filter((a) => !byName.has(same(a.name))).map((a) => `${a.name} is not in the published list`),
    ...published.filter((a) => !held.has(same(a.name))).map((a) => `${a.name} is new: rent-areas.json needs rebuilding to point at it`),
  ]
  const changes: string[] = []
  const areas = current.areas.map((area) => {
    const monthly = byName.get(same(area.name))
    if (!monthly) return area
    monthly.forEach((value, i) => {
      const old = area.monthly[i]
      if (value === old) return
      const moved = (value - old) / old
      const line = `${area.name}, ${SIZES[i]}: ${old} → ${value}`
      if (moved > MOST_RISE || moved < -MOST_FALL) problems.push(`${line} is too big a change to take unchecked`)
      else changes.push(line)
    })
    return { name: area.name, monthly }
  })
  if (problems.length > 0) return { changes, problems }
  return { next: { ...current, tax_year: taxYear, source: publicationUrl(taxYear), areas }, changes, problems }
}
