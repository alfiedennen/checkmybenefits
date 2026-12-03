/** The age today of someone born on a given date (YYYY-MM-DD) */
export function ageIfBorn(date: string, today = new Date()): number {
  const [year, month, day] = date.split('-').map(Number)
  const had = today.getMonth() + 1 > month || (today.getMonth() + 1 === month && today.getDate() >= day)
  return today.getFullYear() - year - (had ? 0 : 1)
}
