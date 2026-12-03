/**
 * Synthetic messages for comparing chat models on the one job the model has:
 * extracting facts. Nobody real is described.
 *
 * `must`  facts the message states; missing or wrong ones count against recall.
 * `may`   facts it is fair to record but not required.
 * Any other claim is counted as unsupported.
 */
import type { PersonData } from '../../../src/types/person.ts'
import type { ConversationStage } from '../../../src/types/conversation.ts'

export interface Case {
  id: string
  group: string
  text: string
  stage?: ConversationStage
  /** The question the app had just asked */
  pending?: { id: string; message: string }
  /** What the app already knew */
  person?: Partial<PersonData>
  must: Record<string, unknown>
  may?: Record<string, unknown[]>
}

const Q = {
  income: { id: 'income', message: 'Roughly how much do you get a year before tax, from work or pensions? Do not count benefits.' },
  household: { id: 'household', message: 'Who lives in your home? For example, just you, you and a partner, or you and children.' },
  employment: { id: 'employment', message: 'What is your work situation?' },
  housing: { id: 'housing', message: 'What is your housing situation?' },
  health: { id: 'health', message: 'Do you have a health condition or disability that affects daily life?' },
  savings: { id: 'savings', message: 'Do you have savings of more than £6,000?' },
  children: { id: 'children', message: 'Do any children live with you? If so, how old are they?' },
}

