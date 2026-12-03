import { describe, expect, it } from 'vitest'
import { extractFromMessage } from '../../src/services/message-extractor.ts'

const cared = (text: string) => extractFromMessage(text).cared_for_person

describe('a parent to look after', () => {
  it('is not read from someone calling themselves a parent', () => {
    for (const text of [
      "I'm 32, a single mum with two kids. I'm struggling to pay the oil heating.",
      'Single dad aged 40, struggling with bills.',
      'I am a mum who is 29 and disabled.',
      "My mum helps with the kids but I'm struggling.",
      'I spoke to my dad. Struggling with rent.',
    ]) expect(cared(text), text).toBeUndefined()
  })

  it('is still read when they talk about their own parent', () => {
    expect(cared('My mum is 82 and I help her')?.age).toBe(82)
    expect(cared("Dad's 79 and getting forgetful")?.age).toBe(79)
    for (const text of ["My elderly dad can't cope on his own", 'My mother is very frail', 'mum needs help with washing']) {
      expect(cared(text)?.relationship, text).toBe('parent')
    }
  })
})
