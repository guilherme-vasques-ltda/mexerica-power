// A reclaim needs a typed machine reference and its own fresh passkey confirmation.
import { AppError } from '@/lib/errors'

import { reclaimStockMachine } from '../cloud-stock/reclaim'
import { listReclaimableMachines } from '../cloud-stock/reclaim-list'
import { stockMachines } from '../cloud-stock/store'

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
}) => Promise<boolean>

export type ReclaimDeps = {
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

  operations['POST /v1/stock/reclaim'] = {
    action: 'stock.reclaim',
    capability: 'stock.write',
    limit: 'read',
    recordFirst: true,
    target: (body) =>
      typeof body.id === 'string' && MACHINE_ID.test(body.id)
        ? { kind: 'machine', id: body.id }
        : undefined,
    run: async ({ decision, body, now }) => {
      const machineId = body.id

      if (typeof machineId !== 'string' || !MACHINE_ID.test(machineId)) return BAD('invalid_id')
      if (typeof body.reference !== 'string' || !REFERENCE.test(body.reference))
        return BAD('invalid_reference')
      const machine = await stockMachines().findOne({ _id: machineId })

      if (!machine) return BAD('unknown_machine')
      if (machine.providerRef !== body.reference) return BAD('reference_mismatch')
      const { id: operatorId, userId } = decision.operator

      if (
        !(await confirm({
          action: 'stock.reclaim',
          userId,
          sessionId: decision.session.id,
          machineId,
          proof: body.passkey,
        }))
      )
        return BAD('confirmation_required')
      try {
        return {
          body: await reclaim(
            { id: operatorId, role: decision.operator.role },
            machineId,
            body.reference,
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
