import { describe, it, expect } from 'vitest'
import { readStudy, extractStudy, saysStudying, saysNotStudying } from '../../src/services/study-text.ts'
import { readFollowUpAnswer } from '../../src/engine/follow-ups.ts'
import { extractFromMessage } from '../../src/services/message-extractor.ts'
import { buildBundle } from '../../src/engine/bundle-builder.ts'
import { createEmptyPerson, type PersonData, type ChildData } from '../../src/types/person.ts'
import { createSession, runTurn } from '../../src/engine/turn.ts'

describe('replies about how someone studies', () => {
  it.each([
    ['Full time at university, but I have a part time job', 'full_time_advanced'],
    ['not part time, full time at uni', 'full_time_advanced'],
    ['I am full time at uni and work part time', 'full_time_advanced'],
    ['full time, and I work part-time at a school', 'full_time'],
    ["I'm a full time student at college, hoping to go to uni next year", 'full_time_further'],
    ['full time student at sixth form near the university', 'full_time_further'],
    ['college, I want to go to uni after', 'full_time_further'],
    ['Access to Higher Education course', 'full_time_further'],
    ['Medical school', 'full_time_advanced'],
    ['law school', 'full_time_advanced'],
    ['PGCE', 'full_time_advanced'],
    ['T level', 'full_time_further'],
    ['NVQ level 2', 'full_time_further'],
    ['Highers', 'full_time_further'],
    ['Not full time', 'part_time'],
    ['I have finished uni', 'not_studying'],
    ['I graduated from university last year', 'not_studying'],
    ['No, I am not a student, I work full time', 'not_studying'],
    ["Actually I'm not a student any more", 'not_studying'],
    ['Neither, I left', 'not_studying'],
    ['Full time at university or higher', 'full_time_advanced'],
    ['Full time at college or school', 'full_time_further'],
    ['Part time', 'part_time'],
    ["I'm not studying", 'not_studying'],
    ['No', 'not_studying'],
    ['not any more', 'not_studying'],
    ['I finished in June', 'not_studying'],
    ['No I finished, I work in a shop now', 'not_studying'],
    ['I have finished school', 'not_studying'],
    ['No, full time at uni', 'full_time_advanced'],
    ['Full time degree, I left school in 2023', 'full_time_advanced'],
    ['I graduated last year and now doing a masters full time', 'full_time_advanced'],
    ['PGCE, I graduated last summer', 'full_time_advanced'],
    ['Masters, I graduated in 2025', 'full_time_advanced'],
    ['uni, full time. I finished college last year', 'full_time_advanced'],
    ['University. I left college in June', 'full_time_advanced'],
    ['Full time, I left school last year', undefined],
    ['I finished college now at uni full time', 'full_time_advanced'],
    ['finished college last year now at university full time', 'full_time_advanced'],
    ['I graduated last year so now doing a masters full time', 'full_time_advanced'],
    ['I graduated so now on a PGCE', 'full_time_advanced'],
    ['I left college to go to uni full time', 'full_time_advanced'],
    ['I left school now doing a degree full time', 'full_time_advanced'],
    ['Full time at uni since I left school', 'full_time_advanced'],
    ['full time uni after I finished college', 'full_time_advanced'],
    ['I graduated in 2024 so this is my second degree', 'full_time_advanced'],
    ['I finished my degree at Bath University', 'not_studying'],
    ['I graduated from Bath University', 'not_studying'],
    ['I used to be a student', 'not_studying'],
    ['No idea, sorry', undefined],
    ['no clue', undefined],
    ['No, I do nursing', undefined],
    ['no, distance learning', undefined],
    ['No, I left', 'not_studying'],
    ['I finished uni, now employed full time', 'not_studying'],
    ['I am not a student, I am full time employed', 'not_studying'],
    ['I dropped out, I am a full time carer now', 'not_studying'],
    ['I finished college, now at home full time with my baby', 'not_studying'],
    ['Graduated. Now full time at Tesco', undefined],
    ['I finished school and now I do A levels', 'full_time_further'],
    ['I left school, now full time college', 'full_time_further'],
    ["I haven't finished uni yet", 'full_time_advanced'],
    ["I haven't finished my degree", 'full_time_advanced'],
    ['Not finished college yet, full time', 'full_time_further'],
  ])('reads %s', (text, study) => {
    expect(readStudy(text)).toBe(study)
  })

  it('takes up work mentioned instead', () => {
    const person = { ...createEmptyPerson(), employment_status: 'student' as const }
    expect(readFollowUpAnswer('study', 'No, I am not a student, I am working full time', person)).toEqual({ study: 'not_studying', employment_status: 'employed' })
    expect(readFollowUpAnswer('study', 'I finished, now looking for work', person)).toEqual({ study: 'not_studying', employment_status: 'unemployed' })
  })
})