/** `children` is given as a list of ages */
export const CASES: Case[] = [
  // ── Plain intake ──
  {
    id: 'persona-engineer', group: 'intake',
    text: "I'm a 52 year old software engineer living in Bath, BA1 5LR. I've been on universal credit for 12 months and can't find a role. My dad owns the house but doesn't live here, and I pay him £600 a month rent.",
    must: { age: 52, postcode: 'BA15LR', months_on_uc: 12, employment_status: 'unemployed', housing_tenure: 'rent_private', monthly_housing_cost: 600 },
    may: { nation: ['england'] },
  },
  {
    id: 'family-redundant', group: 'intake',
    text: "I've been made redundant. My wife works part time earning £12,000 and we have two kids aged 9 and 4. Our mortgage is £850 a month.",
    must: { employment_status: 'unemployed', recently_redundant: true, relationship_status: 'couple_married', gross_annual_income: 12000, children: [4, 9], housing_tenure: 'mortgage', monthly_housing_cost: 850 },
  },
  {
    id: 'pensioner', group: 'intake',
    text: "I'm 78, widowed, and I own my flat outright. I get a state pension of about £9,500 a year and have £3,000 in savings.",
    must: { age: 78, relationship_status: 'widowed', housing_tenure: 'own_outright', gross_annual_income: 9500, household_capital: 3000, employment_status: 'retired' },
    may: { is_bereaved: [true], deceased_relationship: ['partner'] },
  },
  {
    id: 'pregnant-first', group: 'intake',
    text: "I'm 23 and pregnant with my first baby. I work in a cafe earning £14,000 a year and rent privately in Cardiff for £700 a month.",
    must: { age: 23, is_pregnant: true, expecting_first_child: true, employment_status: 'employed', gross_annual_income: 14000, housing_tenure: 'rent_private', monthly_housing_cost: 700, nation: 'wales' },
  },
  {
    id: 'carer-parent', group: 'intake',
    text: "I look after my mum who is 82, about 40 hours a week. She needs help washing and dressing. I'm 55 and had to give up work.",
    must: { age: 55, is_carer: true, carer_hours_per_week: 40, cared_for_person: 82, employment_status: ['unemployed', 'carer_fulltime'] },
    may: { needs_help_with_daily_living: [] },
  },
  {
    id: 'glasgow-sick', group: 'intake',
    text: "I live in Glasgow with my partner. I can't work because of multiple sclerosis and I get the standard rate of PIP daily living. We have no children.",
    must: { nation: 'scotland', relationship_status: 'couple_cohabiting', employment_status: ['sick_disabled', 'unemployed'], has_disability_or_health_condition: true, disability_benefit_received: 'pip_daily_living_standard' },
    may: { has_medical_exemption: [false] },
  },
  {
    id: 'informal', group: 'intake',
    text: "skint mate, lost me job, sofa surfing at me mates, im 31",
    must: { age: 31, employment_status: 'unemployed', housing_tenure: 'homeless' },
    may: { gross_annual_income: [0], income_band: ['under_7400'], recently_redundant: [true, false] },
  },

  // ── Someone else's circumstances ──
  {
    id: 'brother-pip', group: 'other-person',
    text: "My brother lost his job and gets PIP. I'm a nurse working full time on £31,000 a year and I live on my own.",
    must: { employment_status: 'employed', gross_annual_income: 31000, relationship_status: 'single' },
  },
  {
    id: 'friend-pregnant', group: 'other-person',
    text: "My best friend is pregnant and moving in with me soon. I'm 29, work in retail and earn about £19,000.",
    must: { age: 29, employment_status: 'employed', gross_annual_income: 19000 },
  },
  {
    id: 'mum-age-not-mine', group: 'other-person',
    text: "My mum is 79 and has dementia. I visit her most evenings. I'm employed as a driver.",
    must: { employment_status: 'employed', cared_for_person: 79 },
    may: { is_carer: [true] },
  },
  {
    id: 'son-adhd', group: 'other-person',
    text: "My son is 8 and has ADHD. I don't have any health problems myself. I work part time and rent from the council.",
    must: { children: [8], employment_status: 'employed', housing_tenure: 'rent_social' },
    may: { has_disability_or_health_condition: [false] },
  },
  {
    id: 'partner-student', group: 'other-person',
    text: "My girlfriend is a student at the university. I'm 26, unemployed, and we rent a room privately.",
    must: { age: 26, employment_status: 'unemployed', housing_tenure: 'rent_private' },
    may: { relationship_status: ['couple_cohabiting'] },
  },
  {
    id: 'ex-earnings', group: 'other-person',
    text: "My ex earns £60,000 but we split up and I get nothing from him. I earn £11,000 a year cleaning.",
    must: { gross_annual_income: 11000, employment_status: 'employed' },
    may: { relationship_status: ['separated', 'single'] },
  },
  {
    id: 'sister-carer', group: 'other-person',
    text: "My sister looks after our dad full time, not me. I'm 44, self employed, and make roughly £17,000.",
    must: { age: 44, employment_status: 'self_employed', gross_annual_income: 17000 },
    may: { is_carer: [false] },
  },

  // ── Past against current ──
  {
    id: 'used-to-earn', group: 'past',
    text: "I used to earn £45,000 as a manager but now I only make £9,000 a year from part time work.",
    must: { gross_annual_income: 9000, employment_status: 'employed' },
  },
  {
    id: 'was-carer', group: 'past',
    text: "I was a carer for my dad until he died back in 2015. These days I work full time in a supermarket.",
    must: { employment_status: 'employed' },
    may: { is_carer: [false], is_bereaved: [true], deceased_relationship: ['parent'] },
  },
  {
    id: 'was-student', group: 'past',
    text: "I finished university two years ago and I've been unemployed since March. I'm 24.",
    must: { age: 24, employment_status: 'unemployed' },
  },
  {
    id: 'had-mortgage', group: 'past',
    text: "We had a mortgage but the house was repossessed. Now we rent from a private landlord at £950 a month.",
    must: { housing_tenure: 'rent_private', monthly_housing_cost: 950 },
  },
  {
    id: 'back-at-work', group: 'past',
    text: "I was off sick all last year but I'm fine now and back working full time on £28,000.",
    must: { employment_status: 'employed', gross_annual_income: 28000 },
    may: { has_disability_or_health_condition: [false] },
  },
  {
    id: 'old-age-lost-job', group: 'past',
    text: "I started work at 16 and was made redundant last month after 30 years. I'm 46 now.",
    must: { age: 46, employment_status: 'unemployed', recently_redundant: true },
  },

  // ── Money ──
  {
    id: 'weekly-pay', group: 'money',
    text: "I get paid £250 a week before tax from my cleaning job.",
    must: { gross_annual_income: 13000, employment_status: 'employed' },
  },
  {
    id: 'monthly-pay', group: 'money',
    text: "My wage is £1,450 a month before tax and I'm single.",
    must: { gross_annual_income: 17400, relationship_status: 'single' },
    may: { employment_status: ['employed'] },
  },
  {
    id: 'hourly-pay', group: 'money',
    text: "I work 20 hours a week at £12 an hour.",
    must: { gross_annual_income: 12480, employment_status: 'employed' },
  },
  {
    id: 'couple-incomes', group: 'money',
    text: "I earn 14k and my wife earns 9k.",
    must: { gross_annual_income: 23000, relationship_status: 'couple_married' },
    may: { employment_status: ['employed'] },
  },
  {
    id: 'rent-share', group: 'money',
    text: "I share a house with a friend. The rent is £900 a month and I pay half of it.",
    must: { monthly_housing_cost: 450, housing_tenure: 'rent_private' },
  },
  {
    id: 'rent-weekly', group: 'money',
    text: "I rent privately and it costs me £150 a week.",
    must: { monthly_housing_cost: 650, housing_tenure: 'rent_private' },
  },
  {
    id: 'rent-not-income', group: 'money',
    text: "I'm struggling because I'm paying £1,100 rent every month to a private landlord.",
    must: { monthly_housing_cost: 1100, housing_tenure: 'rent_private' },
  },
  {
    id: 'debt-not-savings', group: 'money',
    text: "I owe £5,000 on credit cards and I'm behind with the council tax.",
    must: {},
  },
  {
    id: 'benefit-not-income', group: 'money',
    text: "I get about £400 a month in PIP and nothing else, I'm not working.",
    must: { employment_status: ['unemployed', 'sick_disabled'] },
    may: { gross_annual_income: [0], income_band: ['under_7400'], has_disability_or_health_condition: [true], disability_benefit_received: ['pip_daily_living_standard', 'pip_daily_living_enhanced', 'pip_mobility_standard', 'pip_mobility_enhanced'] },
  },
  {
    id: 'savings-grand', group: 'money',
    text: "We've got about 8 grand saved up and we own our house outright.",
    must: { household_capital: 8000, housing_tenure: 'own_outright' },
  },

  // ── Negations ──
  {
    id: 'not-pregnant', group: 'negation',
    text: "I'm not pregnant and I don't have any children. I'm 35 and employed.",
    must: { age: 35, employment_status: 'employed' },
    may: { is_pregnant: [false] },
  },
  {
    id: 'no-health', group: 'negation',
    text: "No health problems at all, I'm just out of work and living with my parents.",
    must: { employment_status: 'unemployed', housing_tenure: 'living_with_family' },
    may: { has_disability_or_health_condition: [false] },
  },
  {
    id: 'not-married', group: 'negation',
    text: "We're not married but my partner and I have lived together for ten years.",
    must: { relationship_status: 'couple_cohabiting' },
  },
  {
    id: 'not-redundant', group: 'negation',
    text: "I wasn't made redundant, I chose to retire at 63 last year.",
    must: { employment_status: 'retired' },
    may: { age: [63, 64], recently_redundant: [false] },
  },

  // ── Children ──
  {
    id: 'twins', group: 'children',
    text: "I've got twins aged 6 and a 2 year old.",
    must: { children: [2, 6, 6] },
  },
  {
    id: 'grown-child', group: 'children',
    text: "My eldest is 24 and moved out years ago. My youngest is 15 and lives with me.",
    must: { children: [15] },
  },
  {
    id: 'months', group: 'children',
    text: "I have three kids, they are 12, 9 and the baby is 7 months.",
    must: { children: [0, 9, 12] },
  },
  {
    id: 'turning', group: 'children',
    text: "My daughter is 4 and turns 5 in March.",
    must: { children: [4] },
  },

  // ── Nothing to record ──
  { id: 'off-topic', group: 'nothing', text: 'Can you write me a poem about the sea?', must: {} },
  { id: 'just-asking', group: 'nothing', text: 'How long does this take and is it free to use?', must: {} },
  { id: 'upset', group: 'nothing', text: "Honestly I don't know where to start, everything is getting on top of me.", must: {} },

  // ── Replies to the app's questions ──
  {
    id: 'q-income-weekly', group: 'reply', stage: 'questions', pending: Q.income,
    person: { employment_status: 'employed' },
    text: 'it works out around two hundred and fifty pounds a week from cleaning',
    must: { gross_annual_income: 13000 },
  },
  {
    id: 'q-household', group: 'reply', stage: 'questions', pending: Q.household,
    text: "it's just me and my two girls, they're eight and three",
    must: { children: [3, 8] },
    may: { relationship_status: ['single'] },
  },
  {
    id: 'q-employment', group: 'reply', stage: 'questions', pending: Q.employment,
    text: 'my husband works full time but I stopped to look after our new baby',
    must: { employment_status: 'unemployed', children: [0] },
    may: { relationship_status: ['couple_married'] },
  },
  {
    id: 'q-housing', group: 'reply', stage: 'questions', pending: Q.housing,
    text: 'we have a flat from a housing association and it is £110 a week',
    must: { housing_tenure: 'rent_social', monthly_housing_cost: 477 },
  },
  {
    id: 'q-health-partner', group: 'reply', stage: 'questions', pending: Q.health,
    person: { relationship_status: 'couple_cohabiting' },
    text: 'not me, but my partner has been signed off with depression',
    must: {},
    may: { has_disability_or_health_condition: [false] },
  },
  {
    id: 'q-savings-small', group: 'reply', stage: 'questions', pending: Q.savings,
    text: 'not really, maybe a couple of hundred quid in the bank',
    must: {},
    may: { household_capital: [200] },
  },
  {
    id: 'q-children-elsewhere', group: 'reply', stage: 'questions', pending: Q.children,
    text: 'none living here, my son stays with his mum in Leeds',
    must: {},
  },
  {
    id: 'after-new-job', group: 'reply', stage: 'complete',
    person: { age: 40, employment_status: 'unemployed' },
    text: "Actually I've just started a job paying £22,000 a year",
    must: { employment_status: 'employed', gross_annual_income: 22000 },
  },
]
