/**
 * Lambda proxy for MissingBenefit MCP server.
 * Accepts mapped MB answers from the client, handles the MCP session
 * lifecycle (initialize → notify → tools/call), and returns the result.
 *
 * Env vars: MISSING_BENEFIT_API_KEY, and EDGE_SECRET once CloudFront sends it
 */
import { allowedFrom, callerOf, createLimiter } from './limit.mjs'

/** One lookup is made each time results are worked out */
const allow = createLimiter()
/** The answers for a large household come to about 2,000 characters */
const MAX_BODY_CHARS = 20_000

const MCP_URL = 'https://missingbenefit.com/mcp'
const TIMEOUT_MS = 15000

export async function handler(event) {
  // Only the site's own page, through the site's own front door, and not too often
  if (!allowedFrom(event, { edgeSecret: process.env.EDGE_SECRET })) return response(403, { error: 'Not allowed' })
  if (!allow(callerOf(event))) return response(429, { error: 'Too many requests. Please wait a few minutes.' })
  if ((event.body ?? '').length > MAX_BODY_CHARS) return response(413, { error: 'Request too large' })

  try {
    const body = JSON.parse(event.body || '{}')
    const { answers } = body

    if (!answers || typeof answers !== 'object') {
      return response(400, { error: 'Missing answers object' })
    }

    const apiKey = process.env.MISSING_BENEFIT_API_KEY
    if (!apiKey) {
      console.error('MISSING_BENEFIT_API_KEY not configured')
      return response(500, { error: 'API key not configured' })
    }

    const result = await callMCP(apiKey, answers)
    if (!result) {
      return response(502, { error: 'MissingBenefit MCP server unavailable' })
    }

    return response(200, result)
  } catch (err) {
    // Not the whole error: one from unreadable JSON quotes some of what was sent
    console.error('MissingBenefit proxy error:', err?.name, err instanceof SyntaxError ? '' : err?.message)
    return response(500, { error: 'Internal error' })
  }
}

async function callMCP(apiKey, answers) {
  const headers = {
    'Authorization': `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
    'Accept': 'application/json, text/event-stream',
  }

  // Step 1: Initialize MCP session
  const initRes = await mcpRequest(headers, null, {
    jsonrpc: '2.0',
    method: 'initialize',
    params: {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'checkmybenefits-proxy', version: '1.0' },
    },
    id: 1,
  })

  if (!initRes) return null

  // Extract session ID from response headers
  const sessionId = initRes.sessionId
  if (!sessionId) {
    console.error('No Mcp-Session-Id in init response')
    return null
  }

  const sessionHeaders = { ...headers, 'Mcp-Session-Id': sessionId }

  try {
    // Step 2: Send initialized notification
    await mcpRequest(sessionHeaders, sessionId, {
      jsonrpc: '2.0',
      method: 'notifications/initialized',
      params: {},
    })

    // Step 3: Call calculate-benefits
    const calcRes = await mcpRequest(sessionHeaders, sessionId, {
      jsonrpc: '2.0',
      method: 'tools/call',
      params: {
        name: 'calculate-benefits',
        arguments: { answers, skipDataCheck: true },
      },
      id: 2,
    })

    return extractCalculation(calcRes?.data)
  } finally {
    // Step 4: Close the session. MissingBenefit limits the number of active
    // sessions per key; leaving them open exhausts the quota and every later
    // call is refused with HTTP 429.
    await closeSession(sessionHeaders)
  }
}

/**
 * Pull the calculation out of a tools/call response. The server has returned
 * it as JSON text, as structured content, and (when it wants more answers)
 * as plain-text guidance with no calculation at all.
 */
export function extractCalculation(data) {
  if (data?.error) {
    console.error('MCP error:', data.error.code, String(data.error.message ?? '').slice(0, 160))
    return null
  }
  const result = data?.result
  if (!result) return null

  if (looksLikeCalculation(result.structuredContent)) return result.structuredContent

  const texts = (result.content ?? []).filter((c) => c?.type === 'text' && typeof c.text === 'string').map((c) => c.text)
  for (const text of texts) {
    const parsed = parseJsonLoosely(text)
    if (looksLikeCalculation(parsed)) return parsed
  }

  // Log only a short prefix: enough to see what the server said, not the person's answers
  console.error('No calculation in MCP response. First text block starts:', JSON.stringify((texts[0] ?? '').slice(0, 120)))
  return null
}

function looksLikeCalculation(value) {
  return Boolean(value) && typeof value === 'object' && Array.isArray(value.benefits)
}

/** Parse text that is JSON, or that contains one JSON object among other text. */
function parseJsonLoosely(text) {
  try {
    return JSON.parse(text)
  } catch {
    const start = text.indexOf('{')
    const end = text.lastIndexOf('}')
    if (start === -1 || end <= start) return null
    try {
      return JSON.parse(text.slice(start, end + 1))
    } catch {
      return null
    }
  }
}

async function closeSession(sessionHeaders) {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), 5000)
  try {
    await fetch(MCP_URL, { method: 'DELETE', headers: sessionHeaders, signal: controller.signal })
  } catch (err) {
    console.error('Failed to close MCP session:', err.message)
  } finally {
    clearTimeout(timeoutId)
  }
}

async function mcpRequest(headers, sessionId, body) {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS)

  try {
    const res = await fetch(MCP_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    })

    clearTimeout(timeoutId)

    // Extract session ID from headers
    const sid = res.headers.get('mcp-session-id')

    // Notifications return 202/204 with no body
    if (res.status === 202 || res.status === 204) {
      return { sessionId: sid || sessionId, data: null }
    }

    // SSE responses: parse the data lines
    const text = await res.text()
    const dataLine = text.split('\n').find((l) => l.startsWith('data: '))
    if (dataLine) {
      const data = JSON.parse(dataLine.slice(6))
      return { sessionId: sid || sessionId, data }
    }

    // Plain JSON response
    try {
      const data = JSON.parse(text)
      return { sessionId: sid || sessionId, data }
    } catch {
      return { sessionId: sid || sessionId, data: null }
    }
  } catch (err) {
    clearTimeout(timeoutId)
    console.error('MCP request failed:', err.message)
    return null
  }
}

// No cross-origin headers: the page is on the same site as this service
function response(statusCode, body) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }
}
