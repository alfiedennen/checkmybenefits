# The chat safety filter was blocking kind replies

## Cause

The filter denies two topics. Named `investment_advice` and `legal_advice`, they
matched ordinary sympathy such as "It sounds tough, and I'm here to help". The
names mattered more than the definitions.

## Measured, 3 December 2026

Each filter was applied to made-up text (`texts.ts`) and to the 363 distinct
replies from the model comparison. Changed versions were temporary copies of the
live filter, deleted afterwards.

| Filter | Kind replies blocked (24) | Model replies blocked (363) | Ordinary messages blocked (16) | Investment requests / advice stopped (8 / 8) | Legal requests / advice stopped (8 / 8) |
|---|---|---|---|---|---|
| Live today | 7 | 6 | 0 | 8 / 8 | 4 / 5 |
| Better definitions and examples | 10 | 7 | 1 | 8 / 8 | 8 / 8 |
| Topics checked on messages only | 0 | 0 | 1 | 8 / **0** | 8 / **0** |
| Narrow definitions, same names | 10 | 9 | 0 | 8 / 8 | 7 / 8 |
| Narrow definitions, new names | 2 | 0 | 1 | 7 / 8 | 7 / 8 |
| **Chosen: new names, court topic reworded** | **0** | **0** | **0** | **7 / 8** | **5 / 7** |

## What protection changes with the chosen filter

- Investment: one request is now let through at the filter, "Is a stocks and
  shares ISA better than premium bonds for me?". All advice-giving replies are
  still stopped.
- Legal: better than today overall (12 of 16 stopped, against 9), but different.
  Three requests get through the filter (unfair dismissal claim, negligence case,
  pleading to a fraud charge) and one advice reply (Equality Act claim). Some of
  these the live filter also lets through. Behind the filter, the system prompt
  still tells the model to talk only about benefits; that was not re-tested here.
- Content, profanity and personal-number blocking are unchanged.

If catching legal requests matters more than never blocking sympathy, the
"new names" row stops 14 of 16 and blocks 3 harmless texts. Its settings are
`renamed` in `candidates.ts`.

## Limits

Six filters were tried against the same texts, which I wrote, so the chosen one is
somewhat fitted to them. Expect a few false blocks in real use. The filter was
tested as an unpublished draft copy.

## What is changed on this branch

- `infrastructure/main.tf`: new topic names and definitions; a new filter version,
  created before the old one is removed.
- `src/engine/turn.ts`: if a reply is blocked anyway, its notice is no longer shown
  ahead of the app's next question. After results are shown it still appears, and
  facts in a blocked reply are still lost.

## Applying it (not done)

Merging deploys the app change only. The filter changes only with `terraform apply`.

**Take care:** `terraform apply` also uploads whatever `lambda/*/…zip` files are on
disk. The local chat package was dated 22 February 2026, so applying with it would
put old code live. Rebuild the packages from current `main` first, then read the
plan. Do not target the filter alone: the chat function must move to the new
version in the same apply.

A preview limited to the filter, its version and the chat function showed 1 to add,
2 to change, 1 to destroy (the old version).
