/**
 * The government limits the rules test against, each read from benefit-rates.json
 * so that the weekly rates job keeps it current. A rule must not write one of
 * these as a number of its own: tests/engine/upkeep.test.ts fails if it does.
 */
import benefitRates from '../data/benefit-rates.json'

const rates = benefitRates.rates

/** Income you can have before paying Income Tax */
export const PERSONAL_ALLOWANCE = rates.personal_allowance
/** Income above this is taxed at the higher rate */
export const BASIC_RATE_LIMIT = rates.basic_rate_limit

/** Savings above this rule out Universal Credit and most means-tested help */
export const SAVINGS_LIMIT = rates.universal_credit.capital_upper_threshold
/** Savings below this are ignored by means tests */
export const SAVINGS_IGNORED = rates.universal_credit.capital_lower_threshold

/** Winter Fuel Payment is taken back through tax from anyone with total income above this */
export const WINTER_FUEL_INCOME_LIMIT = rates.winter_fuel_income_limit
/** Savings allowed for help with a court fee of the usual size */
export const COURT_FEE_SAVINGS_LIMIT = rates.court_fee_savings_limit
/** The most each parent can earn and still use Tax-Free Childcare */
export const TAX_FREE_CHILDCARE_INCOME_LIMIT = rates.tax_free_childcare.income_limit
/** The most the government adds to one child's Tax-Free Childcare account in a year */
export const TAX_FREE_CHILDCARE_MAX_PER_CHILD = rates.tax_free_childcare.max_per_child
/** The share of childcare costs Universal Credit pays back, as a percentage */
export const UC_CHILDCARE_PCT = rates.universal_credit.childcare_costs_pct
/** A year's pay at the lowest weekly wage that counts towards a National Insurance record */
export const NI_RECORD_YEARLY_PAY = rates.statutory_pay.lower_earnings_limit * 52

/** Wales: the most each parent can earn for the Childcare Offer */
export const WALES_CHILDCARE_OFFER_INCOME_LIMIT = rates.wales.childcare_offer_income_limit
/** Wales: the most a household can earn for Help to Stay */
export const WALES_HELP_TO_STAY_INCOME_LIMIT = rates.wales.help_to_stay_income
/** Northern Ireland: capital above this rules out help with rates for pensioner homeowners */
export const NIR_PENSION_RATES_CAPITAL = rates.nir.pension_rates_capital

/**
 * Our own line for "low income" where a scheme's page gives no figure. Not a
 * published rule, so nothing re-reads it.
 */
export const SCREEN_LOW_INCOME = 16000
