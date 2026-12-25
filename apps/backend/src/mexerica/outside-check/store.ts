// Who turned the check on, and what went wrong with their keys the last time. The keys themselves
// stay in the voice vault: this keeps no key and no text.
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { accountDeletionRequested } from '@/mexerica/voice/key-store'

import type { CheckProvider } from './providers'

export type KeyProblem = {
  kind: 'refused' | 'limit'
  /** The saved key it happened with: another key starts clean. */
  revision: string
  at: Date
}
export type CheckChoice = {
  enabled: boolean
  problems: Partial<Record<CheckProvider, KeyProblem>>
}
type ChoiceDoc = {
  /** The person. */
  _id: string
  enabled: boolean
  problems?: CheckChoice['problems']
  updatedAt: Date
}

export type CheckChoiceStore = {
  read(userId: string): Promise<CheckChoice>
  setEnabled(userId: string, enabled: boolean): Promise<void>
  /** Turns it off for someone who had it on; writes nothing for anyone else. */
  turnOff(userId: string): Promise<void>
  /** Keeps what went wrong with a key, or clears it; only for a person who has made a choice. */
  setProblem(userId: string, provider: CheckProvider, problem: KeyProblem | null): Promise<void>
}

export const outsideCheckChoices = () => db().collection<ChoiceDoc>('mexerica_outside_check')

export const eraseAccountOutsideCheck = (userId: string) =>
  outsideCheckChoices().deleteOne({ _id: userId })

export async function turnOffOutsideCheck(userId: string): Promise<void> {
  await outsideCheckChoices().updateOne(
    { _id: userId, enabled: true },
    { $set: { enabled: false, updatedAt: new Date() } },
  )
}

export function mongoCheckChoiceStore(
  deletionRequested = accountDeletionRequested,
): CheckChoiceStore {
  return {
    async read(userId) {
      const doc = await outsideCheckChoices().findOne({ _id: userId })

      return { enabled: doc?.enabled === true, problems: doc?.problems ?? {} }
    },
    async setEnabled(userId, enabled) {
      await outsideCheckChoices().updateOne(
        { _id: userId },
        { $set: { enabled, updatedAt: new Date() } },
        { upsert: true },
      )
      // A choice saved while the account's deletion is asked for never outlives the request.
      if (!(await deletionRequested(userId))) return
      await eraseAccountOutsideCheck(userId)
      throw new AppError(409, 'account_deletion_pending', 'This account is being deleted')
    },
    turnOff: turnOffOutsideCheck,
    async setProblem(userId, provider, problem) {
      const field = `problems.${provider}`

      await outsideCheckChoices().updateOne(
        { _id: userId },
        problem ? { $set: { [field]: problem } } : { $unset: { [field]: '' } },
      )
    },
  }
}
