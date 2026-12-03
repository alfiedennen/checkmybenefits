import benefitRates from '../../data/benefit-rates.json'
import { ratesAreBehind, taxYearFor } from '../../utils/tax-year.ts'

/** Shown from 6 April until the new year's rates are in, so last year's figures are not read as this year's */
export function StaleDataWarning({ today = new Date() }: { today?: Date }) {
  const taxYear = benefitRates.tax_year
  if (!ratesAreBehind(taxYear, today)) return null

  return (
    <div className="stale-data-warning" role="note">
      <strong>Note:</strong> The benefit rates used in these estimates are from the {taxYear} tax
      year. Updated rates for {taxYearFor(today)} may differ. Check GOV.UK for current rates.
    </div>
  )
}
