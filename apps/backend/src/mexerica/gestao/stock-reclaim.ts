// A reclaim needs a typed machine reference and its own fresh passkey confirmation.
import { AppError } from '@/lib/errors'

import { reclaimStockMachine } from '../cloud-stock/reclaim'
import { listReclaimableMachines } from '../cloud-stock/reclaim-list'
import { stockMachines } from '../cloud-stock/store'

import type { Asker } from './confirmations'
import type { Operation, OperationResult } from './operations'
import type { listReclaimableMachines as ListReclaimable } from '../cloud-stock/reclaim-list'
import type { RetainedPaymentPort } from '../cloud-checkout/ports'
import type { reclaimStockMachine as Reclaim } from '../cloud-stock/reclaim'

export type ConfirmReclaim = (asked: {
  action: 'stock.reclaim'
  userId: string
  sessionId: string
  machineId: string
  proof: unknown
  asker: Asker
  /** The panel's own address, which the passkey answer must be signed for. */
  origin: string
  now: Date
}) => Promise<boolean>

export type ReclaimDeps = {
  askReclaim?: (
    asker: Asker,
    machineId: string,
    now: Date,
  ) => Promise<{ ticket: string; options: unknown } | null>
  confirmReclaim?: ConfirmReclaim
  paymentPort?: RetainedPaymentPort
  listReclaimable?: typeof ListReclaimable
  reclaim?: typeof Reclaim
}

const BAD = (code: string): OperationResult => ({ status: 400, body: { error: { code } } })
const MACHINE_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const REFERENCE = /^[A-Za-z0-9][A-Za-z0-9_-]{2,63}$/

function errorResult(error: unknown): OperationResult {
  if (!(error instanceof AppError)) throw error

  return { status: error.status === 404 ? 404 : 409, body: { error: { code: error.code } } }
}

const askerOf = (input: Parameters<Operation['run']>[0]): Asker => ({
  userId: input.decision.operator.userId,
  sessionId: input.decision.session.id,
  clientIp: input.clientIp,
})

const machineTarget = (body: Record<string, unknown>) =>
  typeof body.id === 'string' && MACHINE_ID.test(body.id)
    ? { kind: 'machine' as const, id: body.id }
    : undefined

/** The machine the operator named, by its id and its typed reference. */
async function namedMachine(
  body: Record<string, unknown>,
): Promise<{ machineId: string; reference: string } | { refused: OperationResult }> {
  const { id, reference } = body

  if (typeof id !== 'string' || !MACHINE_ID.test(id)) return { refused: BAD('invalid_id') }
  if (typeof reference !== 'string' || !REFERENCE.test(reference))
    return { refused: BAD('invalid_reference') }
  const machine = await stockMachines().findOne({ _id: id })

  if (!machine) return { refused: BAD('unknown_machine') }
  if (machine.providerRef !== reference) return { refused: BAD('reference_mismatch') }

  return { machineId: id, reference }
}

export function reclaimOperations(deps: ReclaimDeps = {}): Record<string, Operation> {
  const list = deps.listReclaimable ?? listReclaimableMachines
  const reclaim = deps.reclaim ?? reclaimStockMachine
  const confirm = deps.confirmReclaim
  const paymentPort = deps.paymentPort
  const operations: Record<string, Operation> = {
    'GET /v1/stock/reclaimable': {
      action: 'stock.reclaimable.read',
      capability: 'stock.read',
      limit: 'read',
      recordFirst: true,
      run: async ({ decision, now }) => ({
        body: await list({ id: decision.operator.id, role: decision.operator.role }, now),
      }),
    },
  }

  if (!confirm || !paymentPort) return operations
  const ask = deps.askReclaim

  if (ask)
    operations['POST /v1/stock/reclaim/ask'] = {
      action: 'stock.reclaim-ask',
      capability: 'stock.write',
      limit: 'read',
      recordFirst: true,
      target: machineTarget,
      run: async (input) => {
        const asked = await namedMachine(input.body)

        if ('refused' in asked) return asked.refused
        const confirmation = await ask(askerOf(input), asked.machineId, input.now)

        return confirmation
          ? { body: confirmation }
          : { status: 409, body: { error: { code: 'passkey_required' } } }
      },
    }

  operations['POST /v1/stock/reclaim'] = {
    action: 'stock.reclaim',
    capability: 'stock.write',
    limit: 'read',
    recordFirst: true,
    target: machineTarget,
    run: async (input) => {
      const { decision, body, now } = input
      const asked = await namedMachine(body)

      if ('refused' in asked) return asked.refused
      const { machineId, reference } = asked
      const { id: operatorId, userId } = decision.operator

      if (
        !(await confirm({
          action: 'stock.reclaim',
          userId,
          sessionId: decision.session.id,
          machineId,
          proof: body.passkey,
          asker: askerOf(input),
          origin: input.origin,
          now,
        }))
      )
        return BAD('confirmation_required')
      try {
        return {
          body: await reclaim(
            { id: operatorId, role: decision.operator.role },
            machineId,
            reference,
            now,
            undefined,
            paymentPort,
          ),
        }
      } catch (error) {
        return errorResult(error)
      }
    },
  }

  return operations
}
