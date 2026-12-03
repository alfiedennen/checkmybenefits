# Coverage audit: northern-ireland

Research agent report, 3 December 2026. Not independently checked: confirm each item on its official page before writing rules.

**Bottom line:** I found no compelling reason to leave Northern Ireland out. The size is about 23 new entries, 16 catalogue entries needing NI variants, 14 to suppress, 22 reusable with NI links, and all 24 Wales and Scotland entries not applicable. Some wrong results are live for BT postcodes today (section 4). I edited no files and did not use a browser.

## 1. NI-specific schemes to add
Verified: **yes** = I fetched the official page. **no** = only search summaries of official pages, so confirm before writing rules.
URLs starting `nd/` mean `https://www.nidirect.gov.uk/articles/`.

| Name | Who qualifies | URL | Verified |
|---|---|---|---|
| Rate Rebate | On UC; homeowners, social or private tenants; not supported accommodation or a live-in close-relative landlord | nd/rate-rebate | yes |
| Housing Benefit and Rate Relief (homeowners) | Claimant and partner over pension age, capital up to £50k, owner occupier, not on UC | nd/housing-benefit-and-rate-relief-homeowners | yes (tenant page nd/housing-benefit-and-rate-relief-tenants: no) |
| Lone Pensioner Allowance | 70+ living alone (some exceptions); 20% off rates; not means tested | nd/lone-pensioner-allowance | yes |
| Disabled Person's Allowance | Home with qualifying adaptations; 25% off rates; not means tested | nd/disabled-persons-allowance | yes |
| Welfare Supplementary Payments (bedroom tax, benefit cap, PIP transition, carer and disability losses, contributory ESA) | Lost out through welfare reform; most run to March 2028 | nd/support-if-youre-affected-welfare-changes ; https://www.communities-ni.gov.uk/news/welfare-mitigation-payments-be-extended-another-three-years | yes |
| Discretionary Support (loan or grant) | Crisis, 18+ (16+ without parental support), income up to £29,741.40 | nd/discretionary-support | yes |
| UC New Claims Grant | Same crisis and income test, no living expenses grant in past 12 months | nd/universal-credit-contingency-fund-short-term-living-expenses-grant | yes |
| Home Heating Oil Support, £100 (**closes 31 March 2027**) | Oil-heated home, and a qualifying benefit or net income under £30,000 in April or November 2026 | https://www.nidirect.gov.uk/services/apply-online-home-heating-oil-support | yes |
| Affordable Warmth Scheme | Owner or private tenant, gross income under £23,000; successor fund due April 2027 (successor date: no) | https://www.nihe.gov.uk/housing-help/affordable-warmth/affordable-warmth-scheme | yes |
| NI Sustainable Energy Programme | Income limits vary by scheme (e.g. under £28k single, £35k couple or lone parent) | https://www.uregni.gov.uk/news-centre/northern-ireland-sustainable-energy-programme-list-schemes-20262027-published | no |
| Disabled Facilities Grant | Disabled person, occupational therapist recommendation, means tested; nidirect pages disagree on the cap | nd/disabled-facilities-grants | no |
| NI Childcare Subsidy Scheme (15%) | Must claim Tax-Free Childcare; not UC claimants | nd/help-paying-approved-childcare | yes (2026/27 continuation: no) |
| Funded pre-school place | All children in pre-school year; moving towards 22.5 hours | nd/pre-school-education-places | yes for eligibility, but page shows 2025 intake; hours: no |
| Sure Start | Under-4s in target wards; age 2 programme rules not established | https://www.nidirect.gov.uk/contacts/sure-start-projects-newry (example) | no |
| School Uniform Grant | Criteria "similar to" free school meals; £42.90 primary, £61.20 or £67.20 post-primary, PE £26.40 (year not stated) | nd/school-uniform-and-uniform-grants | yes |
| EMA (NI) | 16-19, £30/week plus bonuses; household income up to £20,500 (one child) or £22,500 | nd/education-maintenance-allowance-explained | yes |
| Further Education Grant and FE transport | Generally 19+ for the grant; transport under 19, over 3 miles | https://www.eani.org.uk/fegrants | no |
| Maintenance Grant / Special Support Grant | Full-time HE; grant up to £3,569, partial up to £41,065 income | nd/student-loans | no |
| Parents' Learning Allowance, Adult Dependants' Grant | Full-time students with dependants | https://www.studentfinanceni.co.uk/media/3klfo5ev/sfni_dependants_grants_guide_2627_o.pdf | no |
| Half Fare SmartPass | PIP mobility, partially sighted, or driving licence refused on medical grounds | nd/half-fare-smartpass-personal-independence-payment-pip | no |
| War Disablement SmartPass | War disablement pensioners | nd/war-disablement-smartpass | no |
| Statement of SEN (replaces EHCP) | Parent can request statutory assessment from the Education Authority; appeal to tribunal | https://send.eani.org.uk/statutory-assessment/statement-sen | no |
| Child Funeral Fund | Child under 18 or stillbirth after 24 weeks; not means tested; £3,441 | nd/child-funeral-fund | yes |

