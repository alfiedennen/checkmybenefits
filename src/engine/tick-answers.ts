/** Reading the answers to the follow-up tick lists */
import type { PersonData } from '../types/person.ts'

const LISTS = { health_ticks: 'health', care_ticks: 'care', course_ticks: 'study', home_ticks: 'repairs', justice_which: 'justice' } as const

export type TickKey = keyof typeof LISTS

/** An answer stops counting if its topic has since been unticked */
const current = (p: PersonData, key: TickKey): string | undefined =>
  p.topics && !p.topics.includes(LISTS[key]) ? undefined : p.details?.[key]

/** Whether the list was answered, as opposed to skipped or never put */
export const answered = (p: PersonData, key: TickKey): boolean => current(p, key) !== undefined

export const has = (p: PersonData, key: TickKey, ...ids: string[]): boolean => {
  const picked = current(p, key)?.split(',') ?? []
  return ids.some((id) => picked.includes(id))
}
