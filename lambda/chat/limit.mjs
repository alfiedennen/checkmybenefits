/**
 * What the chat service will accept, and how often from one connection.
 *
 * The page calls this service without signing in, so anyone can. These limits
 * keep one caller from running up the bill. The count is held in the running
 * Lambda, so it resets when a new one starts: the limit on the whole service is
 * the API Gateway throttle in infrastructure/main.tf.
 */

export const LIMITS = {
  /** Requests from one connection in a window. Generous: a library shares one */
  requests: 60,
  windowMs: 10 * 60 * 1000,
  bodyChars: 200_000,
  /** The app's own instructions are about 17,000 characters */
  systemChars: 30_000,
  messages: 40,
  messageChars: 6_000,
  conversationChars: 40_000,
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

/**
 * The connection a request came from. CloudFront adds the visitor's address to
 * X-Forwarded-For and API Gateway then adds CloudFront's, so the visitor is
 * second from the end. Someone calling the gateway directly can invent that.
 */
export function callerOf(event) {
  const headers = event.headers ?? {}
  const forwarded = (headers['X-Forwarded-For'] ?? headers['x-forwarded-for'] ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
  return forwarded.at(-2) ?? event.requestContext?.identity?.sourceIp ?? 'unknown'
}

/**
 * The request cut to size, or why it can't be used. A long conversation loses
 * its oldest messages and a long message its end, so nobody is locked out.
 */
export function readRequest(raw) {
  if ((raw ?? '').length > LIMITS.bodyChars) return { status: 413, error: 'Request too large' }
  let body
  try {
    body = JSON.parse(raw || '{}')
  } catch {
    return { status: 400, error: 'Request is not JSON' }
  }
  const { messages, system } = body ?? {}
  if (!Array.isArray(messages) || typeof system !== 'string' || !system) {
    return { status: 400, error: 'Missing messages or system prompt' }
  }
  if (system.length > LIMITS.systemChars) return { status: 413, error: 'Request too large' }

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

  return { system, messages: kept }
}
