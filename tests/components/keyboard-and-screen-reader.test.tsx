/**
 * The page as someone using a keyboard or a screen reader meets it: where the
 * keyboard goes when the buttons they pressed are taken away, what is read out,
 * and what happens to a message that could not be sent.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react'
import { useRef } from 'react'
import { ConversationView, WORKING } from '../../src/components/conversation/ConversationView.tsx'
import { TextInput } from '../../src/components/conversation/TextInput.tsx'
import { PrivacyBanner } from '../../src/components/shared/PrivacyBanner.tsx'
import { Header } from '../../src/components/shared/Header.tsx'
import { BundleView } from '../../src/components/bundle/BundleView.tsx'
import { rowHeadId } from '../../src/components/bundle/ResultRow.tsx'
import { useFocusAfterTurn } from '../../src/hooks/useFocusAfterTurn.ts'
import { FAILED_MESSAGE, OFFLINE_MESSAGE, useConversation } from '../../src/hooks/useConversation.ts'
import { MAIN_ID, RESULTS_TITLE_ID } from '../../src/utils/focus.ts'
import { buildBundle } from '../../src/engine/bundle-builder.ts'
import { viewOf } from '../../src/engine/result-view.ts'
import { markClaimed, createSession } from '../../src/engine/turn.ts'
import { createEmptyPerson } from '../../src/types/person.ts'
import type { Message } from '../../src/types/conversation.ts'

vi.mock('../../src/services/ai.ts', async (original) => ({
  ...(await original<typeof import('../../src/services/ai.ts')>()),
  sendMessage: vi.fn(async () => ({ text: 'Thanks for telling me.' })),
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const said = (id: string, role: Message['role'], content: string, rest: Partial<Message> = {}): Message => ({ id, role, content, timestamp: 0, ...rest })
const nothing = () => {}

describe('the conversation, read aloud', () => {
  const question = said('q1', 'assistant', 'Who lives in your home?', {
    quickReplies: [{ label: 'Just me', value: 'Just me' }],
    facts: [{ id: 'age', label: 'Your age', value: '34' }],
  })

  it('reads out messages as they are added, and nothing else', () => {
    render(<ConversationView messages={[said('u1', 'user', 'I am 34'), question]} isLoading={false} onSendMessage={nothing} onQuickReply={nothing} onCorrect={nothing} />)
    const log = screen.getByRole('log')
    expect(log).not.toHaveAttribute('aria-live', 'assertive')
    // Buttons kept in the log would be read out again after every message
    expect(within(log).getAllByRole('article')).toHaveLength(2)
    expect(within(log).queryByRole('button')).toBeNull()
    expect(within(log).queryByRole('status')).toBeNull()
    expect(screen.getByRole('button', { name: 'Change Your age: 34' })).toBeInTheDocument()
  })

  it('says it is working, once, while an answer is on its way', () => {
    const { rerender } = render(<ConversationView messages={[question]} isLoading onSendMessage={nothing} onQuickReply={nothing} onCorrect={nothing} />)
    const statuses = screen.getAllByRole('status')
    expect(statuses).toHaveLength(1)
    expect(statuses[0]).toHaveTextContent(WORKING)
    rerender(<ConversationView messages={[question]} isLoading={false} onSendMessage={nothing} onQuickReply={nothing} onCorrect={nothing} />)
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it('ties the answer buttons to the question they answer', () => {
    render(<ConversationView messages={[question]} isLoading={false} onSendMessage={nothing} onQuickReply={nothing} onCorrect={nothing} />)
    const group = screen.getByRole('group', { name: 'Suggested answers' })
    const asked = document.getElementById(group.getAttribute('aria-describedby')!)
    expect(asked).toHaveTextContent('Who lives in your home?')
    // The app's messages can take the keyboard, which is how it is given back
    expect(asked).toHaveAttribute('tabindex', '-1')
  })
})

describe('the message box', () => {
  const type = (text: string) => fireEvent.change(screen.getByLabelText('Your message'), { target: { value: text } })

  it('stays usable while an answer is on its way, but sends nothing', () => {
    const onSend = vi.fn()
    render(<TextInput onSend={onSend} busy />)
    type('one more thing')
    const box = screen.getByLabelText('Your message')
    expect(box).toBeEnabled()
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(onSend).not.toHaveBeenCalled()
    expect(box).toHaveValue('one more thing')
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled()
  })

  it('gives a message back if it could not be dealt with', async () => {
    const onSend = vi.fn(async () => false)
    render(<TextInput onSend={onSend} />)
    type('I lost my job in March and since then')
    await act(async () => { fireEvent.keyDown(screen.getByLabelText('Your message'), { key: 'Enter' }) })
    expect(onSend).toHaveBeenCalledWith('I lost my job in March and since then')
    expect(screen.getByLabelText('Your message')).toHaveValue('I lost my job in March and since then')
  })

  it('clears once the message is taken, and keeps the keyboard', async () => {
    render(<TextInput onSend={vi.fn(async () => true)} />)
    type('I am 34')
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Send message' })) })
    expect(screen.getByLabelText('Your message')).toHaveValue('')
    expect(screen.getByLabelText('Your message')).toHaveFocus()
  })

  it('does not send while a word is still being chosen, and says how to send', () => {
    const onSend = vi.fn()
    render(<TextInput onSend={onSend} />)
    type('こんにちは')
    const box = screen.getByLabelText('Your message')
    fireEvent.keyDown(box, { key: 'Enter', isComposing: true })
    expect(onSend).not.toHaveBeenCalled()
    fireEvent.keyDown(box, { key: 'Enter', shiftKey: true })
    expect(onSend).not.toHaveBeenCalled()
    expect(box).toHaveAttribute('enterkeyhint', 'send')
    expect(box).toHaveAccessibleDescription(/Press Enter to send/)
  })
})

describe('where the keyboard goes when the app has answered', () => {
  /** The page in miniature: an answer button that is taken away while the app answers */
  function Page({ isLoading, hasResults, typing = false }: { isLoading: boolean; hasResults: boolean; typing?: boolean }) {
    const page = useRef<HTMLElement>(null)
    const heading = useRef<HTMLHeadingElement>(null)
    useFocusAfterTurn(isLoading, hasResults, page, heading)
    return (
      <main ref={page}>
        <div className="message-assistant" tabIndex={-1}>An older message</div>
        <div className="message-assistant" tabIndex={-1} data-testid="newest">The newest message</div>
        {!isLoading && <button type="button">Just me</button>}
        {typing && <textarea aria-label="Your message" />}
        {hasResults && <h2 ref={heading} tabIndex={-1}>Your results</h2>}
      </main>
    )
  }

  it('goes to the new message when the button that was pressed has gone', () => {
    const { rerender } = render(<Page isLoading={false} hasResults={false} />)
    screen.getByRole('button', { name: 'Just me' }).focus()
    rerender(<Page isLoading hasResults={false} />)
    expect(document.body).toHaveFocus()
    rerender(<Page isLoading={false} hasResults={false} />)
    expect(screen.getByTestId('newest')).toHaveFocus()
  })

  it('stays in the message box for someone who is typing', () => {
    const { rerender } = render(<Page isLoading={false} hasResults={false} typing />)
    screen.getByLabelText('Your message').focus()
    rerender(<Page isLoading hasResults={false} typing />)
    rerender(<Page isLoading={false} hasResults={false} typing />)
    expect(screen.getByLabelText('Your message')).toHaveFocus()
  })

  it('goes to the results heading when results appear, wherever it was', () => {
    const { rerender } = render(<Page isLoading={false} hasResults={false} typing />)
    screen.getByLabelText('Your message').focus()
    rerender(<Page isLoading hasResults={false} typing />)
    rerender(<Page isLoading={false} hasResults typing />)
    expect(screen.getByRole('heading', { name: 'Your results' })).toHaveFocus()
  })

  it('leaves the keyboard alone when nothing has just been answered', () => {
    const { rerender } = render(<Page isLoading={false} hasResults />)
    rerender(<Page isLoading={false} hasResults />)
    expect(document.body).toHaveFocus()
  })
})

