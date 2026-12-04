/**
 * Official sites that refuse GitHub's machines (Linux and macOS alike) with a
 * 403, while giving the same script their pages from a home connection. The jobs
 * that run on GitHub say what they could not read there without failing over it,
 * and a hand check in hand-checks.json brings a person to read them from home.
 * See "Sites that refuse GitHub" in docs/upkeep.md.
 */
export const REFUSES_GITHUB = [
  'tfl.gov.uk',
  'www.ofcom.org.uk',
  'www.nhsinform.scot',
  'www.nihe.gov.uk',
  'www.saas.gov.uk',
  'giveusashout.org',
  'www.adviceni.net',
]

export const onGitHub = (): boolean => process.env.GITHUB_ACTIONS === 'true'

/**
 * True for a refusal that is expected where this is running. Anything else from
 * these sites (a missing page, changed wording) is a fault, and so is a refusal
 * anywhere but on GitHub.
 */
export function expectedRefusal(url: string, reason: string, github: boolean = onGitHub()): boolean {
  return github && /\b403\b/.test(reason) && REFUSES_GITHUB.includes(new URL(url).hostname)
}

/** The sites among these addresses, each with how many are on it: "tfl.gov.uk (7)" */
export function bySite(urls: string[]): string {
  const count = new Map<string, number>()
  for (const url of urls) {
    const host = new URL(url).hostname
    count.set(host, (count.get(host) ?? 0) + 1)
  }
  return [...count].map(([host, n]) => `${host} (${n})`).join(', ')
}

export const HOW_TO_READ_THEM = 'https://github.com/alfiedennen/checkmybenefits/blob/main/docs/upkeep.md#sites-that-refuse-github'
