# Release 1.1: shipping it

Most of 1.1 has already been merged and is live. The last piece is the upkeep
work: figures and rent limits that keep themselves current, review dates on what
cannot, checks on every pull request, and the plan in [`upkeep.md`](upkeep.md).

## Where the definition of done stands

| Area ([agreed bar](release-1.1-done.md)) | State |
|---|---|
| Rent estimate and student rules | Live |
| Trustworthy results | Made-up people walked in code and on screen; faults fixed. Live |
| Chat accuracy | 99.7% of facts found on the 49 test messages. The rules were tuned on those messages, so new wording will do worse |
| Full coverage | 329 entries across the four nations; held items and reasons in `coverage/` |
| Known wording and logic problems | Fixed or confirmed gone (`release-1.1-failures.md`) |
| Safe to be public | Live, and checked on 3 December: gateway throttle set, chat function capped at 10 copies, spend and error alarms quiet, alert email confirmed |
| Keeps itself current | Built and tested; the rates and page scripts tried on a GitHub runner. Seven sites refuse it and are read from home. **The jobs themselves are proved only when each has run once on `main` after this merge** |

## To ship

1. Read the pull request and check that its checks pass.
2. Merge it. That deploys. **No Terraform is needed** (the only change under
   `infrastructure/` is comments).
3. Watch the "Deploy to AWS" run. It checks the site and the chat function itself,
   and puts the previous home page back if they fail.
4. Open the site and run one conversation through to results.
5. Run each job once on `main` and read what it says:

   ```powershell
   gh workflow run check-dwp-feed.yml
   ```
   ```powershell
   gh workflow run update-rates.yml
   ```
   ```powershell
   gh workflow run check-pages.yml
   ```
   ```powershell
   gh workflow run eval.yml
   ```

   Expect: the feed check does nothing; the rates update finds nothing to change
   and passes, naming 43 figures it does not read there; the page check updates or
   closes its issue; the eval passes.
6. When those have run, tag the release:

   ```powershell
   gh release create v1.1 --target main --title "Check My Benefits 1.1" --notes-file docs/release-notes-1.1.md
   ```

## What a visitor may notice

Mostly nothing. A few figures and lines were wrong or out of date and are now
read from their pages:

- NHS optical vouchers: £42.40 to £233.56 (was £39 to £215)
- Help with court fees: the lower savings limit is £4,250 (was £4,000)
- Voluntary National Insurance: the pay at which a year counts is £6,708 (was
  £7,000)
- Winter Heating Payment (Scotland): no longer described as replacing part of the
  Winter Fuel Payment

## If something is wrong

Press **Revert** on the pull request and merge the revert; that deploys the
previous version. `main` asks for an approving review, so merging your own revert
needs the administrator tick box (or `gh pr merge --merge --admin`). Nothing in
this change alters stored data or infrastructure.

## Known gaps, accepted for 1.1 unless you say otherwise

- **Seven sites refuse GitHub**, so 43 figures (40 of them Northern Ireland rent
  limits) and 23 watched pages are [read from home](upkeep.md#sites-that-refuse-github)
  once a month, when the weekly issue asks. This is the one part of re-reading
  that is not automatic. A scheduled task on a home computer could run it.
- **No one using assistive technology has tried it**, and no real screen reader
  has been used. There is no undo for "I already get this".
- **The privacy notice has not had a legal read.** Whether Amazon's model
  invocation logging is off rests on Amazon's default; the account used for this
  work cannot read the setting.
- **Analytics**: confirm page counts still arrive in Simple Analytics, since the
  site's content rules name its addresses.
- **The main script is large** (the deprivation lookup loads for everyone).
- **Tidying**: some unused code (the PolicyEngine client, `usePostcode`, two
  formatting helpers) and a few small rule helpers defined more than once, one of
  them slightly differently (`ownBills`).
- **Transport for London photocard pages** are drawn by JavaScript, so the page
  check sees almost none of their words.
- **Old Dependabot pull requests** (opened against the earlier code) can be
  closed; it will raise fresh ones, now checked automatically.
- **Test people are made up.** No member of the public has used it yet and said
  whether the results were right.
