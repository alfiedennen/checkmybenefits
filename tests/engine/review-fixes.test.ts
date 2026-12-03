import { describe, expect, it } from 'vitest'
import { extractClaimedBenefits } from '../../src/services/claimed-benefits.ts'
import { extractFromMessage, notAges } from '../../src/services/message-extractor.ts'
import { readMoney, spelledNumbers } from '../../src/services/money.ts'

describe('numbers written as words', () => {
  it.each([
    ['one thousand five hundred', '1500'],
    ['two thousand five hundred', '2500'],
    ['twenty thousand five hundred', '20500'],
    ['12 thousand five hundred', '12500'],
    ['a couple of hundred thousand', '200000'],
    ['five hundred grand', '500000'],
    ['six hundred and twenty five', '625'],
    ['two hundred and fifteen', '215'],
    ['six hundred and fifty five', '655'],
    ['a couple of hundred', '200'],
  ])('%s', (words, figure) => expect(spelledNumbers(words)).toBe(figure))

  it('reads a monthly wage in words', () => {
    expect(readMoney('I earn one thousand five hundred pounds a month').income).toBe(18000)
    expect(readMoney('I earn two thousand five hundred pounds a month').income).toBe(30000)
  })
})

describe('money that is not pay', () => {
  it.each([
    'I get £737 a month personal independence payment',
    "I get £300 a month Carer's Allowance",
    'I get £500 a month disability living allowance',
    'I get £400 a month new style ESA',
    'I get £400 a month employment and support allowance',
    'I get £600 a month child tax credit',
    "I'm unemployed and get £400 a month jobseekers",
    'We get £100 a week off my mum',
  ])('%s', (text) => {
    expect(readMoney(text).income).toBeUndefined()
    expect(extractFromMessage(text).gross_annual_income).toBeUndefined()
  })
})

describe('work', () => {
  it.each([
    'If I work 16 hours will I lose my benefits?',
    'Can I work 20 hours and still claim?',
    'How many hours can I work? I work 0 hours now',
    'I work 20 hours a week caring for my mum, unpaid',
  ])('is not read from: %s', (text) => expect(extractFromMessage(text).employment_status).not.toBe('employed'))

  it.each(['I run my own business and I earn £12,000', "I'm a sole trader, I earn £9,000", 'I work for myself and I make £300 a week'])(
    'is their own: %s', (text) => expect(extractFromMessage(text).employment_status).toBe('self_employed'))

  it.each(["I can't work because of my depression", "I can't work because of my bad back and arthritis", "I can't work because I'm disabled", 'I have depression and cannot work at the moment'])(
    'is stopped by health: %s', (text) => expect(extractFromMessage(text).employment_status).toBe('sick_disabled'))

  it.each(["My childcare fell through so I can't work. I have asthma and depression", "I have depression but it's not why I can't work, there's no childcare"])(
    'is stopped by something else: %s', (text) => expect(extractFromMessage(text).employment_status).toBe('unemployed'))
})

describe('children', () => {
  it.each([
    ['My kids are aged 5 and 7 and 1 has ADHD', [5, 7]],
    ['I have 2 kids, ages 4 and 6, 2 have autism', [4, 6]],
    ['My kids are 4 and 6, 3 months behind on rent', [4, 6]],
    ['my children are 8, 10, 12 weeks ago I lost my job', [8, 10]],
  ])('%s', (text, ages) => expect(extractFromMessage(text as string).children?.map((c) => c.age)).toEqual(ages))

  it('leaves months that are not ages', () => {
    expect(notAges("7, and i'm 3 months pregnant")).not.toContain('3')
    expect(notAges('5 and 8. we moved here 2 months ago')).not.toContain('2')
  })
})

describe('where they live', () => {
  it.each([
    "I don't live in Scotland anymore, we live in Leeds",
    "I used to live in Glasgow but now I'm in Leeds",
    'I used to live in Cardiff',
    'I live in Newport Pagnell',
    'we rent a house in Newport, Essex',
    'I live in a flat in Derry Hill',
    'I live in England near the border, my house is not in Wales',
    'I live in Newcastle but work in a flat in Edinburgh',
  ])('%s', (text) => expect(extractFromMessage(text).nation).toBeUndefined())
})

describe('benefits they do not have', () => {
  it.each(['I have no sick pay', 'I get no sick pay', 'I got made redundant with no sick pay', 'I have no state pension', 'When do I get my state pension', 'I will get my state pension next year', 'I get zero maternity pay'])(
    '%s', (text) => expect(extractClaimedBenefits(text)).toEqual([]))
})
