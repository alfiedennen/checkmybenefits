import data from './entitlements.json'

import { CONSUMER_RIGHTS } from '../engine/value-types.ts'

/** Consumer rights are listed too, but they are not entitlements */
export const ENTRY_COUNT = data.entitlements.filter((e) => !CONSUMER_RIGHTS.has(e.id)).length
