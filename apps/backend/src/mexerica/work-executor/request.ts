import { agentConversations } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { SETTINGS } from './contract'

import type { WorkRequest, WorkSetting } from './contract'
import type { ThreadModelPick } from '@/lib/agent/thread-runtime'

export type NotApplied = { setting: WorkSetting; value: string }

/** A refusal is expected; anything else is worth a log line. */
const refused = (error: unknown) =>
  error instanceof Error &&
  error.cause instanceof AppError &&
  error.cause.code === 'invalid_runtime_config'

/**
 * Each of the parent's settings carries over, the model first; one that cannot be applied is left
 * to the agent's default and returned. Inheriting never stops the delegation.
 */
export async function inheritSettings(
  parent: ThreadModelPick,
  apply: (pick: ThreadModelPick) => Promise<unknown>,
): Promise<NotApplied[]> {
  const notApplied: NotApplied[] = []

  for (const setting of SETTINGS) {
    const value = parent[setting]

    try {
      await apply({ [setting]: value })
    } catch (error) {
      if (!refused(error)) logError('agent.work_executor.inherit_failed', error, { setting })
      if (value) notApplied.push({ setting, value })
    }
  }

  return notApplied
}

export async function recordWorkRequest(
  thread: { sessionId: string; userId: string; teamId: string },
  agent: { runtimeId?: string; runtimeLabel?: string; agentChosen: boolean },
  settings: ThreadModelPick,
  source: 'chosen' | 'inherited',
  notApplied: NotApplied[] = [],
): Promise<void> {
  const request: WorkRequest = {
    at: new Date(),
    agentChosen: agent.agentChosen,
    ...(agent.runtimeId ? { runtimeId: agent.runtimeId } : {}),
    ...(agent.runtimeLabel ? { runtimeLabel: agent.runtimeLabel } : {}),
  }

  for (const setting of SETTINGS) {
    const value = settings[setting]

    if (value)
      request[setting] = {
        value,
        source,
        applied: !notApplied.some((entry) => entry.setting === setting),
      }
  }
  try {
    await agentConversations().updateOne(
      thread,
      { $set: { mexericaWorkRequest: request } },
      { upsert: false },
    )
  } catch (error) {
    logError('agent.work_executor.request_failed', error, { session_id: thread.sessionId })
  }
}

export function notAppliedOf(request: WorkRequest | undefined): NotApplied[] {
  return SETTINGS.flatMap((setting) => {
    const asked = request?.[setting]

    return asked && !asked.applied ? [{ setting, value: asked.value }] : []
  })
}

/** What the delegating agent is told, so a setting is never dropped in silence. */
export function notAppliedNotice(notApplied: NotApplied[] | undefined) {
  if (!notApplied?.length) return {}

  return {
    notApplied,
    warning: `${notApplied
      .map(({ setting, value }) => `${setting} "${value}"`)
      .join(', ')} could not be applied, so the thread runs with that agent's default instead.`,
  }
}
