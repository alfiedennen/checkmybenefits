/**
 * Some sites say in robots.txt how long an automated reader should wait between
 * pages, and stop answering one that doesn't. Each site's own figure is read, so
 * a new source needs nothing added here.
 */

/** The longest wait asked of every reader (the `*` group), in seconds */
export function crawlDelayOf(robots: string): number {
  let mine = false
  let naming = false
  let delay = 0
  for (const raw of robots.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim()
    if (!line) continue
    const agent = /^user-agent:\s*(.+)$/i.exec(line)
    if (agent) {
      // Several names in a row share the rules that follow
      mine = (naming && mine) || agent[1].trim() === '*'
      naming = true
      continue
    }
    naming = false
    const asked = /^crawl-delay:\s*(\d+(?:\.\d+)?)/i.exec(line)
    if (asked && mine) delay = Math.max(delay, Number(asked[1]))
  }
  return delay
}

const LONGEST_WAIT = 60
const UNKNOWN_WAIT = 10

export interface PacerTools {
  /** The text of a site's robots.txt, or nothing if it has none */
  robots: (origin: string) => Promise<string>
  sleep: (ms: number) => Promise<void>
  now: () => number
}

export async function readRobots(origin: string, get: typeof fetch = fetch): Promise<string> {
  const res = await get(`${origin}/robots.txt`, { signal: AbortSignal.timeout(20_000) })
  if (res.ok) return res.text()
  // No such file means no rules. Any other answer (refused, or an error) tells us
  // nothing, and that site is then read slowly
  if (res.status === 404 || res.status === 410) return ''
  throw new Error(`robots.txt ${res.status}`)
}

const live: PacerTools = {
  robots: (origin) => readRobots(origin),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now: () => Date.now(),
}

/** Returns a function to await before each request: it resolves when that site is ready for another */
export function createPacer(tools: PacerTools = live): (url: string) => Promise<void> {
  const sites = new Map<string, { delay: Promise<number>; queue: Promise<void>; last: number }>()
  return (url) => {
    const { origin } = new URL(url)
    let site = sites.get(origin)
    if (!site) {
      // A site we couldn't ask is read slowly, and no site can stall the job for hours
      const delay = tools.robots(origin).then((text) => Math.min(crawlDelayOf(text), LONGEST_WAIT) * 1000, () => UNKNOWN_WAIT * 1000)
      site = { delay, queue: Promise.resolve(), last: -Infinity }
      sites.set(origin, site)
    }
    const mine = site
    mine.queue = mine.queue.then(async () => {
      const delay = await mine.delay
      // Reading robots.txt was a request too
      if (delay > 0 && mine.last === -Infinity) mine.last = tools.now()
      const wait = mine.last + delay - tools.now()
      if (wait > 0) await tools.sleep(wait)
      mine.last = tools.now()
    })
    return mine.queue
  }
}
