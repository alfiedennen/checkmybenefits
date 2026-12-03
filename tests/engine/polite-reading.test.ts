import { describe, expect, it } from 'vitest'
import { crawlDelayOf, createPacer, readRobots } from '../../scripts/polite.ts'

const ROBOTS = `# a comment
User-agent: MJ12bot
Crawl-delay: 99

User-agent: *
Crawl-delay: 10
Disallow: /core/

User-agent: other
Crawl-delay: 60`

describe('waiting as long as a site asks', () => {
  it('reads the wait asked of every reader, not of named ones', () => {
    expect(crawlDelayOf(ROBOTS)).toBe(10)
    expect(crawlDelayOf('User-agent: a\nUser-agent: *\nCrawl-delay: 5')).toBe(5)
    expect(crawlDelayOf('User-agent: *\nDisallow:')).toBe(0)
  })

  it('spaces out requests to one site and leaves others alone', async () => {
    let clock = 0
    const waits: number[] = []
    const turn = createPacer({
      robots: async (origin) => (origin.includes('slow') ? ROBOTS : ''),
      sleep: async (ms) => { waits.push(ms); clock += ms },
      now: () => clock,
    })
    await turn('https://slow.example/a')
    await turn('https://slow.example/b')
    await turn('https://quick.example/a')
    await turn('https://quick.example/b')
    expect(waits).toEqual([10_000, 10_000])
  })

  it('takes a missing robots.txt as no rules, and a refused one as unknown', async () => {
    const answering = (status: number) => (async () => new Response('', { status })) as typeof fetch
    expect(await readRobots('https://x.example', answering(404))).toBe('')
    expect(await readRobots('https://x.example', answering(410))).toBe('')
    await expect(readRobots('https://x.example', answering(403))).rejects.toThrow('403')
    await expect(readRobots('https://x.example', answering(503))).rejects.toThrow('503')
  })

  it('reads a site slowly when its robots.txt cannot be read, and caps a very long wait', async () => {
    for (const [robots, wait] of [[() => Promise.reject(new Error('down')), 10_000], [async () => 'User-agent: *\nCrawl-delay: 3600', 60_000]] as const) {
      const waits: number[] = []
      let clock = 0
      const turn = createPacer({ robots, sleep: async (ms) => { waits.push(ms); clock += ms }, now: () => clock })
      await turn('https://x.example/a')
      expect(waits).toEqual([wait])
    }
  })
})
