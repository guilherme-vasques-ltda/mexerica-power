// Asking for a split takes as long as the AI does, and the person may give up on it.
import type { IssuesOperation } from '../../shared/mexerica/project-issues/request.ts'

/** Longer than the server gives the AI. */
const SPLIT_TIMEOUT_MS = 90_000

const running = new Map<string, AbortController>()

export type SplitCancel = Extract<IssuesOperation, { kind: 'projectIssueSplitCancel' }>

export const isSplitCancel = (op: { kind?: unknown }): op is SplitCancel =>
  op.kind === 'projectIssueSplitCancel'

export function cancelSplit({ requestId }: SplitCancel) {
  running.get(requestId)?.abort()
}

/** Makes the call with the split's own patience and a way to stop it; any other call as it is. */
export async function splitAware<T>(
  op: { kind?: unknown; requestId?: unknown },
  call: (timeoutMs: number, cancel?: AbortSignal) => Promise<T>,
): Promise<T> {
  if (op.kind !== 'projectIssueSplit' || typeof op.requestId !== 'string') return call(30_000)
  const controller = new AbortController()
  const { requestId } = op

  running.set(requestId, controller)
  try {
    return await call(SPLIT_TIMEOUT_MS, controller.signal)
  } finally {
    running.delete(requestId)
  }
}
