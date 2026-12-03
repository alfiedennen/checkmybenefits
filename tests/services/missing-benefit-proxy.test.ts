import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
// @ts-expect-error plain JS Lambda module
import { extractCalculation, handler } from '../../lambda/missing-benefit/index.mjs'

const calculation = {
  totalMonthly: 100,
  totalAnnual: 1200,
  benefits: [{ id: 'council-tax-reduction', name: 'Council Tax Reduction', eligible: true, monthlyAmount: 100, annualAmount: 1200, description: '' }],
  calculatedAt: '2026-12-02',
  disclaimer: '',
}

describe('extractCalculation', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('reads a calculation returned as JSON text', () => {
    const data = { result: { content: [{ type: 'text', text: JSON.stringify(calculation) }] } }
    expect(extractCalculation(data)).toEqual(calculation)
  })

  it('reads a calculation returned as structured content', () => {
    const data = { result: { content: [{ type: 'text', text: 'Here is the calculation.' }], structuredContent: calculation } }
    expect(extractCalculation(data)).toEqual(calculation)
  })

  it('reads a calculation that follows a block of guidance text', () => {
    const data = { result: { content: [{ type: 'text', text: 'Ask only the questions below.' }, { type: 'text', text: JSON.stringify(calculation) }] } }
    expect(extractCalculation(data)).toEqual(calculation)
  })

  it('reads a calculation embedded in surrounding text', () => {
    const data = { result: { content: [{ type: 'text', text: `Results:\n${JSON.stringify(calculation)}\nEnd.` }] } }
    expect(extractCalculation(data)).toEqual(calculation)
  })

  it('returns null for plain-text guidance with no calculation', () => {
    const data = { result: { content: [{ type: 'text', text: 'Ask only the questions needed to complete the calculation.' }] } }
    expect(extractCalculation(data)).toBeNull()
  })

  it('returns null for JSON that is not a calculation', () => {
    const data = { result: { content: [{ type: 'text', text: '{"missingFields":["postcode"]}' }] } }
    expect(extractCalculation(data)).toBeNull()
  })

  it('returns null for a protocol error or an empty response', () => {
    expect(extractCalculation({ error: { code: -32000, message: 'Active MCP session quota exceeded.' } })).toBeNull()
    expect(extractCalculation(null)).toBeNull()
    expect(extractCalculation({})).toBeNull()
  })

  it('logs only a short prefix of an unusable response', () => {
    const long = 'Ask only the questions needed. '.repeat(40)
    extractCalculation({ result: { content: [{ type: 'text', text: long }] } })
    const logged = (console.error as unknown as ReturnType<typeof vi.fn>).mock.calls.flat().join(' ')
    expect(logged.length).toBeLessThan(260)
  })
})

describe('proxy handler session handling', () => {
  const realFetch = globalThis.fetch
  const realKey = process.env.MISSING_BENEFIT_API_KEY

  beforeEach(() => {
    process.env.MISSING_BENEFIT_API_KEY = 'test-key-not-real'
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    globalThis.fetch = realFetch
    if (realKey === undefined) delete process.env.MISSING_BENEFIT_API_KEY
    else process.env.MISSING_BENEFIT_API_KEY = realKey
    vi.restoreAllMocks()
  })

  function mockServer(toolText: string) {
    const calls: { method: string, rpc?: string, session: string | null }[] = []
    globalThis.fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>
      const body = init?.body ? JSON.parse(init.body as string) : undefined
      calls.push({ method: init?.method ?? 'GET', rpc: body?.method, session: headers?.['Mcp-Session-Id'] ?? null })
      if (init?.method === 'DELETE') return new Response(null, { status: 204 })
      if (body.method === 'initialize')
        return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }), { status: 200, headers: { 'mcp-session-id': 'session-1' } })
      if (body.method === 'notifications/initialized') return new Response(null, { status: 202 })
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: 2, result: { content: [{ type: 'text', text: toolText }] } }), { status: 200 })
    }) as unknown as typeof fetch
    return calls
  }

  const event = { requestContext: { http: { method: 'POST' } }, body: JSON.stringify({ answers: { postcode: 'E17 4RD' } }) }

  it('closes the session after a successful calculation', async () => {
    const calls = mockServer(JSON.stringify(calculation))
    const res = await handler(event)
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body)).toEqual(calculation)
    expect(calls.at(-1)).toEqual({ method: 'DELETE', rpc: undefined, session: 'session-1' })
  })

  it('closes the session even when the server returns no calculation', async () => {
    const calls = mockServer('Ask only the questions needed.')
    const res = await handler(event)
    expect(res.statusCode).toBe(502)
    expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(1)
  })
})

describe('who the council tax lookup answers', () => {
  const body = JSON.stringify({ answers: { postcode: 'E17 4RD' } })
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })))
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('refuses pages on other websites, without calling the calculator', async () => {
    const res = await handler({ headers: { origin: 'https://example.com' }, body })
    expect(res.statusCode).toBe(403)
    expect(fetch).not.toHaveBeenCalled()
    expect(res.headers).not.toHaveProperty('Access-Control-Allow-Origin')
  })

  it('takes only what CloudFront passed on, once the secret is set', async () => {
    vi.stubEnv('EDGE_SECRET', 'shared-with-cloudfront')
    expect((await handler({ headers: { origin: 'https://checkmybenefits.uk' }, body })).statusCode).toBe(403)
    expect((await handler({ headers: { 'x-origin-verify': 'guess' }, body })).statusCode).toBe(403)
    expect(fetch).not.toHaveBeenCalled()
    expect((await handler({ headers: { 'x-origin-verify': 'shared-with-cloudfront', origin: 'https://checkmybenefits.uk' }, body })).statusCode).not.toBe(403)
  })

  it('refuses a request far larger than the app sends', async () => {
    const res = await handler({ headers: {}, body: JSON.stringify({ answers: { postcode: 'x'.repeat(30_000) } }) })
    expect(res.statusCode).toBe(413)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('stops one connection that keeps asking', async () => {
    const from = { headers: { 'x-forwarded-for': '7.7.7.7, 9.9.9.9' }, body: '{}' }
    const statuses = []
    for (let i = 0; i < 61; i++) statuses.push((await handler(from)).statusCode)
    expect(statuses.slice(0, 60).every((s) => s === 400)).toBe(true)
    expect(statuses[60]).toBe(429)
    // Someone else is still answered
    expect((await handler({ headers: { 'x-forwarded-for': '8.8.8.8, 9.9.9.9' }, body: '{}' })).statusCode).toBe(400)
  })

  it('runs on the same limits as the chat service', async () => {
    const { readFileSync } = await import('node:fs')
    const read = (path: string) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n')
    expect(read('lambda/missing-benefit/limit.mjs')).toBe(read('lambda/chat/limit.mjs'))
  })
})
