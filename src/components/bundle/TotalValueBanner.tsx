import { formatCurrency } from '../../utils/format-currency.ts'

interface Props {
  low: number
  high: number
  excludesRent?: boolean
}

export function TotalValueBanner({ low, high, excludesRent }: Props) {
  if (high === 0) return null

  return (
    <div className="total-value-banner" role="status" aria-label="Estimated total annual value">
      <div className="total-value-label">New regular help you could get</div>
      <div className="total-value-amount">
        up to <strong>{formatCurrency(high)}</strong>/year
      </div>
      {low !== high && (
        <div className="total-value-range">
          (range: {formatCurrency(low)} – {formatCurrency(high)})
        </div>
      )}
      <div className="total-value-range">Not counting what you already get, one-off grants, loans or help only paid if needed.</div>
      {excludesRent && (
        <div className="total-value-range">Help with your rent through Universal Credit is not included, and could add much more.</div>
      )}
    </div>
  )
}
