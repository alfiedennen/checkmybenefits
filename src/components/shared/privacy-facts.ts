/**
 * The facts the privacy notice and the shorter privacy wording are written from.
 *
 * Every one describes something the code or the infrastructure does. When one of
 * those changes, this changes with it:
 *  - an outside service the page calls: infrastructure/main.tf (the browser is
 *    told to refuse any other) and OUTSIDE_SERVICES below
 *  - how long logs are kept: LOG_DAYS, and the retention settings in main.tf
 *  - the count kept against a connection: lambda/chat/spend.mjs
 * tests/engine/site-security.test.ts checks that they agree.
 */

/** Days the visit logs and the service's own logs are kept: infrastructure/main.tf */
export const LOG_DAYS = 30

/** Everyone outside this site that is sent anything, and the address the page or the service uses */
export const OUTSIDE_SERVICES = [
  {
    name: 'Amazon Web Services',
    hosts: [],
    what: 'hosts this site and runs the AI model, which is in London. Amazon says it does not keep what is sent to the model or use it to train its models.',
  },
  {
    name: 'postcodes.io',
    hosts: ['api.postcodes.io'],
    what: 'looks up your postcode to find your council and which part of the UK you are in. Your browser asks it directly, so it sees your postcode and your internet address.',
  },
  {
    name: 'MissingBenefit',
    hosts: [],
    what: 'works out a figure for help with council tax, if you might get it. We send it your postcode and facts such as your age, household, work, earnings, savings, caring, any disability benefit and whether you have a health condition. We send these from our service, so it does not see your internet address.',
  },
  {
    name: 'Simple Analytics',
    hosts: ['scripts.simpleanalyticscdn.com', 'queue.simpleanalyticscdn.com'],
    what: 'counts page views. It uses no cookies and says it does not keep your internet address. It is not sent anything you type.',
  },
]
