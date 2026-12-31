/**
 * What every catalogue entry must carry, so that a new one cannot be added
 * half-finished and an old one cannot quietly go out of date.
 */
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import handChecks from '../../scripts/hand-checks.json'
import { handFindings, type HandCheck } from '../../scripts/page-check-helpers.ts'
import data from '../../src/data/entitlements.json'
import { hasRule } from '../../src/engine/eligibility-rules.ts'

interface Entry {
  id: string
  name: string
  short_description: string
  application_url?: string | null
  verified_on?: string[]
  review_by?: string
  available_until?: string
  nations?: Record<string, { name?: string; short_description?: string; application_url?: string }>
}

const entries = data.entitlements as unknown as Entry[]
const ISO_DATE = /^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/

describe('every entry', () => {
  it('has an id of its own', () => {
    const ids = entries.map((e) => e.id)
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([])
  })

  it('has a rule, without which it would be offered to everyone', () => {
    expect(entries.filter((e) => !hasRule(e.id)).map((e) => e.id)).toEqual([])
  })

  it('links only to secure pages', () => {
    const links = entries.flatMap((e) => [e.application_url, ...(e.verified_on ?? []), ...Object.values(e.nations ?? {}).map((n) => n.application_url)]
      .filter((u): u is string => Boolean(u)).map((u) => [e.id, u]))
    expect(links.filter(([, u]) => !u.startsWith('https://'))).toEqual([])
  })

  it('keeps every review date when the page check reads the catalogue', () => {
    // When an entry repeats a key, JSON.parse silently keeps only its last value.
    const source = readFileSync('src/data/entitlements.json', 'utf8')
    const dates = source.match(/"review_by"\s*:/g) ?? []
    expect(dates).toHaveLength(entries.filter((e) => e.review_by).length)
  })

  it('writes its dates the way the page check reads them', () => {
    const dates = entries.flatMap((e) => [e.review_by, e.available_until].filter(Boolean).map((d) => [e.id, d!]))
    expect(dates.filter(([, d]) => !ISO_DATE.test(d))).toEqual([])
  })

  it('has a date to look again if its wording names a recent year', () => {
    const wording = (e: Entry) => [e, ...Object.values(e.nations ?? {})].map((n) => `${n.name ?? ''} ${n.short_description ?? ''}`).join(' ')
    const undated = entries.filter((e) => /\b20(2[5-9]|3\d)\b/.test(wording(e)) && !e.review_by && !e.available_until)
    expect(undated.map((e) => e.id)).toEqual([])
  })
})

describe('things checked by hand', () => {
  const items = handChecks.items as HandCheck[]

  it('each say what to check, in a file that exists, and by when', () => {
    for (const item of items) {
      expect(item.what.length, item.id).toBeGreaterThan(20)
      expect(existsSync(resolve(__dirname, '../..', item.where)), `${item.id}: ${item.where}`).toBe(true)
      expect(item.review_by, item.id).toMatch(ISO_DATE)
    }
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length)
  })

  it('are reported once their date arrives and not before', () => {
    const item: HandCheck = { id: 'x', what: 'Something worth a look', where: 'src/engine/limits.ts', review_by: '2027-04-30' }
    expect(handFindings([item], '2027-04-29')).toEqual([])
    expect(handFindings([item], '2027-04-30')).toMatchObject([{ kind: 'review', entries: ['by hand: x'] }])
  })
})
