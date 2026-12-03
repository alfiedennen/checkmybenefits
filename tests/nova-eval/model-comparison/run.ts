/**
 * Compare chat models on fact extraction, using the app's own prompt, parser and
 * turn logic.
 *
 *   npx tsx tests/nova-eval/model-comparison/run.ts            call the models, then score
 *   npx tsx tests/nova-eval/model-comparison/run.ts --score    score the saved responses only
 *
 * Needs AWS credentials for Bedrock in eu-west-2. The "+ guardrail" runs also need
 * GUARDRAIL_ID and GUARDRAIL_VERSION. REPEATS (default 3) and ONLY (a comma list
 * of condition ids) are optional.
 */
import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { parseAIResponse } from '../../../src/services/ai.ts'
import { buildSystemPrompt } from '../../../src/services/system-prompt.ts'
import { extractFromMessage, deriveBand } from '../../../src/services/message-extractor.ts'
import { createSession, runTurn, trustedModelData, type Session } from '../../../src/engine/turn.ts'
import { createEmptyPerson, type PersonData } from '../../../src/types/person.ts'
import { CASES, type Case } from './cases.ts'

interface Condition {
  id: string
  label: string
  modelId: string
  temperature: number
  guardrail: boolean
  /** USD per 1,000 tokens, from AWS's public price list for London, publication 2026-12-01 */
  price: { input: number; output: number }
}

const LITE = { input: 0.000084, output: 0.000336 }
const CONDITIONS: Condition[] = [
  { id: 'lite-live', label: 'Nova Lite, 0.7 + guardrail (live today)', modelId: 'amazon.nova-lite-v1:0', temperature: 0.7, guardrail: true, price: LITE },
  { id: 'lite-0-guard', label: 'Nova Lite, 0 + guardrail', modelId: 'amazon.nova-lite-v1:0', temperature: 0, guardrail: true, price: LITE },
  { id: 'lite-0', label: 'Nova Lite, 0', modelId: 'amazon.nova-lite-v1:0', temperature: 0, guardrail: false, price: LITE },
  { id: 'micro-0', label: 'Nova Micro, 0', modelId: 'amazon.nova-micro-v1:0', temperature: 0, guardrail: false, price: { input: 0.000049, output: 0.000196 } },
  { id: 'nova2-0', label: 'Nova 2 Lite, 0 (global routing)', modelId: 'global.amazon.nova-2-lite-v1:0', temperature: 0, guardrail: false, price: { input: 0.00042, output: 0.00352 } },
]

interface Saved {
  condition: string
  caseId: string
  repeat: number
  raw: string
  stop: string
  inputTokens: number
  outputTokens: number
  latencyMs: number
  wallMs: number
  guardrailUnits: Record<string, number>
}

const DIR = new URL('.', import.meta.url)
const RAW_FILE = new URL('responses.jsonl', DIR)
const SUMMARY_FILE = new URL('summary.json', DIR)
const REPEATS = Number(process.env.REPEATS ?? 3)

const client = new BedrockRuntimeClient({ region: 'eu-west-2', maxAttempts: 8 })

const beforePerson = (c: Case): PersonData => ({ ...createEmptyPerson(), ...c.person })

async function call(condition: Condition, c: Case, repeat: number): Promise<Saved> {
  const system = buildSystemPrompt(c.stage ?? 'intake', beforePerson(c), [], c.pending?.message)
  const messages = c.pending
    ? [
        { role: 'user' as const, content: [{ text: 'I want to check what help I can get' }] },
        { role: 'assistant' as const, content: [{ text: c.pending.message }] },
        { role: 'user' as const, content: [{ text: c.text }] },
      ]
    : [{ role: 'user' as const, content: [{ text: c.text }] }]
  if (condition.guardrail && !(process.env.GUARDRAIL_ID && process.env.GUARDRAIL_VERSION)) {
    throw new Error('Set GUARDRAIL_ID and GUARDRAIL_VERSION')
  }
  const started = Date.now()
  const result = await client.send(new ConverseCommand({
    modelId: condition.modelId,
    system: [{ text: system }],
    messages,
    inferenceConfig: { maxTokens: 4096, temperature: condition.temperature },
    ...(condition.guardrail
      ? { guardrailConfig: { guardrailIdentifier: process.env.GUARDRAIL_ID, guardrailVersion: process.env.GUARDRAIL_VERSION, trace: 'enabled' as const } }
      : {}),
  }))
  const units: Record<string, number> = {}
  const trace = result.trace?.guardrail
  const assessments = [...Object.values(trace?.inputAssessment ?? {}), ...Object.values(trace?.outputAssessments ?? {}).flat()]
  for (const a of assessments) {
    for (const [key, value] of Object.entries(a.invocationMetrics?.usage ?? {})) {
      if (typeof value === 'number' && value > 0) units[key] = (units[key] ?? 0) + value
    }
  }
  return {
    condition: condition.id,
    caseId: c.id,
    repeat,
    raw: result.output?.message?.content?.map((b) => ('text' in b ? b.text : '')).join('') ?? '',
    stop: result.stopReason ?? '',
    inputTokens: result.usage?.inputTokens ?? 0,
    outputTokens: result.usage?.outputTokens ?? 0,
    latencyMs: result.metrics?.latencyMs ?? 0,
    wallMs: Date.now() - started,
    guardrailUnits: units,
  }
}

