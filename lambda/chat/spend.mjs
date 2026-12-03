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

/**
 * `update` sends a DynamoDB UpdateItem input. `keyPrefix` keeps a rehearsal's total, or
 * one connection's, apart from the real one. `keepDays` is how long a day's total stays.
 */
export function createMeter({ update, table, capUsd, now = () => new Date(), keyPrefix = '', keepDays = 90 }) {
  const cap = Math.round(capUsd * 1e6)
  const add = (day, amount, extra = {}) =>
    update({
      TableName: table,
      Key: { day: { S: day } },
      UpdateExpression: 'ADD micros :amount SET expires = if_not_exists(expires, :expires)',
      ...extra,
      ExpressionAttributeValues: {
        ':amount': { N: String(amount) },
        // The day's total is kept for three months, to look back at
        ':expires': { N: String(Math.floor(now().getTime() / 1000) + keepDays * 86400) },
        ...extra.ExpressionAttributeValues,
      },
    })

  return {
    /** Sets money aside, or returns null if today's limit doesn't have room for it */
    async reserve(amount) {
      if (amount > cap) return null
      const day = keyPrefix + now().toISOString().slice(0, 10)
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

/** What the CloudWatch alarms look for in the log. The rehearsal's words set off only the alarm marked as a test. */
export const REAL = { full: 'SPEND_CAP_REACHED', failed: 'SPEND_METER_FAILED' }
export const REHEARSAL = { full: 'SPEND_CAP_TEST_REFUSED', failed: 'SPEND_CAP_TEST_FAILED' }
/** One connection reaching its share sets off no alarm: the service is still open to everyone else */
export const ONE_CALLER = { full: 'CALLER_SHARE_REACHED', failed: 'SPEND_METER_FAILED' }

/**
 * The part of a day's limit one connection may use, so that no single caller can
 * close the chat for everyone. A full check costs a few cents, so a fifth of $5
 * is twenty or more checks a day from one address: enough for an advice centre.
 * Past it, the app carries on for that connection without the model.
 */
export const CALLER_SHARE = 0.2
/** A connection's total is named by a scrambled form of its address, and goes after this */
export const CALLER_KEEP_DAYS = 2

/** Errors from the model that are never charged for, so what was set aside can be given back */
const NOT_CHARGED = ['ThrottlingException', 'ValidationException', 'AccessDeniedException', 'ServiceUnavailableException', 'ModelNotReadyException', 'ResourceNotFoundException']
export const wasNotCharged = (err) => NOT_CHARGED.includes(err?.name)

/**
 * True only for a direct call to the function that asks for a rehearsal. A request
 * from the website arrives wrapped by API Gateway, with what the visitor sent inside
 * `body`, so no visitor can ask for one.
 */
export const isRehearsal = (event) => event?.spendCapTest === true && !event.requestContext && !('body' in event)

/** Sets money aside. Otherwise says which status to refuse with, and logs the word the alarm looks for. */
export async function setAside(meter, amount, words, log = console.error) {
  try {
    const reserved = await meter.reserve(amount)
    if (reserved) return { reserved }
    log(words.full)
    return { refuse: 429 }
  } catch (err) {
    log(words.failed, err)
    return { refuse: 503 }
  }
}

/**
 * Sets money aside against one connection's share, then against the day's limit.
 * `settle` corrects both to what the request did cost; `settle(0)` gives it all back.
 */
export async function setAsideForCaller({ caller, day }, amount, log = console.error) {
  const own = caller ? await setAside(caller, amount, ONE_CALLER, log) : {}
  if (own.refuse) return own
  const all = await setAside(day, amount, REAL, log)
  if (all.refuse) {
    await own.reserved?.settle(0).catch((err) => log(ONE_CALLER.failed, err))
    return all
  }
  return { reserved: { settle: (actual) => Promise.all([all.reserved.settle(actual), own.reserved?.settle(actual)]) } }
}
