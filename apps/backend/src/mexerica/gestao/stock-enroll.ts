// The install code of a stock machine that no order holds. It ends the install the machine had, so
// it asks for more than a session: the operator types the machine's reference, and a confirmation
// of that one action has to be given. Until the server can ask for one (a passkey per action), no
// verifier is wired and the operation does not exist.
import { issueEnrollment } from '../cloud-agent/enrollment'
import { setStockMachine } from '../cloud-stock/operator'
import { confirmReentryWipe } from '../cloud-stock/reentry'
import { stockMachines } from '../cloud-stock/store'
import { AppError } from '@/lib/errors'

import type { Operation, OperationResult } from './operations'
import type { ReentryWipeEvidence, VerifyReentryWipe } from '../cloud-stock/reentry'

/** Whether this operator confirmed, just now and for this machine, a new install code. */
export type ConfirmEnrollment = (asked: {
  action: 'stock.enroll'
  userId: string
  sessionId: string
  machineId: string
  proof: unknown
}) => Promise<boolean>

export type EnrollDeps = {
  confirmEnrollment?: ConfirmEnrollment
  confirmReentry?: VerifyReentryWipe
  issue?: typeof issueEnrollment
}

const BAD = (code: string): OperationResult => ({ status: 400, body: { error: { code } } })
const MACHINE_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const WIPE_REFERENCE = /^[\w-]{1,64}$/

function errorResult(error: unknown): OperationResult {
  if (!(error instanceof AppError)) throw error

  return { status: error.status === 404 ? 404 : 409, body: { error: { code: error.code } } }
}

function wipeEvidence(value: unknown): ReentryWipeEvidence | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const evidence = value as Record<string, unknown>

  if (
    Object.keys(evidence).length !== 4 ||
    typeof evidence.machineId !== 'string' ||
    !Number.isSafeInteger(evidence.generation) ||
    evidence.method !== 'wiped' ||
    typeof evidence.reference !== 'string' ||
    !WIPE_REFERENCE.test(evidence.reference)
  )
    return null

  return evidence as ReentryWipeEvidence
}

export function enrollOperations(deps: EnrollDeps): Record<string, Operation> {
  const confirm = deps.confirmEnrollment
  const issue = deps.issue ?? issueEnrollment

  if (!confirm) return {}

  return {
    'POST /v1/stock/enroll': {
      action: 'stock.enroll',
      capability: 'stock.write',
      limit: 'read',
      recordFirst: true,
      target: (body) =>
        typeof body.id === 'string' && MACHINE_ID.test(body.id)
          ? { kind: 'machine', id: body.id }
          : undefined,
      run: async ({ decision, body, now }) => {
        const { id: operatorId, userId, role } = decision.operator
        const machineId = body.id

        if (typeof machineId !== 'string' || !MACHINE_ID.test(machineId)) return BAD('invalid_id')
        const machine = await stockMachines().findOne({ _id: machineId })

        if (!machine) return BAD('unknown_machine')
        if (machine.orderId) return BAD('machine_held')
        if (body.reference !== machine.providerRef) return BAD('reference_mismatch')
        if (
          !(await confirm({
            action: 'stock.enroll',
            userId,
            sessionId: decision.session.id,
            machineId,
            proof: body.passkey,
          }))
        )
          return BAD('confirmation_required')
        const operator = { id: operatorId, role }

        if (machine.reentryRequired) {
          const evidence = wipeEvidence(body.wipeEvidence)

          if (!evidence) return BAD('isolation_evidence_required')
          if (!deps.confirmReentry) return BAD('isolation_verifier_unavailable')
          try {
            await confirmReentryWipe(operator, machineId, evidence, deps.confirmReentry, now)
          } catch (error) {
            return errorResult(error)
          }
        }

        // Out of the offer first, so no order can take it between the check and the new install.
        await setStockMachine(operator, machineId, { verified: false }, now)
        if ((await stockMachines().findOne({ _id: machineId }))?.orderId) {
          await setStockMachine(operator, machineId, { verified: machine.verified }, now)

          return BAD('machine_held')
        }
        let enrolled: Awaited<ReturnType<typeof issue>>

        try {
          enrolled = await issue(machineId, now)
        } catch (error) {
          return errorResult(error)
        }

        // The only time the code leaves: the server keeps its hash, the record keeps neither.
        return { body: { code: enrolled.code, expiresAt: enrolled.expiresAt.toISOString() } }
      },
    },
  }
}
