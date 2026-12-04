# Positioning: what to say we are for (4 December 2026)

## The claim we tested

"No other service focuses on showing the cascade of benefits."

**It does not hold.** Do not publish "only", "unique", "first" or "no one else".

| Service | What it says it does | How sure |
|---|---|---|
| [SortedUK Opportunity Engine](https://sorteduk.uk/opportunity-engine) (beta, free) | Ten questions, ranks your top five priorities and shows what each unlocks. Has a separate [map of what gateway benefits unlock](https://sorteduk.uk/opportunity-graph) | Read on its pages |
| [Inbest](https://inbest.ai/making-it-easier-for-people-to-apply-for-their-benefits/) (sold to organisations; built the MoneyHelper calculator with it) | A shorter list of what is still to claim and the order to claim it in. Calculates passported benefits | The wording read on its site; MoneyHelper itself not seen |
| [Policy in Practice](https://policyinpractice.co.uk/better-off-calculator/), [entitledto](https://www.entitledto.co.uk/help/passported-benefits), [Citizens Advice](https://www.citizensadvice.org.uk/benefits/universal-credit/before-you-apply/extra-money-and-help-if-you-get-universal-credit/) | Lists of passported help. No claiming order seen | Reported by a research agent |
| [EHCP Ready](https://ehcpready.co.uk/child-dla-what-else-entitled/), [Silverwings](https://silverwingsbenefits.com/blog/one-award-can-unlock-another-the-benefits-cascade) | Narrow or paid guides built on the same idea | Reported by a research agent |
| [BenefitFinder UK](https://benefitfinderuk.org/), [Lightning Reach](https://www.lightningreach.org/), [MissingBenefit](https://missingbenefit.com/) | AI check, grant portal, experimental calculator. No unlocking or order seen on their front pages | Reported by a research agent |

**Not done:** nobody ran any of these with a made-up household, so what their results
pages really show is unknown. The search was US-based and not exhaustive, and
Scottish, Welsh and Northern Ireland tools were barely covered. The February
comparison in `research-landscape.md` is out of date.

## What is still true of us

No single feature is ours alone. The combination, as far as we saw, is:

1. Say what is happening in your own words
2. Be told what to claim first, and what it can open up
3. Across all four nations, 326 entitlements
4. Free, no sign-up, nothing stored

Before saying we differ from SortedUK on any of these, run its engine by hand.

## What the product really does

`src/engine/result-view.ts` puts up to three claims first: benefits that open
other help, then new regular money, surest and largest first. Results say
"Claiming this first helps you qualify for ..." and "Opens once you get ...".
51 links run from 12 benefits (Universal Credit 13, Pension Credit 12).
It is not a complete dated plan, so the page should not promise one.

## Why lead with it

DWP research on [Pension Credit journeys](https://www.gov.uk/government/publications/pension-credit-journeys/pension-credit-journeys-a-report-by-verian)
(Verian, 2026) quotes a recipient aged over 75: "I didn't even know you could get
all these other benefits." The same research is reported to find that the term
"passported benefits" did not land well, so use plain verbs.

## Proposed wording

**Headline (recommended):** Find out what to claim first, and what it opens up

**Under it:** One claim can lead to more help. Tell us what's going on, in your own
words, and we'll show you where to start.

**Other headlines:** "One claim can lead to more. See where to start." /
"Tell us what's changed. We'll show you what to claim first."

**How it works**

1. **Tell us what's going on.** In your own words, or pick a common life event.
2. **We check 326 entitlements.** Rules based on official criteria decide what you may be able to claim.
3. **See where to start.** What to claim first, and what each claim can open up.

**One example on the home page:** Pension Credit can also open up help with council
tax, NHS dental treatment and energy bills.

**About panel, "How it works":** An AI model helps us understand what you type. Rules
written in code, based on published criteria, decide what you may be able to claim.
(Today it says the AI does the checking, which is wrong.)

**About panel, "Limitations":** replace "Results will contain errors" with "Results
can be wrong, because benefit rules are complicated and ours are simplified".

## Claims to avoid

- "Unlocks automatically": many need their own application
- "Always claim this first": some claims can lower another person's benefits, and
  some should be made side by side so backdating is not lost
- Adding up unclaimed-money estimates that overlap