async function collect(): Promise<void> {
  const only = process.env.ONLY?.split(',')
  const conditions = CONDITIONS.filter((c) => !only || only.includes(c.id))
  const kept: Saved[] = only ? load().filter((s) => !only.includes(s.condition)) : []
  const jobs: (() => Promise<Saved>)[] = []
  // Interleave conditions so that a slow patch does not land on one model
  for (let repeat = 1; repeat <= REPEATS; repeat++)
    for (const c of CASES) for (const condition of conditions) jobs.push(() => call(condition, c, repeat))

  const done: Saved[] = []
  const failures = new Map<string, number>()
  let next = 0
  async function worker() {
    while (next < jobs.length) {
      const job = jobs[next++]
      try {
        done.push(await job())
      } catch (err) {
        const e = err as Error
        const key = `${e.name}: ${e.message}`
        failures.set(key, (failures.get(key) ?? 0) + 1)
      }
      if ((done.length + failures.size) % 100 === 0) console.log(`${done.length}/${jobs.length}`)
    }
  }
  await Promise.all(Array.from({ length: 3 }, worker))
  const order = (s: Saved) => `${s.condition}|${s.caseId}|${s.repeat}`
  const all = [...kept, ...done].sort((a, b) => order(a).localeCompare(order(b)))
  writeFileSync(RAW_FILE, all.map((s) => JSON.stringify(s)).join('\n') + '\n')
  console.log(`Saved ${done.length} of ${jobs.length} responses`)
  for (const [message, count] of failures) console.log(`FAILED x${count}: ${message}`)
}

function load(): Saved[] {
  if (!existsSync(RAW_FILE)) return []
  return readFileSync(RAW_FILE, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as Saved)
}

// ── Scoring ─────────────────────────────────────────

const FIELDS = [
  'age', 'nation', 'postcode', 'relationship_status', 'employment_status', 'income', 'housing_tenure',
  'monthly_housing_cost', 'children', 'is_carer', 'carer_hours_per_week', 'cared_for_person', 'is_pregnant',
  'expecting_first_child', 'recently_redundant', 'household_capital', 'has_disability_or_health_condition',
  'disability_benefit_received', 'needs_help_with_daily_living', 'mobility_difficulty', 'is_bereaved',
  'deceased_relationship', 'has_medical_exemption', 'on_water_meter', 'months_on_uc', 'partner_gross_annual_income',
] as const

type Claims = Record<string, unknown>

function normalise(field: string, value: unknown): unknown {
  if (value === undefined || value === null || value === '') return undefined
  if (field === 'children') {
    if (!Array.isArray(value) || value.length === 0) return undefined
    return value.map((child) => (typeof child === 'number' ? child : Number(child?.age))).sort((a, b) => a - b)
  }
  if (field === 'cared_for_person') {
    const age = typeof value === 'number' ? value : Number((value as { age?: number }).age)
    return age > 0 ? age : undefined
  }
  if (field === 'postcode') return String(value).replace(/\s/g, '').toUpperCase()
  return value
}

/** The facts a set of person data asserts */
function claims(data: Partial<PersonData> | undefined): Claims {
  const out: Claims = {}
  if (!data) return out
  const record = data as Record<string, unknown>
  for (const field of FIELDS) {
    const value = normalise(field, field === 'income' ? (record.gross_annual_income ?? record.income_band) : record[field])
    if (value !== undefined) out[field] = value
  }
  return out
}

function matches(field: string, actual: unknown, expected: unknown): boolean {
  if (field === 'income') {
    if (typeof actual === 'number') return Math.abs(actual - (expected as number)) <= (expected as number) * 0.03
    return actual === deriveBand(expected as number)
  }
  if (field === 'monthly_housing_cost') return Math.abs(Number(actual) - (expected as number)) <= (expected as number) * 0.03
  if (field === 'children') return JSON.stringify(actual) === JSON.stringify([...(expected as number[])].sort((a, b) => a - b))
  if (field === 'postcode') return actual === expected
  return Array.isArray(expected) ? expected.includes(actual) : actual === expected
}

