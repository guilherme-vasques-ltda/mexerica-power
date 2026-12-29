// The files a request asks to change, when it is the server's own request about files.
import { changesTitle } from '../../../../backend/src/mexerica/file-approval/title.ts'
import { t } from '../../i18n/index.ts'

import type { AskedChange } from '../../../../backend/src/mexerica/file-approval/title.ts'

const STATUS = new Set(['added', 'modified', 'deleted', 'renamed'])

const isChange = (value: unknown): value is AskedChange => {
  const { path, status, patch, previousPath } = (value ?? {}) as Record<string, unknown>

  return (
    typeof path === 'string' &&
    typeof patch === 'string' &&
    (previousPath === undefined || typeof previousPath === 'string') &&
    STATUS.has(status as string)
  )
}

/**
 * Its files, only under the title the server writes for them: another tool's input can have the
 * same shape, and it is read as what it is.
 */
export function askedFiles(title: string | undefined, input: unknown): AskedChange[] | undefined {
  if (!title || !input || typeof input !== 'object') return
  const { changes, ...rest } = input as { changes?: unknown }

  if (!Array.isArray(changes) || !changes.length || Object.keys(rest).length) return
  if (!changes.every(isChange) || changesTitle(changes) !== title.trim()) return

  return changes
}

/** What it asks, in the person's language. */
export function filesAction(changes: readonly AskedChange[]): string {
  const [first] = changes
  const name = first?.path.split(/[\\/]/u).at(-1) ?? ''

  if (changes.length !== 1)
    return t('Edit {name}', { name: t('{count} files', { count: changes.length }) })

  return first?.status === 'deleted' ? t('Delete {name}', { name }) : t('Edit {name}', { name })
}
