import { ENTRY_COUNT } from '../../data/entry-count.ts'
import benefitRates from '../../data/benefit-rates.json'
import { LOG_DAYS } from './privacy-facts.ts'
import { LastTested } from './LastTested.tsx'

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
              entitled to. Tell us about your situation and we'll show you what to claim first,
              what it can open up, and how to apply.
            </p>
            <p>
              <strong>This is not a government service.</strong> It is an independent tool and is not
              affiliated with or endorsed by GOV.UK, DWP, HMRC, or any government department.
            </p>
          </div>

          <div className="about-panel-section">
            <h3>How it works behind the scenes</h3>
            <p>
              An AI model helps us understand what you type. Rules written in code, based on
              published criteria, decide what you may be able to claim.
            </p>
          </div>

          <div className="about-panel-section">
            <h3>Data sources</h3>
            <p>
              All eligibility rules are based on published GOV.UK, Welsh Government and Scottish Government
              criteria and official benefit rates for {benefitRates.tax_year}. Each new version of the
              site is published only after its automated tests pass.
            </p>
            <LastTested />
          </div>

          <div className="about-panel-section">
            <h3>Your privacy</h3>
            <p>
              We don't store your conversation, and it goes when you close the page. There are no
              accounts, sign-ups or cookies.
            </p>
            <p>
              An AI model run by Amazon in London helps us understand your messages and answers. You
              never need to give your name, address, National Insurance number or bank details.
            </p>
            <p>
              Your postcode is looked up with postcodes.io to find your area. If you might get help
              with council tax, a calculator called MissingBenefit uses your postcode and some of your
              answers to work out a figure. We count page views, and keep a log of visits for{' '}
              {LOG_DAYS} days.
            </p>
            <p>
              <a href="/privacy">The privacy notice</a> sets out what is sent where.
            </p>
          </div>

          <div className="about-panel-section">
            <h3>Limitations</h3>
            <ul>
              <li>This is guidance, not formal benefits advice</li>
              <li>Results can be wrong, because benefit rules are complicated and ours are simplified</li>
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
