import { describe, it, expect } from 'vitest'
import { extractFromMessage } from '../../src/services/message-extractor.ts'
import type { PersonData } from '../../src/types/person.ts'

type Field = keyof PersonData

const cases: Array<[Field, string[], string[]]> = [
  [
    'has_disability_or_health_condition',
    [
      'No health conditions.',
      'No, I have no health conditions or disability benefits.',
      'I am not disabled',
      "I'm not registered disabled",
      'no disabilities',
      'I do not have a health condition',
      "I don't have any long-term health conditions",
      'I haven’t got a disability',
      'No diabetes or epilepsy',
      'My parent doesn\'t live with me. I live alone, single, no children, and my only income is the Universal Credit. No health conditions.',
    ],
    [
      'I have a health condition',
      'I have disabilities',
      'No, I have depression',
      "I don't work because of my depression",
      "I'm not working, I'm disabled",
      'I have no job and diabetes',
      "I can't work because of my back",
      'No children. I have arthritis.',
    ],
  ],
  [
    'mobility_difficulty',
    ["I don't use a wheelchair", 'I have no mobility problems'],
    ["I use a wheelchair", "I can't walk far", 'I have mobility problems'],
  ],
  [
    'needs_help_with_daily_living',
    ["I don't need help with washing or dressing", 'I do not need personal care'],
    ['I need help with washing', "I can't cook for myself"],
  ],
  [
    'is_pregnant',
    ["I'm not pregnant", 'I am not expecting a baby'],
    ["I'm pregnant", "We're expecting a baby"],
  ],
  [
    'is_carer',
    ["I'm not looking after anyone", 'I am not caring for anyone', 'I work 20 hours a week', 'My job is 37 hours a week'],
    ["I'm a carer", 'I look after my mum', 'About 40 hours a week'],
  ],
  [
    'has_medical_exemption',
    ["I don't have diabetes", 'No epilepsy or thyroid condition', "I don't get free prescriptions"],
    ['I have diabetes', "I'm epileptic"],
  ],
  ['on_water_meter', ["We're not on a water meter", 'no water meter'], ["We're on a water meter"]],
  ['disability_benefit_received', ["I'm not on PIP", "I don't get attendance allowance"], ["I'm on PIP", 'Mum gets attendance allowance']],
  ['is_bereaved', ["I'm not bereaved"], ['I am recently bereaved']],
]

describe('keyword extraction respects "no"', () => {
  for (const [field, negative, positive] of cases) {
    describe(field, () => {
      it.each(negative)('is not recorded for "%s"', (text) => {
        expect(extractFromMessage(text)[field]).toBeFalsy()
      })
      it.each(positive)('is recorded for "%s"', (text) => {
        expect(extractFromMessage(text)[field]).toBeTruthy()
      })
    })
  }
})