describe('who is a student', () => {
  it.each([
    "I'm 52, I rent privately and my daughter is a full-time university student. I lost hours and earn £9,000",
    "I used to be a student but I'm now in a warehouse job",
    'I have a student loan and earn £14,000',
    "My son is at university and she's a student too",
    'I finished studying, looking for work',
    'I am not a student',
    'I want to be a student next year',
    'my daughter, who is 20, is a student',
    "the kids' dad is a student",
    'my grandson is a student',
    'my niece, a student, lives with me',
    'I have a lodger who is a student',
    "I'm a student support assistant at a school",
    'I work at college',
    'Teacher at college',
    'cleaner at university',
    'I live in a student house but I work',
  ])('does not make a student of: %s', (text) => {
    expect(extractFromMessage(text).employment_status).not.toBe('student')
    expect(saysStudying(text)).toBe(false)
  })

  it.each([
    "I'm a student",
    "I'm 24 and a student at university",
    "I'm a full-time university student",
    'I am living with my parents as a student',
    'I finished school and I am a student now',
    'studying',
    'Student',
    "I'm a student wanting to know what I can claim",
    "I'm a student going to university in Bath",
    'I am a student until next September',
    "I'm a student wanting to work",
    'I live with my partner while at uni',
    'I look after my son while studying',
  ])('does for: %s', (text) => {
    expect(saysStudying(text)).toBe(true)
  })

  it('notices that studying is over', () => {
    expect(saysNotStudying("Actually I'm not a student any more")).toBe(true)
    expect(saysNotStudying('My daughter has finished uni')).toBe(false)
  })

  it.each([
    "I left school last year and I'm doing a degree",
    "I finished school in June and I'm now at Bath University",
    "I graduated last year and now I'm doing a PGCE",
    "I'm 21, I left school at 18",
  ])('does not say studying is over: %s', (text) => {
    expect(extractFromMessage(text).study).not.toBe('not_studying')
  })

  it('reads a course described after results', () => {
    expect(extractStudy("It's a degree at university, full time")).toBe('full_time_advanced')
    expect(extractStudy('I work full time at a college')).toBeUndefined()
    expect(extractStudy("I'm a student and I work part time")).toBeUndefined()
  })
})

const child = (age: number): ChildData => ({ age, has_additional_needs: false, disability_benefit: 'none', in_education: age >= 4 })
const base: Partial<PersonData> = { age: 21, nation: 'england', relationship_status: 'single', employment_status: 'student', study: 'full_time_advanced', income_band: 'under_7400', gross_annual_income: 0, housing_tenure: 'rent_private', monthly_rent: 700, postcode: 'BA1 5LR', household_capital: 0, claims_confirmed: true }
async function run(over: Partial<PersonData>) {
  const bundle = await buildBundle({ ...createEmptyPerson(), ...base, ...over }, [])
  const all = [...bundle.gateway_entitlements, ...bundle.independent_entitlements, ...bundle.cascaded_entitlements.flatMap((g) => g.entitlements)]
  return { bundle, line: (id: string) => all.find((e) => e.id === id) }
}

describe('help a student is and is not offered', () => {
  it.each<[string, Partial<PersonData>, string[]]>([
    ['in Scotland', { nation: 'scotland', postcode: 'EH6 5AA' }, ['winter_heating_payment', 'childcare_grant_students']],
    ['pregnant in Scotland', { nation: 'scotland', postcode: 'EH6 5AA', is_pregnant: true }, ['best_start_foods', 'best_start_grant']],
    ['pregnant in England', { is_pregnant: true, expecting_first_child: true }, ['sure_start_maternity_grant']],
    ['bereaved', { is_bereaved: true }, ['funeral_expenses_payment']],
    ['with a mortgage', { housing_tenure: 'mortgage', monthly_rent: undefined }, ['support_mortgage_interest']],
    ['caring for someone', { is_carer: true, carer_hours_per_week: 40 }, ['carers_allowance']],
    ['with a child', { children: [child(2)] }, ['council_tax_single_person_discount', 'council_tax_support_working_age']],
  ])('%s', async (_who, over, absent) => {
    const r = await run(over)
    for (const id of absent) expect(r.line(id), id).toBeUndefined()
  })

  it('points a university student to the Low Income Scheme', async () => {
    expect((await run({})).line('nhs_low_income_scheme')).toBeDefined()
  })

  it('gives an 18 year old in full-time education free NHS help', async () => {
    const r = await run({ age: 18 })
    for (const id of ['free_nhs_prescriptions', 'free_nhs_dental', 'free_nhs_sight_tests', 'nhs_optical_vouchers']) expect(r.line(id)?.confidence, id).toBe('likely')
  })

  it('counts nothing that rests on a benefit while it depends', async () => {
    const r = await run({ study: 'full_time_further', age: 19, is_pregnant: true })
    expect(r.line('healthy_start')?.confidence ?? 'worth_checking').toBe('worth_checking')
    expect(r.line('student_maintenance_loan')).toBeUndefined()
    const uc = r.line('universal_credit')!
    expect(JSON.stringify(uc)).toContain('21 or under')
    expect(JSON.stringify(uc)).not.toContain('maintenance loan is taken')
    expect(JSON.stringify(uc)).toContain('pays no council tax')
    expect(JSON.stringify(r.bundle.action_plan)).toContain('Check whether you can get Universal Credit')
  })

  it('treats someone who has finished as no longer a student', async () => {
    const r = await run({ study: 'not_studying' })
    expect(r.line('universal_credit')).toBeDefined()
    expect(r.line('student_maintenance_loan')).toBeUndefined()
    expect(r.line('council_tax_single_person_discount')).toBeDefined()
  })
})

describe('taking back "not a student"', () => {
  const deps = { callModel: async () => ({ text: '', personData: {}, situations: [] }) as never, postcodeDetails: async () => ({}), buildBundle }

  it('studies again once they say so', async () => {
    const session = { ...createSession(), complete: true, person: { ...createEmptyPerson(), ...base, study: 'not_studying' as const } }
    const result = await runTurn(session, 'Sorry that was wrong, I am a student', deps)
    expect(result.session.person.study).not.toBe('not_studying')
    expect(result.session.person.employment_status).toBe('student')
  })
})
