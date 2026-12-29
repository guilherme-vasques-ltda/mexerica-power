// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { idSchema, parse, state, summary } from './mcp-common'
import { pr } from './rest-shared'

import type { Remote, Target } from './adapter'

// T3 percent-encodes the thread id in its run ids.
export const t3RunId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_:%.-]{0,255}$/)
const linkedPullRequest = z.object({
  projectId: idSchema,
  repository: z.string().max(512),
  number: z.number().int().positive(),
  url: z.string().max(2048),
})
const t3Read = z.object({
  thread: z.object({
    threadId: idSchema,
    projectId: idSchema,
    status: z.string(),
    latestRunId: t3RunId.nullish(),
    activeRunId: t3RunId.nullish(),
    runCount: z.number().int().nonnegative().optional(),
    pendingRequestCount: z.number().int().nonnegative().optional(),
    linkedPullRequest: linkedPullRequest.nullish().catch(undefined),
  }),
  recentRuns: z
    .array(z.object({ runId: t3RunId, status: z.string() }))
    .max(50)
    .optional(),
  items: z.array(
    z.object({
      type: z.string(),
      text: z.string().nullable(),
      runId: t3RunId.nullish(),
      sourceThreadId: idSchema.optional(),
    }),
  ),
})

type Thread = z.infer<typeof t3Read>['thread']

function reviewLink(
  thread: Thread,
  runId: string,
  messages: string[],
  token: string,
): string | undefined {
  const link = thread.linkedPullRequest

  if (!link || link.projectId !== thread.projectId || link.url.includes(token)) return undefined
  try {
    const url = pr(link.url)

    if (
      !url ||
      new URL(url).pathname.toLowerCase() !==
        `/${link.repository.toLowerCase()}/pull/${String(link.number)}`
    )
      return undefined

    // The provider links pull requests to a thread. In a thread with multiple runs,
    // also require a matching link in this run's own messages.
    if (thread.runCount === 1 && thread.latestRunId === runId) return url
    const matchingResult = messages.some((text) =>
      text.split(/[\s()[\]<>"'\x60,;]+/u).includes(url),
    )

    return matchingResult ? url : undefined
  } catch {
    return undefined
  }
}

export function t3State(
  status: string | null | undefined,
): Pick<Remote, 'status' | 'remoteQueued'> {
  return status === 'queued' ? { status: 'running', remoteQueued: true } : { status: state(status) }
}

export function t3Status(
  value: unknown,
  target: Target,
  remote: Remote,
  token: string,
  includeResult: boolean,
): Remote {
  const { thread, recentRuns, items } = parse(t3Read, value)

  if (thread.threadId !== remote.id || thread.projectId !== target.project)
    throw new Error('MCP thread mismatch')

  const sameThreadRun =
    thread.latestRunId != null &&
    (thread.activeRunId == null || thread.activeRunId === thread.latestRunId)
  // Some launches on older servers return only the thread id. A first run can still be
  // identified from that isolated thread. Never adopt the latest run of a multi-run thread.
  const runId =
    remote.runId ?? (sameThreadRun && thread.runCount === 1 ? thread.latestRunId! : undefined)
  const tracked = recentRuns?.find((run) => run.runId === runId)
  const legacyCurrent = recentRuns === undefined && sameThreadRun && runId === thread.latestRunId
  const pendingForRun =
    runId &&
    thread.pendingRequestCount &&
    (thread.activeRunId === runId || (thread.activeRunId === undefined && legacyCurrent))
  const raw = tracked?.status ?? (legacyCurrent ? thread.status : undefined)
  const progress = t3State(raw !== 'queued' && pendingForRun ? 'waiting' : raw)
  const receipt = { id: remote.id, runId, ...progress }

  if (!includeResult || !runId || progress.status === 'unknown' || progress.remoteQueued)
    return receipt

  const messages = items.flatMap((item) =>
    item.type === 'assistant_message' &&
    item.text &&
    (item.sourceThreadId === undefined || item.sourceThreadId === remote.id) &&
    (item.runId === runId || (item.runId === undefined && legacyCurrent && thread.runCount === 1))
      ? [item.text]
      : [],
  )

  return {
    ...receipt,
    summary: summary(messages.join('\n'), token),
    ...(progress.status === 'completed' ? { pr: reviewLink(thread, runId, messages, token) } : {}),
  }
}
