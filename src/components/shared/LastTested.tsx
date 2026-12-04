const dayOf = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' })

/**
 * The day this copy of the site was built. Nobody types it: every publish sets
 * it, and a build is only published once its tests have passed (deploy.yml).
 */
export function LastTested({ builtAt = __BUILT_AT__ }: { builtAt?: string }) {
  return (
    <p className="last-tested">
      Last updated and tested: <time dateTime={builtAt.slice(0, 10)}>{dayOf.format(new Date(builtAt))}</time>
    </p>
  )
}
