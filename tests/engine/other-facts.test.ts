import { describe, it, expect } from 'vitest'
import { extractFromMessage } from '../../src/services/message-extractor.ts'
import { createSession, runTurn, trustedModelData } from '../../src/engine/turn.ts'
import { readAnswer } from '../../src/engine/questions.ts'
import { createEmptyPerson, type PersonData } from '../../src/types/person.ts'

const read = (text: string) => extractFromMessage(text)

describe("someone else's circumstances", () => {
  it.each([
    "My brother lost his job. I live on my own.",
    'My friend has been made redundant',
    'My girlfriend is a student at the university',
    "My son is unemployed",
    'My mum is retired and lives nearby',
  ])('records no work status for: %s', (text) => {
    expect(read(text).employment_status).toBeUndefined()
    expect(read(text).recently_redundant).toBeUndefined()
  })

  it.each([
    "My best friend is pregnant and moving in with me soon",
    'My sister is expecting a baby',
    'My daughter is pregnant',
  ])('records no pregnancy for: %s', (text) => {
    expect(read(text).is_pregnant).toBeUndefined()
  })

  it.each(["I'm pregnant", 'My wife is pregnant', "We're expecting a baby"])('keeps a pregnancy in the home: %s', (text) => {
    expect(read(text).is_pregnant).toBe(true)
  })

  it.each([
    'My mum is 79 and has dementia. I visit her most evenings.',
    'not me, but my partner has been signed off with depression',
    'My brother has epilepsy',
    'I look after my dad, he has cancer',
  ])('records no health condition for: %s', (text) => {
    expect(read(text).has_disability_or_health_condition).toBeUndefined()
    expect(read(text).has_medical_exemption).toBeUndefined()
  })

  it.each([
    'I have depression',
    "I can't work because of my arthritis",
    'My mum is 79 and I have diabetes',
    'My depression means I am out of work',
  ])('keeps their own condition: %s', (text) => {
    expect(read(text).has_disability_or_health_condition).toBe(true)
  })

  it('keeps their own job beside a partner’s', () => {
    expect(read('my husband works full time but I am unemployed').employment_status).toBe('unemployed')
    expect(read("My wife and I are both unemployed").employment_status).toBe('unemployed')
  })

  it('does not call minding their own baby caring', () => {
    expect(read('I stopped to look after our new baby').is_carer).toBeUndefined()
    expect(read('I look after my mum').is_carer).toBe(true)
  })
})

describe('the past', () => {
  it.each([
    'I used to earn £45,000 as a manager',
    'I previously earned £45,000',
    'In my old job I was on £45,000',
  ])('is not current pay: %s', (text) => {
    expect(read(text).gross_annual_income).toBeUndefined()
  })

  it('takes the current figure', () => {
    expect(read('I used to earn £45,000 but now I only make £9,000 a year').gross_annual_income).toBe(9000)
  })

  it('drops a mortgage that has gone', () => {
    expect(read('We had a mortgage but now we rent from a private landlord').housing_tenure).toBe('rent_private')
    expect(read('We paid off our mortgage years ago').housing_tenure).toBeUndefined()
  })

  it('knows redundancy that did not happen', () => {
    const result = read("I wasn't made redundant, I chose to retire")
    expect(result.employment_status).toBe('retired')
    expect(result.recently_redundant).toBeUndefined()
  })

  it('knows "not married"', () => {
    expect(read("We're not married but my partner and I live together").relationship_status).toBe('couple_cohabiting')
    expect(read('We never got married').relationship_status).toBeUndefined()
  })
})

