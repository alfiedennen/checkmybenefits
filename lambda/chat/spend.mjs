/**
 * A hard limit on what the model may cost in a day.
 *
 * Each request sets aside the most it could cost before the model is called,
 * and corrects that to what it did cost afterwards. The running total is one
 * DynamoDB item per day (UTC), updated on condition that it stays under the
 * limit, so every running copy of the function shares it. If the total can't be
 * read or written, the model is not called: the app carries on without it.
 */

/** USD, from AWS's price list for London, publication 2026-12-01 */
export const PRICES = {
  inputPer1000Tokens: 0.000084,
  outputPer1000Tokens: 0.000336,
  /** Guardrail: content and topic filters $0.00015 each, personal details $0.0001, per 1,000 characters */
  guardrailPer1000Characters: 0.0004,
}

export const MAX_OUTPUT_TOKENS = 1500

/** The guardrail reads the conversation and the reply, not the app's instructions */
const textUnits = (texts) => texts.reduce((units, text) => units + Math.ceil(text.length / 1000), 0)

const microDollars = ({ inputTokens, outputTokens, units }) =>
  Math.ceil(
    1e6 * ((inputTokens * PRICES.inputPer1000Tokens + outputTokens * PRICES.outputPer1000Tokens) / 1000 + units * PRICES.guardrailPer1000Characters),
  )

/** The most a request could cost, in millionths of a dollar */
export function mostItCouldCost({ system, messages }) {
  const characters = messages.reduce((n, m) => n + m.content.length, system.length)
  return microDollars({
    // Generous: English runs at about four characters to a token
    inputTokens: Math.ceil(characters / 3),
    outputTokens: MAX_OUTPUT_TOKENS,
    units: textUnits(messages.map((m) => m.content)) + Math.ceil((MAX_OUTPUT_TOKENS * 4) / 1000),
  })
}

/** What a request did cost, from the token counts the model returned */
export function whatItCost({ messages }, usage, reply) {
  return microDollars({
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    units: textUnits([...messages.map((m) => m.content), reply]),
  })
}

/** `update` sends a DynamoDB UpdateItem input */
export function createMeter({ update, table, capUsd, now = () => new Date() }) {
  const cap = Math.round(capUsd * 1e6)
  const add = (day, amount, extra = {}) =>
    update({
      TableName: table,
      Key: { day: { S: day } },
      UpdateExpression: 'ADD micros :amount SET expires = if_not_exists(expires, :expires)',
      ...extra,
      ExpressionAttributeValues: {
        ':amount': { N: String(amount) },
        // Kept for three months, to look back at
        ':expires': { N: String(Math.floor(now().getTime() / 1000) + 90 * 86400) },
        ...extra.ExpressionAttributeValues,
      },
    })

  return {
    /** Sets money aside, or returns null if today's limit doesn't have room for it */
    async reserve(amount) {
      if (amount > cap) return null
      const day = now().toISOString().slice(0, 10)
      try {
        await add(day, amount, {
          ConditionExpression: 'attribute_not_exists(micros) OR micros <= :room',
          ExpressionAttributeValues: { ':room': { N: String(cap - amount) } },
        })
      } catch (err) {
        if (err.name === 'ConditionalCheckFailedException') return null
        throw err
      }
      return { settle: (actual) => add(day, actual - amount) }
    },
  }
}
