import type { EntitlementBundle } from './types/entitlements.ts'
import { useState, useCallback, useEffect, useRef } from 'react'
import { Footer } from './components/shared/Footer.tsx'
import { Header } from './components/shared/Header.tsx'
import { PrivacyBanner } from './components/shared/PrivacyBanner.tsx'
import { WelcomeHero } from './components/shared/WelcomeHero.tsx'
import { ConversationView } from './components/conversation/ConversationView.tsx'
import { PreResultsDisclaimer } from './components/disclaimers/PreResultsDisclaimer.tsx'
import { BundleView } from './components/bundle/BundleView.tsx'
import { ResultsFooter } from './components/disclaimers/ResultsFooter.tsx'
import { StaleDataWarning } from './components/disclaimers/StaleDataWarning.tsx'
import { useConversation } from './hooks/useConversation.ts'
import { useFocusAfterTurn } from './hooks/useFocusAfterTurn.ts'
import { describeFacts } from './engine/facts.ts'
import { MAIN_ID, RESULTS_TITLE_ID, moveFocusTo, newestReply } from './utils/focus.ts'
import type { QuickReply } from './types/conversation.ts'

const SEND_IDS = new Set(['ehcp_assessment', 'dla_child', 'child_disability_payment'])

/** Special educational needs links only make sense when a child result calls for them. */
function hasSendResults(bundle: EntitlementBundle): boolean {
  return [
    ...bundle.gateway_entitlements,
    ...bundle.independent_entitlements,
    ...bundle.cascaded_entitlements.flatMap((g) => g.entitlements),
  ].some((e) => SEND_IDS.has(e.id))
}

/** For the printed copy, which is how people keep their results */
const today = () => new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

export function App() {
  const { state, handleSendMessage, handleQuickReply, handleCorrect, handleAddTopic, handleClaim } = useConversation()
  const [showHero, setShowHero] = useState(true)
  const [showAbout, setShowAbout] = useState(false)
  const mainRef = useRef<HTMLElement>(null)
  const resultsHeading = useRef<HTMLHeadingElement>(null)
  // Set by the button that starts the check, which is then taken away with the welcome page
  const startHere = useRef(false)

  useFocusAfterTurn(state.isLoading, Boolean(state.bundle), mainRef, resultsHeading)

  const dismissHero = useCallback(() => {
    startHere.current = true
    setShowHero(false)
  }, [])
  const toggleAbout = useCallback(() => setShowAbout((prev) => !prev), [])

  useEffect(() => {
    if (showHero || !startHere.current) return
    startHere.current = false
    moveFocusTo(newestReply(mainRef.current), { scroll: 'nearest' })
  }, [showHero])

  const handleSendWithHeroDismiss = useCallback(
    (text: string) => {
      if (showHero) setShowHero(false)
      return handleSendMessage(text)
    },
    [showHero, handleSendMessage],
  )

  const handleQuickReplyWithHeroDismiss = useCallback(
    (reply: QuickReply) => {
      if (showHero) setShowHero(false)
      handleQuickReply(reply)
    },
    [showHero, handleQuickReply],
  )

  return (
    <div className="app">
      <a href={`#${MAIN_ID}`} className="skip-link">Skip to content</a>
      <div className="info-banner" role="region" aria-label="Important notice">
        <span>
          Free, independent benefits checker — not affiliated with GOV.UK. Estimates only.{' '}
          <a href="mailto:feedback@checkmybenefits.uk">Give feedback</a>
        </span>
      </div>
      <Header onAboutToggle={toggleAbout} isAboutOpen={showAbout} />
      <PrivacyBanner />

      <main className="main" id={MAIN_ID} tabIndex={-1} ref={mainRef}>
        {showHero && <WelcomeHero onGetStarted={dismissHero} />}

        <div className="main-content">
          <ConversationView
            messages={state.messages}
            isLoading={state.isLoading}
            onSendMessage={handleSendWithHeroDismiss}
            onQuickReply={handleQuickReplyWithHeroDismiss}
            onCorrect={handleCorrect}
          />

          {state.bundle && (
            <section className="results-section" aria-labelledby={RESULTS_TITLE_ID}>
              <h2 className="results-title" id={RESULTS_TITLE_ID} tabIndex={-1} ref={resultsHeading}>Your results</h2>
              <p className="print-only">
                Worked out on {today()} at checkmybenefits.uk, an independent service that is not part of
                the government. These are estimates, not a decision on any claim.
              </p>
              <PreResultsDisclaimer />
              <StaleDataWarning />
              {state.personData.postcode_partial && (
                <div className="disclaimer partial-postcode-notice" role="note">
                  <p>
                    Results are based on a partial postcode. For more precise local results, you can
                    share your full postcode in the conversation above.
                  </p>
                </div>
              )}
              <BundleView
                bundle={state.bundle}
                facts={describeFacts(state.personData)}
                topics={state.personData.topics ?? []}
                onCorrect={handleCorrect}
                onAddTopic={handleAddTopic}
                onClaim={handleClaim}
                busy={state.isLoading}
              />
              <ResultsFooter showSend={hasSendResults(state.bundle)} nation={state.bundle.nation_assumed ? undefined : state.bundle.nation} />
            </section>
          )}
        </div>
      </main>
      <Footer />
    </div>
  )
}