Also add NIHE Discretionary Housing Payments as NI rent-shortfall advice (nd/universal-credit-payments-housing, yes).

## 2. The 76 catalogue entries
**Same rules (22), mostly needing NI body and links.** Checked this session: tax_free_childcare, healthy_start, winter_fuel_payment (search summary says same rules as England and Wales), cold_weather_payment (£25), motability_scheme (search). The rest rest on assumed parity or UK-wide law and still need a nidirect check: pension_credit, attendance_allowance, carers_allowance, carers_credit, child_benefit, marriage_allowance, pip, dla_child, flight_compensation_uk261, bereavement_support_payment, maternity_allowance, social_tariff_broadband (provider availability), ni_voluntary_contributions, sure_start_maternity_grant, support_mortgage_interest, vehicle_excise_duty_exemption, section_75_claim.

**Different rules (16):**
- universal_credit: NI rent limits, bedroom tax mitigation, rates help claimed separately.
- free_school_meals: UC net earnings up to £15,900; no universal infant route on the nidirect page (yes).
- free_nhs_prescriptions: free for everyone (yes).
- free_nhs_dental, free_nhs_sight_tests, nhs_optical_vouchers, nhs_low_income_scheme: NI groups; HC1 goes to a Jobs and Benefits office (yes).
- nhs_travel_costs: Hospital Travel Costs Scheme (no).
- concessionary_bus_travel: free from 60; 65+ gets all-Ireland travel (yes).
- student_maintenance_loan: 2026/27 maximum £6,471 at home, £8,352 away, higher in London (no).
- childcare_grant_students: up to £148.75/week for one child, £255 for two or more (no).
- housing_benefit_legacy: NIHE, includes rate relief.
- blue_badge: NI application and criteria (no).
- court_fee_remission: NI Courts exemption/remission, form ER1; thresholds are in guidance I did not read (https://www.justice-ni.gov.uk/articles/court-fees-justice, general page yes).
- funeral_expenses_payment: NI claim route (no).
- delay_repay: NI Railways pays in vouchers (no; no clean official page retrieved).

**Do not apply (14):** council_tax_support_working_age, council_tax_reduction_full, council_tax_single_person_discount, council_tax_disability_reduction (NI has rates: use the rates reliefs above); ehcp_assessment (Statement); warm_home_discount (not available in NI per GOV.UK, search); eco_home_insulation (GB scheme, my knowledge, not verified); watersure (no domestic water charging, my knowledge, not verified); prescription_prepayment_cert and maternity_exemption_cert (prescriptions are free; pregnancy dental help belongs in the dental entry); free_childcare_15hrs_universal, free_childcare_15hrs_disadvantaged, free_childcare_30hrs; 16_19_bursary (EMA).

**Wales and Scotland (24):** none apply.

## 3. Obstacles (none blocks it)
- **Private rent limits: data exists.** https://www.nihe.gov.uk/current-LHA-rent-levels (fetched) gives 2026/27 weekly rates for 8 areas, frozen at 2025/26, with a BT outcode list: Belfast BT1-16; Lough Neagh Upper BT29, 36-46, 80; Lough Neagh Lower BT25, 62-67, 69-71; North BT51-57; North West BT47-49, 82; South BT32, 34, 35, 60, 61, 68; South East BT17-24, 26-28, 30, 31, 33; South West BT74-79, 81, 92-94. No lookup tool or download, so it is a small hand-built table.
- **Social rent:** the 14%/25% size reduction is normally offset by mitigation, so the spare-bedroom note in `total-rules.ts` would be wrong for NI.
- **Rates values:** percentages are easy. A pound figure needs the person's rates bill (ask for it, or source Land & Property Services valuation and district rate data, which I did not check). Rate Rebate and HB rate relief amounts need their own calculation or a "value not estimated" result.
- **Time limits:** heating oil closes 31 March 2027; Affordable Warmth is due to be succeeded; mitigations run to March 2028.
- **Thin sources:** Sure Start is ward-based; the pre-school page is dated; uniform grant amounts have no year. The nidirect vehicle-tax-exemption and `uniform-grants` URLs I guessed returned 404, and the winter fuel "who qualifies" page returned 403.
- **Optional:** deprivation weighting would need NI's own measure (NIMDM; `specs/deprivation-eligibility.md:145`). I did not check whether the PolicyEngine service handles NI.

## 4. What a BT postcode sees today (from code reading; not run)
Paths are under `D:/Visual Studio Code Projects/checkmybenefits/.claude/worktrees/release-1.1/`.
- `src/services/postcodes.ts:82-87` maps the lookup to `northern_ireland`.
- `src/components/bundle/BundleView.tsx:49-53` shows a warning on results: coverage is England, Wales and Scotland, some benefits may differ, some NI support is missing. It is skipped on the empty-results screen (lines 23-36).
- `src/engine/bundle-builder.ts:81-85` filters only on `available_in`.
- **Wrongly hidden:** cold_weather_payment (`src/data/entitlements.json:1013`) and funeral_expenses_payment (`:1127`) are limited to England and Wales, yet NI has both.
- **Wrongly offered if the rules match:** pension-age council tax reduction, single person discount, disability band reduction, Warm Home Discount, ECO4 and WaterSure have no nation limit (e.g. `eligibility-rules.ts:217-263, 646-662, 725-738` in `src/engine/`). The prescription prepayment certificate explicitly includes NI (`entitlements.json:936`), so someone may be nudged to pay for free prescriptions. The maternity exemption certificate is also unrestricted in the data.
- **Wrong rules:** prescriptions fall through to England's test (`src/engine/eligibility-rules.ts:366-386`); school meals use England's branch including universal infant meals (`src/engine/school-meals.ts:18-38`); bus travel starts at State Pension age, missing NI's 60+ (`eligibility-rules.ts:664-678`); the student loan entry carries England's range.
- **Correctly excluded:** working-age council tax support, EHCP, the three England childcare entries, 16-19 bursary, student childcare grant (`eligibility-rules.ts:571`), and Wales/Scotland entries.
- **Rent:** private renters are not asked their rent (`src/engine/follow-ups.ts:74-75`); the UC line says NI private rent limits are not included if rent is known (`src/engine/total-rules.ts:46-51`); there is no rent-shortfall advice (`src/engine/rent-advice.ts:53-54`).
- **Failed postcode lookup:** defaults to England with no warning (`src/hooks/useConversation.ts:46,56`; `src/engine/turn.ts:300`).
- `README.md:467` states NI is not yet covered.

**Suggested first step:** fix the two wrongly hidden payments and suppress the GB-only entries (the prepayment certificate first), before adding the new schemes.
