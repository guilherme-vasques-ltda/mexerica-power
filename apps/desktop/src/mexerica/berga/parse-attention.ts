import {
  isWorkflowId,
  isWorkflowProjectId,
} from '../../../shared/mexerica/project-workflows/model.ts'

import { isRaw, list, optional, text } from './parse-raw.ts'

import type { BergaAttentionItem } from './types.ts'

/**
 * What waits on the person because it failed, was paused or needs approval. An entry without its
 * key, kind and title is dropped, as is a kind this app does not know.
 */
export function parseAttention(raw: unknown): BergaAttentionItem[] {
  if (!isRaw(raw)) throw new Error('Invalid attention list')

  return list(raw.items).flatMap((entry): BergaAttentionItem[] => {
    const key = text(entry.key)
    const title = text(entry.title)

    if (entry.kind === 'page_check') {
      const day = entry.checkDay

      return key && (day === 14 || day === 28)
        ? [
            {
              key,
              kind: 'page_check',
              title: 'Page checks',
              checkDay: day,
              at: text(entry.at) ?? '',
            },
          ]
        : []
    }

    if (
      !key ||
      !title ||
      (entry.kind !== 'task_failed' &&
        entry.kind !== 'step_blocked' &&
        entry.kind !== 'routine_paused' &&
        entry.kind !== 'routine_reconnect' &&
        entry.kind !== 'autopilot_paused' &&
        entry.kind !== 'autopilot_review' &&
        entry.kind !== 'workflow_waiting' &&
        entry.kind !== 'workflow_repair' &&
        entry.kind !== 'workflow_failed')
    )
      return []
    if (entry.kind === 'routine_reconnect') {
      const routineId = text(entry.routineId)
      const recoveryId = text(entry.recoveryId)
      const { routineReconnect } = entry

      if (
        !routineId ||
        !/^[a-f0-9]{24}$/iu.test(routineId) ||
        !recoveryId ||
        !/^[a-f0-9-]{36}$/iu.test(recoveryId) ||
        (routineReconnect !== 'waiting' &&
          routineReconnect !== 'ready' &&
          routineReconnect !== 'check')
      )
        return []

      return [
        {
          key,
          title,
          kind: entry.kind,
          at: text(entry.at) ?? '',
          routineId,
          recoveryId,
          routineReconnect,
        },
      ]
    }
    if (
      entry.kind === 'workflow_waiting' ||
      entry.kind === 'workflow_repair' ||
      entry.kind === 'workflow_failed'
    ) {
      const projectId = text(entry.projectId)
      const runId = text(entry.runId)

      if (!isWorkflowProjectId(projectId) || !isWorkflowId(runId)) return []

      return [
        optional(
          {
            key,
            kind: entry.kind,
            title,
            projectId,
            runId,
            ...(entry.kind === 'workflow_waiting' && entry.resultWithheld === true
              ? { resultWithheld: true as const }
              : {}),
            at: text(entry.at) ?? '',
          },
          entry,
          ['detail', 'sessionId'],
        ),
      ]
    }

    const { triggerId, configRevision } = entry
    const routine =
      entry.kind === 'routine_paused' &&
      isWorkflowId(triggerId) &&
      typeof configRevision === 'number' &&
      Number.isSafeInteger(configRevision) &&
      configRevision >= 0
        ? { triggerId, configRevision }
        : {}

    return [
      optional(
        {
          key,
          kind: entry.kind,
          title,
          ...routine,
          at: text(entry.at) ?? '',
          ...(entry.reasonCode === 'stalled_after_retry' ? { reasonCode: entry.reasonCode } : {}),
          ...(typeof entry.unread === 'number' ? { unread: entry.unread } : {}),
          ...(typeof entry.scans === 'number' ? { scans: entry.scans } : {}),
          ...(typeof entry.opened === 'number' ? { opened: entry.opened } : {}),
        },
        entry,
        ['detail', 'sessionId'],
      ),
    ]
  })
}