describe('what a figure is', () => {
  it.each([
    'I owe £5,000 on credit cards',
    'I have a loan of £8,000',
    "We've got about 8 grand saved up",
    'I get about £400 a month in PIP',
    'My ex earns £60,000 but I get nothing from him',
    'none living here, my son stays with his mum',
    'I get nothing from my ex',
  ])('is not their pay: %s', (text) => {
    expect(read(text).gross_annual_income ?? undefined).toBeUndefined()
  })

  it.each(['Nothing', 'None, I lost my job', 'I earn nothing', 'I have no income'])('still reads no income: %s', (text) => {
    expect(read(text).gross_annual_income).toBe(0)
  })

  it.each([
    ['I get paid £250 a week', 13000],
    ['My wage is £1,450 a month before tax', 17400],
    ['I work 20 hours a week at £12 an hour', 12480],
    ['I earn 14k and my wife earns 9k', 23000],
    ['My pension is £800 a month', 9600],
  ])('works out pay: %s', (text, income) => {
    expect(read(text).gross_annual_income).toBe(income)
  })

  it.each(['My wage is £1,450 a month', 'I get £400 a month in PIP', 'I pay £600 a month for childcare'])('is not rent: %s', (text) => {
    expect(read(text).monthly_housing_cost).toBeUndefined()
  })

  it.each([
    ['I rent privately and it costs me £150 a week', 650],
    ['we have a flat from a housing association and it is £110 a week', 477],
    ['My rent is £150 per week', 650],
    ['The rent is £900 a month and I pay half of it', 450],
    ['My rent is £950 a month', 950],
    ['I pay him £600 a month rent', 600],
  ])('works out the monthly cost: %s', (text, cost) => {
    expect(read(text).monthly_housing_cost).toBe(cost)
  })

  it('records no cost where the share is unknown', () => {
    expect(read('The rent is £900 a month and we split it three ways').monthly_housing_cost).toBeUndefined()
  })

  it('counts both twins', () => {
    expect(read("I've got twins aged 6 and a 2 year old").children?.map((c) => c.age).sort()).toEqual([2, 6, 6])
  })
})

describe('a new job', () => {
  it.each(["Actually I've just started a job paying £22,000 a year", 'I got a new job last week', "I've found a full time job"])('means employed: %s', (text) => {
    expect(read(text).employment_status).toBe('employed')
  })

  it.each(["I haven't found a job", 'If I got a job would this change?', 'I started a job and lost it', 'I got a job interview'])('does not for: %s', (text) => {
    expect(read(text).employment_status).not.toBe('employed')
  })

  it('changes the work status after results', async () => {
    const session = { ...createSession(), complete: true, person: { ...createEmptyPerson(), age: 40, employment_status: 'unemployed' as const } }
    const result = await runTurn(session, "Actually I've just started a job paying £22,000 a year", {
      callModel: async () => ({ text: '' }),
      postcodeDetails: async () => ({}),
      buildBundle: async () => ({}) as never,
    })
    expect(result.session.person.employment_status).toBe('employed')
  })
})

describe('what the model claims', () => {
  const check = (text: string, data: Partial<PersonData>) => trustedModelData(data, text, read(text))

  it("drops a debt, a past wage and savings filed as pay", () => {
    expect(check('I owe £5,000 on credit cards', { gross_annual_income: 5000 }).gross_annual_income).toBeUndefined()
    expect(check('I used to earn £45,000', { gross_annual_income: 45000 }).gross_annual_income).toBeUndefined()
    expect(check("We've got about 8 grand saved up", { gross_annual_income: 8000 }).gross_annual_income).toBeUndefined()
  })

  it("drops other people's facts", () => {
    expect(check('My best friend is pregnant', { is_pregnant: true }).is_pregnant).toBeUndefined()
    expect(check('my partner has been signed off with depression', { has_disability_or_health_condition: true }).has_disability_or_health_condition).toBeUndefined()
    expect(check('My brother lost his job', { employment_status: 'unemployed', recently_redundant: true })).toEqual({})
  })

  it('lets the sum stand over the model', () => {
    expect(check('My rent is £150 a week', { monthly_housing_cost: 150 }).monthly_housing_cost).toBeUndefined()
  })

  it('keeps a plain figure', () => {
    expect(check('I earn £31,000', { gross_annual_income: 31000 }).gross_annual_income).toBe(31000)
  })
})

