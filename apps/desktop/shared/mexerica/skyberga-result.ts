// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isReceiptId } from '../../../../packages/skyberga/src/bar.ts'
import {
  counter,
  id,
  literal,
  record,
  refine,
  union,
} from '../../../../packages/skyberga/src/schema.ts'

import type { Infer } from '../../../../packages/skyberga/src/schema.ts'

export const STEP_RESULT_IPC = 'skyberga:v2:step-result'
export const RESULT_LEASE_MS = 15_000

export const sending = literal('send', 'message')
export const saving = literal('save', 'note', 'file')
export const finalAction = union(sending, saving, literal('submit', 'delete'))

const line = refine(
  record({
    action: union(finalAction, literal('open', 'type', 'click', 'key', 'scroll')),
    outcome: literal(
      'changed',
      'sent',
      'saved',
      'answered',
      'uncertain',
      'skipped',
      'cancelled',
      'noNotice',
    ),
  }),
  ({ action, outcome }) =>
    (outcome !== 'answered' || action === 'submit') &&
    (outcome !== 'sent' || sending(action)) &&
    (outcome !== 'saved' || saving(action)) &&
    (outcome !== 'changed' || !finalAction(action)),
)

export type ResultLine = Infer<typeof line>

const valid = refine(
  record(
    {
      teamId: id,
      conversationId: id,
      messageId: id,
      validUntil: counter,
      status: literal('running', 'finished', 'unknown'),
      lines: (v: unknown): v is ResultLine[] =>
        Array.isArray(v) && v.length <= 20 && Array.from(v).every(line),
    },
    { receiptId: isReceiptId },
  ),
  ({ status, lines, receiptId }) =>
    status === 'running' ||
    ((status === 'unknown') === (lines.length === 0) &&
      (status !== 'unknown' || receiptId === undefined)),
)

export type StepResult = Infer<typeof valid>
export const isStepResult = union(valid, literal(null))
