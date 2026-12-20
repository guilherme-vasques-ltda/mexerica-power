export const PERSONAL_PEOPLE_PAGE = 'team.personalPeople'

export type * from '../../../../../packages/personal-areas/src/people'

import type { Person, PeopleSnapshot } from '../../../../../packages/personal-areas/src/people'

export function parseSnapshot(value: unknown): PeopleSnapshot | null {
  if (!value || typeof value !== 'object') return null
  const { revision, people } = value as { revision?: unknown; people?: unknown }

  if (typeof revision !== 'number' || !Array.isArray(people)) return null

  return { revision, people: people as Person[] }
}
