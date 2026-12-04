import { ENTRY_COUNT } from '../../data/entry-count.ts'
import { RelatedContent } from './RelatedContent.tsx'
import { LastTested } from './LastTested.tsx'

interface Props {
  onGetStarted: () => void
}

export function WelcomeHero({ onGetStarted }: Props) {
  return (
    <section className="welcome-hero" aria-label="Check My Benefits">
      <div className="welcome-hero-inner welcome-hero-layout">
        <div className="welcome-hero-main">
        <h2 className="welcome-hero-title">
          Find out what to claim first, and what it opens up
        </h2>
        <p className="welcome-hero-description">
          One claim can lead to more help. Tell us what's going on, in your own
          words, and we'll show you where to start.
        </p>
        <p className="welcome-hero-example">
          For example, Pension Credit can also open up help with council tax,
          NHS dental treatment and energy bills.
        </p>

        <button type="button" className="welcome-hero-cta" onClick={onGetStarted}>
          Check now — it takes 2 minutes
        </button>
        <p className="welcome-hero-trust">Free · Private · No sign-up needed</p>
        <LastTested />
        <p className="welcome-hero-caveat">
          This is not a government service. Results are estimates and may be wrong — always
          check with the official scheme before applying.
        </p>

        <div className="welcome-hero-steps">
          <h3 className="welcome-hero-section-heading">How it works</h3>
          <ol className="welcome-hero-step-list">
            <li className="welcome-hero-step">
              <span className="welcome-hero-step-number">1</span>
              <div>
                <strong>Tell us what's going on</strong>
                <p>In your own words, or pick a common life event.</p>
              </div>
            </li>
            <li className="welcome-hero-step">
              <span className="welcome-hero-step-number">2</span>
              <div>
                <strong>We check {ENTRY_COUNT} entitlements</strong>
                <p>Rules based on official criteria decide what you may be able to claim.</p>
              </div>
            </li>
            <li className="welcome-hero-step">
              <span className="welcome-hero-step-number">3</span>
              <div>
                <strong>See where to start</strong>
                <p>What to claim first, and what it can open up.</p>
              </div>
            </li>
          </ol>
        </div>

        <div className="welcome-hero-covers">
          <h3 className="welcome-hero-section-heading">What we cover</h3>
          {/* A plain list: these are not buttons, and must not look like the answer buttons */}
          <ul className="welcome-hero-before-start-list welcome-hero-covers-list">
            <li>Income and work</li>
            <li>Housing</li>
            <li>Health and disability</li>
            <li>Children and family</li>
            <li>Carers</li>
            <li>Older people</li>
          </ul>
        </div>

        <div className="welcome-hero-before-start">
          <h3 className="welcome-hero-section-heading">It helps to know</h3>
          <ul className="welcome-hero-before-start-list">
            <li>Your postcode</li>
            <li>Roughly how much your household earns</li>
            <li>Your housing situation (renting, mortgage, etc.)</li>
          </ul>
          <p className="welcome-hero-before-start-note">
            Do not worry if you do not have exact figures. Rough answers are fine.
          </p>
        </div>

        <div className="welcome-hero-privacy">
          <h3 className="welcome-hero-section-heading">Your privacy</h3>
          <p>
            We don't store your conversation, and it goes when you close the page. What
            you type is sent to an AI model so we can understand it. No accounts, no sign-ups,
            no cookies. We count page views, and keep a log of visits for a short time.{' '}
            <a href="/privacy">Privacy notice</a>
          </p>
        </div>
        </div>
        <RelatedContent />
      </div>
    </section>
  )
}
