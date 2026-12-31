// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Corrections for the Entregáveis preview (MEP-2646): fictional, kept in memory, nothing is sent.
import { BOT_LUME, PLAN_ID, TASK_ASK, author, comments } from './entregaveis-data'

import type { DeliverablesOperation } from '../../src/mexerica/projects-area/deliverables/contract'

const at = (hour: string) => `2026-12-19T${hour}:00.000Z`
const bot = { ...author('demo'), by: 'bot' as const, botId: BOT_LUME, sessionId: TASK_ASK }
const event = (action: string, revision: number, by: object, when: string) => ({
  action,
  revision,
  by,
  at: when,
})
const row = (n: number, text: string, more: object, history: object[]) => ({
  id: `50000000-0000-4000-8000-00000000000${String(n)}`,
  deliverableId: PLAN_ID,
  commentId: null as string | null,
  text,
  status: 'open',
  openedRevision: 1,
  candidate: null as object | null,
  confirmation: null as object | null,
  sequence: 1,
  history,
  ...more,
})

const rows = [
  row(1, 'O prazo de entrega para o Sul está errado. São 7 dias.', { candidate: { revision: 2 } }, [
    event('opened', 1, author('bia'), at('14:10')),
    event('suggested', 2, bot, at('18:10')),
  ]),
  row(2, 'Falta dizer quem aprova as fotos.', {}, [
    event('opened', 1, author('demo'), at('15:00')),
  ]),
  row(
    3,
    'Trocar "loja" por "vitrine" no título.',
    {
      status: 'confirmed',
      confirmation: { revision: 2 },
      sequence: 2,
    },
    [
      event('opened', 1, author('bia'), at('14:20')),
      event('confirmed', 2, author('demo'), at('18:20')),
    ],
  ),
]

/** The answer to a correction operation, or nothing when it is about something else. */
export function correctionAnswer(op: DeliverablesOperation, screen: string) {
  if (op.kind === 'openCorrections') {
    const open = rows.filter((entry) => entry.status === 'open').length

    return { ok: true, value: { items: open ? [{ deliverableId: PLAN_ID, open }] : [] } }
  }
  if (op.kind === 'corrections')
    return {
      ok: true,
      value: {
        items: op.deliverableId === PLAN_ID ? rows : [],
        canReport: screen !== 'viewer',
        canConfirm: screen !== 'viewer',
      },
    }
  const now = new Date().toISOString()

  if (op.kind === 'reportCorrection') {
    const text = op.text ?? comments.find((entry) => entry.id === op.commentId)?.body ?? ''
    const made = row(
      rows.length + 1,
      text,
      { commentId: op.commentId ?? null, openedRevision: 2 },
      [event('opened', 2, author('demo'), now)],
    )

    rows.unshift(made)

    return { ok: true, value: { item: made } }
  }
  if (!('correctionId' in op)) return null
  const found = rows.find((entry) => entry.id === op.correctionId)

  if (!found) return { ok: false, status: 404, message: 'Not found' }
  if (op.kind === 'suggestCorrection') {
    found.candidate = { revision: op.revision }
    found.history.push(event('suggested', op.revision, author('demo'), now))
  } else {
    const confirmed = op.kind === 'confirmCorrection'

    found.status = confirmed ? 'confirmed' : 'open'
    found.confirmation = confirmed ? { revision: op.revision } : null
    found.candidate = null
    found.sequence += 1
    found.history.push(
      event(confirmed ? 'confirmed' : 'reopened', confirmed ? op.revision : 2, author('demo'), now),
    )
  }

  return { ok: true, value: { item: found } }
}
