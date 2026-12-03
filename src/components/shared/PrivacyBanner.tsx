import { useState } from 'react'

export function PrivacyBanner() {
  const [dismissed, setDismissed] = useState(false)

  if (dismissed) return null

  return (
    <div className="privacy-banner" role="status">
      <p>
        We don't store your conversation, and it goes when you close this page. What you type
        is sent to an AI model so we can understand it.
      </p>
      <button
        className="privacy-banner-dismiss"
        onClick={() => setDismissed(true)}
        aria-label="Dismiss privacy notice"
      >
        Got it
      </button>
    </div>
  )
}
