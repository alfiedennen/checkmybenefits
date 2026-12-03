// Made-up people. Answers are keyed by the app's question ids; a list gives first and second replies
export const PERSONAS: { id: string; about: string; opening: string; answers: Record<string, string | string[]> }[] = [
  {
    id: 'P01', about: '52, Bath, CTO background, on UC 12 months, rents from a parent who lives elsewhere, rent partly covered',
    opening: "I'm a software engineer, 52, I was a CTO. I've been on Universal Credit for 12 months and can't find a role. I rent my parent's house, they don't live there, they're my landlord. I get help with paying the rent.",
    answers: { topics: 'None of these', household: 'Just me', children: 'No', employment: 'Unemployed', income: 'Nothing, just Universal Credit', housing: 'Renting privately', health: 'No', savings: 'Under £6,000', postcode: 'BA1 5LR', full_postcode: 'BA1 5LR', existing_claims: 'Nothing else', rent_amount: '£900', rent_help: 'Only part of it', age: '52' },
  },
  {
    id: 'P02', about: '78, widowed last month, owns home outright, state pension about £11,000, £4,000 savings, no benefits, Leeds',
    opening: "My husband died last month and I don't know where to start. I'm 78 and money is very tight now.",
    answers: { topics: 'None of these', household: 'Just me', children: 'No', employment: 'Retired', income: 'About £11,000 a year from my state pension', housing: 'I own my home outright', health: "My arthritis is bad", daily_help: 'Yes, I struggle to wash and dress', savings: 'About £4,000', postcode: 'LS6 3HN', full_postcode: 'LS6 3HN', existing_claims: 'None', age: '78' },
  },
  {
    id: 'P03', about: 'couple expecting first baby, she 29 earns £19,000, partner earns £24,000, private rent £950, Leeds',
    opening: "We're expecting our first baby in April. I'm 29, I earn £19,000 and my partner earns £24,000. We rent privately for £950 a month.",
    answers: { topics: 'None of these', household: 'Me and my partner', children: "No, this is our first", employment: 'Employed', income: 'About £43,000 between us', housing: 'Renting privately', health: 'No', savings: 'Under £6,000', postcode: 'LS6 3HN', full_postcode: 'LS6 3HN', existing_claims: 'None', rent_amount: '£950', age: '29' },
  },
  {
    id: 'P04', about: '48, single, cares 40 hours a week for mum, 80, with dementia, who lives with them; works part time £9,000; council tenant; Birmingham',
    opening: "My mum can't cope on her own anymore. She's 80 with dementia and lives with me. I look after her about 40 hours a week and work part time earning £9,000.",
    answers: { topics: 'None of these', cared_for: 'My mum, she is 80', caring_hours: 'About 40', age: '48', household: 'Single', children: 'No', employment: 'Employed part time', income: '£9,000 a year', housing: 'Council tenant', health: 'No', daily_help: 'Yes, she needs help washing and dressing', savings: 'Under £6,000', postcode: 'B15 2TT', full_postcode: 'B15 2TT', existing_claims: 'None' },
  },
  {
    id: 'P05', about: '41, just made redundant, wife earns £14,000, kids 5 and 8, mortgage, £9,000 savings, Nottingham',
    opening: "I've just been made redundant. I'm 41, married with two kids aged 5 and 8. My wife earns £14,000 a year. We have a mortgage and about £9,000 in savings.",
    answers: { topics: 'None of these', household: 'Me, my wife and two children', children: 'Yes, two', children_ages: '5 and 8', employment: 'Unemployed', income: '£14,000, which is my wife', housing: 'Mortgage', health: 'No', savings: 'About £9,000', postcode: 'NG7 2RD', full_postcode: 'NG7 2RD', existing_claims: 'None', age: '41' },
  },
  {
    id: 'P06', about: '45, single, MS, cannot work, gets PIP daily living standard, housing association rent, no savings, Manchester',
    opening: "I have MS and I can't work any more. I'm 45, single, and I get PIP daily living at the standard rate. I rent from a housing association.",
    answers: { topics: 'None of these', household: 'Just me', children: 'No', employment: "I can't work because of my health", income: 'Nothing apart from PIP', housing: 'Housing association', health: 'Yes, MS', daily_help: 'Yes, with cooking and washing', savings: 'None', postcode: 'M14 5TP', full_postcode: 'M14 5TP', existing_claims: 'Just PIP', rent_amount: '£480', age: '45' },
  },
  {
    id: 'P07', about: '27, single mum in Glasgow, baby 4 months and child 6, part time £8,000, private rent £700, no benefits yet',
    opening: "I'm a single mum in Glasgow. I'm 27, my kids are 4 months and 6, I work part time and earn about £8,000 a year. I rent privately, £700 a month.",
    answers: { topics: 'None of these', household: 'Just me and the kids', children: 'Yes, two', children_ages: '4 months and 6', employment: 'Part time', income: '£8,000', housing: 'Renting privately', health: 'No', savings: 'None', postcode: 'G12 8QQ', full_postcode: 'G12 8QQ', existing_claims: 'Child Benefit', rent_amount: '£700', age: '27' },
  },
  {
    id: 'P08', about: 'Cardiff couple, 72 and 70, council tenants, joint pensions £15,000, £2,000 savings, husband needs help day and night',
    opening: "I'm 72 and my wife is 70. We live in Cardiff in a council flat and manage on about £15,000 a year of pensions. I've been struggling since my stroke.",
    answers: { topics: 'None of these', household: 'Me and my wife', children: 'No', employment: 'Retired', income: '£15,000 a year between us', housing: 'Council tenant', health: 'Yes, I had a stroke', daily_help: 'Yes, I need help day and night', savings: 'About £2,000', postcode: 'CF24 3AA', full_postcode: 'CF24 3AA', existing_claims: 'None', age: '72', cared_for: 'No', rent_amount: '£400' },
  },
  {
    id: 'P09', about: '24, full-time university student, partner also a full-time student, no children, private rent share, Sheffield',
    opening: "I'm 24 and studying full time at university. My partner is a full time student too. We're struggling to pay the rent, it's £600 a month.",
    answers: { topics: 'None of these', household: 'Me and my partner', children: 'No', employment: 'Student', income: 'About £3,000 from a weekend job', housing: 'Renting privately', health: 'No', savings: 'None', study: 'Full time at university or higher', partner_study: 'Yes, at university or higher', postcode: 'S10 2TN', full_postcode: 'S10 2TN', existing_claims: 'None', rent_amount: '£600', age: '24' },
  },
  {
    id: 'P10', about: '53 and partner, children 22 (working full time) and 17 (at college), household earns £21,000, private rent £800, Bristol',
    opening: "I'm 53 and live with my partner and our two children. My daughter is 22 and works full time, my son is 17 and at college. We earn about £21,000 between us and rent privately for £800 a month.",
    answers: { topics: 'None of these', household: 'Me, my partner and two children', children: 'Yes, two', children_ages: '22 and 17', employment: 'Employed', income: '£21,000', housing: 'Renting privately', health: 'No', savings: 'Under £6,000', postcode: 'BS3 1AB', full_postcode: 'BS3 1AB', existing_claims: 'Child Benefit', rent_amount: '£800', age: '53' },
  },
  {
    id: 'P11', about: '66+, Belfast, widow, rents from a housing association, state pension about £10,000, £1,000 savings',
    opening: "I'm 68 and I live on my own in Belfast. My wife passed away two years ago. I get about £10,000 a year from my pension and I rent from a housing association.",
    answers: { topics: 'None of these', household: 'Just me', children: 'No', employment: 'Retired', income: '£10,000', housing: 'Housing association', health: 'No', savings: 'About £1,000', postcode: 'BT7 1NN', full_postcode: 'BT7 1NN', existing_claims: 'None', rent_amount: '£400', age: '68' },
  },
]
