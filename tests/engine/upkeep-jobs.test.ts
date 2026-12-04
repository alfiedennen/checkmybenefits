/**
 * The parts of the scheduled jobs that decide what a person is told, and what is
 * taken without one. See docs/upkeep.md.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { namedForYear, newerFindings, nextYearAddress, report, sourceFindings } from '../../scripts/page-check-helpers.ts'
import { EXPECTED_KEYS, changedThisSeason, coreBenefitsIn, nextTaxYear, notYetChanged, parserPageFor } from '../../scripts/rate-update-helpers.ts'
import { expectedRefusal } from '../../scripts/refused-sites.ts'
import { fetchPage, looksBlocked, readSources, textOf } from '../../scripts/sourced-rates.ts'
import handChecks from '../../scripts/hand-checks.json'
import { StaleDataWarning } from '../../src/components/disclaimers/StaleDataWarning.tsx'
import benefitRates from '../../src/data/benefit-rates.json'
import { ratesAreBehind, taxYearFor } from '../../src/utils/tax-year.ts'

const day = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d))

describe('pages named for a year', () => {
  it.each([
    ['https://www.gov.uk/government/publications/benefit-rates-2026-to-2027', 'https://www.gov.uk/government/publications/benefit-rates-2027-to-2028'],
    ['https://www.nidirect.gov.uk/rates-2026-2027', 'https://www.nidirect.gov.uk/rates-2027-2028'],
    ['https://www.gov.scot/charges-2026-27/', 'https://www.gov.scot/charges-2027-28/'],
    ['https://www.gov.uk/guidance/scheme-2026', 'https://www.gov.uk/guidance/scheme-2027'],
  ])('works out what follows %s', (url, next) => {
    expect(namedForYear(url)).toBe(true)
    expect(nextYearAddress(url)).toBe(next)
  })

  it('leaves alone an Act, a publication date and an old year', () => {
    expect(namedForYear('https://www.legislation.gov.uk/uksi/2026/12')).toBe(false)
    expect(namedForYear('https://www.gov.scot/news/2026/10/20/something')).toBe(false)
    expect(namedForYear('https://www.gov.uk/government/statistics/indices-of-deprivation-2019')).toBe(false)
  })

  it('guesses nothing for a plan covering several years', () => {
    expect(namedForYear('https://www.example.gov.uk/plan-2027-2033')).toBe(true)
    expect(nextYearAddress('https://www.example.gov.uk/plan-2027-2033')).toBeUndefined()
  })

  it('says when next year is published, unless we use it already', async () => {
    const old = 'https://www.gov.uk/rates-2026-to-2027'
    const next = 'https://www.gov.uk/rates-2027-to-2028'
    const live = async (url: string) => url === next
    expect(await newerFindings({ [old]: ['figure a'] }, live)).toMatchObject([{ kind: 'newer', entries: ['figure a'] }])
    expect(await newerFindings({ [old]: ['figure a'], [next]: ['figure b'] }, live)).toEqual([])
    expect(await newerFindings({ [old]: ['figure a'] }, async () => false)).toEqual([])
  })

  it('reports a figure source once its date comes, with the figures resting on it', () => {
    const sources = { 'a.b': { url: 'https://x', review_by: '2027-04-01' }, 'a.c': { url: 'https://x', review_by: '2027-04-01' }, d: { url: 'https://y' } }
    expect(sourceFindings(sources, '2027-03-31')).toEqual([])
    const [found, ...rest] = sourceFindings(sources, '2027-04-01')
    expect(rest).toEqual([])
    expect(found.entries).toEqual(['figures a.b, a.c'])
    expect(report([found])).toContain('rate-sources.json')
  })
})

describe('feedback forms', () => {
  it('are left out, so a page does not seem to change on every visit', () => {
    const page = (sum: string, trap: string) => `<main><p>Relief of £600.</p><div id="webform-submission-useful-add-form-ajax-content"><label>Math question (${sum} =)</label></div><form class="webform-submission-form"><label>${trap}</label></form></main>`
    expect(textOf(page('1 + 2', 'Maiden Name'))).toBe(textOf(page('14 + 6', 'Favorite Cereal')))
    expect(textOf(page('1 + 2', 'x'))).toBe('Relief of £600.')
  })
})

describe('legislation pages', () => {
  it('are not changed by the date they are said to be up to date at', () => {
    const page = (date: string) => `<p>Section 117 is up to date with all changes known to be in force on or before ${date}.</p><p>It is the duty of the board.</p>`
    expect(textOf(page('28 November 2026'))).toBe(textOf(page('3 December 2026')))
    expect(textOf(page('3 December 2026'))).toContain('duty of the board')
  })
})

describe('block pages', () => {
  it('are not taken for the page', () => {
    expect(looksBlocked('')).toBe(true)
    expect(looksBlocked('Just a moment...\nChecking your browser before accessing the site.')).toBe(true)
    expect(looksBlocked('Access denied. You do not have permission to view this page.')).toBe(true)
  })

  it('are not confused with a short page, or a long one that mentions them', () => {
    expect(looksBlocked('60+ London Oyster photocard\nService Between')).toBe(false)
    expect(looksBlocked(`Help with access denied by your landlord. ${'The scheme pays towards repairs. '.repeat(60)}`)).toBe(false)
  })

  it('count as a page that could not be read, on a site other than GOV.UK', async () => {
    const blocked = (async () => new Response('<html><body><h1>Attention Required!</h1></body></html>', { status: 200 })) as typeof fetch
    await expect(fetchPage('https://blocked.example/page', blocked)).rejects.toThrow(/block page/)
  })
})

describe('figures read from a page', () => {
  const page = async () => ({ text: 'capital over £50k. Rate £9, or £8 outside London' })

  it('can be written in thousands', async () => {
    const found = await readSources({ 'a.b': { url: 'https://x', match: String.raw`over £(\d+)k`, times: 1000 } }, page)
    expect(found.found).toEqual({ 'a.b': 50000 })
  })

  it('name the others a "first of several" pattern passed over, for whoever reviews', async () => {
    const found = await readSources({ 'a.b': { url: 'https://x', match: String.raw`£(\d)\b`, first: true } }, page)
    expect(found.found).toEqual({ 'a.b': 9 })
    expect(found.alsoFits).toEqual({ 'a.b': [8] })
  })
})

describe('the tax year label', () => {
  it('counts a benefit once, wherever its figures are kept', () => {
    expect(coreBenefitsIn([
      'carers_allowance.weekly: 1 → 2', 'carers_allowance.earnings_limit_weekly: 1 → 2',
      'state_pension_full_new_weekly: 1 → 2', 'not_a_benefit.fee: 1 → 2',
    ]).sort()).toEqual(['carers_allowance', 'state_pension'])
  })

  it('does not move before the new tax year starts', () => {
    expect(nextTaxYear('2026-27', '2026-04-10', 12, day(2027, 4, 5))).toMatchObject({ taxYear: '2026-27', bumped: false, stuck: false })
    expect(nextTaxYear('2026-27', '2026-04-10', 12, day(2027, 4, 6))).toMatchObject({ taxYear: '2027-28', bumped: true })
  })

  it('changes on 6 April', () => {
    expect(taxYearFor(day(2027, 4, 5))).toBe('2026-27')
    expect(taxYearFor(day(2027, 4, 6))).toBe('2027-28')
    expect(ratesAreBehind('2027-28', day(2027, 4, 6))).toBe(false)
    expect(ratesAreBehind('2027-28', day(2027, 3, 1))).toBe(false)
  })

  it('is warned about in the results once it is behind, and not before', () => {
    const start = Number(benefitRates.tax_year.slice(0, 4))
    const shown = (today: Date) => renderToStaticMarkup(createElement(StaleDataWarning, { today }))
    expect(shown(day(start + 1, 4, 5))).toBe('')
    expect(shown(day(start + 1, 4, 6))).toContain(benefitRates.tax_year)
  })
})

describe('an uprating that arrives in batches', () => {
  const on = (date: string, ...benefits: string[]) => Object.fromEntries(benefits.map((b) => [b, date]))

  it('moves the label once enough benefits have changed, though each batch was merged on its own', () => {
    const first = on('2027-04-06', 'pip', 'universal_credit', 'child_benefit')
    expect(nextTaxYear('2026-27', '2026-04-10', changedThisSeason(first, day(2027, 4, 6)).length, day(2027, 4, 6))).toMatchObject({ bumped: false, stuck: true })
    const second = { ...first, ...on('2027-04-13', 'carers_allowance', 'pension_credit') }
    expect(nextTaxYear('2026-27', '2026-04-10', changedThisSeason(second, day(2027, 4, 13)).length, day(2027, 4, 13))).toMatchObject({ taxYear: '2027-28', bumped: true })
  })

  it('does not count last April towards the next uprating', () => {
    const lastApril = on('2027-04-06', 'pip', 'universal_credit', 'child_benefit', 'carers_allowance')
    expect(changedThisSeason(lastApril, day(2028, 1, 15))).toHaveLength(4)
    expect(changedThisSeason({ ...lastApril, ...on('2028-02-10', 'pip') }, day(2028, 2, 10))).toEqual(['pip'])
  })

  it('names the benefits that normally rise and have not, leaving out the frozen ones', () => {
    const waiting = notYetChanged(['pip', 'child_benefit', 'carers_allowance', 'pension_credit'])
    expect(waiting).toContain('universal_credit')
    expect(waiting).not.toContain('pip')
    expect(waiting).not.toContain('marriage_allowance')
    expect(waiting).not.toContain('bereavement_support_payment')
  })

  it('links every figure the parser reads to the page it is on', () => {
    for (const [benefit, keys] of Object.entries(EXPECTED_KEYS)) {
      for (const key of keys) {
        const flat = !(benefit in benefitRates.rates)
        expect(parserPageFor(flat ? key : `${benefit}.${key}`), `${benefit}.${key}`).toMatch(/^https:\/\/www\.gov\.uk\//)
      }
    }
    expect(parserPageFor('child_benefit.hicbc_threshold')).toBe('https://www.gov.uk/child-benefit-tax-charge')
    expect(parserPageFor('something.else')).toBeUndefined()
  })
})

describe('sites that refuse GitHub', () => {
  const sources = { 'a.b': { url: 'https://www.nihe.gov.uk/current-LHA-rent-levels', match: '£([0-9]+)' } }
  const refuse = async () => { throw new Error('403') }

  it('are named without failing the run, on GitHub only', async () => {
    expect(await readSources(sources, refuse, true)).toMatchObject({ missing: [], refused: { 'a.b': sources['a.b'].url } })
    const atHome = await readSources(sources, refuse, false)
    expect(atHome.refused).toEqual({})
    expect(atHome.missing[0]).toContain('403')
  })

  it('excuse a refusal and nothing else', () => {
    expect(expectedRefusal('https://www.saas.gov.uk/guides/x', 'sitemap 403', true)).toBe(true)
    expect(expectedRefusal('https://tfl.gov.uk/x', '404', true)).toBe(false)
    expect(expectedRefusal('https://www.gov.uk/x', '403', true)).toBe(false)
  })

  it('are counted in the report without asking for anything', () => {
    const text = report([], ['https://tfl.gov.uk/a', 'https://tfl.gov.uk/b'])
    expect(text).toContain('Every page that could be read')
    expect(text).toContain('tfl.gov.uk (2)')
    expect(text).not.toMatch(/^- /m)
  })

  it('bring a person to read them from home', () => {
    expect(handChecks.items.some((item) => item.id === 'sites_refusing_github')).toBe(true)
  })
})

describe('what the workflows promise', () => {
  const workflow = (name: string) => readFileSync(join(__dirname, '../../.github/workflows', name), 'utf8')

  it('proposes new rates and rent limits together, and runs the checks on the proposal', () => {
    const rates = workflow('update-rates.yml')
    expect(rates).toContain('scripts/update-rates.ts')
    expect(rates).toContain('scripts/update-rent-limits.ts')
    expect(rates).toContain('git add src/data/benefit-rates.json src/data/rent-limits.json')
    expect(rates).toContain('gh workflow run ci.yml')
    // It never writes to main itself
    expect(rates).not.toMatch(/git push[^\n]*\bmain\b/)
  })

  it('tests every pull request', () => {
    const ci = workflow('ci.yml')
    expect(ci).toMatch(/pull_request:/)
    for (const command of ['npm ci', 'npm run build', 'npm run build:chat', 'npm run test']) expect(ci, command).toContain(command)
  })

  it('puts the previous page back if a deploy fails, and removes old files only after the checks', () => {
    const deploy = workflow('deploy.yml')
    expect(deploy).toContain('previous-index.html s3://checkmybenefits-website/index.html')
    expect(deploy.indexOf('Smoke test')).toBeLessThan(deploy.lastIndexOf('--delete'))
  })

  it('tells the owner how each weekly republish ended', () => {
    const deploy = workflow('deploy.yml').replace(/\r\n/g, '\n')
    expect(workflow('republish.yml')).toContain('-f report=true')
    const tell = deploy.slice(deploy.indexOf('\n  tell:\n'))
    expect(tell).toContain('needs: [build, deploy]')
    // Not only when it worked
    expect(tell).toContain('if: always() && inputs.report')
    expect(tell).toContain("'succeeded' || 'FAILED'")
    expect(tell).toContain('uses: ./.github/workflows/notify.yml')
  })

  it('tells the owner when the weekly republish cannot start, or has not run', () => {
    const republish = workflow('republish.yml')
    expect(republish).toContain('if: failure()')
    expect(republish).toContain('notify.yml')
    const daily = workflow('check-dwp-feed.yml')
    expect(daily).toContain('gh run list --workflow republish.yml')
    expect(daily).toContain('notify.yml')
  })

  it('sends each notice both ways, and only where the deploy role may send', () => {
    const notify = workflow('notify.yml')
    expect(notify).toContain('gh issue comment')
    const topic = notify.match(/--topic-arn (\S+)/)![1]
    const policy = JSON.parse(readFileSync(join(__dirname, '../../infrastructure/github-actions-role/permissions-policy.json'), 'utf8')) as {
      Statement: { Action: string[]; Resource: string | string[] }[]
    }
    const sending = policy.Statement.filter((statement) => statement.Action.includes('sns:Publish'))
    expect(sending.map((statement) => statement.Resource)).toEqual([topic])
  })

  it('gives every job a time limit', () => {
    for (const name of ['ci.yml', 'check-dwp-feed.yml', 'check-pages.yml', 'deploy.yml', 'eval.yml', 'notify.yml', 'republish.yml', 'update-rates.yml']) {
      const text = workflow(name)
      const jobs = text.match(/^\s+runs-on:/gm)!.length
      expect(text.match(/^\s+timeout-minutes:/gm)?.length, name).toBe(jobs)
    }
  })
})
