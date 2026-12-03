import { dial, linesFor } from '../../engine/helplines.ts'
import { LOG_DAYS } from './privacy-facts.ts'

const [emergency, samaritans] = linesFor(['emergency', 'samaritans'])

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        {/* On every page, whatever they have or have not told us */}
        <p className="site-footer-crisis">
          If you are in danger, call <a href={dial(emergency.phone!)}>{emergency.phone}</a>. If you are
          struggling to cope, {samaritans.name} are free to call at any time on{' '}
          <a href={dial(samaritans.phone!)}>{samaritans.phone}</a>.
        </p>
        <nav className="site-footer-links" aria-label="Footer links">
          <a href="https://www.gov.uk/browse/benefits" target="_blank" rel="noopener noreferrer">
            Benefits on GOV.UK
          </a>
          <a href="https://www.citizensadvice.org.uk/benefits/" target="_blank" rel="noopener noreferrer">
            Citizens Advice
          </a>
          <a href="mailto:feedback@checkmybenefits.uk">Feedback</a>
        </nav>
        <p className="site-footer-disclaimer">
          This is an independent tool and is not affiliated with or endorsed by HM Government.
          Results are estimates based on publicly available information about benefit rates and rules.
          Always verify your entitlement through official channels.
        </p>
        <p className="site-footer-privacy">
          We don't store what you type. To run the site we keep a log of visits, including internet
          addresses, for {LOG_DAYS} days, and we count page views without cookies.{' '}
          <a href="/privacy">Privacy notice</a>
        </p>
      </div>
    </footer>
  )
}
