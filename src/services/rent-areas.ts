/**
 * Which Broad Rental Market Area a postcode is in, and the monthly Local Housing
 * Allowance there. The data is large, so it is only loaded when it is needed.
 */
import { niRentAreas } from './ni-rent-areas.ts'

export interface RentArea {
  name: string
  /** £ a month: room in a shared home, then 1 to 4 bedrooms */
  monthly: number[]
}

type SectorEntry = number | [number, Record<string, string>]

const FULL = /^([A-Z]{1,2}\d[A-Z\d]?)(\d)([A-Z]{2})$/
const OUTCODE = /^[A-Z]{1,2}\d[A-Z\d]?$/

function inSector(entry: SectorEntry, unit: string): number {
  if (typeof entry === 'number') return entry
  const [usual, others] = entry
  const found = Object.entries(others).find(([, units]) => units.match(/../g)?.includes(unit))
  return found ? Number(found[0]) : usual
}

const everyArea = (entry: SectorEntry): number[] =>
  typeof entry === 'number' ? [entry] : [entry[0], ...Object.keys(entry[1]).map(Number)]

/** The areas a full postcode, or the first half of one, may be in. Empty if unknown. */
export async function rentAreasFor(postcode: string): Promise<RentArea[]> {
  const cleaned = postcode.toUpperCase().replace(/\s+/g, '')
  const full = FULL.exec(cleaned)
  if (!full && !OUTCODE.test(cleaned)) return []

  if (cleaned.startsWith('BT')) return niRentAreas(full ? full[1] : cleaned)

  const [areas, lookup] = await Promise.all([import('../data/rent-limits.json'), import('../data/rent-areas.json')])
  const sectors = lookup.default.sectors as unknown as Record<string, SectorEntry>

  const known = full ? sectors[`${full[1]} ${full[2]}`] : undefined
  let found: number[]
  if (known !== undefined) found = [inSector(known, full![3])]
  else {
    const outcode = full ? full[1] : cleaned
    found = Object.entries(sectors).filter(([sector]) => sector.startsWith(`${outcode} `)).flatMap(([, entry]) => everyArea(entry))
  }
  return [...new Set(found)].map((i) => areas.default.areas[i])
}
