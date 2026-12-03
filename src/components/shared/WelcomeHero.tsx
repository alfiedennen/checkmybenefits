import { ENTRY_COUNT } from '../../data/entry-count.ts'
import { RelatedContent } from './RelatedContent.tsx'

interface Props {
  onGetStarted: () => void
}

export function WelcomeHero({ onGetStarted }: Props) {
  return (
    <section className="welcome-hero" aria-label="Check My Benefits">
      <div className="welcome-hero-inner welcome-hero-layout">
        <div className="welcome-hero-main">
        <h2 className="welcome-hero-title">
          You could be missing out on thousands of pounds a year
        </h2>
        <p className="welcome-hero-description">
          As much as £23 billion in UK benefits goes unclaimed every year.
          Answer a few questions and we'll show you what you could
          be getting — and exactly how to claim it.
        </p>

        <button className="welcome-hero-cta" onClick={onGetStarted}>
          Check now — it takes 2 minutes
        </button>
        <p className="welcome-hero-trust">Free · Private · No sign-up needed</p>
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
                <strong>Describe your situation</strong>
                <p>In your own words, or pick a common life event.</p>
              </div>
            </li>
            <li className="welcome-hero-step">
              <span className="welcome-hero-step-number">2</span>
              <div>
                <strong>We check {ENTRY_COUNT} entitlements</strong>
                <p>Your answers are compared against official eligibility rules.</p>
              </div>
            </li>
            <li className="welcome-hero-step">
              <span className="welcome-hero-step-number">3</span>
              <div>
                <strong>Get a personalised plan</strong>
                <p>See what to claim, in what order, with steps to apply.</p>
              </div>
            </li>
          </ol>
        </div>

        <div className="welcome-hero-covers">
          <h3 className="welcome-hero-section-heading">What we cover</h3>
          <div className="welcome-hero-chips">
            <span className="welcome-hero-chip">Income & work</span>
            <span className="welcome-hero-chip">Housing</span>
            <span className="welcome-hero-chip">Health & disability</span>
            <span className="welcome-hero-chip">Children & family</span>
            <span className="welcome-hero-chip">Carers</span>
            <span className="welcome-hero-chip">Older people</span>
          </div>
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
