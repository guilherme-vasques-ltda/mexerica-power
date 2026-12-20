import { randomUUID } from 'node:crypto'
import { lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export type ModelKind = 'image' | 'video' | 'audio'
/** Non-text outputs projected for the legacy list. No entry does not establish text support. */
export type ModelKinds = Record<string, ModelKind>

export type ModelVisibility = {
  showNew: boolean
  seen: { id: string; visible: boolean }[]
  available: string[]
  kinds?: ModelKinds
}

const limit = 1000
const modelId = (id: unknown): id is string =>
  typeof id === 'string' && /^[\w.:/@[\]-]{1,200}$/u.test(id)
const ids = (items: unknown[]) => [...new Set(items.filter(modelId))].slice(0, limit)
const pathOf = (folder: string) => join(folder, 'model-visibility.json')
const invalid = () => new Error('The model list is unavailable.')
// Batch, free and TEE copies, and models that do not answer in text, start hidden.
// The same variants src/mexerica/connect-ai/modelFilters.ts hides in the list.
const variant = (id: string) => /:(?:batch|free|tee)$/iu.test(id)
const KINDS = new Set<unknown>(['image', 'video', 'audio'])

function kindsOf(available: string[], kinds: unknown): ModelKinds | undefined {
  if (!kinds || typeof kinds !== 'object') return undefined
  const listed = new Set(available)
  const kept = Object.entries(kinds).filter(
    (entry): entry is [string, ModelKind] => listed.has(entry[0]) && KINDS.has(entry[1]),
  )

  return kept.length ? Object.fromEntries(kept) : undefined
}

export function observeModels(
  previous: ModelVisibility,
  listed: unknown[],
  kinds?: ModelKinds,
  completeness: 'complete' | 'partial' = 'complete',
): ModelVisibility {
  const complete = completeness === 'complete'
  const available = ids(complete ? listed : [...previous.available, ...listed])
  const made = kindsOf(available, complete ? kinds : { ...previous.kinds, ...kinds })
  const visibility = new Map(previous.seen.map(({ id, visible }) => [id, visible]))
  const seen = [...new Set([...available, ...visibility.keys()])].slice(0, limit * 2)

  return {
    showNew: previous.showNew,
    available,
    seen: seen.map((id) => ({
      id,
      visible: visibility.get(id) ?? (previous.showNew && !made?.[id] && !variant(id)),
    })),
    ...(made ? { kinds: made } : {}),
  }
}

export function chooseVisibility(
  previous: ModelVisibility,
  { visible, showNew }: { visible: string[]; showNew: boolean },
): ModelVisibility {
  const available = new Set(previous.available)
  const shown = new Set(visible)

  if (
    typeof showNew !== 'boolean' ||
    visible.length > limit ||
    visible.some((id) => !available.has(id))
  )
    throw invalid()

  return {
    ...previous,
    showNew,
    seen: previous.seen.map((entry) =>
      available.has(entry.id) ? { id: entry.id, visible: shown.has(entry.id) } : entry,
    ),
  }
}

export function visibleModels({ available, seen }: ModelVisibility) {
  const shown = new Set(seen.filter(({ visible }) => visible).map(({ id }) => id))

  return available.filter((id) => shown.has(id))
}

export function modelReportBudget() {
  let remaining = 400_000

  return (models: string[]) =>
    models.filter((id) => {
      remaining -= id.length + 4

      return remaining >= 0
    })
}

export function initialModels(binding: { model: string; kind?: string; models?: string[] }) {
  return binding.kind ? [binding.model] : ids([binding.model, ...(binding.models ?? [])])
}

export function readModelVisibility(folder: string, initial: string[]): ModelVisibility {
  try {
    const file = pathOf(folder)
    const stat = lstatSync(file)

    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 1_000_000) throw invalid()
    const value = JSON.parse(readFileSync(file, 'utf8')) as Partial<ModelVisibility> | null

    if (
      typeof value?.showNew !== 'boolean' ||
      !Array.isArray(value.seen) ||
      value.seen.length > limit * 2 ||
      !value.seen.every((row) => row && modelId(row.id) && typeof row.visible === 'boolean') ||
      !Array.isArray(value.available) ||
      value.available.length > limit ||
      !value.available.every(modelId)
    )
      throw invalid()
    const seen = new Set(value.seen.map(({ id }) => id))

    if (seen.size !== value.seen.length || value.available.some((id) => !seen.has(id)))
      throw invalid()

    const available = ids(value.available)
    const kinds = kindsOf(available, value.kinds)

    return { showNew: value.showNew, seen: value.seen, available, ...(kinds ? { kinds } : {}) }
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') throw invalid()

    return observeModels({ showNew: true, available: [], seen: [] }, initial)
  }
}

export function writeModelVisibility(folder: string, state: ModelVisibility) {
  const file = pathOf(folder)
  const temporary = `${file}.${randomUUID()}.tmp`

  try {
    writeFileSync(temporary, JSON.stringify(state), { mode: 0o600, flag: 'wx' })
    renameSync(temporary, file)
  } finally {
    rmSync(temporary, { force: true })
  }
}
