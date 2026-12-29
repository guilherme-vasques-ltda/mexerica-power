// The isolated reader uses the owner's own services, projecting away fields before ordering or limits.
import { config } from '@/config'

import { createPersonalNotesService } from '../personal-notes/store'
import { createPersonalPeopleService, mongoPersonalPeople } from '../personal-people/store'
import { INBOX } from '../personal-tasks/model'
import { createPersonalTasksService, mongoPersonalTasks } from '../personal-tasks/store'

import type { ReadArea, ReadScope } from './personal-scope'
import type { Owner } from '../personal-areas-tools/gate'
import type { Person } from '../personal-people/model'

export const MAX_PERSONAL_ROWS = 50
export const MAX_PERSONAL_INPUT = 100_000
export const MAX_PERSONAL_OUTPUT = 1024

const secret = () => config.auth.jwtSecret ?? ''
const notes = () => createPersonalNotesService(secret())
const people = () => createPersonalPeopleService(mongoPersonalPeople, secret())
const tasks = () => createPersonalTasksService(mongoPersonalTasks, secret())

export async function scopeChoices(owner: Owner, areas: readonly ReadArea[]) {
  const [categories, contacts, lists] = await Promise.all([
    areas.includes('notes') ? notes().activeCategories(owner) : [],
    areas.includes('people')
      ? people()
          .snapshot(owner)
          .then((data) => data.people)
      : [],
    areas.includes('tasks')
      ? tasks()
          .snapshot(owner)
          .then((data) => data.lists)
      : [],
  ])

  const nameGroups = Map.groupBy(contacts, ({ name }) => name)

  return {
    categories: categories.sort((a, b) => a.localeCompare(b)),
    lists: areas.includes('tasks')
      ? [{ id: INBOX, name: '' }, ...lists.map(({ id, name }) => ({ id, name }))]
      : [],
    people: contacts.map(({ id, name, dates, relation, contact }, index) => ({
      id,
      name,
      duplicate: (nameGroups.get(name)?.length ?? 0) > 1 ? index + 1 : undefined,
      hint: [relation, contact].filter(Boolean).join(' · '),
      dates: [...new Set(dates.map(({ label }) => label))].sort((a, b) => a.localeCompare(b)),
    })),
  }
}

export type ScopeChoices = Awaited<ReturnType<typeof scopeChoices>>

export function scopeExists(scope: ReadScope, options: ScopeChoices) {
  if (scope.area === 'notes')
    return scope.category === null || options.categories.includes(scope.category)
  if (scope.area === 'tasks')
    return scope.listId === null || options.lists.some(({ id }) => id === scope.listId)

  const contacts =
    scope.personId === null
      ? options.people
      : options.people.filter(({ id }) => id === scope.personId)

  return (
    (scope.personId === null || contacts.length > 0) &&
    (scope.dateLabel === null || contacts.some(({ dates }) => dates.includes(scope.dateLabel!)))
  )
}

function projectedPerson(person: Person, scope: Extract<ReadScope, { area: 'people' }>) {
  const dates =
    scope.dateLabel === null
      ? []
      : person.dates
          .filter(({ label }) => label === scope.dateLabel)
          .map(({ month, day }) => ({ month, day }))
          .sort((a, b) => a.month - b.month || a.day - b.day)

  if (scope.dateLabel !== null && !dates.length) return []

  return [{ ...(scope.name ? { name: person.name } : {}), ...(dates.length ? { dates } : {}) }]
}

function bounded<T>(rows: T[]) {
  return { rows: rows.slice(0, MAX_PERSONAL_ROWS), more: rows.length > MAX_PERSONAL_ROWS }
}

const compare = (a: unknown, b: unknown) => JSON.stringify(a).localeCompare(JSON.stringify(b))

export async function readPersonalData(owner: Owner, scope: ReadScope) {
  if (scope.area === 'notes')
    return bounded(await notes().scheduledRead(owner, scope.category, MAX_PERSONAL_ROWS + 1))

  if (scope.area === 'people') {
    const { people: all } = await people().snapshot(owner)

    return bounded(
      all
        .filter(({ id }) => scope.personId === null || id === scope.personId)
        .flatMap((person) => projectedPerson(person, scope))
        .sort(compare),
    )
  }

  const { items, lists } = await tasks().snapshot(owner)
  const names = new Map(lists.map(({ id, name }) => [id, name]))

  return bounded(
    items
      .filter(
        ({ listId, completedAt, archivedAt }) =>
          (scope.listId === null || listId === scope.listId) &&
          !completedAt &&
          !archivedAt &&
          (listId === INBOX || names.has(listId)),
      )
      .map(({ title, due, priority, listId }) => ({
        title,
        due: due?.date ?? null,
        priority,
        list: listId === INBOX ? 'Inbox' : names.get(listId),
      }))
      .sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999') || compare(a, b)),
  )
}
