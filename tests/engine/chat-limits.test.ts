import { describe, expect, it } from 'vitest'
// @ts-expect-error plain JavaScript, as the Lambda runs it
import { LIMITS, callerOf, createLimiter, readRequest } from '../../lambda/chat/limit.mjs'
import { buildSystemPrompt } from '../../src/services/system-prompt.ts'

const send = (messages: unknown, system: unknown = 'instructions') => readRequest(JSON.stringify({ messages, system }))
const said = (content: string, role = 'user') => ({ role, content })

describe('limits on the chat service', () => {
  it('stops one connection after its share, and lets it back later', () => {
    let time = 0
    const allow = createLimiter({ requests: 2, windowMs: 100, now: () => time })
    expect([allow('a'), allow('a'), allow('a'), allow('b')]).toEqual([true, true, false, true])
    time = 100
    expect(allow('a')).toBe(true)
  })

  it('tells visitors behind CloudFront apart', () => {
    const event = (forwarded: string) => ({ headers: { 'X-Forwarded-For': forwarded }, requestContext: { identity: { sourceIp: '9.9.9.9' } } })
    expect(callerOf(event('1.1.1.1, 9.9.9.9'))).toBe('1.1.1.1')
    expect(callerOf(event('6.6.6.6, 2.2.2.2, 9.9.9.9'))).toBe('2.2.2.2')
    expect(callerOf(event('9.9.9.9'))).toBe('9.9.9.9')
  })

  it('refuses requests that are not the app talking', () => {
    expect(readRequest('{').status).toBe(400)
    expect(send('hello').status).toBe(400)
    expect(send([said('hi')], '').status).toBe(400)
    expect(send([said('hi', 'assistant')]).status).toBe(400)
    expect(send([said('hi')], 'x'.repeat(LIMITS.systemChars + 1)).status).toBe(413)
    expect(readRequest('x'.repeat(LIMITS.bodyChars + 1)).status).toBe(413)
  })

  it('cuts a long conversation down without locking anyone out', () => {
    const many = Array.from({ length: 100 }, (_, i) => said(`${i}`, i % 2 ? 'assistant' : 'user'))
    expect(send(many).messages.length).toBeLessThanOrEqual(LIMITS.messages)
    expect(send([said('x'.repeat(LIMITS.messageChars + 500))]).messages[0].content).toHaveLength(LIMITS.messageChars)

    const long = Array.from({ length: 20 }, (_, i) => said(`${i} ${'x'.repeat(8_000)}`, i % 2 ? 'assistant' : 'user'))
    const { messages } = send([said('greeting', 'assistant'), ...long, said('the latest')])
    expect(messages[0].role).toBe('user')
    expect(messages.at(-1).content).toBe('the latest')
    expect(messages.reduce((n: number, m: { content: string }) => n + m.content.length, 0)).toBeLessThanOrEqual(LIMITS.conversationChars)
  })

  it('has room for the instructions the app really sends', () => {
    const prompt = buildSystemPrompt('questions', { children: Array.from({ length: 8 }, () => ({ age: 5 })) } as never, ['lost_job', 'new_baby'], 'q'.repeat(500))
    expect(prompt.length).toBeLessThan(LIMITS.systemChars * 0.75)
  })
})
