import { describe, expect, it } from 'vitest'
// @ts-expect-error plain JavaScript, as the Lambda runs it
import { CALLER_KEEP_DAYS, CALLER_SHARE, ONE_CALLER, REAL, REHEARSAL, createMeter, isRehearsal, mostItCouldCost, setAside, setAsideForCaller, wasNotCharged, whatItCost } from '../../lambda/chat/spend.mjs'
// @ts-expect-error plain JavaScript, as the Lambda runs it
import { LIMITS } from '../../lambda/chat/limit.mjs'

type Input = { Key: { day: { S: string } }; ConditionExpression?: string; ExpressionAttributeValues: Record<string, { N: string }> }

/** One total per day, updated on the same condition DynamoDB would apply */
function table() {
  const days = new Map<string, number>()
  const update = async (input: Input) => {
    const day = input.Key.day.S
    const held = days.get(day)
    if (input.ConditionExpression && held !== undefined && held > Number(input.ExpressionAttributeValues[':room'].N))
      throw Object.assign(new Error('full'), { name: 'ConditionalCheckFailedException' })
    days.set(day, (held ?? 0) + Number(input.ExpressionAttributeValues[':amount'].N))
  }
  return { days, update }
}

const request = { system: 'x'.repeat(17000), messages: [{ role: 'user', content: 'I lost my job' }] }
const largest = { system: 'x'.repeat(LIMITS.systemChars), messages: [{ role: 'user', content: 'x'.repeat(LIMITS.conversationChars) }] }

describe('the daily spend limit', () => {
  it('prices an ordinary reply at about a tenth of a penny, and never more than it set aside', () => {
    const cost = whatItCost(request, { inputTokens: 4250, outputTokens: 67 }, 'That sounds hard.')
    expect(cost).toBeGreaterThan(1000)
    expect(cost).toBeLessThan(1500)
    expect(mostItCouldCost(request)).toBeGreaterThan(cost)
    expect(mostItCouldCost(largest)).toBeLessThan(30_000)
  })

  it('never sets aside more than the limit, however many ask at once', async () => {
    const { days, update } = table()
    const meter = createMeter({ update, table: 't', capUsd: 5 })
    const amount = mostItCouldCost(largest)
    const granted = (await Promise.all(Array.from({ length: 600 }, () => meter.reserve(amount)))).filter(Boolean)
    expect(granted.length).toBe(Math.floor(5e6 / amount))
    expect([...days.values()][0]).toBeLessThanOrEqual(5e6)
  })

  it('gives back what a request did not use, and starts again the next day', async () => {
    const { days, update } = table()
    let today = new Date('2026-12-04T23:00:00Z')
    const meter = createMeter({ update, table: 't', capUsd: 0.02, now: () => today })
    const first = await meter.reserve(15_000)
    expect(await meter.reserve(15_000)).toBeNull()
    await first!.settle(1_000)
    expect(days.get('2026-12-04')).toBe(1_000)
    expect(await meter.reserve(15_000)).not.toBeNull()
    today = new Date('2026-12-05T00:00:01Z')
    expect(await meter.reserve(15_000)).not.toBeNull()
  })

  it('does not guess when the total cannot be kept', async () => {
    const meter = createMeter({ update: async () => { throw new Error('no table') }, table: 't', capUsd: 5 })
    await expect(meter.reserve(100)).rejects.toThrow('no table')
  })
})

describe('a rehearsal of the daily spend limit', () => {
  const day = new Date('2026-12-04T12:00:00Z')

  it('keeps its own total, so a full rehearsal total refuses no visitor', async () => {
    const { days, update } = table()
    const real = createMeter({ update, table: 't', capUsd: 5, now: () => day })
    const rehearsal = createMeter({ update, table: 't', capUsd: 5, now: () => day, keyPrefix: 'test-' })
    days.set('test-2026-12-04', 1_000_000_000)

    const logged: unknown[] = []
    expect(await setAside(rehearsal, 1000, REHEARSAL, (...words: unknown[]) => logged.push(...words))).toEqual({ refuse: 429 })
    expect(logged).toEqual(['SPEND_CAP_TEST_REFUSED'])

    const visitor = await setAside(real, 1000, REAL, () => { throw new Error('a visitor was refused') })
    expect(visitor.reserved).toBeTruthy()
    expect(days.get('2026-12-04')).toBe(1000)
  })

  it('cannot set off the real alarm, or the real limit the test alarm', () => {
    const real = Object.values(REAL) as string[]
    const rehearsal = Object.values(REHEARSAL) as string[]
    for (const word of real) for (const other of rehearsal) {
      expect(other).not.toContain(word)
      expect(word).not.toContain(other)
    }
  })

  it('says which alarm to raise when the total is full or cannot be kept', async () => {
    const full = { reserve: async () => null }
    const broken = { reserve: async () => { throw new Error('no table') } }
    const logged: unknown[] = []
    const log = (word: unknown) => logged.push(word)
    expect(await setAside(full, 1, REAL, log)).toEqual({ refuse: 429 })
    expect(await setAside(broken, 1, REAL, log)).toEqual({ refuse: 503 })
    expect(logged).toEqual(['SPEND_CAP_REACHED', 'SPEND_METER_FAILED'])
  })

  it('can only be asked for by calling the function directly, never through the website', () => {
    expect(isRehearsal({ spendCapTest: true })).toBe(true)
    // What API Gateway hands the function when a visitor sends the same words
    expect(isRehearsal({ requestContext: {}, body: '{"spendCapTest":true}' })).toBe(false)
    expect(isRehearsal({ spendCapTest: true, requestContext: {} })).toBe(false)
    expect(isRehearsal({ spendCapTest: true, body: '{}' })).toBe(false)
    expect(isRehearsal({ spendCapTest: 'true' })).toBe(false)
    expect(isRehearsal({})).toBe(false)
  })
})

