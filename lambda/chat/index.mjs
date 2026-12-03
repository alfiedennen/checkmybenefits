import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime'
import { DynamoDBClient, UpdateItemCommand } from '@aws-sdk/client-dynamodb'
// Built from src/services/chat-instructions.ts by `npm run build:chat`
import { instructionsFor } from './instructions.mjs'
import { allowedFrom, callerKey, callerOf, createLimiter, readRequest } from './limit.mjs'
import {
  CALLER_KEEP_DAYS,
  CALLER_SHARE,
  MAX_OUTPUT_TOKENS,
  REHEARSAL,
  createMeter,
  isRehearsal,
  mostItCouldCost,
  setAside,
  setAsideForCaller,
  wasNotCharged,
  whatItCost,
} from './spend.mjs'

const client = new BedrockRuntimeClient({ region: 'eu-west-2' })
const MODEL_ID = 'amazon.nova-lite-v1:0'
const allow = createLimiter()
const database = new DynamoDBClient({ region: 'eu-west-2' })
const DAILY_CAP_USD = Number(process.env.DAILY_CAP_USD) || 5
const meterFor = (keyPrefix, extra = {}) =>
  process.env.SPEND_TABLE
    ? createMeter({
        update: (input) => database.send(new UpdateItemCommand(input)),
        table: process.env.SPEND_TABLE,
        capUsd: DAILY_CAP_USD,
        keyPrefix,
        ...extra,
      })
    : null
const meter = meterFor('')
// A second total that no visitor's request touches, for rehearsing the limit: scripts/rehearse-spend-cap.sh
const rehearsalMeter = meterFor('test-')
// Each connection's own share of the day, under a scrambled form of its address
const callerMeter = (who) =>
  meterFor(`caller-${callerKey(who, process.env.EDGE_SECRET)}-`, { capUsd: DAILY_CAP_USD * CALLER_SHARE, keepDays: CALLER_KEEP_DAYS })
const REFUSALS = { 429: "Today's limit has been reached", 503: 'Chat is unavailable' }
const refusal = (status) => response(status, { error: REFUSALS[status] })

export async function handler(event) {
  // The model is not called and the real total is not read or written
  if (isRehearsal(event)) {
    if (!rehearsalMeter) return response(503, { error: 'No spend total is set up' })
    const { refuse } = await setAside(rehearsalMeter, mostItCouldCost({ system: '', messages: [{ content: 'rehearsal' }] }), REHEARSAL)
    return refuse ? refusal(refuse) : response(200, { rehearsal: 'The rehearsal total has room' })
  }

  // Only the site's own page, through the site's own front door
  if (!allowedFrom(event, { edgeSecret: process.env.EDGE_SECRET })) {
    return response(403, { error: 'Not allowed' })
  }

  const who = callerOf(event)
  if (!allow(who)) {
    return response(429, { error: 'Too many requests. Please wait a few minutes.' })
  }

  let reserved
  try {
    const read = readRequest(event.body)
    if (read.error) return response(read.status, { error: read.error })
    // The service writes the instructions. The caller says only where the conversation has got to
    const request = { system: instructionsFor(read.context), messages: read.messages }

    if (meter) {
      const aside = await setAsideForCaller({ caller: callerMeter(who), day: meter }, mostItCouldCost(request))
      if (aside.refuse) return refusal(aside.refuse)
      reserved = aside.reserved
    }

    const bedrockMessages = request.messages.map((m) => ({
      role: m.role,
      content: [{ text: m.content }],
    }))

    const command = new ConverseCommand({
      modelId: MODEL_ID,
      system: [{ text: request.system }],
      messages: bedrockMessages,
      inferenceConfig: { maxTokens: MAX_OUTPUT_TOKENS, temperature: 0.7 },
      guardrailConfig: {
        guardrailIdentifier: process.env.GUARDRAIL_ID,
        guardrailVersion: process.env.GUARDRAIL_VERSION,
      },
    })

    const result = await client.send(command)
    if (reserved && result.usage) {
      const reply = result.output?.message?.content?.map((block) => block.text ?? '').join('') ?? ''
      await reserved.settle(whatItCost(request, result.usage, reply)).catch((err) => console.error('SPEND_METER_FAILED', err))
    }

    // Handle guardrail intervention
    if (result.stopReason === 'guardrail_intervened') {
      const blockedText = result.output?.message?.content
        ?.map((block) => ('text' in block ? block.text : ''))
        .join('') ?? "I can only help with questions about UK benefits and entitlements. Please try rephrasing your question."

      return response(200, { content: [{ type: 'text', text: blockedText }] })
    }

    const text = result.output?.message?.content
      ?.map((block) => ('text' in block ? block.text : ''))
      .join('') ?? ''

    // Return Anthropic-compatible response shape so the frontend works unchanged
    return response(200, { content: [{ type: 'text', text }] })
  } catch (err) {
    // A call the model refused or never took costs nothing, so the money goes back.
    // After any other failure it stays counted: the call may have been charged
    if (reserved && wasNotCharged(err)) await reserved.settle(0).catch((failed) => console.error('SPEND_METER_FAILED', failed))
    console.error('Bedrock error:', err?.name, err?.message)
    return response(500, { error: 'Failed to call Bedrock' })
  }
}

// No cross-origin headers: the page is on the same site as this service, and
// no other website has any business calling it
function response(statusCode, body) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }
}
