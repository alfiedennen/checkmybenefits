# Release 1.1: failure list (frozen 3 December 2026)

New findings go to "later" unless they put wrong information in front of someone.

3 December 2026. Found on `release/1.1` (current `main` plus the rent and student
work) by running ten made-up people through the app's conversation code against the
live chat service, once each (`tests/persona-walk/`). Not yet walked on screen in
the browser. The chat model varies between runs.

## A. Wrong information

| # | Who | Problem |
|---|---|---|
| A1 | P07 | A 4-month-old is recorded as a 4-year-old; help for babies is then missed |
| A2 | P04 | A council tenant whose mum lives with them is recorded as married and living with family; housing and relationship are never asked; results show a mix-up between the mum's Pension Credit and the user's Universal Credit |
| A3 | P09 | Two full-time students: £2,510 of Council Tax Support is the whole total, though all-student homes are generally exempt from council tax; the partner's study, stated in the first message, is not used and Universal Credit still appears as "can't tell" |
| A4 | P02 | Bereavement Support Payment shown to a 78-year-old; it is for people under State Pension age. The rule has no age check |
| A5 | P08 | "Help to Stay (Wales)" is described as a home adaptation grant up to £36,000 and shown to a council tenant; the scheme of that name is a mortgage equity loan for homeowners |
| A6 | direct check | Child Benefit offered for a 24-year-old who is not in education |
| A7 | rule + GOV.UK | Warm Home Discount: England and Wales need Universal Credit, Housing Benefit, income-related ESA or Pension Credit, and it is automatic. The rule also offers it on age or low income alone, and the data mentions applying to a supplier |
| A8 | P06, P07, P08 | Council tax help added twice: reduction plus single person discount both in full; in Wales two council tax reduction entries. Corrected on checking: only the Wales entries were added twice. In England and Scotland the discount was already taken off the reduction, though the breakdown behind the England figure still showed the two combined |
| A9 | P03 | Couple on £43,000: the whole total (£500 to £2,500) is Council Tax Support |
| A10 | P01, P10 | Voluntary National Insurance still suggested, including to someone on Universal Credit |
| A11 | P01, P07 | Facts not said: "recently redundant" after 12 months on Universal Credit; a child struggling at school |

## B. Missing

| # | Who | Problem |
|---|---|---|
| B1 | P05 | New Style Jobseeker's Allowance is not in the catalogue |
| B2 | P06 | New Style Employment and Support Allowance is not in the catalogue |
| B3 | P03 | Statutory Maternity Pay is not in the catalogue; an employed person is shown Maternity Allowance |
| B4 | P02 | Free TV licence (75+ on Pension Credit) is listed as unlocked by Pension Credit but is not in the catalogue |

## C. Wording and conversation

| # | Problem |
|---|---|
| C1 | Values can read "up to £X – £Y" (`ValueBadge.tsx`) |
| C2 | A reply ends "Here's what I've picked up so far." with nothing after it (P10); another says it is "great to hear about your income and housing" (P03) |
| C3 | Asks whether any children live there after "our first baby" (P03) |
| C4 | Council tax amounts fell back to a rough range for Leeds, Nottingham and Cardiff; cause not checked |

## D. Public safety and upkeep

| # | Problem |
|---|---|
| D1 | No rate limit on the chat service |
| D2 | `ctr-validation.html` is still live |
| D3 | The weekly updater checks 39 of 116 rate figures |
| D4 | No scheduled job has run on its own since 2 December; the 09:00 UTC daily check had not appeared by 11:44 on 3 December |
| D5 | Chat accuracy short of target: 93.4% found (target 95%), 27 wrong facts in 147 runs (target under 5), measured before this merge |

## E. Coverage (see `coverage/README.md`)

| # | Problem |
|---|---|
| E1 | 244 rows of missing entries across five audit reports, before removing overlaps; B1 to B4 are among them |
| E2 | Existing entries wrong or obsolete, by nation, as listed in the reports |
| E3 | Scottish and Northern Ireland users are offered things that are replaced or unavailable there |
| E4 | `eco_home_insulation` describes a scheme closing 31 December 2026 |

## Where these stand (3 December 2026, on `release/1.1`)

| Items | State |
|---|---|
| A1 to A11, B1 to B4, C1 to C3 | Fixed or confirmed gone, by walking the made-up people again in code and on screen |
| C4 | Cause found: pension-age council figures carry no confidence score and were discarded, and a "not eligible" answer was replaced by a rough range. Both fixed |
| D1, D2 | Done on the branch. The gateway throttle needs `terraform apply` |
| D3 | Every rate figure is now re-read or listed as worked by hand |
| D4 | Can only be shown after the merge |
| D5 | On the 49 messages, live model: 99.7% of facts found, 1 wrong and 1 invented in 147 runs. The rules were tuned against these messages, so new wording will do worse |
| E | See `coverage/progress.md` |

## Walked without a clear fault

P05 and P10 had no wrong fact recorded; their faults are B1 and A10.
