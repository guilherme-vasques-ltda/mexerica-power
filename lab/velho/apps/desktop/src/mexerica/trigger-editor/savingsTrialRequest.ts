import type { HomeHttpRequest } from '../home/contract.ts'

export type SavingsTrialOperation =
  | { kind: 'savingsTrial'; triggerId: string }
  | { kind: 'startSavingsTrial'; triggerId: string; taskId: string; consent: true }
  | { kind: 'discardSavingsTrial'; triggerId: string; id: string }

const GUID = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/iu

export function savingsTrialRequest(path: string, op: SavingsTrialOperation): HomeHttpRequest {
  if (op.kind === 'savingsTrial') return { method: 'GET', path }
  if (op.kind === 'startSavingsTrial') {
    if (typeof op.taskId !== 'string' || !GUID.test(op.taskId) || (op.consent as unknown) !== true)
      throw new Error('Invalid task trial')

    return { method: 'POST', path, body: { taskId: op.taskId, consent: true } }
  }
  if (typeof op.id !== 'string' || !GUID.test(op.id)) throw new Error('Invalid trial')

  return { method: 'DELETE', path, body: { id: op.id } }
}
