import { describe, it, expect } from 'vitest'
import { buildSystemPrompt } from '../../src/services/system-prompt.ts'
import { looksLikeCompletion } from '../../src/engine/critical-fields.ts'
import { createEmptyPerson } from '../../src/types/person.ts'
import type { PersonData } from '../../src/types/person.ts'
import type { ConversationStage, SituationId } from '../../src/types/conversation.ts'

/**
 * System Prompt Tests
 *
 * These verify the system prompt contains the right guardrails for AI
 * conversation management. Found via multi-turn eval failures:
 *
 * - MT07: AI completed without postcode (bereavement scenario)
 * - MT05: AI completed without postcode (carer scenario)
 * - MT03: AI didn't populate child_benefit (dense input scenario)
 *
 * Root cause: The prompt told the AI not to complete without 4 fields,
 * but the instruction wasn't strong enough — the AI ignored it under
 * emotional/complex contexts.
 */

// ── Helpers ─────────────────────────────────────────

function promptFor(
  stage: ConversationStage,
  overrides: Partial<PersonData> = {},
  situations: SituationId[] = [],
): string {
  const person = { ...createEmptyPerson(), ...overrides }
  return buildSystemPrompt(stage, person, situations)
}

// ── Scope boundary ─────────────────────────────────

describe('System Prompt — Scope boundary', () => {
  it('includes scope restriction in conversation rules', () => {
    const prompt = promptFor('intake')
    expect(prompt).toMatch(/SCOPE/i)
    expect(prompt).toMatch(/only.*help.*benefits/i)
  })

  it('explicitly prohibits CV writing and career coaching', () => {
    const prompt = promptFor('questions')
    expect(prompt).toMatch(/CV/i)
    expect(prompt).toMatch(/career coaching/i)
  })

  it('instructs redirect to benefits rather than helping off-topic', () => {
    const prompt = promptFor('intake')
    expect(prompt).toMatch(/NEVER generate.*poems|Do not provide any part/i)
  })

  it('situation taxonomy no longer says "no scope restrictions"', () => {
    const prompt = promptFor('intake')
    expect(prompt).not.toMatch(/no scope restrictions/i)
  })

  it('prohibits AI from listing benefit names in messages', () => {
    const prompt = promptFor('questions')
    expect(prompt).toMatch(/NEVER.*list.*benefits.*yourself/i)
  })
})

// ── The app asks the questions ──────────────────────

describe('System Prompt — The app asks the questions', () => {
  it('forbids the model from asking anything', () => {
    for (const stage of ['intake', 'questions', 'complete'] as const) {
      expect(promptFor(stage)).toMatch(/do not ask/i)
    }
  })

  it('no longer tells the model to drive stages or pick questions', () => {
    const prompt = promptFor('questions')
    expect(prompt).not.toContain('stage_transition')
    expect(prompt).not.toContain('quick_replies')
    expect(prompt).not.toMatch(/QUESTION STRATEGY|COMPLETION GATE/)
  })

  it('tells the model what the app had just asked', () => {
    const prompt = buildSystemPrompt('questions', createEmptyPerson(), [], 'How old is your parent?')
    expect(prompt).toContain('The app had just asked: "How old is your parent?"')
  })

  it('after results, asks for short answers without naming benefits', () => {
    const stageSection = promptFor('complete').match(/<stage_instructions>([\s\S]*?)<\/stage_instructions>/)?.[1] ?? ''
    expect(stageSection).toMatch(/without naming benefits/i)
  })
})

// ── Extraction ──────────────────────────────────────

describe('System Prompt — Extraction', () => {
  it('describes the fields to extract', () => {
    const prompt = promptFor('intake')
    for (const field of ['employment_status', 'income_band', 'housing_tenure', 'postcode', 'children']) {
      expect(prompt).toContain(field)
    }
  })

  it('tells the model never to guess', () => {
    expect(promptFor('questions')).toMatch(/never guess/i)
  })

  it('shows what is already known and any situations', () => {
    const prompt = promptFor('questions', { employment_status: 'unemployed', income_band: 'under_7400' }, ['bereavement'])
    expect(prompt).toContain('current_context')
    expect(prompt).toContain('under_7400')
    expect(prompt).toContain('bereavement')
  })

  it('asks for empathy in sensitive situations', () => {
    expect(promptFor('questions')).toMatch(/bereavement[\s\S]*empathy/i)
  })
})

// ── Implicit completion detection ────────────────────

describe('looksLikeCompletion — detects AI completion text without XML tag', () => {
  it('detects "Take a look below"', () => {
    expect(looksLikeCompletion(
      'Based on what you have told me, I have found several things you may be entitled to. Take a look below — the ones marked START HERE are the most important.',
    )).toBe(true)
  })

  it('detects "found things you may be entitled to"', () => {
    expect(looksLikeCompletion(
      'I have found things you may be entitled to.',
    )).toBe(true)
  })

  it('detects "START HERE"', () => {
    expect(looksLikeCompletion(
      'The ones marked START HERE are the most important.',
    )).toBe(true)
  })

  it('detects "your results are below"', () => {
    expect(looksLikeCompletion('Here are your results below.')).toBe(true)
  })

  it('detects "display it below"', () => {
    expect(looksLikeCompletion(
      'I will gather this information and display it below for you to review.',
    )).toBe(true)
  })

  it('detects "you may be eligible"', () => {
    expect(looksLikeCompletion(
      'It looks like you may be eligible for some additional support.',
    )).toBe(true)
  })

  it('detects "here are some potential"', () => {
    expect(looksLikeCompletion(
      'Here are some potential supports you may be eligible for.',
    )).toBe(true)
  })

  it('detects AI listing specific benefit names', () => {
    expect(looksLikeCompletion(
      'Attendance Allowance is something you may be eligible for.',
    )).toBe(true)
  })

  it('does NOT match normal question text', () => {
    expect(looksLikeCompletion(
      'Thanks for that. What is your postcode?',
    )).toBe(false)
  })

  it('does NOT match empathetic acknowledgement', () => {
    expect(looksLikeCompletion(
      'I am sorry to hear that. Let me ask a few questions to see what support is available.',
    )).toBe(false)
  })
})
