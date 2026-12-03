/**
 * The weekly eval costs money and runs after the change is live. This runs its
 * conversations with no model, so a conversation that can no longer reach results
 * fails here, on the pull request. (A new core question the scripted person has
 * no answer for stops the type check in simulated-user.ts.)
 */
import { describe, expect, it, vi } from 'vitest'
import { parseAIResponse } from '../../src/services/ai.ts'
import { buildBundle } from '../../src/engine/bundle-builder.ts'
import type { TurnDeps } from '../../src/engine/turn.ts'
import { converse } from '../nova-eval/converse.ts'
import { ALL_MULTI_TURN_SCENARIOS } from '../nova-eval/multi-turn-scenarios.ts'

describe('the scripted conversations of the weekly eval', () => {
  it.each(ALL_MULTI_TURN_SCENARIOS.map((s) => [s.id, s] as const))('%s reaches results', async (_id, scenario) => {
    vi.stubGlobal('fetch', async () => { throw new Error('no network in tests') })
    const deps: TurnDeps = {
      callModel: async () => parseAIResponse(''),
      postcodeDetails: async () => ({ nation: scenario.expectedPersonData.nation ?? 'england' }),
      buildBundle,
    }
    const { session, finished } = await converse(scenario.turns[0], scenario.expectedPersonData, deps)
    vi.unstubAllGlobals()
    expect(finished, `still asking: ${session.pending?.message}`).toBe(true)
    expect(session.complete).toBe(true)
  })
})
