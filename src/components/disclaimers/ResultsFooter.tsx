import benefitRates from '../../data/benefit-rates.json'
import { adviceLines, type Nation } from '../../engine/helplines.ts'
import { HelpLines } from '../HelpLines.tsx'

/** `nation` is left out when we do not know where they live, and every nation's advice line is then listed */
export function ResultsFooter({ showSend = false, nation }: { showSend?: boolean; nation?: Nation }) {
  const northernIreland = nation === 'northern_ireland'
  return (
    <footer className="results-footer">
      <p>
        <strong>We try to be thorough, but we can't cover everything.</strong> There may be
        local schemes, discretionary funds, or entitlements we've missed. Our estimates are
        based on {benefitRates.tax_year} benefit rates and may not reflect recent changes.
      </p>
      <p>
        Rent area data contains OS, Royal Mail and National Statistics data © Crown copyright
        and database rights 2026, used under the Open Government Licence.
      </p>
      <p>For free advice on your own situation:</p>
      <HelpLines lines={adviceLines(nation)} />
      <p>To check the figures or look for more:</p>
      <ul>
        <li>
          <strong>Turn2us</strong> —{' '}
          <a href="https://www.turn2us.org.uk" target="_blank" rel="noopener noreferrer">
            turn2us.org.uk
          </a>{' '}
          (benefits calculator and grants search)
        </li>
        <li>
          <strong>entitledto</strong> —{' '}
          <a href="https://www.entitledto.co.uk" target="_blank" rel="noopener noreferrer">
            entitledto.co.uk
          </a>{' '}
          (detailed benefits calculator)
        </li>
        {northernIreland ? (
        <li>
          <strong>Land &amp; Property Services</strong> for help with rates, the <strong>Housing Executive</strong>{' '}
          for help with rent, and <strong>Discretionary Support</strong> in a financial crisis
        </li>
        ) : (
        <li>
          <strong>Your local council</strong> — for Council Tax Support, help with rent
          shortfalls, and local welfare assistance
        </li>
        )}
      </ul>
      {showSend && (
      <>
      <p className="results-footer-send">
        <em>For SEND support specifically:</em>
      </p>
      <ul>
        <li>
          <strong>IPSEA</strong> —{' '}
          <a href="https://www.ipsea.org.uk" target="_blank" rel="noopener noreferrer">
            ipsea.org.uk
          </a>{' '}
          (free legally-based SEND advice)
        </li>
        <li>
          <strong>SOS!SEN</strong> —{' '}
          <a href="https://www.sossen.org.uk" target="_blank" rel="noopener noreferrer">
            sossen.org.uk
          </a>{' '}
          (SEND advice and tribunal support)
        </li>
      </ul>
      </>
      )}
    </footer>
  )
}
