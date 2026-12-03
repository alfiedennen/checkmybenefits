# Check My Benefits

A conversational web app that helps UK citizens discover what benefits and support they're entitled to. Describe your situation in plain English, answer a few questions, and get a prioritised bundle of entitlements — including what to claim first and what it unlocks.

**Live:** [checkmybenefits.uk](https://checkmybenefits.uk)

**Status:** V1.1 (in preparation) — 329 entries across England, Wales, Scotland and Northern Ireland, with deterministic eligibility rules, council-specific Council Tax figures via the MissingBenefit MCP server, benefit rates and source pages re-read on a schedule, and Bedrock Guardrails for content safety.

## What It Does

Most people don't know what they're entitled to. Government websites list hundreds of benefits but don't tell you which ones apply to *your* situation, or that claiming one benefit can unlock three others. Check My Benefits fixes this.

**The conversation:**
1. You describe what's happening — "My mum can't cope on her own anymore" or "I've just lost my job"
2. It asks 4–6 targeted follow-up questions (household, income, housing, postcode)
3. It produces a personalised entitlement bundle

**The bundle shows:**
- **Gateway entitlements** — claim these first (e.g., Pension Credit)
- **Cascaded entitlements** — unlocked by gateways (e.g., Council Tax Reduction, free prescriptions)
- **Independent entitlements** — claim anytime (e.g., Child Benefit)
- **Conflicts** — mutually exclusive benefits with a recommendation on which is worth more
- **Action plan** — week-by-week steps with priorities and deadlines
- **Total estimated value** — e.g., "You may be entitled to £12,000–£56,000/year"

The gateway cascade — "claim X first because it unlocks Y and Z" — is the core differentiator. No other tool does this for citizens directly.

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
│  Amazon Nova Lite (Bedrock) │  Situation classification, empathetic conversation,
│  + Bedrock Guardrails        │  structured data extraction from natural language
└─────────────┬───────────────┘
              │
              ▼
┌─────────────────────────────┐
│  Code-based extraction      │  Regex/keyword fallback for fields the LLM misses:
│  (message-extractor.ts)     │  postcodes, ages, incomes, housing, relationships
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
| CI/CD | GitHub Actions — build, deploy, rate update pull requests, daily rates check |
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
- **Denied topics** — investment advice, medical diagnosis, legal advice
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
| `deploy.yml` | Push to `main` | Two jobs. `build` installs, builds, tests and packages with no access to AWS. `deploy` signs in to AWS and publishes what `build` made, functions first, without installing or running anything from the repository |
| `eval.yml` | Weekly + manual | Run 105 single-turn + 23 multi-turn AI evals + MB comparison eval |
| `update-rates.yml` | Weekly cron + on demand | Fetch GOV.UK benefit rates, validate, open a pull request if changed |
| `check-pages.yml` | Weekly cron | Re-read the pages entries rest on and keep one issue listing what changed, closed or fell due. Also checks that each help line number in `src/data/helplines.json` is still on its source page, and that the GOV.UK list of public funds behind `src/data/public-funds.json` has not changed |
| `check-dwp-feed.yml` | Daily cron | Check whether our rates are behind the current tax year, trigger the update if so |

### Rate Auto-Update Pipeline

Benefit rates are kept current by an automated pull request:

1. **Weekly cron** — `scripts/update-rates.ts` fetches the GOV.UK Content API and parses rate values, and re-reads every figure listed with its page in `scripts/rate-sources.json`, waiting between requests as long as each site asks. Any expected value it cannot find is reported (and fails the job) rather than silently keeping last year's figure
2. **Daily rates watch** — `scripts/check-dwp-feed.ts` checks whether the rates file is labelled with an older tax year than the current one (new rates take effect on 6 April) and triggers the update straight away
3. **Validation** — `scripts/validate-rates.ts` checks parsed values against expected ranges
4. **Pull request** — If rates changed and pass validation and the test suite, the job pushes the `automation/update-benefit-rates` branch and opens a pull request listing every change. `main` is protected, so the job cannot commit to it directly. **Merging the pull request deploys the new rates**
5. **Keep-alive** — each run re-enables the scheduled workflows, because GitHub disables schedules after 60 days without repository activity

Requires the repository setting *Settings → Actions → General → Allow GitHub Actions to create and approve pull requests*.

Values outside the automated set (NHS charges, devolved schemes, grants) are not scraped and need a manual review each April.

GOV.UK Content API patterns: no auth needed, 10 req/s limit. Uses `cheerio` for HTML table parsing.

## Getting Started

### Prerequisites

- Node.js 20+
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
| `npm run eval` | Run 105 single-turn AI eval scenarios (requires Bedrock) |
| `npm run eval:multi-turn` | Run 23 multi-turn AI eval scenarios (requires Bedrock) |
| `npm run eval:mb-comparison` | Run MissingBenefit comparison eval (requires API key) |
| `npm run update-rates` | Manually fetch latest GOV.UK benefit rates |
| `npm run build-imd` | Rebuild tri-nation deprivation lookup (England/Wales/Scotland) |

## Project Structure

```
src/
├── components/
│   ├── conversation/           # Chat UI
│   │   ├── ConversationView.tsx
│   │   ├── MessageBubble.tsx
│   │   ├── TextInput.tsx
│   │   ├── QuickReplyButtons.tsx
│   │   └── TypingIndicator.tsx
│   ├── bundle/                 # Results display
│   │   ├── BundleView.tsx
│   │   ├── GatewayCard.tsx
│   │   ├── CascadeList.tsx
│   │   ├── EntitlementCard.tsx
│   │   ├── ConflictCard.tsx
│   │   ├── TotalValueBanner.tsx
│   │   ├── ApplyLink.tsx
│   │   ├── ConfidenceBadge.tsx
│   │   ├── DifficultyBadge.tsx
│   │   ├── ValueBadge.tsx
│   │   └── WhatYouNeed.tsx
│   ├── action-plan/            # Week-by-week action plan
│   │   ├── ActionPlanView.tsx
│   │   ├── ActionPlanWeek.tsx
│   │   └── ActionItem.tsx
│   ├── disclaimers/
│   │   ├── PreResultsDisclaimer.tsx
│   │   ├── ResultsFooter.tsx
│   │   └── StaleDataWarning.tsx
│   └── shared/
│       ├── Header.tsx
│       ├── WelcomeHero.tsx
│       ├── AboutPanel.tsx
│       └── PrivacyBanner.tsx
│
├── engine/                     # Entitlement engine (deterministic)
│   ├── bundle-builder.ts       # Orchestrator: eligibility → values → cascade → conflicts → plan
│   ├── eligibility-rules.ts    # Core eligibility rules (more in the *-rules.ts files)
│   ├── cascade-resolver.ts     # Groups entitlements by gateway dependency
│   ├── conflict-resolver.ts    # Resolves mutually exclusive entitlements
│   ├── value-estimator.ts      # Calculates estimated annual values from benefit rates
│   ├── turn.ts                 # One conversation turn: understand, then ask or build results
│   ├── questions.ts            # Which question to ask next, and how to read the reply
│   ├── critical-fields.ts      # Required-field checks
│   └── state-machine.ts        # Conversation state reducer
│
├── services/
│   ├── ai.ts                   # API client + response parser (XML tag extraction)
│   ├── system-prompt.ts        # System prompt builder (completion gate, stage instructions)
│   ├── chat-instructions.ts    # What the chat function runs: cleans the caller's context, builds the prompt
│   ├── message-extractor.ts    # Code-based fallback extraction (regex/keywords)
│   ├── missing-benefit.ts      # MissingBenefit MCP client (CTR enrichment)
│   ├── postcodes.ts            # postcodes.io lookup (full + outcode/partial postcodes)
│   ├── deprivation.ts          # Tri-nation deprivation decile from LSOA/data zone
│   └── policyengine.ts         # PolicyEngine integration (wired in, dormant)
│
├── hooks/
│   ├── useConversation.ts      # Main hook: state, messages, extraction, bundle building
│   └── usePostcode.ts          # Postcode lookup hook
│
├── types/
│   ├── person.ts               # PersonData (30+ fields), ChildData, CaredForPerson
│   ├── entitlements.ts         # EntitlementBundle, CascadedGroup, ConflictResolution, CTRDetail
│   ├── conversation.ts         # SituationId, ConversationStage, Message, QuickReply
│   ├── missing-benefit.ts      # MissingBenefit MCP types
│   └── policyengine.ts         # PE API types
│
├── data/
│   ├── entitlements.json       # The catalogue, dependency edges and conflicts
│   ├── benefit-rates.json      # GOV.UK rates for 2025–26 (auto-updated)
│   ├── imd-lookup.json         # 41K LSOA/data zone → deprivation decile (IMD 2019 + WIMD 2025 + SIMD 2020v2)
│   └── quick-replies.ts        # Suggested quick reply options
│
└── utils/
    ├── format-currency.ts
    └── format-weekly-to-annual.ts

tests/
├── engine/
│   ├── bundle-builder.test.ts
│   ├── cascade-resolver.test.ts
│   ├── conflict-resolver.test.ts
│   ├── ctr-enrichment.test.ts      # 16 CTR enrichment tests (mocked MB MCP)
│   ├── validate-rates.test.ts
│   ├── deprivation.test.ts
│   ├── postcodes.test.ts           # Full + outcode/partial postcode tests
│   ├── conversation-replay.test.ts # 12 multi-turn conversation replays (deterministic)
│   ├── policyengine-integration.test.ts
│   ├── persona-scenarios.test.ts
│   └── entitlement-matrix.test.ts  # Entitlements tested across nations
├── services/
│   ├── message-extractor.test.ts
│   ├── missing-benefit.test.ts     # 31 MissingBenefit service tests
│   └── system-prompt.test.ts       # 36 system prompt guardrail tests
├── nova-eval/                      # LLM evaluation framework
│   ├── run-eval.ts                 # Single-turn eval runner
│   ├── run-multi-turn-eval.ts      # Multi-turn eval runner (Bedrock conversations)
│   ├── run-mb-comparison-eval.ts   # MissingBenefit comparison eval
│   ├── test-scenarios.ts           # 105 single-turn scenarios across 21 categories
│   ├── multi-turn-scenarios.ts     # 23 multi-turn conversation scenarios
│   ├── bedrock-client.ts
│   ├── scoring.ts
│   └── report.ts
└── REAL-WORLD-RUBRIC.md            # Test layer documentation

scripts/
├── update-rates.ts             # Fetch + parse GOV.UK Content API rates
├── parse-gov-uk-rates.ts       # HTML table parser for rate pages
├── validate-rates.ts           # Range validation for parsed rates
├── check-dwp-feed.ts           # Daily check that rates match the current tax year
└── build-deprivation-lookup.ts  # Build tri-nation LSOA/data zone → deprivation decile lookup

infrastructure/
├── main.tf                     # S3, CloudFront, Lambda, API Gateway, Bedrock Guardrail, Cost Monitoring
├── provider.tf                 # AWS providers (eu-west-2 + us-east-1 for ACM)
├── variables.tf
└── outputs.tf

lambda/
├── chat/
│   └── index.mjs               # Lambda handler: Bedrock Converse API + Guardrail
└── missing-benefit/
    └── index.mjs               # Lambda proxy: MissingBenefit MCP server for CTR calculations

.github/workflows/
├── deploy.yml                  # Build + deploy on push to main
├── eval.yml                    # Weekly single-turn + multi-turn AI evals
├── update-rates.yml            # Weekly benefit rate auto-update
└── check-dwp-feed.yml          # Daily check that rates match the current tax year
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
  ├── Warm Home Discount (£150/year — automatic)
  ├── Free NHS Prescriptions
  ├── Free NHS Dental Treatment
  ├── Free NHS Sight Tests
  ├── NHS Travel Cost Refunds
  ├── Cold Weather Payment
  └── Free TV licence (if 75+)
```

Claiming Pension Credit first can unlock £3,000–5,000+ in additional entitlements that the person would otherwise miss.

## Data Model

### entitlements.json

The master data file defines:

- **Entries** with eligibility rules, application methods, GOV.UK URLs, difficulty ratings, nation availability
- **45 dependency edges** — which entitlements unlock which (gateway, strengthens, qualifies)
- **5 conflict edges** — mutually exclusive pairs with resolution logic
- **10+ situations** with trigger phrases and primary/secondary entitlements
- **Claiming difficulty** ratings: automatic, easy, moderate, complex, adversarial

### benefit-rates.json

Current rates for all four nations, re-read weekly. A test requires every figure to be re-read automatically or listed as worked by hand.

### imd-lookup.json

40,959 LSOA/data zone to deprivation decile mappings across three nations: English IMD 2019, Welsh WIMD 2025, and Scottish SIMD 2020v2. Used to boost eligibility confidence for area-based schemes (such as Flying Start Wales).

## Testing

The project has four test layers providing comprehensive coverage of both the deterministic engine and AI extraction quality. See [`TESTING.md`](TESTING.md) for full methodology, scenario details, and findings.

| Layer | Count | What it tests | Runs |
|-------|-------|---------------|------|
| Deterministic tests (Vitest) | 1,200+ | Engine, extraction, postcodes, CTR enrichment, prompt guardrails, entitlement matrix | Every push |
| Single-turn AI evals | 105 | LLM extraction quality across 21 categories | Weekly + manual |
| Multi-turn AI evals | 23 | Full AI conversation management (field collection, gate compliance) | Weekly + manual |
| MB comparison eval | 23 | Our engine vs MissingBenefit MCP server agreement on entitlements | Weekly + manual |
| Guardrail evals | 34 | Off-topic redirection + on-topic engagement (Bedrock) | Manual |

### Key Numbers

| Metric | Value |
|--------|-------|
| Nations tested | England, Wales, Scotland, Northern Ireland |
| Facts found on 49 test messages | 99.7% on the messages the rules were tuned against (3 December 2026) |
| Deterministic test runtime | <1s (no API calls) |
| Single-turn AI eval score | **96.1%** (105/105 pass, model + code fallback) |
| Multi-turn AI eval score | **96.2%** (16/16 pass) |
| Avg AI eval latency | 750ms |
| Est. cost per conversation | ~$0.001 |

### Before Results Are Shown

The question planner asks for age, household, work, income, housing and postcode (not needed if homeless), plus any follow-ups that apply, and asks what the person already receives.


### Running Tests

```bash
npm test                  # deterministic tests (Vitest)
npm run eval              # 105 single-turn AI eval scenarios (requires Bedrock)
npm run eval:multi-turn   # 23 multi-turn AI eval scenarios (requires Bedrock)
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

# Subsequent deploys happen automatically via GitHub Actions
git push origin main
```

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
- **Council Tax Reduction** — now enriched with precise council-specific values via MissingBenefit MCP server for 296 councils (Band D rates). Falls back to heuristic range if the MCP server is unavailable.
- **No application submission** — we show what to claim and link to GOV.UK, but can't submit for you

## Design Decisions

**Why conversational?** People don't know benefit names. They know "my mum can't cope" and "I've lost my job". Starting from the person's situation, not the benefit system, is the whole point.

**Why no database?** Privacy-first. Conversations and results are never stored, so there is nothing of that kind to lose in a breach. The site is not free of data protection duties: it logs visits and passes what people type to the services listed under Privacy.

**Why deterministic rules + LLM?** The LLM handles the fuzzy parts (understanding "my wife earns about 12 grand" means couple + income ~£12k). The rules engine handles the precise parts (income < £16,000 + children = UC eligible). Neither could do both well alone.

**Why gateway cascade?** Because it's the highest-value insight we can give someone. "Claim Pension Credit first — it unlocks 6 other things worth £5,000/year" is worth more than a flat list of 20 benefits.

**Why Nova Lite over Claude?** At ~$0.002/conversation, it's 10–50x cheaper than Claude Sonnet for this use case. Nova Micro was even cheaper but couldn't reliably follow the structured XML output format. Nova Lite handles it well, and the code-based extraction fallback compensates for any remaining weaknesses, bringing accuracy to 96%.

## License

[CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/) — Public Domain Dedication.
