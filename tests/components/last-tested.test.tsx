/**
 * "Last updated and tested" must be true without anyone keeping it: the date
 * comes from the build, and only a tested build is published.
 */
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { LastTested } from '../../src/components/shared/LastTested.tsx'
import { WelcomeHero } from '../../src/components/shared/WelcomeHero.tsx'

describe('last updated and tested', () => {
  it('gives the day of the build as the UK knew it', () => {
    render(<LastTested builtAt="2027-06-30T23:30:00.000Z" />)
    expect(screen.getByText('1 July 2027')).toBeTruthy()
  })

  it('is on the first screen', () => {
    const { container } = render(<WelcomeHero onGetStarted={() => {}} />)
    expect(container.textContent).toMatch(/Last updated and tested: \d{1,2} [A-Z][a-z]+ \d{4}/)
  })

  it('is only said of a build that passed its tests', () => {
    const deploy = readFileSync('.github/workflows/deploy.yml', 'utf8').replace(/\r\n/g, '\n')
    const build = deploy.slice(deploy.indexOf('\n  build:\n'), deploy.indexOf('\n  deploy:\n'))
    expect(build.indexOf('npm run build')).toBeGreaterThan(0)
    expect(build).toContain('npm run test')
    expect(build).not.toContain('continue-on-error')
    expect(deploy.slice(deploy.indexOf('\n  deploy:\n'))).toContain('needs: build')
  })

  it('moves on each week even when nothing is merged', () => {
    const republish = readFileSync('.github/workflows/republish.yml', 'utf8')
    expect(republish).toMatch(/cron: '\d+ \d+ \* \* \d'/)
    expect(republish).toContain('gh workflow run deploy.yml')
    expect(republish).toContain('actions: write')
    expect(readFileSync('.github/workflows/deploy.yml', 'utf8')).toContain('workflow_dispatch:')
    // GitHub switches schedules off in a quiet repository; the Monday job switches this one back on
    expect(readFileSync('.github/workflows/update-rates.yml', 'utf8')).toMatch(/for wf in [^;]*\brepublish\.yml\b/)
  })
})
