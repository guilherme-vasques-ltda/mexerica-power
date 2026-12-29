// How a request to change files is titled when its runtime gave none. Pure: the Desktop reads it to
// tell this request from any other whose input looks the same.
export type AskedChange = {
  path: string
  status: 'added' | 'modified' | 'deleted' | 'renamed'
  previousPath?: string
  /** What changes, as a unified diff; empty only for a new empty file, a deleted one or a rename. */
  patch: string
}

const VERBS = { added: 'Create', modified: 'Edit', deleted: 'Delete', renamed: 'Rename' }

export function changesTitle(changes: readonly AskedChange[]): string {
  const [first] = changes

  if (!first || changes.length > 1) return `Edit ${String(changes.length)} files`

  return `${VERBS[first.status]} ${first.path.split(/[\\/]/u).at(-1) ?? first.path}`
}
