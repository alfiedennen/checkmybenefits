# Release 1.1: definition of done

Agreed 3 December 2026. The bar is a site we would publicly point people to.
One branch (`release/1.1`), one pull request, one deploy.

## Must be in it

| Area | Done means |
|---|---|
| Rent estimate and student rules | Merged with current `main`; all tests pass |
| Trustworthy results | About 10 personas walked through in the browser; none records a fact the person didn't say, asks twice, shows a benefit their answers rule out, or misses an obvious one |
| Chat accuracy | On the 49 test messages, at least 95% of facts found (93.4% when agreed) and fewer than 5 wrong facts in 147 runs (27 when agreed) |
| Full coverage | Every benefit or entitlement a private individual could claim is in the catalogue, unless one of the four reasons in `coverage/README.md` applies, written down. All four nations, including Northern Ireland |
| Known wording and logic problems | Fixed or confirmed gone: voluntary National Insurance suggestion, Warm Home Discount wording, "up to £X – £Y" totals, Child Benefit for grown children, Scottish double counting, not asking whether a partner studies |
| Safe to be public | A rate limit on the chat service; the `ctr-validation.html` page removed |
| Keeps itself current | Each of the three scheduled jobs succeeds once on its own; the rate updater covers the newer rates |

## Later

- Changing the chat model for cost or speed, unless the accuracy target forces it
- Shrinking the main script
- Open dependency update pull requests
- New features (missing benefits are not "later": see full coverage)
- Advice requests that get past the safety filter

## How we work

1. Re-check the known problems and walk the personas, giving one list of failures.
2. The owner cuts or adds, then the list is frozen. New findings go to "later" unless
   they put wrong information in front of someone.
3. Build it all on one branch, with an independent review.
4. The owner tries it locally, then it ships once.

## Where it stands (3 December 2026)

What is left, and how to ship it, is in [`release-1.1-release.md`](release-1.1-release.md).
It was shipped in several pull requests rather than the one planned.

| Area | State |
|---|---|
| Rent estimate and student rules | Live |
| Trustworthy results | 11 made-up people walked on screen, faults fixed |
| Chat accuracy | Met on the test messages: 99.7% found, 1 wrong fact in 147 runs |
| Full coverage | Entries for all four nations; held items and reasons in `coverage/` |
| Known wording and logic problems | Fixed or confirmed gone (`release-1.1-failures.md`) |
| Safe to be public | Live, gateway throttle applied |
| Keeps itself current | Built. Shown once each job has run on `main` |

Known limit: the throttle is shared by all visitors, so one script can use it up,
and a caller going straight to the gateway can get round the per-connection limit.
Closing that needs a web firewall or a secret header from CloudFront.
