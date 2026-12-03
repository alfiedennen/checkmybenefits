import { describe, expect, it } from 'vitest'
import { trustedModelData } from '../../src/engine/turn.ts'
import { extractFromMessage } from '../../src/services/message-extractor.ts'
import { readMoney, spelledNumbers } from '../../src/services/money.ts'
import { readAnswer } from '../../src/engine/questions.ts'
import { createEmptyPerson, type PersonData } from '../../src/types/person.ts'

const trusted = (model: Partial<PersonData>, text: string, asked?: string) => trustedModelData(model, text, extractFromMessage(text), asked)

describe('faults found by the 49 test messages', () => {
  it('reads pay described as theirs as being in work', () => {
    for (const text of ['I used to earn £45,000 as a manager but now I only make £9,000 a year.', 'I work 20 hours a week at £12 an hour.', 'I work in a cafe earning £14,000 a year.', 'I earn £11,000 a year cleaning.']) {
      expect(extractFromMessage(text).employment_status, text).toBe('employed')
      expect(trusted({ employment_status: 'unemployed' }, text).employment_status, text).toBeUndefined()
    }
    expect(extractFromMessage('I used to work in a bank').employment_status).toBeUndefined()
    expect(extractFromMessage('I stopped to look after our new baby').employment_status).toBe('unemployed')
  })

  it('reads where they say they live', () => {
    expect(extractFromMessage('I rent privately in Cardiff for £700 a month.').nation).toBe('wales')
    expect(extractFromMessage('I work in a cafe earning £14,000 a year and rent privately in Cardiff.').nation).toBe('wales')
    expect(extractFromMessage('My son lives in Glasgow').nation).toBeUndefined()
  })

  it('reads hundreds written as words', () => {
    expect(spelledNumbers('two hundred and fifty pounds a week')).toBe('250 pounds a week')
    expect(readMoney('it works out around two hundred and fifty pounds a week from cleaning').income).toBe(13000)
  })

  it('does not turn a new baby into caring for someone, or into one on the way', () => {
    const data = trusted({ is_carer: true, expecting_first_child: true }, 'my husband works full time but I stopped to look after our new baby', 'employment')
    expect(data.is_carer).toBeUndefined()
    expect(data.expecting_first_child).toBeUndefined()
  })

  it('records a few hundred in the bank as that', () => {
    expect(readAnswer('savings', 'not really, maybe a couple of hundred quid in the bank', createEmptyPerson(), [])).toEqual({ household_capital: 200 })
  })

  it('keeps children given in words, and none as none', () => {
    const girls = [{ age: 8 }, { age: 3 }] as PersonData['children']
    expect(trusted({ children: girls }, "it's just me and my two girls, they're eight and three", 'household').children).toHaveLength(2)
    expect(trusted({ children: [{ age: 0 }] as PersonData['children'] }, 'none living here, my son stays with his mum', 'children').children).toBeUndefined()
  })

  it('drops things the words do not say', () => {
    expect(trusted({ is_pregnant: false, recently_redundant: false }, 'I am 24').is_pregnant).toBeUndefined()
    expect(trusted({ housing_tenure: 'own_outright' }, "My dad owns the house but doesn't live here, and I pay him £600 a month rent.").housing_tenure).toBeUndefined()
    expect(trusted({ has_disability_or_health_condition: true }, "I look after my mum who is 82. She needs help washing. I'm 55.").has_disability_or_health_condition).toBeUndefined()
  })
})
