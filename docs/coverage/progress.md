# Entries added so far

3 December 2026. The catalogue holds 329 entries (76 at the freeze). Nothing is
committed or deployed.

## Done

- britain-wide-cash.md: work, sickness and family pay and pensions; tax and
  savings; armed forces, harm and bereavement; loans against benefits, small
  payments and State Pension protection. Northern Ireland coverage of these
  came later (below).
- health-housing-education.md, additions: health, care, disability and travel
  (35); home and housing (31); education and children (35).
- health-housing-education.md, fixes to existing entries: all 13. The energy
  scheme ending 31 December 2026 is removed. The three consumer rights are now
  offered to everyone in their own closed section, never counted (before, they
  could never show). Wales and Northern Ireland student loans show no figure.
- Each batch was reviewed once by someone who did not write it, and the findings
  fixed. The fixes themselves have not had a second review.

## Scotland

- scotland.md: 43 new entries and the fix rows. Figures sit in the rates group
  scotland, or against the older Scottish keys, each with a source. Student
  Awards Agency Scotland draws its pages in the browser, so those are watched by
  the dates in its sitemap and their entries carry no figures.
- Reviewed once by someone who did not write it; the findings were fixed, and
  the fixes have not had a second review. A walk-through of an island resident
  then found that a postcode the lookup does not know was treated as English,
  England's NHS charges shown as values in Scotland, and "I was in care" not
  ticking the care topic. All three are fixed.
- Left out: Scottish Adult Disability Living Allowance (closed to new claims),
  Carer's Allowance Supplement (automatic, for existing awards), Employment
  Injury Assistance (not open). Held: Individual Training Account and Bright
  Start Breakfasts (status not confirmed). Police station advice not verified.
- Not confirmed from a saved page: redress dates and next of kin (left out of the
  text); Scottish voucher values (none shown); the water charges source is the
  statement for 2027 to 2033, so no percentage is quoted.
- Island and rural help is matched by postcode district, which also takes in
  some mainland homes.
- New question for Scottish homeowners who tick repairs: letting a property, or
  a private water supply.

## Wales

- wales.md: 29 new entries and the fix rows. The pupil development grant entry is
  folded into Welsh free school meals. Figures sit in the rates group wales, or
  against the older Welsh keys, each with a source.
- Reviewed once by someone who did not write it; the findings were fixed, and
  the fixes have not had a second review. Left from the review: the ReAct+ route
  for ex-offenders is not triggered by any answer. A walk-through of a Cardiff
  parent then found no maintenance loan or tuition fee loan for a university
  student who also said they were out of work. Both are fixed, and the loan rule
  change applies in England too.
- Left out: Welsh infected blood scheme (closing; the UK entry exists), basic
  income for care leavers (closed), Cynnal child payment (not open).
- Held (status not confirmed on an official page): free swimming, St David's Day
  Fund, contingency funds, home improvement loans, help with wigs, Coleg Cymraeg,
  free Welsh lessons, nursery milk, legal help items, the priority teacher
  incentive.
- Not shown or not verified: the funded nursing care weekly figure, the NHS
  bursary flat grant, Welsh optical voucher values, Hynt eligibility (site under
  maintenance), Dwr Cymru's own pages (refused the fetch).
- England-only health and care entries outside the audit (hearing aids,
  equipment, council care funding and the like) were not added for Wales.

## Northern Ireland

- northern-ireland.md: 29 new entries (ids start nir_, figures in the rates group
  nir), Northern Ireland wording, links and rules on shared entries, private rent
  limits for the eight Housing Executive areas, and Housing Executive, rates and
  school meal rules in the totals. 144 entries can now be shown there.
- Two helpers checked the entries shared with Great Britain against official
  pages. Left out: neonatal care pay, the disabled, 16-17 and veterans railcards,
  veterans' NHS priority, the council tax discounts with no rates equivalent,
  Breathing Space, water social tariffs and meters (no household water bill),
  section 117 aftercare, the Boiler Upgrade Scheme, the NHS Learning Support Fund.
- Held (not confirmed on an official page): NHS continuing healthcare and
  funded nursing care, a reduced power of attorney fee, free breakfast clubs,
  the annexe exemption, anything resting on eani.org.uk (its certificate had
  expired), student dependants', childcare and further education grant amounts
  (published only as PDFs), pre-school hours.
- Weaker sources: free advice if you could lose your home rests on the charity
  Housing Rights; the care needs assessment link is one Trust's page; the two
  empty-home rates entries rest on the regulations.
- Winter Fuel Payment and Healthy Start wording is unchanged: the Northern
  Ireland winter fuel page refused the fetch.
- nidirect.gov.uk stopped answering partway through the first recording of page
  fingerprints, because its robots.txt asks for 10 seconds between requests. The
  scheduled readers now wait as long as each site asks (scripts/polite.ts), and
  all the remaining pages have been recorded.

- Reviewed once by someone who did not write it. Fixed: council tax wording for
  students and in questions, a bus pass and Housing Benefit offered below the
  qualifying age, school meals and Rate Rebate screens, the adaptations grant's
  figure and wording, the results footer and the "how to apply" labels. The fixes
  have not had a second review. Left: Winter Fuel Payment still links to GOV.UK.
- GOV.UK gives £25,000 for the adaptations grant here and nidirect £35,000
  (£70,000 in some cases). We follow nidirect, the Northern Ireland page.
- The review did not check rent limit figures, student finance and other new
  figures, or most shared entries against their sources.
- A Belfast walk-through then found two faults that also affected the rest of the
  UK: "I'm a single mum ... struggling" was read as having a parent to look after,
  and "I lost my job and I'm on Universal Credit" was not read as already claiming
  it. Both are fixed.

## Upkeep

- Every figure has a source in scripts/rate-sources.json or is read by the older
  GOV.UK parser, re-read weekly, or is listed in tests/engine/upkeep.test.ts as
  worked by hand.
- The weekly page check fingerprints the words of every page an entry rests on
  and keeps one GitHub issue listing what changed, closed or fell due.
- Both workflows run only once merged to main.
- Still needs a person: ages, dates and percentages written into text; older
  entries with figures written in; 2 older entries with no page to watch; April,
  when 8 tests expect this year's amounts (the rate pull request still opens,
  marked as failing); any page that changes its words often enough to cry wolf.

## Extra questions

The follow-up questions in ../release-1.1-new-questions.md are built, so the
five entries that nothing could justify (section_117_aftercare,
hrt_prepayment_certificate, nhs_hearing_aids, police_station_legal_advice,
help_with_prison_visits) can now be shown. Health, care and police or prison
answers are kept out of what is sent to the AI model (src/engine/private.ts).

## Weakly targeted

music_dance_scheme to any parent of a child aged 8 to 18 in education;
voter_authority_certificate rests on proxies. A 78-year-old widowed homeowner
who needs help sees 39 results, 18 of them "worth checking".

## Not verified

TfL photocard pages (headline only; the 60+ Oyster age and fee unconfirmed); the
benefit list for the lasting power of attorney fee reduction (in a form not
downloaded); infected_blood_compensation (the authority's site refused the
fetch); Scottish Water's own pages (refused the fetch). Right to Buy changes are
waiting on Royal Assent (review date set). Kinship Allowance pilot held: detail
only in a document not downloaded.

## Still to do

The owner trying it, one deploy, and then each scheduled job succeeding once on
its own. The last independent review's faults are fixed and tested, but those
fixes have not themselves been reviewed. The chat limits in
infrastructure/main.tf need a `terraform apply`, which the deploy does not run.