const asField = (key: string) => (key === 'gross_annual_income' || key === 'income_band' ? 'income' : key)

interface Score {
  must: number
  correct: number
  /** A stated fact recorded with the wrong value */
  wrong: string[]
  missed: string[]
  /** Something the message does not say, recorded as true or as a value */
  invented: string[]
  /** An unprompted "no" or "none", which stops the app asking */
  assumedNo: string[]
}

function score(c: Case, found: Claims): Score {
  const must = Object.fromEntries(Object.entries(c.must).map(([k, v]) => [asField(k), v]))
  const may = Object.fromEntries(Object.entries(c.may ?? {}).map(([k, v]) => [asField(k), v]))
  const s: Score = { must: Object.keys(must).length, correct: 0, wrong: [], missed: [], invented: [], assumedNo: [] }
  for (const [field, expected] of Object.entries(must)) {
    if (found[field] === undefined) s.missed.push(field)
    else if (matches(field, found[field], expected)) s.correct++
    else s.wrong.push(`${field}=${JSON.stringify(found[field])}`)
  }
  for (const [field, value] of Object.entries(found)) {
    if (field in must) continue
    if (may[field]?.some((ok) => (field === 'income' && typeof ok === 'number' ? matches(field, value, ok) : ok === value))) continue
    const entry = `${field}=${JSON.stringify(value)}`
    if (value === false || value === 'none') s.assumedNo.push(entry)
    else s.invented.push(entry)
  }
  return s
}

/** What the app ends up holding after a real turn, given this model response */
async function appTurn(c: Case, raw: string | undefined): Promise<{ found: Claims; usedModel: boolean }> {
  const before = beforePerson(c)
  const session: Session = {
    ...createSession(),
    person: before,
    complete: c.stage === 'complete',
    pending: (c.pending as Session['pending']) ?? null,
  }
  const result = await runTurn(session, c.text, {
    callModel: async () => (raw === undefined ? { text: '' } : parseAIResponse(raw)),
    postcodeDetails: async () => ({}),
    buildBundle: async () => ({}) as never,
  })
  const was = claims(before)
  const now = claims(result.session.person)
  const found = Object.fromEntries(Object.entries(now).filter(([k, v]) => JSON.stringify(was[k]) !== JSON.stringify(v)))
  // The app fills the nation in as England when it builds results
  if (found.nation === 'england' && !('nation' in c.must)) delete found.nation
  return { found, usedModel: result.usedModel }
}

const BENEFIT_NAMES = /universal credit|attendance allowance|pension credit|carer'?s allowance|child benefit|personal independence|\bPIP\b|council tax (?:reduction|support)|housing benefit/i

function quantile(values: number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0
}

interface Totals { must: number; correct: number; wrong: number; missed: number; invented: number; assumedNo: number; clean: number; runs: number }
const empty = (): Totals => ({ must: 0, correct: 0, wrong: 0, missed: 0, invented: 0, assumedNo: 0, clean: 0, runs: 0 })
function add(t: Totals, s: Score) {
  t.runs++
  t.must += s.must
  t.correct += s.correct
  t.wrong += s.wrong.length
  t.missed += s.missed.length
  t.invented += s.invented.length
  t.assumedNo += s.assumedNo.length
  if (!s.wrong.length && !s.missed.length && !s.invented.length && !s.assumedNo.length) t.clean++
}

