/**
 * Walks made-up people through this checkout's conversation code, using the live chat
 * service for the model's part, and prints what was recorded and what was offered.
 *
 *   npx tsx tests/persona-walk/walk.ts [P01 P02 …]
 */
import { createSession, runTurn, type TurnDeps } from '../../src/engine/turn.ts'
import { forModel } from '../../src/engine/private.ts'
import { buildBundle } from '../../src/engine/bundle-builder.ts'
import { sendMessage } from '../../src/services/ai.ts'
import { lookupPostcode, countryToNation } from '../../src/services/postcodes.ts'
import { getDeprivationDecile } from '../../src/services/deprivation.ts'
import { PERSONAS } from './personas.ts'

const real = globalThis.fetch
globalThis.fetch = ((url: any, init?: any) =>
  real(typeof url === 'string' && url.startsWith('/') ? 'https://checkmybenefits.uk' + url : url, init)) as typeof fetch

async function postcodeDetails(postcode: string) {
  const r = await lookupPostcode(postcode)
  if (!r) return { nation: 'england' as const }
  const decile = r.lsoa ? getDeprivationDecile(r.lsoa) : null
  return { nation: countryToNation(r.country), local_authority: r.admin_district, lsoa: r.lsoa || undefined, deprivation_decile: decile ?? undefined, postcode_partial: r.partial || undefined }
}

const only = process.argv.slice(2)
for (const p of PERSONAS) {
  if (only.length && !only.includes(p.id)) continue
  console.log(`\n################ ${p.id}: ${p.about}`)
  let session = createSession()
  const history: any[] = []
  let bundle: any
  let text: string | undefined = p.opening
  for (let turn = 0; text !== undefined && turn < 24; turn++) {
    console.log(`  > ${text}`)
    history.push({ id: String(turn), role: 'user', content: text, forModel: forModel(session.pending?.id, text), timestamp: Date.now() })
    const deps: TurnDeps = {
      callModel: (_t, c) => sendMessage(history, c.stage, c.person, c.situations, c.question),
      postcodeDetails,
      buildBundle,
    }
    const r = await runTurn(session, text, deps)
    session = r.session
    history.push({ id: 'a' + turn, role: 'assistant', content: r.reply.content, timestamp: Date.now() })
    console.log(`  < ${session.pending ? `[${session.pending.id}] ` : ''}${r.reply.content.replace(/\n+/g, ' ')}`)
    if (r.bundle) bundle = r.bundle
    const id = session.pending?.id
    if (!id) text = undefined
    else {
      const a = p.answers[id]
      text = Array.isArray(a) ? (a[(session.asked[id] ?? 1) - 1] ?? "I'm not sure") : (a ?? "I'm not sure")
      if (a === undefined) console.log(`  (no scripted answer for ${id})`)
    }
  }
  console.log('  PERSON ' + JSON.stringify({ ...session.person, rent_areas: undefined, lsoa: undefined }))
  console.log('  SITUATIONS ' + session.situations.join(','))
  if (!bundle) {
    console.log('  NO RESULTS')
    continue
  }
  const t = bundle.total_estimated_annual_value
  console.log(`  TOTAL £${t.low} - £${t.high}${bundle.excludes_rent ? ' (excludes rent)' : ''}`)
  const line = (where: string, e: any) => console.log(`   ${where} ${e.id} [${e.confidence}] £${e.estimated_annual_value.low}-${e.estimated_annual_value.high}${e.value_type && e.value_type !== 'recurring' ? ' ' + e.value_type : ''}${e.in_total === false ? ' not-in-total' : ''}${e.value_note ? ' | ' + e.value_note : ''}`)
  bundle.gateway_entitlements.forEach((e: any) => line('first', e))
  bundle.cascaded_entitlements.forEach((g: any) => g.entitlements.forEach((e: any) => line(`via ${g.gateway_id}`, e)))
  bundle.independent_entitlements.forEach((e: any) => line('other', e))
  bundle.conflicts.forEach((c: any) => console.log(`   conflict ${c.option_a_id}/${c.option_b_id}: ${c.recommendation}`))
  if (bundle.already_claiming?.length) console.log('   already: ' + bundle.already_claiming.map((a: any) => a.id).join(','))
}
