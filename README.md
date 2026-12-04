# Check My Benefits

A conversational web app that helps UK citizens discover what benefits and support they're entitled to. Describe your situation in plain English, answer a few questions, and get a prioritised bundle of entitlements — including what to claim first and what it unlocks.

**Live:** [checkmybenefits.uk](https://checkmybenefits.uk)

**Status:** V1.1 (in preparation) — a catalogue covering England, Wales, Scotland and Northern Ireland, with deterministic eligibility rules, council-specific Council Tax figures via the MissingBenefit MCP server, benefit rates and source pages re-read on a schedule, and Bedrock Guardrails for content safety.

## What It Does

Most people don't know what they're entitled to. Government websites list hundreds of benefits but don't tell you which ones apply to *your* situation, or that claiming one benefit can unlock three others. Check My Benefits fixes this.

**The conversation:**
1. You describe what's happening — "My mum can't cope on her own anymore" or "I've just lost my job"
2. It asks the follow-up questions the eligibility rules need (household, work, income, housing, postcode), skipping anything it already knows
3. It produces a personalised entitlement bundle

**The results show:**
- **Do these first** — up to three things to claim first, starting with gateways (e.g., Pension Credit)
- **Everything we found**, grouped by topic, each marked Likely, Worth checking or Closing soon. Entries that open through another benefit say "Opens once you get ..." (e.g., Council Tax Reduction, free prescriptions)
- **Conflicts** — mutually exclusive benefits with a recommendation on which is worth more
- **What we used** — the facts the results rest on, each with a way to change or remove it
- **Total estimated value** of new regular help, as a range per year

The engine groups the bundle into gateway, cascaded and independent entitlements and also builds a week-by-week action plan (`EntitlementBundle` in `src/types/entitlements.ts`); the page does not currently show the action plan.

The gateway cascade — what to claim first, and what it can open up — is what the site leads with. Others work on the same idea; see [`docs/positioning.md`](docs/positioning.md).

## Situations Covered

Any life situation is supported. The engine evaluates the whole catalogue (government departments, the NHS, councils and the Welsh, Scottish and Northern Ireland schemes) based on the user's data. Common situations include:

| Situation | Example trigger | Key entitlements |
|-----------|----------------|-----------------|
| Ageing parent | "My mum can't cope" | Attendance Allowance, Pension Credit, Carer's Allowance, Council Tax Reduction |
| New baby | "We're expecting a baby" | Child Benefit, Maternity Allowance, Healthy Start, Tax-Free Childcare |
| Child struggling at school | "My child has ADHD" | DLA (Child), EHCP Assessment, Free School Meals |
| Lost job | "I've been made redundant" | Universal Credit, Council Tax Support, Social Tariff Broadband, Warm Home Discount |
| Health condition / disability | "I have MS and can't work" | PIP, Free NHS Prescriptions, Blue Badge, Motability, VED Exemption, UC |
| Bereavement | "My husband died" | Bereavement Support Payment, Funeral Expenses Payment, UC |
| Separation | "Going through a divorce" | UC, Council Tax Support, Free School Meals |

Multiple situations can overlap — a combined bundle is produced across all.

## Architecture

```
User message
  │
  ▼
┌─────────────────────────────┐
│  Code-based reading         │  Regex/keyword extraction (message-extractor.ts) and a
│  (engine/turn.ts)           │  reader for each question's reply (engine/questions.ts).
│                             │  Short answers stop here, with no model call
└─────────────┬───────────────┘
              │ free text
              ▼
┌─────────────────────────────┐
│  Amazon Nova Lite (Bedrock) │  Situation classification and structured data extraction
│  + Bedrock Guardrails       │  from natural language. What it returns is checked against
│                             │  the person's own words before it is used
└─────────────┬───────────────┘
              │
              ▼
┌─────────────────────────────┐
│  Question planner           │  Asks the next fact an eligibility rule needs, or
│  (engine/questions.ts)      │  builds the results when nothing is left to ask
└─────────────┬───────────────┘
              │
              ▼
┌─────────────────────────────┐
│  Entitlement engine         │  Deterministic eligibility rules, value estimation,
│  (bundle-builder.ts)        │  cascade resolution, conflict resolution, action plan
└─────────────────────────────┘
```

### Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 19 SPA, mobile-first. Conversations and results are never stored |
| AI | Amazon Nova Lite via AWS Bedrock Converse API |
| CTR enrichment | MissingBenefit MCP server — precise council-specific Council Tax Reduction values |
| Content safety | Bedrock Guardrails (content filters, PII blocking, topic denial) |
| Data | Static JSON entitlement model + GOV.UK benefit rates (auto-updated) |
| Infrastructure | Terraform — S3, CloudFront, Lambda, API Gateway, Route 53 |
| CI/CD | GitHub Actions — pull request checks, deploy on merge, scheduled re-reading of rates and pages |
| Privacy | Conversations not stored, no accounts, no cookies. Visit logs kept 30 days. Notice at `/privacy` |

## Infrastructure

All infrastructure is defined in Terraform (`infrastructure/`):

```
Route 53 (DNS)
  └── CloudFront (CDN + SSL)
        ├── S3 (static site)
        └── API Gateway
              ├── /api/chat → Lambda (Bedrock Nova Lite + Guardrail)
              └── /api/ctr  → Lambda (MissingBenefit MCP proxy)

SNS Topic → Email alerts
  ├── AWS Budget ($50/month Bedrock)
  └── CloudWatch Alarm (invocation spike)
```

### Bedrock Guardrails

The chat API is protected by a Bedrock Guardrail that runs server-side, filtering input before it reaches the model and output before it reaches the user:

- **Content filters** — HATE, INSULTS, SEXUAL, VIOLENCE, MISCONDUCT (HIGH), PROMPT_ATTACK (HIGH input)
- **Denied topics** — telling someone which investments to buy or sell, and courtroom tactics (see `aws_bedrock_guardrail` in `infrastructure/main.tf` for the current wording)
- **PII blocking** — NI numbers, credit/debit card numbers, NHS numbers
- **Profanity filter** — AWS managed word list

### Limits on the chat service

The page calls the chat service without signing in, so these bound what anyone can run up:

- **$5 a day on the model** (`lambda/chat/spend.mjs`). Each request sets aside the most it could cost in a DynamoDB total before the model is called, and requests that would pass the limit get a 429. If the total can't be kept, the model isn't called. Either way the app carries on without the model, and CloudWatch emails an alert. An AWS daily budget on Bedrock is the backstop. API Gateway, Lambda and CloudFront charges are not part of this total.
- At most 10 copies of the chat function run at once.
- API Gateway throttles each route to about 2 requests a second (burst 20). AWS enforces this loosely.
- `lambda/chat/limit.mjs` allows one connection 60 requests in 10 minutes and caps the size of a request.
- **One connection can use at most a fifth of the day** (`CALLER_SHARE` in `lambda/chat/spend.mjs`), so no single caller can close the chat for everyone. Its total is kept for two days against a salted hash of its address. Past its share, the app carries on for that connection without the model.
- **The service writes the model's instructions itself.** The page sends the conversation and where it has got to (stage, the question just asked, the facts so far); `src/services/chat-instructions.ts` cuts that to plain values and builds the instructions from `system-prompt.ts`. `npm run build:chat` bundles it into the function. Instructions sent by a caller are ignored.
- **Only the site's own page is answered.** Requests naming another website as their origin are refused, there are no cross-origin headers, and both functions take only requests carrying a secret header that CloudFront adds, so the gateway's own address is no way round.
- The council tax lookup (`lambda/missing-benefit`) has the same origin checks and per-connection limit.

These are set in `infrastructure/main.tf` and applied with `terraform apply`; the deploy workflow publishes code but does not run Terraform.

To check the daily limit and its alert still work, run `npm run rehearse:spend-cap` with AWS credentials. It never touches the real total, so the service stays on: it fills a separate test total, calls the chat function directly, expects a refusal, and waits for the alarm named `checkmybenefits-daily-spend-cap-test`, whose email says it is a test. Do not fill the real total to test it: that refuses real visitors.

### Cost Monitoring

Bedrock spend is tracked with a $50/month budget and email alerts:

- **AWS Budget** — filtered to Amazon Bedrock, alerts at 50% ($25), 80% ($40), 100% ($50)
- **CloudWatch alarm** — Lambda invocation count threshold (fast-reacting proxy, since Budgets data lags 12–24hrs)
- **SNS notifications** — email alerts to the project owner

### GitHub Actions Workflows

| Workflow | Trigger | What it does |
|----------|---------|-------------|
| `ci.yml` | Every pull request | Build the site and the chat function and run all tests. No access to AWS |
| `deploy.yml` | Push to `main` | Two jobs. `build` installs, builds, tests and packages with no access to AWS. `deploy` signs in to AWS and publishes what `build` made, functions first, without installing or running anything from the repository. If the checks after publishing fail, the previous home page is put back |
| `update-rates.yml` | Weekly + on demand | Re-read benefit rates, sourced figures and rent limits; open or update a pull request if anything changed |
| `check-dwp-feed.yml` | Daily | Start the rates update if our rates are behind the current tax year |
| `check-pages.yml` | Weekly | Re-read the pages entries rest on and keep one issue listing what changed, closed or fell due, including pages with a newer year published, help line numbers, the public funds list and the things checked by hand |
| `republish.yml` | Weekly + on demand | Publish `main` again through `deploy.yml`, so the site's "last updated and tested" day stays current |
| `notify.yml` | Called by others | Tell the owner how the weekly republish went, or that it has stopped running |
| `eval.yml` | Weekly + manual | Run the single-turn and multi-turn AI evals and the MB comparison eval |

Some official sites refuse GitHub's machines, so 43 of the figures (40 of them Northern Ireland rent limits) and 23 watched pages are [read from a home connection](docs/upkeep.md#sites-that-refuse-github).

### Keeping it current

**[`docs/upkeep.md`](docs/upkeep.md) is the plan**: what runs when, what each result asks of a person, the year's calendar, what to do when something fails, and what is not automated.

In short:

1. `scripts/update-rates.ts` reads the DWP benefit rates and every figure listed with its page in `scripts/rate-sources.json`, waiting between requests as long as each site asks. Anything it cannot read, or that fits more than one figure, is reported and fails the run rather than being dropped quietly
2. A figure that moved by more than 15% is left out for a person to check (`scripts/validate-rates.ts`)
3. `scripts/update-rent-limits.ts` reads the three Local Housing Allowance spreadsheets for the tax year, and writes nothing if the areas differ or a figure moved too far
4. The tax year label moves on only once several of the yearly benefits have changed since 1 February
5. Changes arrive as a pull request on `automation/update-benefit-rates`. `main` is protected, so no job writes to it. **Merging the pull request deploys it**
6. What no job can read is listed with a review date in `scripts/hand-checks.json`, and the weekly page check raises each item when it falls due

The rates job needs the repository setting *Settings → Actions → General → Allow GitHub Actions to create and approve pull requests*.

## Getting Started

### Prerequisites

- Node.js 22 (the version CI uses)
- For production: AWS credentials with Bedrock, S3, CloudFront, Lambda access
- For CTR enrichment: `MISSING_BENEFIT_API_KEY` environment variable

### Setup

```bash
# Install dependencies
npm install

# Ensure AWS credentials are configured (for Bedrock Nova Lite)
# Uses ~/.aws/credentials or AWS_PROFILE environment variable

# Start development (app + API proxy)
npm run dev:full

# Opens at http://localhost:5173
# API proxy runs on http://localhost:3001
```

### Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Vite dev server only (port 5173) |
| `npm run dev:api` | API proxy only (port 3001) |
| `npm run dev:full` | Both dev server + API proxy |
| `npm run build` | TypeScript compile + Vite production build |
| `npm run preview` | Preview production build locally |
| `npm test` | Run unit tests (Vitest) |
| `npm run test:watch` | Watch mode tests |
| `npm run eval` | Run the single-turn AI evals (requires Bedrock) |
| `npm run eval:multi-turn` | Run the multi-turn AI evals (requires Bedrock) |
| `npm run eval:guardrail` | Run the scope and guardrail evals (requires Bedrock) |
| `npm run eval:mb-comparison` | Run MissingBenefit comparison eval (requires API key) |
| `npm run update-rates` | Manually fetch latest GOV.UK benefit rates |
| `npm run build-imd` | Rebuild tri-nation deprivation lookup (England/Wales/Scotland) |

## Project Structure

```
src/
├── App.tsx, main.tsx, App.css  # Root component, entry point (also serves /privacy), the single stylesheet
├── components/
│   ├── conversation/           # Chat UI: ConversationView, MessageBubble, TextInput,
│   │                           #   QuickReplyButtons, TickList, TypingIndicator
│   ├── bundle/                 # Results: BundleView, ResultRow, ApplyLink, ConflictCard
│   ├── disclaimers/            # PreResultsDisclaimer, StaleDataWarning, ResultsFooter
│   ├── shared/                 # Header, WelcomeHero, AboutPanel, Footer, PrivacyBanner,
│   │                           #   PrivacyNotice, RelatedContent
│   └── HelpLines.tsx           # Free advice lines
│
├── engine/                     # Deterministic engine and conversation logic
│   ├── bundle-builder.ts       # Orchestrator: eligibility → values → cascade → conflicts → plan
│   ├── eligibility-rules.ts    # checkEligibility() and RULE_MAP; the *-rules.ts files add more rule groups
│   ├── cascade-resolver.ts     # Groups entitlements by gateway dependency
│   ├── conflict-resolver.ts    # Resolves mutually exclusive entitlements
│   ├── value-estimator.ts      # Estimated annual values from benefit rates
│   ├── total-rules.ts          # What counts towards the total
│   ├── result-view.ts          # How results are grouped and ordered for the page
│   ├── turn.ts                 # One conversation turn: understand, then ask or build results
│   ├── questions.ts            # Which question to ask next, and how to read the reply
│   ├── follow-ups.ts, topics.ts, after-results.ts   # Follow-up questions, topic tick lists, answers once results show
│   ├── facts.ts                # The facts shown back to the person
│   ├── safety.ts, helplines.ts # Crisis notes and free advice lines
│   ├── private.ts              # Answers kept from the model
│   ├── critical-fields.ts      # Required-field checks, homeless defaults
│   └── state-machine.ts        # Conversation state reducer
│
├── services/
│   ├── ai.ts                   # API client + response parser (XML tag extraction)
│   ├── model-call.ts           # When to retry the chat service and when to leave it alone
│   ├── system-prompt.ts        # System prompt builder
│   ├── chat-instructions.ts    # What the chat function runs: cleans the caller's context, builds the prompt
│   ├── message-extractor.ts    # Code-based extraction (regex/keywords), with smaller reading helpers beside it
│   ├── missing-benefit.ts      # MissingBenefit MCP client (CTR enrichment)
│   ├── postcodes.ts            # postcodes.io lookup (full + outcode/partial postcodes)
│   ├── deprivation.ts          # Tri-nation deprivation decile from LSOA/data zone
│   ├── rent-areas.ts, ni-rent-areas.ts   # Rental market areas for a postcode
│   └── policyengine.ts         # PolicyEngine client (not called by anything)
│
├── hooks/
│   ├── useConversation.ts      # Main hook: state, messages, calls into the engine
│   ├── useFocusAfterTurn.ts    # Keyboard focus after a reply or results
│   └── usePostcode.ts          # Not used
│
├── types/                      # PersonData, EntitlementBundle, conversation, MissingBenefit and PolicyEngine types
├── data/                       # entitlements.json (the catalogue, dependency edges, conflicts), benefit-rates.json,
│                               #   imd-lookup.json, helplines.json, public-funds.json, rent-areas.json, rent-limits.json
└── utils/                      # Rate placeholders, focus helpers (format-currency.ts and
                                #   format-weekly-to-annual.ts are not used)

tests/
├── engine/                     # Vitest: rules, bundle builder, turn logic, rates checks, site security, accessibility
├── services/                   # Vitest: extraction, system prompt, postcodes, MissingBenefit
├── components/                 # Vitest: keyboard and screen-reader behaviour
├── nova-eval/                  # LLM evals (single-turn, multi-turn, guardrail, MB comparison, model comparison)
├── persona-walk/               # Walks made-up people through the conversation against the live chat service
└── REAL-WORLD-RUBRIC.md        # Test layer documentation

scripts/                        # Rate update, daily rates check, page check, deprivation lookup build, chat function build
                                #   (see the pipeline sections above)

infrastructure/
├── main.tf                     # All AWS resources
├── provider.tf, variables.tf, outputs.tf
└── github-actions-role/        # The role GitHub Actions signs in with (not in Terraform)

lambda/
├── chat/                       # Bedrock Converse API + Guardrail, with limit.mjs (origin and rate checks)
│                               #   and spend.mjs (daily spend limit)
├── missing-benefit/            # Proxy to the MissingBenefit MCP server for CTR calculations
└── email-forwarder/            # Forwards feedback email received by SES

.github/workflows/              # ci, deploy, republish, notify, eval, update-rates, check-dwp-feed, check-pages
docs/, specs/                   # Project notes and specifications
```

## How the Engine Works

### Conversation Flow

The app decides what to ask; the model only understands what people say.

1. The person describes their situation in their own words.
2. The model classifies it, extracts data into XML tags and acknowledges it in a sentence or two. Code-based extraction (`message-extractor.ts`) runs alongside it, and data the person's words do not support is dropped.
3. The question planner (`engine/questions.ts`) asks the next fact an eligibility rule needs, skipping anything already known. Each question has its own reader for replies; short answers do not call the model at all.
4. An unanswered question is asked once more, then dropped.
5. When nothing is left to ask, the results are built. If the model cannot be reached, the questions and results still work.

`engine/turn.ts` runs one turn and is shared by the app, the tests and the multi-turn eval.


### Entitlement Engine Pipeline

When the conversation reaches `complete`, `buildBundle()` runs:

1. **Eligibility check** — Run deterministic rules against PersonData for the catalogue (filtered by nation)
2. **CTR enrichment** — If Council Tax Reduction is eligible and a postcode is available, call the MissingBenefit MCP server for a precise council-specific calculation (silent fallback to heuristic range on failure)
3. **Value estimation** — Calculate estimated annual value using GOV.UK benefit rates (or precise MB values for CTR)
4. **Cascade resolution** — Group entitlements by their gateway (what unlocks what)
5. **Conflict resolution** — Identify mutually exclusive pairs, recommend the better option
6. **Action plan** — Generate week-by-week steps ordered by priority and dependencies

### Gateway Cascade

The cascade is the core value proposition. Example:

```
Pension Credit (GATEWAY — claim first)
  ├── Council Tax Reduction (full — automatic)
  ├── Housing Benefit (if renting)
  ├── Warm Home Discount
  ├── Free NHS Prescriptions
  ├── Free NHS Dental Treatment
  ├── Free NHS Sight Tests
  ├── NHS Travel Cost Refunds
  └── Cold Weather Payment
```

Claiming Pension Credit first can open up a good deal of further help that the person would otherwise miss. The edges are in `dependency_edges` in `src/data/entitlements.json`.

## Data Model

### entitlements.json

The master data file defines:

- **Entries** with eligibility rules, application methods, GOV.UK URLs, difficulty ratings, nation availability
- **Dependency edges** — which entitlements unlock which (gateway, strengthens, qualifies)
- **Conflict edges** — mutually exclusive pairs with resolution logic
- **Situations** with trigger phrases and primary/secondary entitlements
- **Claiming difficulty** ratings: automatic, easy, moderate, complex, adversarial

### benefit-rates.json

Current rates for all four nations, re-read weekly. A test requires every figure to be re-read automatically or listed as worked by hand (`scripts/hand-checks.json`). `rent-limits.json` holds the Local Housing Allowance rates for England, Scotland and Wales, replaced from GOV.UK each tax year.

### imd-lookup.json

LSOA/data zone to deprivation decile mappings across three nations: English IMD 2019, Welsh WIMD 2025, and Scottish SIMD 2020v2, built by `npm run build-imd`. Used to boost eligibility confidence for area-based schemes (such as Flying Start Wales).

## Testing

The project has several test layers covering both the deterministic engine and AI extraction quality. See [`tests/REAL-WORLD-RUBRIC.md`](tests/REAL-WORLD-RUBRIC.md) for why the layers exist, and [`TESTING.md`](TESTING.md) for the history of the eval design (version 0.2). Counts of tests and scenarios are not kept here: run the commands below, or read the files named.

| Layer | What it tests | Runs |
|-------|---------------|------|
| Deterministic tests (Vitest, `tests/engine`, `tests/services`, `tests/components`) | Engine, extraction, postcodes, CTR enrichment, prompt guardrails, entitlement matrix, accessibility, site security | On every pull request, in the deploy build, and by the rates update job |
| Single-turn AI evals (`tests/nova-eval/test-scenarios.ts`) | LLM extraction quality | Weekly + manual |
| Multi-turn AI evals (`tests/nova-eval/multi-turn-scenarios.ts`) | Whole conversations through the app's turn logic, with the model reading free text | Weekly + manual |
| MB comparison eval | Our engine against the MissingBenefit MCP server: agreement on entitlements. A comparison, not pass/fail | Weekly + manual |
| Guardrail evals (`tests/nova-eval/guardrail-eval.ts`) | Off-topic redirection and on-topic engagement (Bedrock) | Manual |

### Key Numbers

| Metric | Value |
|--------|-------|
| Nations tested | England, Wales, Scotland, Northern Ireland |
| Facts found on 49 test messages | 99.7% on the messages the rules were tuned against (3 December 2026) |

Latest eval scores are in `tests/nova-eval/results.json` and `tests/nova-eval/multi-turn-results.json`, rewritten by each run.

### Before Results Are Shown

The question planner asks for age, household, work, income, housing and postcode (not needed if homeless), plus any follow-ups that apply, and asks what the person already receives.


### Running Tests

```bash
npm test                  # deterministic tests (Vitest)
npm run eval              # single-turn AI evals (requires Bedrock)
npm run eval:multi-turn   # multi-turn AI evals (requires Bedrock)
npm run eval:guardrail    # scope and guardrail evals (requires Bedrock)
npm run eval:mb-comparison # MissingBenefit comparison eval (requires API key)
```

## Deployment

### Production (AWS)

Infrastructure is managed with Terraform. Deployment is automated via GitHub Actions on push to `main`.

```bash
# First-time infrastructure setup
cd infrastructure
terraform init
terraform apply

# After that, merging a pull request into main deploys the site and functions.
# Infrastructure changes are not deployed that way: save a plan and apply it
terraform plan -out=tfplan
terraform apply tfplan
```

To undo a release, revert its pull request and merge the revert, which deploys the previous version. A deploy whose own checks fail puts the previous home page back.

GitHub Actions signs in to AWS with a short-lived token through the `checkmybenefits-github-actions` role, so no AWS access key is stored. See `infrastructure/github-actions-role/README.md`.

**Required GitHub Secrets:**
- `CLOUDFRONT_DISTRIBUTION_ID`
- `MISSING_BENEFIT_API_KEY` (for CTR Lambda + MB comparison eval)

### Local Development

```bash
npm run dev:full
```

Uses the local API proxy (`dev-server.js`) which forwards chat to Nova Lite via Bedrock and CTR calculations to MissingBenefit's MCP server.

## Accessibility

What the app does for people using a keyboard, a screen reader, zoom or print:

- **Focus has one look.** A dark line with yellow either side, set once in `src/App.css` for everything the keyboard can reach, so it shows on white, on the green header and on the dark footer
- **Focus is never left on nothing.** When an answer button goes away, focus moves to the app's new message; when results appear, to the "Your results" heading; after "I already get this", to the next result. Someone typing keeps their place in the message box (`src/hooks/useFocusAfterTurn.ts`, `src/utils/focus.ts`)
- **Screen readers hear messages once.** The conversation is a log holding only the messages. "Working on it", filter changes and removed results are said through quiet status lines. Nothing interrupts: there is no `role="alert"`
- **A message that fails is not lost.** Offline, or when a send fails, the message is taken back out of the conversation and put back in the box, with phone numbers to use instead. A refusal is not retried, and after "too many requests" the app stops calling the model for two minutes and carries on with its fixed questions (`src/services/model-call.ts`)
- **Reduced motion is respected**: no animation and no gliding scrolls when the device asks for less motion
- **Print** shows the site name, the date the results were worked out and that they are estimates, with web addresses written out
- Skip-to-content link, headings in order, named buttons and links (each "Apply" link says what it is for)

`tests/engine/accessibility.test.ts` works the contrast of every colour pair out from the stylesheet and fails if one drops below the WCAG 2.2 AA figures (4.5:1 for text, 3:1 for the focus ring and control borders), if a second focus style appears, if an alert is added, or if a scroll ignores reduced motion. `tests/components/keyboard-and-screen-reader.test.tsx` checks where focus goes and what is announced.

Not yet done: it has not been tested by people using assistive technology, or with a real screen reader. There is no undo for "I already get this", and some wording ("Skip", "None of these") could be clearer.

## Privacy

The site's own notice is at `/privacy` (`src/components/shared/PrivacyNotice.tsx`). In short:

- Conversations and results are not stored: they exist only in the page, and go when the tab closes
- No accounts and no cookies
- Messages, and the facts noted from them, are sent to the model on Amazon Bedrock in London. Answers marked private in `src/engine/private.ts` are not
- PII (NI numbers, card numbers, NHS numbers) is blocked by Bedrock Guardrails before reaching the model
- The browser sends postcodes to postcodes.io. The council tax lookup sends a postcode and household facts to MissingBenefit, from our service
- Simple Analytics counts page views, without cookies
- CloudFront keeps a log of visits, including IP addresses, for 30 days. The functions' own logs are kept 30 days and hold no conversation text
- To stop one caller using up the day's budget, the chat function keeps a spend total against a salted hash of each IP address for two days

The page may only load from, and call, the hosts in the Content-Security-Policy in `infrastructure/main.tf`. A new outside service has to be added there and to `src/components/shared/privacy-facts.ts`; `tests/engine/site-security.test.ts` fails until the two agree.

## Limitations

- **Guidance, not advice** — results are estimates, not formal benefits advice
- **Coverage** — England, Wales, Scotland and Northern Ireland. What is left out, and why, is listed in `docs/coverage/`
- **Council Tax Reduction** — enriched with precise council-specific values via the MissingBenefit MCP server for the councils it covers (Band D rates). Falls back to heuristic range if the MCP server is unavailable.
- **No application submission** — we show what to claim and link to GOV.UK, but can't submit for you

## Design Decisions

**Why conversational?** People don't know benefit names. They know "my mum can't cope" and "I've lost my job". Starting from the person's situation, not the benefit system, is the whole point.

**Why no database?** Privacy-first. Conversations and results are never stored, so there is nothing of that kind to lose in a breach. The site is not free of data protection duties: it logs visits and passes what people type to the services listed under Privacy.

**Why deterministic rules + LLM?** The LLM handles the fuzzy parts (understanding "my wife earns about 12 grand" means couple + income ~£12k). The rules engine handles the precise parts (income < £16,000 + children = UC eligible). Neither could do both well alone.

**Why gateway cascade?** Because it's the highest-value insight we can give someone. "Claim Pension Credit first — it unlocks 6 other things worth £5,000/year" is worth more than a flat list of 20 benefits.

**Why Nova Lite over Claude?** It costs a small fraction of what Claude Sonnet would for this use case. Nova Micro was cheaper still but couldn't reliably follow the structured XML output format. Nova Lite handles it well, and the code-based extraction and the checks in `engine/turn.ts` compensate for its remaining weaknesses.

## License

[CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/) — Public Domain Dedication.
