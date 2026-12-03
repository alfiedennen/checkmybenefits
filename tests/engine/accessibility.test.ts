/**
 * What the stylesheet and the code must keep true for people who use a keyboard,
 * a screen reader or a printed copy. These read the files themselves, so a colour
 * or a rule changed later fails here rather than on someone's screen.
 */
import { describe, expect, it, vi } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { ChatRefused } from '../../src/services/ai.ts'
import { REST_AFTER_WAIT_MS, createModelCaller } from '../../src/services/model-call.ts'
import { createSession, runTurn, UNREAD_AGAIN, UNREAD_NOTE, type TurnDeps } from '../../src/engine/turn.ts'
import { buildBundle } from '../../src/engine/bundle-builder.ts'
import { conversationReducer, createInitialState } from '../../src/engine/state-machine.ts'

const read = (path: string) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n')
const css = read('src/App.css')

const filesUnder = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? filesUnder(path) : [path]
  })
const source = filesUnder('src').filter((path) => /\.tsx?$/.test(path) && !/\.test\./.test(path))

/** The named colours at the top of the stylesheet */
const named = Object.fromEntries([...css.matchAll(/^\s+(--color-[a-z-]+):\s*(#[0-9a-f]{3,6});/gm)].map((m) => [m[1], m[2]]))
const colour = (name: string): string => {
  const written = name.startsWith('--') ? named[name] : name
  // "#fff" is short for "#ffffff"
  const value = /^#[0-9a-f]{3}$/i.test(written ?? '') ? `#${[...written.slice(1)].map((c) => c + c).join('')}` : written
  if (!/^#[0-9a-f]{6}$/i.test(value ?? '')) throw new Error(`No colour for ${name}`)
  return value
}

/** How bright a colour is, as the accessibility guidelines measure it */
function brightness(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function contrast(a: string, b: string): number {
  const [light, dark] = [brightness(colour(a)), brightness(colour(b))].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

/** The rules inside one `@media` block */
function media(query: string): string {
  const start = css.indexOf(`@media ${query}`)
  if (start < 0) return ''
  let depth = 0
  for (let i = css.indexOf('{', start); i < css.length; i++) {
    if (css[i] === '{') depth++
    if (css[i] === '}' && --depth === 0) return css.slice(start, i + 1)
  }
  return ''
}

/** The backgrounds something that takes the keyboard can sit on */
const BACKGROUNDS = ['--color-bg', '--color-surface', '--color-primary-bg', '--color-primary', '--color-info-bg', '--color-warning-bg', '#1d70b8', '#0b0c0c']

describe('the keyboard focus ring', () => {
  it('is one ring, the same on every control', () => {
    expect(css).toMatch(/^:focus-visible \{\s+outline: 3px solid var\(--color-focus\);\s+outline-offset: 2px;\s+box-shadow: 0 0 0 7px var\(--color-focus-halo\);\s+\}/m)
    // Any other rule that draws an outline would bring back a ring of its own
    const outlines = [...css.matchAll(/^\s*([^{}\n]+)\{[^{}]*\boutline:\s*([^;]+);/gm)].map((m) => `${m[1].trim()} | ${m[2].trim()}`)
    expect(outlines.sort()).toEqual([
      '.main:focus-visible | none',
      ':focus-visible | 3px solid var(--color-focus)',
      ':focus-visible | none',
    ])
    expect(css).not.toMatch(/outline:\s*0\b/)
  })

  it('shows against every background it can fall on', () => {
    for (const background of BACKGROUNDS) {
      const best = Math.max(contrast('--color-focus', background), contrast('--color-focus-halo', background))
      expect(best, background).toBeGreaterThanOrEqual(3)
    }
  })

  it('is drawn inside a row that its list would cut off', () => {
    expect(css).toMatch(/\.results-list \{[^}]*overflow: hidden/)
    expect(css).toMatch(/\.result-row-head:focus-visible \{\s+outline-offset: -3px;\s+box-shadow: inset 0 0 0 6px var\(--color-focus-halo\);/)
  })
})

describe('colours that have to be read', () => {
  const TEXT: Array<[string, string, string]> = [
    ['#ffffff', '--color-primary', 'buttons and the header'],
    ['#ffffff', '--color-primary-dark', 'a button under the pointer'],
    ['#ffffff', '#1d70b8', 'the banner at the top'],
    ['--color-primary', '--color-bg', 'links'],
    ['--color-primary-dark', '--color-bg', 'a link under the pointer'],
    ['--color-text', '--color-bg', 'body text'],
    ['--color-text-muted', '--color-bg', 'small print'],
    ['--color-text-muted', '--color-primary-bg', 'small print on the welcome page'],
    ['--color-text-muted', '--color-surface', 'the hint in the message box'],
    ['--color-danger', '--color-danger-bg', 'the warning about old rates'],
    ['--color-warning', '--color-warning-bg', 'the heading of a caution'],
  ]

  it.each(TEXT)('%s on %s is readable (%s)', (text, background) => {
    expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5)
  })

  it('gives every box and button an edge that shows', () => {
    for (const background of ['--color-bg', '--color-surface', '--color-info-bg']) {
      expect(contrast('--color-control-border', background), background).toBeGreaterThanOrEqual(3)
    }
    for (const control of ['.text-input', '.result-button', '.tick-option', '.privacy-banner-dismiss']) {
      const rule = css.match(new RegExp(`^\\${control} \\{[^}]*\\}`, 'm'))?.[0] ?? ''
      expect(rule, control).toContain('border: 1px solid var(--color-control-border)')
    }
  })

  it('uses only colours that are still defined', () => {
    for (const used of new Set([...css.matchAll(/var\((--color-[a-z-]+)\)/g)].map((m) => m[1]))) {
      expect(css, used).toMatch(new RegExp(`^\\s+${used}:`, 'm'))
    }
  })
})

describe('movement', () => {
  it('stops for anyone who has asked their device for less of it', () => {
    const reduced = media('(prefers-reduced-motion: reduce)')
    expect(reduced).toContain('animation-duration: 0.01ms !important')
    expect(reduced).toContain('scroll-behavior: auto !important')
    expect(reduced).toMatch(/\.typing-dot \{ animation: none;/)
  })

  it('is never asked for in code without checking first', () => {
    // utils/focus.ts decides between gliding and going straight there
    for (const path of source) {
      if (path.replace(/\\/g, '/').endsWith('utils/focus.ts')) continue
      expect(read(path), path).not.toMatch(/behavior:\s*['"]smooth['"]/)
    }
  })
})

describe('the printed copy', () => {
  const print = media('print')

  it('does not rely on a background to be read', () => {
    expect(print).toMatch(/\.header \{[^}]*background: none/)
    expect(print).toMatch(/\.header-title \{ color: #000; \}/)
    expect(print).toMatch(/\.header-subtitle \{ color: #333; \}/)
  })

  it('says when the results were worked out and that this is not a government service', () => {
    expect(css).toMatch(/^\.print-only \{ display: none; \}/m)
    expect(print).toContain('.print-only { display: block; }')
    const app = read('src/App.tsx')
    expect(app).toMatch(/className="print-only">\s+Worked out on \{today\(\)\}/)
    expect(app).toContain('not part of')
  })

  it('leaves out the ring round whatever had the keyboard', () => {
    expect(print).toContain(':focus-visible { outline: none; box-shadow: none; }')
  })
})

describe('what a screen reader is told', () => {
  it('is never interrupted by something that was on the page all along', () => {
    // An alert is read out over everything else. Nothing here is that urgent
    for (const path of source) expect(read(path), path).not.toMatch(/role="alert"|aria-live="assertive"/)
  })

  it('keeps the page under one heading for the results', () => {
    const app = read('src/App.tsx')
    expect(app).toMatch(/<section className="results-section" aria-labelledby=\{RESULTS_TITLE_ID\}>\s+<h2 [^>]*id=\{RESULTS_TITLE_ID\} tabIndex=\{-1\}/)
    // Nothing inside the results may outrank it
    expect(read('src/components/bundle/BundleView.tsx')).not.toMatch(/<h[12]\b/)
    expect(read('src/components/disclaimers/PreResultsDisclaimer.tsx')).not.toMatch(/<h[12]\b/)
  })
})

describe('when the chat service says no', () => {
  const refuse = (status: number) => vi.fn(async () => { throw new ChatRefused(status) })

  it('does not ask again at once when told to wait, and leaves it alone for a while', async () => {
    let time = 0
    const call = createModelCaller({ now: () => time, wait: async () => {} })
    const send = refuse(429)
    await expect(call(send)).rejects.toThrow(ChatRefused)
    expect(send).toHaveBeenCalledTimes(1)
    // Not even sent during the rest
    const ok = vi.fn(async () => 'answer')
    await expect(call(ok)).rejects.toThrow(ChatRefused)
    expect(ok).not.toHaveBeenCalled()
    time = REST_AFTER_WAIT_MS
    expect(await call(ok)).toBe('answer')
  })

  it('does not repeat a request that was turned down', async () => {
    const call = createModelCaller({ wait: async () => {} })
    for (const status of [400, 403, 413]) {
      const send = refuse(status)
      await expect(call(send)).rejects.toThrow(ChatRefused)
      expect(send, String(status)).toHaveBeenCalledTimes(1)
    }
  })

  it('tries once more after a fault or a dropped connection', async () => {
    const waits: number[] = []
    const call = createModelCaller({ wait: async (ms) => { waits.push(ms) } })
    const faulty = vi.fn().mockRejectedValueOnce(new ChatRefused(500)).mockResolvedValueOnce('answer')
    expect(await call(faulty)).toBe('answer')
    const dropped = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce('answer')
    expect(await call(dropped)).toBe('answer')
    expect(waits).toHaveLength(2)
    const down = refuse(503)
    await expect(call(down)).rejects.toThrow(ChatRefused)
    expect(down).toHaveBeenCalledTimes(2)
  })

  it('rests if the second try is the one told to wait', async () => {
    const call = createModelCaller({ now: () => 0, wait: async () => {} })
    const send = vi.fn().mockRejectedValueOnce(new ChatRefused(500)).mockRejectedValueOnce(new ChatRefused(429))
    await expect(call(send)).rejects.toThrow(ChatRefused)
    const next = vi.fn(async () => 'answer')
    await expect(call(next)).rejects.toThrow(ChatRefused)
    expect(next).not.toHaveBeenCalled()
  })
})

describe('when a typed message could not be read', () => {
  const deps = (callModel: TurnDeps['callModel']): TurnDeps => ({ callModel, postcodeDetails: async () => ({ nation: 'england', local_authority: 'Leeds' }), buildBundle })
  const down: TurnDeps['callModel'] = async () => { throw new ChatRefused(429) }

  it('says so, and carries on with what it could read itself', async () => {
    const result = await runTurn(createSession(), 'I am 34 and I have just lost my job, things are very hard', deps(down))
    expect(result.reply.content.startsWith(UNREAD_NOTE)).toBe(true)
    expect(result.session.person.age).toBe(34)
    expect(result.session.pending).toBeTruthy()
    expect(result.usedModel).toBe(false)
  })

  it('explains once, and after that only says it happened', async () => {
    const first = await runTurn(createSession(), 'I am 34 and I have just lost my job, things are very hard', deps(down))
    const second = await runTurn(first.session, 'my partner moved out last month and I do not know what to do now', deps(down))
    expect(second.reply.content.startsWith(UNREAD_AGAIN)).toBe(true)
    expect(second.reply.content).not.toContain(UNREAD_NOTE)
  })

  it('says nothing of it when the model was reached, or was not needed', async () => {
    const reached = await runTurn(createSession(), 'I am 34 and I have just lost my job', deps(async () => ({ text: 'Sorry to hear that.' })))
    expect(reached.reply.content).not.toContain(UNREAD_NOTE)
    // A short answer to a fixed question is read without the model
    const asked = await runTurn(createSession(), 'I am 34 and I have just lost my job', deps(async () => ({ text: '' })))
    const callModel = vi.fn(down)
    const answered = await runTurn(asked.session, asked.session.pending!.quickReplies?.[0].label ?? 'No', deps(callModel))
    expect(callModel).not.toHaveBeenCalled()
    expect(answered.reply.content).not.toContain(UNREAD_NOTE)
  })
})

describe('a message that could not be dealt with', () => {
  it('is taken back, so sending it again does not show it twice', () => {
    let state = conversationReducer(createInitialState(), { type: 'ADD_ASSISTANT_MESSAGE', content: 'How old are you?' })
    state = conversationReducer(state, { type: 'ADD_USER_MESSAGE', content: 'I am 34' })
    state = conversationReducer(state, { type: 'TAKE_BACK_USER_MESSAGE' })
    expect(state.messages.map((m) => m.content)).toEqual(['How old are you?'])
    // Only ever the person's own last message
    expect(conversationReducer(state, { type: 'TAKE_BACK_USER_MESSAGE' }).messages).toHaveLength(1)
  })
})
