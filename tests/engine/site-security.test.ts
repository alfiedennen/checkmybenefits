/**
 * The rules the browser is given, the page, and what the privacy notice says
 * must describe the same site. These fail when one is changed without the others.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { LOG_DAYS, OUTSIDE_SERVICES } from '../../src/components/shared/privacy-facts.ts'
// @ts-expect-error plain JavaScript, as the Lambda runs it
import { EDGE_HEADER } from '../../lambda/chat/limit.mjs'

const read = (path: string) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n')
const terraform = read('infrastructure/main.tf')
const deploy = read('.github/workflows/deploy.yml')

/** The Content-Security-Policy, as { 'script-src': ["'self'", 'https://…'], … } */
const policy: Record<string, string[]> = Object.fromEntries(
  [...terraform.slice(terraform.indexOf('content_security_policy = join(')).matchAll(/^\s+"([a-z-]+) ([^"]+)",$/gm)].map((m) => [m[1], m[2].split(' ')]),
)
const hostsIn = (directive: string) => (policy[directive] ?? []).filter((s) => s.startsWith('https://')).map((s) => s.slice('https://'.length))

const filesUnder = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? filesUnder(path) : [path]
  })
const source = filesUnder('src').filter((path) => /\.tsx?$/.test(path) && !/\.test\./.test(path))

describe('what the page may load and call', () => {
  it('is spelled out for the browser, with nothing allowed by default', () => {
    expect(policy['default-src']).toEqual(["'self'"])
    expect(policy['object-src']).toEqual(["'none'"])
    expect(policy['frame-ancestors']).toEqual(["'none'"])
    expect(policy['script-src']).not.toContain("'unsafe-inline'")
    expect(policy['script-src']).not.toContain("'unsafe-eval'")
    expect(terraform).toContain('response_headers_policy_id = aws_cloudfront_response_headers_policy.site.id')
    expect(terraform.match(/response_headers_policy_id = /g)).toHaveLength(2)
  })

  it('covers every script the page loads from elsewhere', () => {
    const scripts = [...read('index.html').matchAll(/<script[^>]+src="https:\/\/([^/"]+)/g)].map((m) => m[1])
    expect(scripts.length).toBeGreaterThan(0)
    for (const host of scripts) expect(hostsIn('script-src'), host).toContain(host)
    // And the page runs no script written into it: the browser would refuse it
    const tags = [...read('index.html').matchAll(/<script\b[^>]*>/g)].map((m) => m[0])
    for (const tag of tags) expect(tag.includes(' src="') || tag.includes('type="application/ld+json"'), tag).toBe(true)
  })

  it('covers every outside address the app calls', () => {
    const called = new Set<string>()
    for (const path of source) {
      // Written but not used: nothing imports it. Wiring it in means adding it here, to the policy and to the notice
      if (path.replace(/\\/g, '/').endsWith('services/policyengine.ts')) continue
      for (const m of read(path).matchAll(/fetch\(\s*[`'"]https:\/\/([^/`'"$]+)/g)) called.add(m[1])
    }
    expect([...called]).toEqual(['api.postcodes.io'])
    for (const host of called) expect(hostsIn('connect-src'), host).toContain(host)
    expect(source.some((path) => /from ['"][^'"]*services\/policyengine(?:\.ts)?['"]/.test(read(path)))).toBe(false)
  })

  it('is what the privacy notice tells people', () => {
    const allowed = new Set([...hostsIn('script-src'), ...hostsIn('connect-src'), ...hostsIn('img-src')])
    const declared = new Set(OUTSIDE_SERVICES.flatMap((service) => service.hosts))
    expect([...allowed].sort()).toEqual([...declared].sort())
    // The services reached from our side, not the browser's
    const names = OUTSIDE_SERVICES.map((service) => service.name)
    expect(names).toEqual(expect.arrayContaining(['Amazon Web Services', 'MissingBenefit']))
  })
})

describe('what is kept, and for how long', () => {
  it('keeps every log for as long as the notice says', () => {
    const kept = [...terraform.matchAll(/retention_in_days = (\d+)/g)].map((m) => Number(m[1]))
    expect(kept).toHaveLength(3)
    expect(new Set(kept)).toEqual(new Set([LOG_DAYS]))
    const visits = terraform.slice(terraform.indexOf('id     = "delete-old-logs"'))
    expect(Number(visits.match(/days = (\d+)/)![1])).toBe(LOG_DAYS)
  })

  it('stores nothing on the device, as the notice says', () => {
    for (const path of source) expect(read(path), path).not.toMatch(/\b(?:localStorage|sessionStorage|indexedDB)\b|document\.cookie/)
  })
})

describe('who can reach the services', () => {
  it('offers them to no other website', () => {
    const served = ['lambda/chat/index.mjs', 'lambda/chat/limit.mjs', 'lambda/missing-benefit/index.mjs', 'infrastructure/main.tf']
    for (const path of served) expect(read(path), path).not.toContain('Access-Control-Allow-Origin')
    expect(terraform).not.toMatch(/http_method\s+= "OPTIONS"/)
  })

  it('lets a refusal reach the caller as a refusal', () => {
    // CloudFront serves the app in place of a missing file. If it did the same
    // for 403, a request a function refused would come back as the home page
    const replaced = [...terraform.matchAll(/custom_error_response \{\s+error_code\s+= (\d+)/g)].map((m) => Number(m[1]))
    expect(replaced).toEqual([404])
    // Which only works if S3 calls a missing file 404, not 403
    expect(terraform).toMatch(/Action\s+= "s3:ListBucket"\s+Resource\s+= aws_s3_bucket\.website\.arn/)
  })

  it('makes CloudFront the only way in', () => {
    const sent = terraform.match(/custom_header \{\s+name\s+= "([^"]+)"\s+value = random_password\.edge\.result/)
    // CloudFront adds the header the functions look for
    expect(sent![1].toLowerCase()).toBe(EDGE_HEADER)
    // CloudFront refuses to add headers with the names it keeps for itself
    expect(EDGE_HEADER).not.toMatch(/^x-(?:edge|amz)-/)
    expect(terraform.match(/EDGE_SECRET\s+= random_password\.edge\.result/g)).toHaveLength(2)
  })
})

describe('the deploy', () => {
  const job = (name: string) => {
    const start = deploy.indexOf(`\n  ${name}:\n`)
    const next = deploy.slice(start + 1).search(/\n  [a-z-]+:\n/)
    return deploy.slice(start, next < 0 ? undefined : start + 1 + next)
  }

  it('installs and builds where AWS cannot be reached', () => {
    const build = job('build')
    expect(build).toContain('npm ci')
    expect(build).not.toContain('configure-aws-credentials')
    expect(build).not.toContain('id-token')
    expect(build).not.toMatch(/\baws /)
    // Outside a job, nothing is granted the way in either
    expect(deploy.slice(0, deploy.indexOf('\njobs:'))).not.toContain('id-token')
  })

  it('publishes without installing or running anything from the repository', () => {
    const publish = job('deploy')
    expect(publish).toContain('needs: build')
    expect(publish).toContain('id-token: write')
    expect(publish).not.toMatch(/\bnpm |\bnpx |\bnode |actions\/checkout/)
  })

  it('updates the functions before the page that depends on them', () => {
    const publish = job('deploy')
    expect(publish.indexOf('update-function-code')).toBeGreaterThan(0)
    expect(publish.indexOf('update-function-code')).toBeLessThan(publish.indexOf('aws s3 sync'))
  })
})