describe('buttons that take themselves away', () => {
  it('"Got it" moves the keyboard on to the page, and can be asked for by its words', () => {
    render(<><PrivacyBanner /><main id={MAIN_ID} tabIndex={-1} /></>)
    const button = screen.getByRole('button', { name: /^Got it/ })
    button.focus()
    fireEvent.click(button)
    expect(screen.queryByRole('button', { name: /^Got it/ })).toBeNull()
    expect(document.getElementById(MAIN_ID)).toHaveFocus()
  })

  it('"About" keeps one name, and says whether it is open', () => {
    const { rerender } = render(<Header onAboutToggle={nothing} isAboutOpen={false} />)
    expect(screen.getByRole('button', { name: 'About' })).toHaveAttribute('aria-expanded', 'false')
    rerender(<Header onAboutToggle={nothing} isAboutOpen />)
    const button = screen.getByRole('button', { name: 'About' })
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(document.getElementById(button.getAttribute('aria-controls')!)).toHaveTextContent('About Check My Benefits')
  })
})

describe('the results', () => {
  const person = { ...createEmptyPerson(), age: 34, relationship_status: 'single' as const, employment_status: 'unemployed' as const, gross_annual_income: 0, income_band: 'under_7400' as const, housing_tenure: 'rent_private' as const, monthly_rent: 600, household_capital: 0, nation: 'england' as const, postcode: 'LS1 1AA', local_authority: 'Leeds' }

  async function shown() {
    const bundle = await buildBundle(person, ['lost_job'])
    const onClaim = vi.fn()
    const props = { facts: [{ id: 'age', label: 'Your age', value: '34' }], topics: [], onCorrect: nothing, onAddTopic: nothing, onClaim, busy: false }
    const view = render(<><h2 id={RESULTS_TITLE_ID} tabIndex={-1}>Your results</h2><BundleView bundle={bundle} {...props} /></>)
    const rerender = (next: typeof bundle) => view.rerender(<><h2 id={RESULTS_TITLE_ID} tabIndex={-1}>Your results</h2><BundleView bundle={next} {...props} /></>)
    return { bundle, onClaim, rerender }
  }

  it('reads the figure out with what it is a figure of', async () => {
    await shown()
    expect(screen.getByRole('heading', { level: 3, name: /^New regular help you could get £[\d,]+/ })).toBeInTheDocument()
  })

  it('names what each repeated button and link is for', async () => {
    const { bundle } = await shown()
    const { rows } = viewOf(bundle)
    const first = rows[0].entitlement
    expect(screen.getByRole('button', { name: `I already get this: ${first.name}` })).toBeInTheDocument()
    const links = screen.getAllByRole('link', { name: new RegExp(`for ${first.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\(opens in new tab\\)`) })
    expect(links.length).toBeGreaterThan(0)
  })

  it('moves the keyboard to the next result when one is taken out, and says what happened', async () => {
    const { bundle, onClaim, rerender } = await shown()
    const { rows } = viewOf(bundle)
    expect(rows.length).toBeGreaterThan(2)
    const gone = rows[0].entitlement
    const button = screen.getByRole('button', { name: `I already get this: ${gone.name}` })
    button.focus()
    fireEvent.click(button)
    expect(onClaim).toHaveBeenCalledWith(gone.id)
    expect(screen.getByRole('status')).toHaveTextContent(`${gone.name} is taken out of your results`)

    const after = await markClaimed({ ...createSession(), person }, gone.id, { buildBundle })
    await act(async () => { rerender(after.bundle!) })
    expect(document.getElementById(rowHeadId(gone.id))).toBeNull()
    // On a result that is still there, not back at the top of the page
    expect(viewOf(after.bundle!).rows.length).toBeGreaterThan(0)
    expect(document.activeElement).toHaveClass('result-row-head')
  })

  it('says how much is showing when the list is narrowed', async () => {
    await shown()
    const filters = screen.queryByRole('group', { name: 'Show a topic' })
    if (!filters) return
    const [, firstTopic] = within(filters).getAllByRole('button')
    fireEvent.click(firstTopic)
    expect(screen.getByRole('status')).toHaveTextContent(/^Showing .+ only: \d+ items?$/)
  })

  it('keeps the list of what was used as a proper list of names and values', async () => {
    await shown()
    const change = screen.getByRole('button', { name: 'Change Your age' })
    expect(change.parentElement?.tagName).toBe('DD')
    for (const child of change.closest('dl')!.children) expect(child.tagName).toBe('DIV')
  })
})

