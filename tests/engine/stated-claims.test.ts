import { describe, expect, it } from 'vitest'
import { extractClaimedBenefits } from '../../src/services/claimed-benefits.ts'

describe('a benefit mentioned after bad news', () => {
  it('still counts when they begin again with I', () => {
    for (const text of ["I lost my job and I'm on Universal Credit.", 'I never married and I get PIP', 'I applied last year and now I get PIP']) {
      expect(extractClaimedBenefits(text).length, text).toBe(1)
    }
  })

  it('does not count what they have not got', () => {
    for (const text of ['I lost my job and want Universal Credit', 'I have a job and I want to know about Universal Credit', 'I am not on PIP and Universal Credit', 'I lost my job and I applied for Universal Credit']) {
      expect(extractClaimedBenefits(text), text).toEqual([])
    }
  })
})
