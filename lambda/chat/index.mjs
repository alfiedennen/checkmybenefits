import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime'
import { DynamoDBClient, UpdateItemCommand } from '@aws-sdk/client-dynamodb'
import { callerOf, createLimiter, readRequest } from './limit.mjs'
import { MAX_OUTPUT_TOKENS, REAL, REHEARSAL, createMeter, isRehearsal, mostItCouldCost, setAside, whatItCost } from './spend.mjs'

const client = new BedrockRuntimeClient({ region: 'eu-west-2' })
const MODEL_ID = 'amazon.nova-lite-v1:0'
const allow = createLimiter()
const database = new DynamoDBClient({ region: 'eu-west-2' })
const meterFor = (keyPrefix) =>
  process.env.SPEND_TABLE
    ? createMeter({
        update: (input) => database.send(new UpdateItemCommand(input)),
        table: process.env.SPEND_TABLE,
        capUsd: Number(process.env.DAILY_CAP_USD) || 5,
        keyPrefix,
      })
    : null
const meter = meterFor('')
// A second total that no visitor's request touches, for rehearsing the limit: scripts/rehearse-spend-cap.sh
const rehearsalMeter = meterFor('test-')
const REFUSALS = { 429: "Today's limit has been reached", 503: 'Chat is unavailable' }
const refusal = (status) => response(status, { error: REFUSALS[status] })

export async function handler(event) {
  // The model is not called and the real total is not read or written
  if (isRehearsal(event)) {
    if (!rehearsalMeter) return response(503, { error: 'No spend total is set up' })
    const { refuse } = await setAside(rehearsalMeter, mostItCouldCost({ system: '', messages: [{ content: 'rehearsal' }] }), REHEARSAL)
    return refuse ? refusal(refuse) : response(200, { rehearsal: 'The rehearsal total has room' })
  }

  // Handle CORS preflight
  if (event.requestContext?.http?.method === 'OPTIONS') {
    return {
      statusCode: 200,
      headers: corsHeaders(),
      body: '',
    }
  }

  if (!allow(callerOf(event))) {
    return response(429, { error: 'Too many requests. Please wait a few minutes.' })
  }

  try {
    const request = readRequest(event.body)
    if (request.error) return response(request.status, { error: request.error })
    const { system } = request

    let reserved
    if (meter) {
      const aside = await setAside(meter, mostItCouldCost(request), REAL)
      if (aside.refuse) return refusal(aside.refuse)
      reserved = aside.reserved
    }

    const bedrockMessages = request.messages.map((m) => ({
      role: m.role,
      content: [{ text: m.content }],
    }))

    const command = new ConverseCommand({
      modelId: MODEL_ID,
      system: [{ text: system }],
      messages: bedrockMessages,
      inferenceConfig: { maxTokens: MAX_OUTPUT_TOKENS, temperature: 0.7 },
      guardrailConfig: {
        guardrailIdentifier: process.env.GUARDRAIL_ID,
        guardrailVersion: process.env.GUARDRAIL_VERSION,
      },
    })

    // If the call fails, what was set aside stays counted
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
    console.error('Bedrock error:', err)
    return response(500, { error: 'Failed to call Bedrock' })
  }
}

function response(statusCode, body) {
  return {
    statusCode,
    headers: corsHeaders(),
    body: JSON.stringify(body),
  }
}

function corsHeaders() {
  return {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  }
}