describe('a message that cannot be sent', () => {
  const lastMessage = (result: { current: ReturnType<typeof useConversation> }) => result.current.state.messages.at(-1)!

  it('is not shown as sent when the device is offline, and help by phone can be tapped', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    const { result } = renderHook(() => useConversation())
    let taken: boolean | undefined
    await act(async () => { taken = await result.current.handleSendMessage('I am 34 and have lost my job') })
    expect(taken).toBe(false)
    expect(result.current.state.messages.filter((m) => m.role === 'user')).toHaveLength(0)
    expect(lastMessage(result).content).toBe(OFFLINE_MESSAGE)
    expect(lastMessage(result).contacts?.some((line) => line.phone)).toBe(true)
    // The question they were on can still be answered
    expect(lastMessage(result).quickReplies?.length).toBeGreaterThan(0)
    expect(result.current.state.isLoading).toBe(false)
  })

  it('is taken back when something goes wrong, with a message that says so', async () => {
    vi.spyOn(console, 'error').mockImplementation(nothing)
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    const turn = await import('../../src/engine/turn.ts')
    const { result } = renderHook(() => useConversation())
    // What they sent is read, and then the step fails
    const failing = vi.spyOn(turn, 'correctFact').mockRejectedValue(new Error('It broke'))
    let taken: boolean | undefined
    await act(async () => { taken = await result.current.handleCorrect({ id: 'age', label: 'Your age', value: '34' }) })
    expect(failing).toHaveBeenCalled()
    expect(taken).toBe(false)
    expect(result.current.state.messages.filter((m) => m.role === 'user')).toHaveLength(0)
    expect(lastMessage(result).content).toBe(FAILED_MESSAGE)
    expect(lastMessage(result).content).not.toMatch(/results/i)
    expect(lastMessage(result).contacts?.length).toBeGreaterThan(0)
  })
})
