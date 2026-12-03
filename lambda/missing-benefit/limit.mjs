/**
 * What the chat service will accept, from where, and how often from one connection.
 *
 * The page calls this service without signing in, so anyone can. These limits
 * keep one caller from running up the bill or closing the service for everyone.
 * The count of requests is held in the running Lambda, so it resets when a new
 * one starts: the limit on the whole service is the API Gateway throttle in
 * infrastructure/main.tf, and each connection's share of the day's money is in
 * spend.mjs.
 *
 * lambda/missing-benefit/limit.mjs is a copy of this file, because each function
 * is deployed from its own folder. A test keeps the two the same: change this
 * one, then copy it over.
 */
import { createHash } from 'node:crypto'

export const LIMITS = {
  /** Requests from one connection in a window. Generous: a library shares one */
  requests: 60,
  windowMs: 10 * 60 * 1000,
  bodyChars: 200_000,
  /** More than the service's own instructions can come to: about 16,000 characters, and at most 6,000 of facts */
  systemChars: 30_000,
  messages: 40,
  /** The page cuts a message to this before sending it */
  messageChars: 4_000,
  /** A full check is about 10,000 characters of conversation */
  conversationChars: 24_000,
}

export function createLimiter({ requests = LIMITS.requests, windowMs = LIMITS.windowMs, now = Date.now } = {}) {
  const seen = new Map()
  return (who) => {
    const time = now()
    const recent = (seen.get(who) ?? []).filter((t) => time - t < windowMs)
    const allowed = recent.length < requests
    if (allowed) recent.push(time)
    // Re-inserted, so the connections quiet for longest are first to be forgotten
    seen.delete(who)
    seen.set(who, recent)
    if (seen.size > 5000) seen.delete(seen.keys().next().value)
    return allowed
  }
}

const header = (event, name) => {
  const headers = event.headers ?? {}
  const found = Object.keys(headers).find((key) => key.toLowerCase() === name)
  return found ? String(headers[found] ?? '') : ''
}

/**
 * The connection a request came from. CloudFront adds the visitor's address to
 * X-Forwarded-For and API Gateway then adds CloudFront's, so the visitor is
 * second from the end. Someone calling the gateway directly can invent that,
 * which is why `allowedFrom` turns them away.
 */
export function callerOf(event) {
  const forwarded = header(event, 'x-forwarded-for')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
  return forwarded.at(-2) ?? event.requestContext?.identity?.sourceIp ?? 'unknown'
}

/** A name for a connection that can be kept for a day or two without keeping its address */
export const callerKey = (who, secret = '') => createHash('sha256').update(`${secret}|${who}`).digest('hex').slice(0, 20)

export const SITE_ORIGINS = ['https://checkmybenefits.uk', 'https://www.checkmybenefits.uk']
/** The header CloudFront adds to what it passes on: infrastructure/main.tf */
export const EDGE_HEADER = 'x-origin-verify'

/**
 * Whether a request is the site's own page talking, through the site's own front door.
 *
 * A browser says which website a request was made from, so another site's pages
 * are refused. When `edgeSecret` is set, only requests that CloudFront passed on
 * are taken: the gateway's own address stops working for anyone who finds it.
 */
export function allowedFrom(event, { origins = SITE_ORIGINS, edgeSecret = '' } = {}) {
  if (edgeSecret && header(event, EDGE_HEADER) !== edgeSecret) return false
  const origin = header(event, 'origin')
  return !origin || origins.includes(origin)
}

/**
 * The request cut to size, or why it can't be used. A long conversation loses
 * its oldest messages and a long message its end, so nobody is locked out.
 *
 * `context` is where the conversation has got to, as the caller describes it.
 * It is not trusted: instructions.mjs cuts it to plain values. Any instructions
 * a caller sends are ignored: the service writes its own.
 */
export function readRequest(raw) {
  if ((raw ?? '').length > LIMITS.bodyChars) return { status: 413, error: 'Request too large' }
  let body
  try {
    body = JSON.parse(raw || '{}')
  } catch {
    return { status: 400, error: 'Request is not JSON' }
  }
  const { messages, stage, person, situations, question } = body ?? {}
  if (!Array.isArray(messages)) return { status: 400, error: 'Missing messages' }

  let kept = messages
    .filter((m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string')
    .slice(-LIMITS.messages)
    .map((m) => ({ role: m.role, content: m.content.slice(0, LIMITS.messageChars).trim() || '...' }))
  let size = kept.reduce((total, m) => total + m.content.length, 0)
  while (size > LIMITS.conversationChars && kept.length > 1) size -= kept.shift().content.length
  // Bedrock requires the conversation to start with the person, not our greeting
  const first = kept.findIndex((m) => m.role === 'user')
  if (first < 0) return { status: 400, error: 'No message to answer' }
  kept = kept.slice(first)

  return { messages: kept, context: { stage, person, situations, question } }
}
