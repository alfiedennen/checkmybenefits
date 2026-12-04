# Keeping Check My Benefits current

The rule: **machines read the official pages, a person approves what changes, and
merging to `main` publishes it.** Nothing a job finds reaches the site without a
pull request that someone merges.

One exception to "machines read": [some sites refuse GitHub](#sites-that-refuse-github)
and are read by running the same scripts from home, once a month.

## What runs by itself

| When (UTC) | Workflow | What it reads | What you get |
|---|---|---|---|
| Daily 09:00 | `check-dwp-feed.yml` | The year our rates are labelled for | Starts the rates update if a new tax year has begun |
| Monday 08:00 | `update-rates.yml` | The benefit rate pages, every figure in `scripts/rate-sources.json` (each with its page and pattern), and the three Local Housing Allowance spreadsheets | A pull request on `automation/update-benefit-rates` if anything changed; a failed run if anything needs you |
| Tuesday 07:00 | `check-pages.yml` | Every page the catalogue rests on, help line numbers, the public funds list, next year's address for pages named for a year, and every review date that has arrived | One issue, "Catalogue pages to re-check", kept up to date |
| Wednesday 04:30 | `republish.yml` | `main`, through `deploy.yml` | The site published again if it builds and passes its tests, so "Last updated and tested" stays within about a week. A failed deploy run if not |
| Sunday 22:00 | `eval.yml` | Single messages, whole conversations and a comparison with MissingBenefit, against the real model | A failed run if the model or the app has got worse |
| Weekly | Dependabot | npm packages (site and chat function) and GitHub Actions | Pull requests, small updates grouped into one |
| Every pull request | `ci.yml` | The branch | Build, chat function build and all tests |
| Every merge to `main` | `deploy.yml` | `main` | Build and tests, then publish. If the checks after publishing fail, the previous home page is put back |

The site shows "Last updated and tested" with the day it was last published. If
that day is much more than a week old, publishing has stopped: look for a failed
`republish.yml` or `deploy.yml` run.

### Being told about the weekly republish

| Route | Sends | Depends on |
|---|---|---|
| Email from AWS | Each week's result, and daily once it is 8 days since the job ran | The `checkmybenefits-cost-alerts` topic, as the spend alerts do |
| Comment on the "Weekly republish reports" issue | The same | Email for mentions being on in your GitHub notification settings |
| Telegram | The same, from a scheduled task on the home PC | That PC being on. It is the only one that still works if GitHub stops running schedules altogether |

The first two are `notify.yml`. The third lives on the PC, not in this repository;
it reads GitHub's public record of the runs.

The site also says so itself: from 6 April until the new year's rates are merged,
the results carry a note that the figures are last year's.

GitHub stops scheduled workflows after 60 days without activity in a repository;
the Monday job switches them back on each time it runs. GitHub emails about a
failed scheduled run only if Actions notifications are on in your account settings.

## What it asks of you

### Most weeks

1. If there is a **rates pull request**, read it and merge it.
2. Look at the **"Catalogue pages to re-check" issue**.
3. Look at any **failed run** and any **Dependabot pull request** (merge it if its checks pass).

### Reading a rates pull request

The description lists every change with a link to the page it was read from.
The job **rewrites its branch** each time it runs, so anything you commit there is
lost at the next run. Merge soon after editing it, or make your correction in a
pull request of your own after merging.

- **Check a few against their pages**, and every one marked "the first of N figures
  the pattern fits": the others are listed so you can see the right one was taken.
- **Left out as too big a change**: more than 15% is not taken. Open the page. If
  it is right, set the figure by hand. If it is the wrong row,
  fix the pattern in `scripts/rate-sources.json`.
- **Expected values not found**: the old figure is still in use. The page has been
  reworded or replaced. Fix the pattern or address, then check with
  `npx tsx scripts/verify-sources.ts`.
- **Tests failing** (it says so in the title): a test expects something the new
  figures changed. Find out which is wrong before merging.
- **Rent limits**: nothing is written if an area has appeared, vanished or moved
  by more than 40% up or 15% down. The description says which. A new or renamed
  area also needs `src/data/rent-areas.json`, which maps postcodes to areas.

Closing the pull request does not stick: while the pages still differ, the next
run proposes it again.

### Working through the page check

For each line in the issue, open the page, compare it with the entry in
`src/data/entitlements.json`, and correct the entry if need be. Then record that
you have read it, and commit `scripts/page-checks.json` with any corrections:

```bash
NODE_OPTIONS=--max-http-header-size=65536 npx tsx scripts/check-pages.ts --accept <url> <url>
```

In PowerShell:

```powershell
$env:NODE_OPTIONS='--max-http-header-size=65536'; npx tsx scripts/check-pages.ts --accept <url> <url>
```

| Heading in the issue | What to do |
|---|---|
| Pages that could not be read | Open it yourself. Moved: update the address. Gone: the scheme may have ended |
| Pages that have changed | Compare, correct, accept |
| Pages with a newer year now published | Point the entry or figure at the new address once the new year applies |
| Entries closing | Remove the entry once its date has passed (it stops showing by itself) |
| Entries and figures due for review | Check it, then move its `review_by` on |
| Help line numbers | Correct `src/data/helplines.json` |

Items beginning `by hand:` come from `scripts/hand-checks.json`: the figures,
estimates and data files that no job can read. Correct what needs it and move
`review_by` on.

### Sites that refuse GitHub

Transport for London, Ofcom, NHS inform, the Northern Ireland Housing Executive,
the Student Awards Agency Scotland, Shout and Advice NI answer GitHub's machines
with "403 refused" (tried from Linux and macOS in December 2026), while giving the
same scripts their pages from a home connection. On GitHub the jobs list what they
could not read there under **Not read here**, without failing. That is 43 figures,
40 of them Northern Ireland rent limits, and 23 pages.

Once a month the weekly issue raises `by hand: sites_refusing_github`. From a home
connection, on an up to date `main`:

```powershell
$env:NODE_OPTIONS='--max-http-header-size=65536'
```
```powershell
npx tsx scripts/update-rates.ts
```
```powershell
npx tsx scripts/check-pages.ts
```

The first rewrites `src/data/benefit-rates.json` if a figure moved. The second
prints what changed; correct and `--accept` as above. Propose any changes as a
pull request, with `review_by` moved on in `scripts/hand-checks.json`. From home
nothing is excused: a refusal there is reported as a fault.

The list is `scripts/refused-sites.ts`. Only a "403" from a listed site on GitHub
is excused, so a page that moves or rewords is still reported. To have a site read
by GitHub again, take it off the list.

## The year ahead

Dates as they stood on 3 December 2026. The weekly issue raises each one when it
arrives, so this is for planning, not for remembering.

| Month | What happens |
|---|---|
| November to March | Next year's rates, charges and rent limits are published. Nothing to do until they apply; the page check lists new year-named pages as they appear |
| January, February 2027 | A few winter and loan entries fall due, including the Warm Home Discount (call-in date 26 February) |
| March 2027 | Student finance for the new academic year (13 entries, 17 Welsh figures). Six entries close on 31 March. Deprivation index check |
| **April 2027** | The busy month: see below |
| June 2027 | Postgraduate and teaching schemes. Yearly check of the chat model, domain and privacy notice |
| July, August 2027 | School-year entries (uniform, travel, bursaries). One scheme closes 31 July |
| Autumn 2027 | New winter schemes. Their pages change, and the page check says which |
| December 2027 | State Pension age check |

### April

1. From 6 April the daily check starts the rates update, and the site shows its
   "last year's figures" note.
2. GOV.UK pages change on different days. Start the update again as they do
   (`gh workflow run update-rates.yml`); it updates the same pull request.
3. The year label moves on once at least 4 of the main DWP benefits have changed
   since 1 February, in one pull request or in several merged one after another,
   so a single early change cannot relabel the rest.
4. Review and merge the pull request, rent limits included. If it moves the label
   while some benefits that normally rise have not changed, it names them at the
   top and the run is marked failed: check those pages before merging. If every
   page is up to date and the label still has not moved, set `tax_year` and
   `core_rates_updated` in `src/data/benefit-rates.json` by hand in a pull request.
5. Work through the "newer year" and "due for review" lines, then the `by hand:`
   items (due 30 April).

This was rehearsed in December 2026 by raising every uprated money figure and
every rent limit by about 3%: all tests passed. A change to a **frozen threshold**
(the Personal Allowance, the higher-rate threshold, the savings limit) is
different: `tests/engine/typed-figures.test.ts` fails on purpose, because the
income bands are named after those figures and the questions quote them.

## When something goes wrong

| What you see | What it means and what to do |
|---|---|
| Rates run failed, pull request open | Read its description: something was unread or left out, a test fails, or the year label is moving while a yearly benefit has not changed |
| "the site sent a block page" or a 403 | Try the address from your own computer. If it works there and keeps failing on GitHub, add the site to `scripts/refused-sites.ts` (see above) |
| A page unread one week and readable the next | The site was busy or challenged that run (mygov.scot and uregni.gov.uk have both done it). Act only if it persists |
| "the pattern fits X and Y" | The page now shows two figures. Tighten the pattern |
| Deploy failed | The previous page was put back if publishing had happened. Fix and merge again. If it was the weekly republish, run `gh workflow run republish.yml` once to see whether it repeats |
| The site is wrong after a good deploy | Press **Revert** on the pull request and merge the revert. That redeploys the previous version. `main` asks for an approving review, so merge your own with `gh pr merge --merge --admin` or the administrator tick box |
| Eval run failed | Download its results file. One or two conversations failing is usually the model varying; the same ones twice is a real fault |
| Spend cap email | The model has reached its daily limit; the app carries on without it. See "Limits on the chat service" in `README.md` |
| Lambda error or invocation alarm | Look at the CloudWatch logs for `checkmybenefits-chat` |

To check the spend limit still works, use `npm run rehearse:spend-cap`. Never
fill the real total: that turns real visitors away.

`terraform apply` is never run by a workflow. Changes under `infrastructure/`
need a plan saved and applied by hand.

## Adding things so that they stay current

- **A figure**: put it in `src/data/benefit-rates.json` and give it a page and
  pattern in `scripts/rate-sources.json`. If no page states it, list it in
  `scripts/hand-checks.json`. Tests fail otherwise.
- **A figure in wording**: write `{rate:path}` in `short_description`. A typed
  pound figure fails the tests.
- **A limit in a rule**: add it to `src/engine/limits.ts`.
- **A page named for a year** (`...-2027-to-2028`): give the source a `review_by`.
- **Wording that names a year**: give the entry a `review_by` or `available_until`.
- **A question**: the build fails until the weekly eval's scripted person
  (`tests/nova-eval/simulated-user.ts`) can answer a new core question, and
  `tests/engine/eval-harness.test.ts` fails if a scripted conversation no longer
  reaches results.

## What is not automated

| Thing | How it is caught |
|---|---|
| Whether an entry's wording is still true | Page fingerprints say a page changed, not what it means |
| Value estimates and ranges | Yearly, `scripts/hand-checks.json` |
| New eligibility rules, new schemes, new entries | Nobody is told about a scheme that has no entry yet. Worth a look at each Budget and each April |
| Pages drawn by JavaScript (the Transport for London photocard pages) | Almost no words reach the check, so changes there go unnoticed. Their review dates and your own eye are the backstop |
| Postcode to rent area boundaries, deprivation indices | Yearly, `scripts/hand-checks.json` |
| The chat model being retired by AWS | Yearly check, and the weekly eval would fail |
| Dependency updates | Dependabot proposes; you merge |
| Anything on a site that refuses GitHub | Read from home once a month; the weekly issue asks |
| Domain renewal, AWS bill | Your registrar and AWS Budgets |

## Cost

The jobs run on GitHub's standard machines, which are free for a public
repository. The weekly eval calls the model. Measured in December 2026, its
whole conversations used about 100,000 tokens of Nova Lite: pennies a week.
