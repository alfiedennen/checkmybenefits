import '@testing-library/jest-dom'
import { beforeEach, vi } from 'vitest'

// "Today" is frozen for the whole suite. Rules and the catalogue read the clock
// (ages from dates of birth, available_until, tax-year checks), so without this
// the tests start failing on a calendar date (for example 1 April 2027) that has
// nothing to do with the change under test. The date sits inside the current rates
// year. tests/engine/calendar.test.ts moves the clock forward on purpose.
// setSystemTime without useFakeTimers mocks Date only: setTimeout, promises and
// testing-library waits keep running on real timers.
export const FROZEN_NOW = '2026-12-03T12:00:00Z'
// Files that call vi.useRealTimers() would otherwise drop the freeze for later tests.
beforeEach(() => { vi.setSystemTime(new Date(FROZEN_NOW)) })
