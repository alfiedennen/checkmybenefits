# Release 1.1: extra questions

3 December 2026. Approved and built, not deployed. Adds to release-1.1-design.md.
One addition while building: ticking "They live with me" stops the single person
discount being offered, unless the person looked after can be left out of the
count.

Why: five entries never show because nothing we ask justifies them, and several
others are shown far too widely.

## 1. Health topic: one tick list

Asked in England and Wales (in Wales only the second and last lines).

> **Do any of these apply to you? Tick any, or skip.**

| Tick | Shown for | Opens |
|---|---|---|
| Trouble hearing | England | NHS hearing aids |
| A condition that permanently and severely affects memory or understanding, such as dementia or a severe learning disability | England, Wales | Council tax: severe mental impairment |
| Bladder or bowel control problems | England | NHS continence products |
| Taking HRT | England, under 60, pays for prescriptions | HRT prescription certificate |
| Been kept in hospital for treatment under the Mental Health Act ("sectioned"), and since left | England | Mental health aftercare |
| Living in a care home, or may need to move into one | England, Wales | Nursing care payment, deferred payment, 12-week home disregard, council tax on the empty home |
| None of these | | |

## 2. Looking after someone: one tick list

> **About the person you look after. Tick any, or skip.**

| Tick | Opens or narrows |
|---|---|
| They live with me | Council tax: live-in carer (today shown without knowing this) |
| They live in an annexe or separate part of my home | Council tax: annexe (today shown to any home owner caring for an older person) |
| They are in a care home, or may need to move into one | The four care home entries |
| They have dementia, a severe learning disability or similar | Council tax: severe mental impairment; also counts them as an annexe relative |
| They have trouble hearing | NHS hearing aids |
| They have bladder or bowel control problems | NHS continence products (today shown for anyone looked after) |
| They have been sectioned under the Mental Health Act, and since left hospital | Mental health aftercare |
| None of these | |

## 3. Studying

The level question gains one option: **"An apprenticeship"**. It drives council
tax for apprentices and the care leaver apprenticeship bursary, which today rest
on "studying or training".

Then, for anyone studying:

> **Is your course any of these? Tick any, or skip.**

| Tick | Shown for | Narrows |
|---|---|---|
| Nursing, midwifery or another NHS health course | University | NHS Learning Support Fund |
| Medicine or dentistry | University | NHS bursary; travel grant |
| Social work | University | Social work bursary |
| Teacher training | University | Teacher training bursary |
| It includes study or a placement abroad | University | Travel grant |
| Dance, drama or musical theatre | Aged 16 to 23 | Dance and Drama Awards |
| None of these | | |

## 4. A new topic: "Police, courts or prison"

> **Which fits?** The police want to question me / I visit someone close in
> prison / Both / Neither

Opens free legal advice at the police station (England and Wales) and help with
prison visits (England, Scotland and Wales, for people on a low income). Takes
the tick screen from 14 topics to 15.

## Skipping

Skipping hides the entries that only a tick can justify, and leaves the ones
shown today (the course funding, the carer's council tax entries) as they are.
"None of these" removes them.

## Privacy

Some of these answers are health and justice information. The health and care
tick lists, the police or prison question and the police topic tick are left out
of everything sent to the AI model, including later messages. Course ticks are
not withheld. The council tax calculator (MissingBenefit) is not sent them
either; it is sent postcode and basic circumstances, which the About panel now
says.

## Left as they are

- Music and Dance Scheme: still shown to any parent of a child aged 8 to 18 in
  education. Asking about a child's talent has no topic to hang from, and the
  cost of showing it is one "worth checking" line.
- Voter ID certificate: still shown on proxies (homeless, care leaver,
  registered blind or partially sighted). Anyone might need it, so a question
  would be put to everyone.

## Effect

- All five hidden entries become reachable.
- The test student (Sheffield, university) goes from 15 results to 10 on "None
  of these".
- It does not shorten the 78-year-old widow's list of 39. That needs work on the
  results page, not more questions.
