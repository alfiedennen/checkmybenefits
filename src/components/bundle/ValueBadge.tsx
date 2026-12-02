import { formatValueRange } from '../../utils/format-currency.ts'

interface Props {
  low: number
  high: number
  period?: string
}

const PERIOD_FOR: Record<string, string> = {
  recurring: '/year',
  one_off: ' one-off',
  time_limited: ' over 39 weeks',
  conditional: ' if needed',
  loan: ' loan',
}

export function periodFor(valueType: string | undefined): string {
  return PERIOD_FOR[valueType ?? 'recurring']
}

export function ValueBadge({ low, high, period = '/year' }: Props) {
  if (low === 0 && high === 0) return null

  return (
    <span className="value-badge">
      {low === high ? (
        <>{formatValueRange(low, high)}{period}</>
      ) : (
        <>up to {formatValueRange(low, high)}{period}</>
      )}
    </span>
  )
}
