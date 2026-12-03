import { ENTRY_COUNT } from '../../data/entry-count.ts'
import benefitRates from '../../data/benefit-rates.json'
import { LOG_DAYS } from './privacy-facts.ts'

interface Props {
  isOpen: boolean
  onClose: () => void
}

export function AboutPanel({ isOpen, onClose }: Props) {
  if (!isOpen) return null

  return (
    <div className="about-panel" id="about-panel" role="region" aria-label="About Check My Benefits">
      <div className="about-panel-inner">
        <div className="about-panel-header">
          <h2 className="about-panel-title">About Check My Benefits</h2>
        </div>

        <div className="about-panel-content">
          <div className="about-panel-section">
            <h3>What it does</h3>
            <p>
              Check My Benefits helps UK citizens discover benefits, grants, and support they may be
              entitled to. Tell us about your situation and we'll show you what to claim, in what
              order, and how to apply.
            </p>
            <p>
              <strong>This is not a government service.</strong> It is an independent tool and is not
              affiliated with or endorsed by GOV.UK, DWP, HMRC, or any government department.
            </p>
          </div>

          <div className="about-panel-section">
            <h3>How it works behind the scenes</h3>
            <p>
              We combine AI-powered conversation with official government eligibility rules. The AI
              understands your situation in plain English, then checks your answers against published
              benefit criteria to produce personalised results.
            </p>
          </div>

          <div className="about-panel-section">
            <h3>Data sources</h3>
            <p>
              All eligibility rules are based on published GOV.UK, Welsh Government and Scottish Government
              criteria and official benefit rates for {benefitRates.tax_year}.
            </p>
          </div>

          <div className="about-panel-section">
            <h3>Your privacy</h3>
            <p>
              We don't store your conversation, and it goes from this page when you close it. To understand what you type, your messages and the facts noted from them are
              sent to an AI model run by Amazon in London. Your answers to the
              follow-up lists about your health and the person you look after, and the police or prison
              topic and question, are not sent to it, unless you also type them in a message. Your other
              answers, including other health questions, are. Your postcode is looked up with an outside postcode service, postcodes.io. If you might get help with council tax, an outside calculator, MissingBenefit, is sent your postcode and facts such as your age, household, work, earnings, savings, caring, any disability benefit and whether you have a health condition, to work out a figure. No accounts, no
              sign-ups, no cookies. We count page views with Simple Analytics, and keep a log of visits, including
              internet addresses, for {LOG_DAYS} days. <a href="/privacy">Privacy notice</a>
            </p>
          </div>

          <div className="about-panel-section">
            <h3>Limitations</h3>
            <ul>
              <li>This is guidance, not formal benefits advice</li>
              <li>Results will contain errors — benefits eligibility is complex and our rules are simplified</li>
              <li>We can't guarantee eligibility — always check with the official scheme</li>
              <li>Covers {ENTRY_COUNT} entitlements across England, Scotland, Wales and Northern Ireland</li>
              <li>Does not replace Citizens Advice or professional advisers</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  )
}
