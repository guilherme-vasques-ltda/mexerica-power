// Background clone of a repository of a project on this computer (MEP-1383). The states live
// only in main's memory; the server keeps hearing only 'ready' and 'missing'.
import { isRepoName } from '../../src/mexerica/projects/contract.ts'

export type CloneErrorKind = 'auth' | 'network' | 'not-found' | 'unknown' | 'cancelled'

export type RepoCloneState = {
  fullName: string
  state: 'cloning' | 'ready' | 'failed'
  kind?: CloneErrorKind
}

const KINDS = new Set<CloneErrorKind>(['auth', 'network', 'not-found', 'unknown', 'cancelled'])

export function parseCloneStates(value: unknown): RepoCloneState[] {
  return (Array.isArray(value) ? value : []).flatMap((item: unknown) => {
    const clone = item as Partial<RepoCloneState> | null

    if (
      !clone ||
      typeof clone.fullName !== 'string' ||
      !isRepoName(clone.fullName) ||
      (clone.state !== 'cloning' && clone.state !== 'ready' && clone.state !== 'failed')
    )
      return []

    const kind = clone.kind

    return [
      {
        fullName: clone.fullName,
        state: clone.state,
        ...(clone.state === 'failed' && kind && KINDS.has(kind) ? { kind } : {}),
      },
    ]
  })
}