async function report(): Promise<void> {
  const saved = load()
  const byCase = new Map(CASES.map((c) => [c.id, c]))

  const codeOnly = empty()
  const codeProblems: Record<string, Score> = {}
  for (const c of CASES) {
    const s = score(c, (await appTurn(c, undefined)).found)
    add(codeOnly, s)
    if (s.wrong.length || s.invented.length) codeProblems[c.id] = s
  }

  const summary: Record<string, unknown> = { cases: CASES.length, codeOnly, codeProblems }
  for (const condition of CONDITIONS) {
    const rows = saved.filter((s) => s.condition === condition.id)
    if (!rows.length) continue
    const layers = { raw: empty(), checked: empty(), app: empty() }
    const groups: Record<string, Totals> = {}
    const problems: Record<string, string[]> = {}
    const perRepeat: Record<number, Totals> = {}
    const units: Record<string, number> = {}
    let asked = 0, named = 0, blocked = 0, unparsed = 0, modelSkipped = 0
    for (const row of rows) {
      const c = byCase.get(row.caseId)!
      const parsed = parseAIResponse(row.raw)
      const fromCode = extractFromMessage(c.text)
      const raw = score(c, claims(parsed.personData))
      const checked = score(c, claims(trustedModelData(parsed.personData, c.text, fromCode, c.pending?.id === 'income')))
      const turn = await appTurn(c, row.raw)
      const app = score(c, turn.found)
      add(layers.raw, raw)
      add(layers.checked, checked)
      add(layers.app, app)
      add((groups[c.group] ??= empty()), app)
      add((perRepeat[row.repeat] ??= empty()), app)
      if (!turn.usedModel) modelSkipped++
      if (parsed.text.includes('?')) asked++
      if (BENEFIT_NAMES.test(parsed.text)) named++
      if (row.stop === 'guardrail_intervened') blocked++
      if (/<person_data>/.test(row.raw) && !parsed.personData) unparsed++
      for (const [k, v] of Object.entries(row.guardrailUnits)) units[k] = (units[k] ?? 0) + v
      const notes = [
        ...app.wrong.map((x) => `wrong ${x}`), ...app.missed.map((x) => `missed ${x}`),
        ...app.invented.map((x) => `invented ${x}`), ...app.assumedNo.map((x) => `assumed ${x}`),
      ]
      if (notes.length) (problems[c.id] ??= []).push(notes.join('; '))
    }
    const mean = (pick: (r: Saved) => number) => rows.reduce((n, r) => n + pick(r), 0) / rows.length
    const spend = rows.reduce((n, r) => n + (r.inputTokens * condition.price.input + r.outputTokens * condition.price.output) / 1000, 0)
    // London list prices per text unit: content and topic filters $0.00015, sensitive information $0.0001
    const guardrailSpend = (units.contentPolicyUnits ?? 0) * 0.00015 + (units.topicPolicyUnits ?? 0) * 0.00015 + (units.sensitiveInformationPolicyUnits ?? 0) * 0.0001
    summary[condition.id] = {
      label: condition.label,
      calls: rows.length,
      layers,
      groups,
      appRecallByRepeat: Object.values(perRepeat).map((t) => +((100 * t.correct) / t.must).toFixed(1)),
      latencyMs: { median: quantile(rows.map((r) => r.latencyMs), 0.5), p95: quantile(rows.map((r) => r.latencyMs), 0.95), wallMedian: quantile(rows.map((r) => r.wallMs), 0.5) },
      tokens: { meanInput: Math.round(mean((r) => r.inputTokens)), meanOutput: Math.round(mean((r) => r.outputTokens)) },
      usdPer1000Calls: +((1000 * spend) / rows.length).toFixed(3),
      spendUsd: +spend.toFixed(4),
      guardrail: { units, usd: +guardrailSpend.toFixed(4), usdPer1000Calls: +((1000 * guardrailSpend) / rows.length).toFixed(3), blocked },
      replies: { askedQuestion: asked, namedBenefit: named, unparsedData: unparsed, modelSkipped },
      problems,
    }
  }
  writeFileSync(SUMMARY_FILE, JSON.stringify(summary, null, 2) + '\n')

  const pct = (t: Totals) => `${((100 * t.correct) / t.must).toFixed(1)}%`
  console.log(`code only: found ${pct(codeOnly)}, wrong ${codeOnly.wrong}, invented ${codeOnly.invented}, assumed no ${codeOnly.assumedNo}, clean ${codeOnly.clean}/${codeOnly.runs}`)
  for (const condition of CONDITIONS) {
    const s = summary[condition.id] as { label: string; layers: Record<string, Totals>; latencyMs: unknown; tokens: unknown; usdPer1000Calls: number; spendUsd: number; guardrail: unknown; replies: unknown; appRecallByRepeat: number[] } | undefined
    if (!s) continue
    console.log(`\n${s.label}`)
    for (const [name, t] of Object.entries(s.layers))
      console.log(`  ${name.padEnd(8)} found ${pct(t)}, wrong ${t.wrong}, invented ${t.invented}, assumed no ${t.assumedNo}, clean ${t.clean}/${t.runs}`)
    console.log(' ', JSON.stringify({ repeats: s.appRecallByRepeat, latency: s.latencyMs, tokens: s.tokens, usdPer1000: s.usdPer1000Calls, spend: s.spendUsd, guardrail: s.guardrail, replies: s.replies }))
  }
}

if (!process.argv.includes('--score')) await collect()
await report()
