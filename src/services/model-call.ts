/**
 * When to ask the chat service again, and when to leave it alone.
 *
 * A fault or a dropped connection is tried once more. A request the service
 * turned down is not: the answer would be the same. When it says to wait (too
 * many requests, or the day's limit reached) it is not asked again for a while,
 * and the conversation carries on without it (engine/turn.ts).
 */
import { ChatRefused } from './ai.ts'

/** How long the service is left alone after it says to wait */
export const REST_AFTER_WAIT_MS = 2 * 60_000
/** How long before the one second try */
export const RETRY_AFTER_MS = 2_000

interface Options {
  now?: () => number
  wait?: (ms: number) => Promise<void>
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export function createModelCaller({ now = Date.now, wait = pause }: Options = {}) {
  let restUntil = 0

  const once = async <T>(send: () => Promise<T>): Promise<T> => {
    try {
      return await send()
    } catch (err) {
      if (err instanceof ChatRefused && err.mustWait) restUntil = now() + REST_AFTER_WAIT_MS
      throw err
    }
  }

  return async function call<T>(send: () => Promise<T>): Promise<T> {
    if (now() < restUntil) throw new ChatRefused(429)
    try {
      return await once(send)
    } catch (err) {
      if (err instanceof ChatRefused && !err.worthRetrying) throw err
      await wait(RETRY_AFTER_MS)
      return await once(send)
    }
  }
}
