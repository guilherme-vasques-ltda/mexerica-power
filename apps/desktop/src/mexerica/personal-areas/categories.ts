import { t } from '../../i18n/index.ts'

export type Category = { value: string; label: string; count: number; custom: boolean }
type Default = { key: string; label: () => string }

const people: Default[] = [
  { key: 'family', label: () => t('Family|category') },
  { key: 'friend', label: () => t('Friend|category') },
  { key: 'colleague', label: () => t('Colleague|category') },
  { key: 'work', label: () => t('Work|category') },
  { key: 'clients', label: () => t('Clients|category') },
  { key: 'stakeholders', label: () => t('Stakeholders|category') },
  { key: 'providers', label: () => t('Service providers|category') },
]
const notes: Default[] = [
  { key: 'meetings', label: () => t('Meetings|category') },
  { key: 'personal', label: () => t('Personal|category') },
  { key: 'work', label: () => t('Work|category') },
  { key: 'remember', label: () => t('Remember|category') },
  { key: 'interesting', label: () => t('Interesting|category') },
]

export type CategoryKind = 'people' | 'notes'
const defaultsOf = (kind: CategoryKind) => (kind === 'people' ? people : notes)
const fold = (value: string) =>
  value.normalize('NFD').replace(/\p{M}/gu, '').trim().toLocaleLowerCase()

/**
 * The stored value for a category: a default is kept as its stable key, so it reads in
 * any language; anything else is the person's own name for it.
 */
export function canonicalCategory(kind: CategoryKind, value: string): string {
  const folded = fold(value)

  if (!folded) return ''
  const match = defaultsOf(kind).find(
    ({ key, label }) => fold(key) === folded || fold(label()) === folded,
  )

  return match ? match.key : value.trim()
}

export function categoryLabel(kind: CategoryKind, value: string): string {
  const key = canonicalCategory(kind, value)

  return (
    defaultsOf(kind)
      .find((entry) => entry.key === key)
      ?.label() ?? key
  )
}

/** The defaults first, in their order, then the person's own categories in use, by name. */
export function categoriesFor(kind: CategoryKind, values: readonly string[]): Category[] {
  const counts = new Map<string, number>()

  for (const value of values) {
    const key = canonicalCategory(kind, value)

    if (key) counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const defaults = defaultsOf(kind).map(({ key, label }) => ({
    value: key,
    label: label(),
    count: counts.get(key) ?? 0,
    custom: false,
  }))
  const own = [...counts.entries()]
    .filter(([key]) => !defaultsOf(kind).some((entry) => entry.key === key))
    .map(([value, count]) => ({ value, label: value, count, custom: true }))
    .sort((a, b) => a.label.localeCompare(b.label))

  return [...defaults, ...own]
}

export function inCategory(kind: CategoryKind, value: string, filter: string): boolean {
  return !filter || canonicalCategory(kind, value) === filter
}
