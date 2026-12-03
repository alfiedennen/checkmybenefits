/**
 * Keeping the keyboard, and a screen reader, somewhere sensible.
 *
 * Much of this page is replaced as the conversation goes on: the buttons someone
 * has just pressed are taken away. Unless the keyboard is put somewhere, they
 * are left at the top of the page and have to find their place again.
 */

/** The id of the heading over the results, where the keyboard goes when they appear */
export const RESULTS_TITLE_ID = 'results-title'
/** The id of the page's main part, where the skip link goes */
export const MAIN_ID = 'main-content'

/** Whether nothing has the keyboard: what had it was removed or switched off */
export function focusLost(): boolean {
  const active = document.activeElement as (HTMLElement & { disabled?: boolean }) | null
  return !active || active === document.body || !active.isConnected || active.disabled === true
}

/** Whether the person has asked their device for less movement */
export const reducedMotion = (): boolean => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

/** Glide to a place, or go straight there for someone who has asked for less movement */
export const scrollBehavior = (): ScrollBehavior => (reducedMotion() ? 'auto' : 'smooth')

/**
 * Puts the keyboard on a heading, a message or a part of the page. These are not
 * controls, so each needs tabIndex={-1}. `scroll` also brings it into view: to the
 * top of the window, or only as far as needed.
 */
export function moveFocusTo(target: HTMLElement | null | undefined, { scroll }: { scroll?: 'start' | 'nearest' } = {}): boolean {
  if (!target) return false
  target.focus({ preventScroll: true })
  if (scroll) target.scrollIntoView?.({ block: scroll, behavior: scrollBehavior() })
  return document.activeElement === target
}

/** The app's latest message in the conversation */
export const newestReply = (within: ParentNode | null | undefined): HTMLElement | null =>
  [...(within?.querySelectorAll<HTMLElement>('.message-assistant') ?? [])].at(-1) ?? null