describe('true facts that must survive', () => {
  const check = (text: string, data: Partial<PersonData>) => trustedModelData(data, text, read(text))

  it.each([
    ['I earn £12.21 an hour for 37.5 hours a week', 23810],
    ["I'm paid £13 an hour doing 22.5 hours", 15210],
  ])('works out hourly pay: %s', (text, income) => {
    expect(read(text).gross_annual_income).toBe(income)
  })

  it('does not pick from a range of hours', () => {
    expect(read('I earn £12 an hour for 20 to 30 hours').gross_annual_income).toBeUndefined()
  })

  it.each([
    'I have twins 18 months old',
    'Yes, twins 10 months',
    'We had twins 6 weeks ago',
    'I had twins, 9 weeks premature',
    'I have twins, 2 boys aged 8 and 10',
  ])('invents no twins: %s', (text) => {
    expect(read(text).children?.filter((c) => c.age > 1 && c.age !== 8 && c.age !== 10) ?? []).toEqual([])
  })

  it.each([
    ['My half of the rent is £350 a month', 350],
    ['I pay half the mortgage which comes to £450 a month', 450],
    ['We go halves, my bit of the rent is £400', 400],
    ['My rent is £800 and my partner pays half the bills', 800],
    ['Rent is £900, my mum pays half my phone', 900],
    ['I rent privately for £850 a month including bills', 850],
    ['Rent is £600 a month plus bills', 600],
    ['Rent and bills come to £900 a month', 900],
    ['My rent including council tax is £750 a month', 750],
    ['We split the rent, my share is £450 a month', 450],
    ["I was paying £800 rent, now it's £900", 900],
  ])('keeps the rent: %s', (text, cost) => {
    expect(read(text).monthly_housing_cost).toBe(cost)
  })

  it.each([
    ['I earn £26,000 as a car mechanic and want to know what I can get', 26000],
    ['My salary as a benefits adviser is £27,000', 27000],
    ["I'm a housing officer on £31,000", 31000],
    ['I earn £900 a month plus £400 universal credit', 10800],
    ['My salary is £22,000 plus child benefit', 22000],
    ['I earn £18,000 with £3,000 of debt', 18000],
  ])('keeps the pay: %s', (text, income) => {
    expect(check(text, { gross_annual_income: income }).gross_annual_income ?? read(text).gross_annual_income).toBe(income)
  })

  it.each([
    'My wages have dropped by £300 a month',
    'I pay £150 a month into my work pension',
    'My partner pays me £200 a month towards the work van',
  ])('is not pay: %s', (text) => {
    expect(read(text).gross_annual_income).toBeUndefined()
  })

  it('adds nothing up from a comparison', () => {
    expect(read('I earn £2000 a month, my partner earns £500 less').gross_annual_income).not.toBe(24500)
  })

  it.each([
    'My daughter is 3, was made redundant in May',
    'My kids live with me, was made redundant last week',
  ])('keeps their redundancy: %s', (text) => {
    expect(read(text).recently_redundant).toBe(true)
  })

  it.each([
    'My mum kicked me out because I\'m pregnant',
    'My dad threw me out when I told him I was pregnant',
  ])('keeps their pregnancy: %s', (text) => {
    expect(check(text, { is_pregnant: true }).is_pregnant).toBe(true)
  })

  it('keeps their depression', () => {
    expect(read('When my dad died I developed depression').has_disability_or_health_condition).toBe(true)
  })

  it.each([
    ['My wife has a job and I am a bus driver', { employment_status: 'employed' as const }],
    ['My mum looks after the kids while I do my job at Tesco', { employment_status: 'employed' as const }],
    ['My job ended when the company closed', { recently_redundant: true }],
    ["I didn't get any redundancy money", { recently_redundant: true }],
  ])('keeps what the model read: %s', (text, data) => {
    expect(check(text, data)).toMatchObject(data)
  })

  it('leaves students and the self-employed as they are', () => {
    expect(read("I'm a student and just got a part-time job").employment_status).toBe('student')
    expect(read("I'm self employed, just landed a job building a wall").employment_status).toBe('self_employed')
    expect(read("Since my husband started a new job we're worse off").employment_status).toBeUndefined()
  })

  it.each(['Currently nothing', 'absolutely nothing', 'I have nothing', "There's nothing coming in", 'My wages are nothing now'])('reads no income: %s', (text) => {
    expect(read(text).gross_annual_income).toBe(0)
  })
})

describe('replies about work', () => {
  it('does not take a partner’s job as theirs', () => {
    expect(readAnswer('employment', 'my husband works full time but I stopped to look after our baby', createEmptyPerson()).employment_status).not.toBe('employed')
    expect(readAnswer('employment', 'Employed', createEmptyPerson()).employment_status).toBe('employed')
  })
})
