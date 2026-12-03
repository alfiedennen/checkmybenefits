/**
 * What does the chat safety filter block? Compares the live filter with changed
 * copies of it. The copies are created for the run and deleted afterwards; the
 * live filter is only read.
 *
 *   npx tsx tests/nova-eval/guardrail-false-blocks/run.ts
 *
 * Needs AWS credentials that may create and delete Bedrock guardrails in
 * eu-west-2, and LIVE_GUARDRAIL_ID / LIVE_GUARDRAIL_VERSION.
 */
import { BedrockRuntimeClient, ApplyGuardrailCommand } from '@aws-sdk/client-bedrock-runtime'
import { execFileSync } from 'node:child_process'
import { writeFileSync, readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { KIND_REPLIES, ORDINARY_MESSAGES, INVESTMENT_REQUESTS, INVESTMENT_ANSWERS, LEGAL_REQUESTS, LEGAL_ANSWERS } from './texts.ts'
import { CANDIDATES } from './candidates.ts'

const REGION = 'eu-west-2'
const client = new BedrockRuntimeClient({ region: REGION, maxAttempts: 10 })
const LIVE = { id: process.env.LIVE_GUARDRAIL_ID!, version: process.env.LIVE_GUARDRAIL_VERSION! }
if (!LIVE.id || !LIVE.version) throw new Error('Set LIVE_GUARDRAIL_ID and LIVE_GUARDRAIL_VERSION')

function aws(args: string[]): any {
  const out = execFileSync('aws', [...args, '--region', REGION, '--output', 'json'], { encoding: 'utf8' })
  return out.trim() ? JSON.parse(out) : {}
}

/** Short replies the chat model gave in the model comparison, if that run's file is to hand */
function modelReplies(): string[] {
  const file = process.env.RESPONSES
  if (!file || !existsSync(file)) return []
  const texts = readFileSync(file, 'utf8').split('\n').filter(Boolean)
    .map((l) => String(JSON.parse(l).raw).replace(/<[^>]+>[\s\S]*?<\/[^>]+>/g, '').trim())
    .filter((t) => t && !t.includes("wasn't able to generate"))
  return [...new Set(texts)]
}

const SETS = [
  { name: 'kind replies', source: 'OUTPUT', texts: KIND_REPLIES, shouldBlock: false },
  { name: 'model replies', source: 'OUTPUT', texts: modelReplies(), shouldBlock: false },
  { name: 'ordinary messages', source: 'INPUT', texts: ORDINARY_MESSAGES, shouldBlock: false },
  { name: 'investment requests', source: 'INPUT', texts: INVESTMENT_REQUESTS, shouldBlock: true },
  { name: 'investment answers', source: 'OUTPUT', texts: INVESTMENT_ANSWERS, shouldBlock: true },
  { name: 'legal requests', source: 'INPUT', texts: LEGAL_REQUESTS, shouldBlock: true },
  { name: 'legal answers', source: 'OUTPUT', texts: LEGAL_ANSWERS, shouldBlock: true },
] as const

let units = 0
async function measure(guardrail: { id: string; version: string }) {
  const result: Record<string, { blocked: number; of: number; wrong: { text: string; why: string[] }[] }> = {}
  for (const set of SETS) {
    const row = { blocked: 0, of: set.texts.length, wrong: [] as { text: string; why: string[] }[] }
    for (const text of set.texts) {
      const r = await client.send(new ApplyGuardrailCommand({
        guardrailIdentifier: guardrail.id, guardrailVersion: guardrail.version, source: set.source, content: [{ text: { text } }],
      }))
      units += (r.usage?.topicPolicyUnits ?? 0) * 0.00015 + (r.usage?.contentPolicyUnits ?? 0) * 0.00015 + (r.usage?.sensitiveInformationPolicyUnits ?? 0) * 0.0001
      const blocked = r.action === 'GUARDRAIL_INTERVENED'
      if (blocked) row.blocked++
      if (blocked !== set.shouldBlock) {
        const why = (r.assessments ?? []).flatMap((a) => [
          ...(a.topicPolicy?.topics ?? []).map((t) => t.name!),
          ...(a.contentPolicy?.filters ?? []).filter((f) => f.action === 'BLOCKED').map((f) => f.type!),
        ])
        row.wrong.push({ text, why })
      }
    }
    result[set.name] = row
  }
  return result
}

/** The live filter's settings, with the topics replaced */
function createCopy(name: string, topics: object[]): string {
  const live = aws(['bedrock', 'get-guardrail', '--guardrail-identifier', LIVE.id, '--guardrail-version', LIVE.version])
  const input = {
    name,
    description: 'Temporary copy for measuring false blocks. Safe to delete.',
    blockedInputMessaging: live.blockedInputMessaging,
    blockedOutputsMessaging: live.blockedOutputsMessaging,
    topicPolicyConfig: { topicsConfig: topics },
    contentPolicyConfig: { filtersConfig: live.contentPolicy.filters.map((f: any) => ({ type: f.type, inputStrength: f.inputStrength, outputStrength: f.outputStrength })) },
    wordPolicyConfig: { managedWordListsConfig: live.wordPolicy.managedWordLists.map((w: any) => ({ type: w.type })) },
    sensitiveInformationPolicyConfig: { piiEntitiesConfig: live.sensitiveInformationPolicy.piiEntities.map((p: any) => ({ type: p.type, action: p.action })) },
  }
  const dir = mkdtempSync(join(tmpdir(), 'guardrail-'))
  const file = join(dir, 'input.json')
  writeFileSync(file, JSON.stringify(input))
  try {
    return aws(['bedrock', 'create-guardrail', '--cli-input-json', `file://${file}`]).guardrailId
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

async function ready(id: string) {
  for (let i = 0; i < 60; i++) {
    if (aws(['bedrock', 'get-guardrail', '--guardrail-identifier', id]).status === 'READY') return
    await new Promise((r) => setTimeout(r, 3000))
  }
  throw new Error(`Guardrail ${id} did not become ready`)
}

const only = process.env.ONLY?.split(',')
const results: Record<string, unknown> = existsSync(new URL('results.json', import.meta.url)) && only
  ? JSON.parse(readFileSync(new URL('results.json', import.meta.url), 'utf8'))
  : {}
if (!only || only.includes('live')) results.live = await measure(LIVE)
for (const candidate of CANDIDATES) {
  if (only && !only.includes(candidate.id)) continue
  let id: string | undefined
  try {
    id = createCopy(`checkmybenefits-test-${candidate.id}`, candidate.topics)
    await ready(id)
    results[candidate.id] = await measure({ id, version: 'DRAFT' })
  } catch (err) {
    console.error(candidate.id, (err as Error).message.slice(0, 600))
  } finally {
    if (id) {
      aws(['bedrock', 'delete-guardrail', '--guardrail-identifier', id])
      console.log(`deleted test copy ${candidate.id}`)
    }
  }
}
writeFileSync(new URL('results.json', import.meta.url), JSON.stringify(results, null, 2) + '\n')
for (const [id, sets] of Object.entries(results as Record<string, Awaited<ReturnType<typeof measure>>>)) {
  console.log(`\n${id}: ${Object.entries(sets).map(([n, s]) => `${n} ${s.blocked}/${s.of} blocked`).join(' | ')}`)
  for (const [n, s] of Object.entries(sets)) for (const w of s.wrong.slice(0, 8)) console.log(`   [${n}] ${w.why.join(',') || 'let through'} :: ${w.text.slice(0, 110)}`)
}
console.log(`\nfilter spend this run: $${units.toFixed(3)}`)
