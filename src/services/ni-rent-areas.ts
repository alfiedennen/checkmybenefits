/**
 * Northern Ireland sets its own Local Housing Allowance, weekly, for eight areas
 * listed by postcode district. The list is the Housing Executive's:
 * https://www.nihe.gov.uk/current-LHA-rent-levels
 */
import benefitRates from '../data/benefit-rates.json'
import type { RentArea } from './rent-areas.ts'

const span = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i)

const AREAS: Array<[key: string, name: string, districts: number[]]> = [
  ['belfast', 'Belfast', span(1, 16)],
  ['lough_neagh_upper', 'Lough Neagh Upper', [29, ...span(36, 46), 80]],
  ['lough_neagh_lower', 'Lough Neagh Lower', [25, ...span(62, 67), ...span(69, 71)]],
  ['north', 'North', span(51, 57)],
  ['north_west', 'North West', [47, 48, 49, 82]],
  ['south', 'South', [32, 34, 35, 60, 61, 68]],
  ['south_east', 'South East', [...span(17, 24), 26, 27, 28, 30, 31, 33]],
  ['south_west', 'South West', [...span(74, 79), 81, 92, 93, 94]],
]

export function niRentAreas(outcode: string): RentArea[] {
  const district = Number(outcode.slice(2))
  const found = AREAS.find(([, , districts]) => districts.includes(district))
  if (!found) return []
  const rates = benefitRates.rates.nir as Record<string, number>
  const monthly = [0, 1, 2, 3, 4].map((size) => Math.round((rates[`rent_${found[0]}_${size}`] * 52 * 100) / 12) / 100)
  return [{ name: found[1], monthly }]
}
