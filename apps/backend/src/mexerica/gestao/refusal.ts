import { logError } from '@/lib/observability'

import type { GestaoAuditEntry, recordGestaoEntry } from './audit'
import type { Context } from 'hono'

type Vars = { correlationId: string }
type Status = 400 | 401 | 403 | 404 | 409 | 429 | 503

export const createRefusal =
  (record: typeof recordGestaoEntry, now: () => Date) =>
  async (
    c: Context<{ Variables: Vars }>,
    status: Status,
    entry: Omit<GestaoAuditEntry, 'at' | 'correlationId' | 'outcome'>,
    code: string,
  ) => {
    await record({
      ...entry,
      at: now(),
      correlationId: c.get('correlationId'),
      outcome: 'refused',
    }).catch((error: unknown) => {
      logError('gestao.audit.refusal_not_recorded', error)
    })

    return c.json({ error: { code } }, status)
  }
