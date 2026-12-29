import type { ProjectNote } from './contract.ts'

/** The notes a server sent, keeping only well-formed ones. */
export function parseNotes(value: unknown): ProjectNote[] {
  const items = (value as { items?: unknown } | null)?.items

  return (Array.isArray(items) ? items : []).flatMap((item: unknown) => {
    const n = item as Partial<ProjectNote> | null

    if (
      !n ||
      typeof n.id !== 'string' ||
      (n.kind !== 'note' && n.kind !== 'decision') ||
      typeof n.text !== 'string' ||
      typeof n.version !== 'number'
    )
      return []

    return [
      {
        id: n.id,
        kind: n.kind,
        text: n.text,
        version: n.version,
        authorId: typeof n.authorId === 'string' ? n.authorId : '',
        updatedAt: typeof n.updatedAt === 'string' ? n.updatedAt : '',
        forgottenAt: typeof n.forgottenAt === 'string' ? n.forgottenAt : null,
        canManage: n.canManage === true,
        ...(n.structured === true ? { structured: true } : {}),
      },
    ]
  })
}
