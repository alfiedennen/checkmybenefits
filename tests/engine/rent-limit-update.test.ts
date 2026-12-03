import { describe, expect, it } from 'vitest'
import { decodeCsv, parseRentCsv, publicationUrl, updateRentLimits, type RentLimits } from '../../scripts/rent-limit-helpers.ts'
import { taxYearFor } from '../../src/utils/tax-year.ts'

// The layout of the published spreadsheets, saved from Excel
const CSV = [
  'BRMA,Monthly UC LHA rates 2027 to 2028 - SAR,1 Bed 2027 to 2028,2 Bed 2027 to 2028,3 Bed 2027 to 2028,4 Bed 2027 to 2028',
  'Ashford,£400.00,£760.00,£860.00,"£1,110.00","£1,450.00"',
  'Bradford and South Dales,£320.00,£420.00,£520.00,£620.00,£720.00',
  'Renfrewshire/ Inverclyde,£350.00,£450.00,£550.00,£650.00,£750.00',
  '',
].join('\r\n')

const held: RentLimits = {
  tax_year: '2026-27',
  source: publicationUrl('2026-27'),
  note: 'n',
  areas: [
    { name: 'Renfrewshire/Inverclyde', monthly: [350, 450, 550, 650, 750] },
    { name: 'Ashford', monthly: [393.24, 750, 850, 1097.8, 1440] },
    { name: 'Bradford & South Dales', monthly: [320, 420, 520, 620, 720] },
  ],
}

describe('rent limits keep themselves current', () => {
  it('looks for the publication of the tax year it is', () => {
    expect(publicationUrl(taxYearFor(new Date(Date.UTC(2027, 3, 5))))).toMatch(/2026-to-2027$/)
    expect(publicationUrl(taxYearFor(new Date(Date.UTC(2027, 3, 6))))).toMatch(/2027-to-2028$/)
    expect(publicationUrl('2099-00')).toMatch(/2099-to-2100$/)
  })

  it('reads the pound sign however the file was saved', () => {
    expect(decodeCsv(new Uint8Array([0xa3, 0x31]))).toBe('£1')
    expect(decodeCsv(new TextEncoder().encode('£1'))).toBe('£1')
  })

  it('reads thousands inside quotes', () => {
    expect(parseRentCsv(CSV)[0]).toEqual({ name: 'Ashford', monthly: [400, 760, 860, 1110, 1450] })
  })

  it('refuses a layout it does not know, or a missing figure', () => {
    expect(() => parseRentCsv('Area,Weekly\nAshford,£1')).toThrow(/columns/)
    expect(() => parseRentCsv(CSV.replace('£760.00', 'n/a'))).toThrow(/Ashford/)
  })

  it('takes the new figures, leaving each area in its place and under our name', () => {
    const { next, changes, problems } = updateRentLimits(held, parseRentCsv(CSV), '2027-28')
    expect(problems).toEqual([])
    expect(next).toMatchObject({ tax_year: '2027-28', source: publicationUrl('2027-28') })
    expect(next!.areas.map((a) => a.name)).toEqual(held.areas.map((a) => a.name))
    expect(next!.areas[1].monthly).toEqual([400, 760, 860, 1110, 1450])
    expect(changes).toHaveLength(5)
  })

  it('writes nothing if an area has gone or appeared', () => {
    const { next, problems } = updateRentLimits(held, parseRentCsv(CSV).slice(1), '2027-28')
    expect(next).toBeUndefined()
    expect(problems.join()).toContain('Ashford is not in the published list')
  })

  it.each([['£1,200.00', 'a jump'], ['£500.00', 'a drop']])('writes nothing after %s, which is %s too big to believe', (figure) => {
    const { next, problems } = updateRentLimits(held, parseRentCsv(CSV.replace('£760.00', figure.includes(',') ? `"${figure}"` : figure)), '2027-28')
    expect(next).toBeUndefined()
    expect(problems[0]).toContain('too big a change')
  })
})
