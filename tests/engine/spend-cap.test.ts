import { describe, expect, it } from 'vitest'
// @ts-expect-error plain JavaScript, as the Lambda runs it
import { createMeter, mostItCouldCost, whatItCost } from '../../lambda/chat/spend.mjs'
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
