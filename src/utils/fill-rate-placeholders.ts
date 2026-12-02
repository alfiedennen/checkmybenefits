import benefitRates from '../data/benefit-rates.json'

/**
 * Format a rate as pounds: whole amounts without pence ("£1,260"), others with ("£86.45").
 */
export function formatRate(amount: number): string {
  const hasPence = Math.round(amount * 100) % 100 !== 0
  return `£${amount.toLocaleString('en-GB', {
    minimumFractionDigits: hasPence ? 2 : 0,
    maximumFractionDigits: 2,
  })}`
}

/** Look up a dotted path such as "carers_allowance.weekly" in benefit-rates.json. */
export function lookupRate(path: string, rates: unknown = benefitRates.rates): number | undefined {
  let node: unknown = rates
  for (const key of path.split('.')) {
    if (node === null || typeof node !== 'object') return undefined
    node = (node as Record<string, unknown>)[key]
  }
  return typeof node === 'number' ? node : undefined
}

/**
 * Replace {rate:path} placeholders with the current amount from benefit-rates.json,
 * so descriptions that quote a rate change when the rates do.
 *
 *   "{rate:carers_allowance.weekly}/week for people caring 35+ hours" → "£86.45/week for …"
 *
 * An unknown path is left as written so the mistake is visible (and caught by tests).
 */
export function fillRatePlaceholders(text: string, rates: unknown = benefitRates.rates): string {
  return text.replace(/\{rate:([\w.]+)\}/g, (placeholder, path: string) => {
    const value = lookupRate(path, rates)
    return value === undefined ? placeholder : formatRate(value)
  })
}