describe("one connection's share of the day", () => {
  const day = new Date('2026-12-03T10:00:00Z')
  const meters = (who = 'abc') => {
    const { days, update } = table()
    return {
      days,
      day: createMeter({ update, table: 't', capUsd: 5, now: () => day }),
      caller: createMeter({ update, table: 't', capUsd: 5 * CALLER_SHARE, now: () => day, keyPrefix: `caller-${who}-`, keepDays: CALLER_KEEP_DAYS }),
    }
  }

  it('stops one connection at its share, and leaves the day open to everyone else', async () => {
    const { days, day: all, caller } = meters()
    const logged: unknown[] = []
    const log = (word: unknown) => logged.push(word)
    const amount = 100_000
    let taken = 0
    while (!(await setAsideForCaller({ caller, day: all }, amount, log)).refuse) taken++
    // A fifth of $5, in steps of 10 cents
    expect(taken).toBe(10)
    expect(days.get('caller-abc-2026-12-03')).toBe(1_000_000)
    expect(days.get('2026-12-03')).toBe(1_000_000)
    // No alarm: the service is not switched off
    expect(logged).toEqual([ONE_CALLER.full])
    expect(logged).not.toContain(REAL.full)
    // Someone else is still answered
    const other = createMeter({ update: async () => {}, table: 't', capUsd: 1, now: () => day, keyPrefix: 'caller-xyz-' })
    expect((await setAsideForCaller({ caller: other, day: all }, amount, log)).refuse).toBeUndefined()
  })

  it('corrects both totals to what a request cost, and gives it all back when nothing was charged', async () => {
    const { days, day: all, caller } = meters()
    const first = await setAsideForCaller({ caller, day: all }, 5_000)
    await first.reserved.settle(2_000)
    expect([days.get('2026-12-03'), days.get('caller-abc-2026-12-03')]).toEqual([2_000, 2_000])
    const second = await setAsideForCaller({ caller, day: all }, 5_000)
    await second.reserved.settle(0)
    expect([days.get('2026-12-03'), days.get('caller-abc-2026-12-03')]).toEqual([2_000, 2_000])
  })

  it("takes nothing from a connection's share when the day is already full", async () => {
    const { days, update } = table()
    const all = createMeter({ update, table: 't', capUsd: 0.001, now: () => day })
    const caller = createMeter({ update, table: 't', capUsd: 1, now: () => day, keyPrefix: 'caller-abc-' })
    const logged: unknown[] = []
    expect(await setAsideForCaller({ caller, day: all }, 5_000, (word: unknown) => logged.push(word))).toEqual({ refuse: 429 })
    expect(days.get('caller-abc-2026-12-03')).toBe(0)
    expect(logged).toEqual([REAL.full])
  })

  it("keeps a connection's total for two days, and the day's for three months", async () => {
    const kept: Record<string, number> = {}
    const update = async (input: Input) => {
      kept[input.Key.day.S] = Number(input.ExpressionAttributeValues[':expires'].N) - day.getTime() / 1000
    }
    await createMeter({ update, table: 't', capUsd: 5, now: () => day }).reserve(1)
    await createMeter({ update, table: 't', capUsd: 1, now: () => day, keyPrefix: 'caller-abc-', keepDays: CALLER_KEEP_DAYS }).reserve(1)
    expect(kept).toEqual({ '2026-12-03': 90 * 86400, 'caller-abc-2026-12-03': 2 * 86400 })
  })

  it('gives the money back only for failures the model never charges for', () => {
    expect(wasNotCharged({ name: 'ThrottlingException' })).toBe(true)
    expect(wasNotCharged({ name: 'ValidationException' })).toBe(true)
    // It may have run: the money stays counted
    expect(wasNotCharged({ name: 'ModelTimeoutException' })).toBe(false)
    expect(wasNotCharged(new Error('socket hang up'))).toBe(false)
    expect(wasNotCharged(undefined)).toBe(false)
  })
})
