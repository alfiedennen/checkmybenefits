import { useEffect, useRef, type RefObject } from 'react'
import { focusLost, moveFocusTo, newestReply } from '../utils/focus.ts'

/**
 * Where the keyboard goes when the app has answered.
 *
 * - Results have just appeared: to their heading, which is also brought into view.
 * - The button that was pressed has gone (as answer buttons do): to the results
 *   heading if results are showing, otherwise to the app's new message.
 * - Otherwise it stays where it is. Someone typing keeps their place in the box.
 */
export function useFocusAfterTurn(
  isLoading: boolean,
  hasResults: boolean,
  page: RefObject<HTMLElement | null>,
  resultsHeading: RefObject<HTMLElement | null>,
): void {
  const before = useRef({ isLoading, hasResults })

  useEffect(() => {
    const was = before.current
    before.current = { isLoading, hasResults }
    // Only at the moment an answer arrives
    if (isLoading || !was.isLoading) return

    if (hasResults && (!was.hasResults || focusLost())) {
      moveFocusTo(resultsHeading.current, { scroll: 'start' })
    } else if (focusLost()) {
      // The conversation brings itself into view (ConversationView)
      moveFocusTo(newestReply(page.current))
    }
  }, [isLoading, hasResults, page, resultsHeading])
}
