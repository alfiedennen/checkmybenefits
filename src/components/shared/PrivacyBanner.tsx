import { useState } from 'react'
import { MAIN_ID, moveFocusTo } from '../../utils/focus.ts'

export function PrivacyBanner() {
  const [dismissed, setDismissed] = useState(false)

  if (dismissed) return null

  return (
    <div className="privacy-banner" role="region" aria-label="Privacy">
      <p>
        We don't store your conversation, and it goes when you close this page. What you type
        is sent to an AI model run by Amazon so we can understand it. Your postcode is looked up
        with postcodes.io, and MissingBenefit works out any help with council tax.{' '}
        <a href="/privacy">Privacy notice</a>
      </p>
      <button
        className="privacy-banner-dismiss"
        onClick={() => {
          setDismissed(true)
          // This button goes with the message, so the keyboard moves on to the page itself
          moveFocusTo(document.getElementById(MAIN_ID))
        }}
        aria-label="Got it, hide this message about privacy"
      >
        Got it
      </button>
    </div>
  )
}
