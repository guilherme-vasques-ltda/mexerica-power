import { isRaw, list, optional, text } from './parse-raw.ts'

import type { BergaAttentionItem } from './types.ts'

/** What waits on the person because it failed or was paused; an entry without its key, kind and title is dropped. */
export function parseAttention(raw: unknown): BergaAttentionItem[] {
  if (!isRaw(raw)) throw new Error('Invalid attention list')

  return list(raw.items).flatMap((entry) => {
    const key = text(entry.key)
    const title = text(entry.title)

    if (
      !key ||
      !title ||
      (entry.kind !== 'task_failed' &&
        entry.kind !== 'step_blocked' &&
        entry.kind !== 'routine_paused')
    )
      return []

    return [
      optional(
        {
          key,
          kind: entry.kind,
          title,
          at: text(entry.at) ?? '',
          ...(entry.reasonCode === 'stalled_after_retry' ? { reasonCode: entry.reasonCode } : {}),
        },
        entry,
        ['detail', 'sessionId'],
      ),
    ]
  })
}
