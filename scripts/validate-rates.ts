/**
 * Benefit rate validation
 *
 * Sanity checks to catch parsing errors before committing changes.
 */

export interface ValidationResult {
  valid: boolean
  errors: string[]
  warnings: string[]
  /** Figures too wrong to take. The rest can still be written without them */
  rejected: string[]
}

/**
 * A yearly rise is a few per cent, and the largest in recent memory was 10.1%
 * (April 2023). A bigger move is far more often the wrong row of a table than a
 * real change, so it is left out for a person to set by hand.
 */
export const REJECT_OVER_PCT = 15
export const WARN_OVER_PCT = 10

/** Validate a single rate value */
function validateRate(key: string, newVal: number, oldVal: number | undefined): { errors: string[], warnings: string[] } {
  const errors: string[] = []
  const warnings: string[] = []

  if (newVal <= 0) {
    errors.push(`${key}: value is ${newVal} (must be positive)`)
  }

  if (oldVal !== undefined && oldVal > 0) {
    const changePct = Math.abs((newVal - oldVal) / oldVal) * 100
    if (changePct > REJECT_OVER_PCT) {
      errors.push(`${key}: changed by ${changePct.toFixed(1)}% (${oldVal} → ${newVal}) — more than ${REJECT_OVER_PCT}%`)
    } else if (changePct > WARN_OVER_PCT) {
      warnings.push(`${key}: changed by ${changePct.toFixed(1)}% (${oldVal} → ${newVal})`)
    }
  }

  return { errors, warnings }
}

/** Validate that tax_year format is correct */
function validateTaxYear(taxYear: string): string[] {
  const errors: string[] = []
  const match = taxYear.match(/^(\d{4})-(\d{2})$/)
  if (!match) {
    errors.push(`tax_year format invalid: "${taxYear}" (expected YYYY-YY)`)
  } else {
    const startYear = parseInt(match[1])
    const endYearShort = parseInt(match[2])
    if (endYearShort !== (startYear + 1) % 100) {
      errors.push(`tax_year years don't match: ${taxYear}`)
    }
  }
  return errors
}

/** Deep-compare rates objects and validate all values */
export function validateRates(
  newRates: Record<string, unknown>,
  oldRates: Record<string, unknown>,
  taxYear: string,
): ValidationResult {
  const errors: string[] = []
  const warnings: string[] = []

  // Validate tax year
  errors.push(...validateTaxYear(taxYear))

  // Check all expected keys still exist
  const oldKeys = collectNumericKeys(oldRates)
  const newKeys = collectNumericKeys(newRates)

  for (const key of oldKeys) {
    if (!newKeys.has(key)) {
      errors.push(`Missing key: ${key} (was in old rates but not in new)`)
    }
  }

  for (const key of newKeys) {
    if (!oldKeys.has(key)) {
      warnings.push(`New key: ${key} (not in old rates)`)
    }
  }

  const rejected: string[] = []

  // Validate each numeric value
  const oldFlat = flattenRates(oldRates)
  const newFlat = flattenRates(newRates)

  for (const [key, newVal] of Object.entries(newFlat)) {
    const result = validateRate(key, newVal, oldFlat[key])
    errors.push(...result.errors)
    warnings.push(...result.warnings)
    if (result.errors.length > 0) rejected.push(key)
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    rejected,
  }
}

/** Collect all paths to numeric values in a nested object */
function collectNumericKeys(obj: Record<string, unknown>, prefix = ''): Set<string> {
  const keys = new Set<string>()
  for (const [key, value] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key
    if (typeof value === 'number') {
      keys.add(fullKey)
    } else if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      for (const k of collectNumericKeys(value as Record<string, unknown>, fullKey)) {
        keys.add(k)
      }
    }
  }
  return keys
}

/** Flatten nested rates to dot-separated keys with numeric values */
function flattenRates(obj: Record<string, unknown>, prefix = ''): Record<string, number> {
  const result: Record<string, number> = {}
  for (const [key, value] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key
    if (typeof value === 'number') {
      result[fullKey] = value
    } else if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      Object.assign(result, flattenRates(value as Record<string, unknown>, fullKey))
    }
  }
  return result
}
