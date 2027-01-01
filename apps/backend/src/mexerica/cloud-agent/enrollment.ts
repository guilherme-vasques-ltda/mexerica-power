// The single-use code an operator gets for one registered machine, and the key it becomes.
// Every code starts a new generation, so whatever was installed before stops being heard.

import { createHash, randomBytes } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { AppError } from '@/lib/errors'

import { endPreviousInstall } from '../cloud-binding/reinstall'
import { renewGeneration } from '../cloud-stock/machines'
import { hasReentryWipe } from '../cloud-stock/reentry-proof'
import { stockMachines } from '../cloud-stock/store'

import { ENROLLMENT_CODE_PREFIX, ENROLLMENT_TTL_MS } from './contract'
import { stockGeneration } from './generation'
import { agentMachines, ensureAgentIndexes } from './store'

export const sha256 = (value: string) => createHash('sha256').update(value).digest('base64url')

const moved = () =>
  new AppError(409, 'generation_changed', 'This machine changed meanwhile; try again')

/** Ends the current install: its key and any unused code stop working. */
export async function renewMachine(machineId: string, now = new Date()): Promise<number> {
  const current = await stockGeneration(machineId)

  if (current === null) throw new AppError(404, 'not_found', 'Machine not found')
  const generation = await renewGeneration(machineId, current, now)

  if (generation === null) throw moved()
  await ensureAgentIndexes()
  await agentMachines().updateOne(
    { _id: machineId },
    {
      $set: { generation },
      $unset: {
        codeHash: '',
        codeExpiresAt: '',
        publicKey: '',
        lastSentAt: '',
        lastClaimAt: '',
        egressHash: '',
        encryptedAddress: '',
        quarantine: '',
      },
    },
    { upsert: true },
  )
  await endPreviousInstall(machineId)

  return generation
}

/** The code is returned once and only its hash is kept. The caller authorizes the operator. */
export async function issueEnrollment(
  machineId: string,
  now = new Date(),
): Promise<{ code: string; expiresAt: Date; generation: number }> {
  const machine = await stockMachines().findOne({ _id: machineId })

  if (machine?.reentryRequired && !hasReentryWipe(machine))
    throw new AppError(409, 'isolation_unproven', 'Confirm the wipe before enrolling this install')
  const generation = await renewMachine(machineId, now)
  const code = `${ENROLLMENT_CODE_PREFIX}${randomBytes(32).toString('base64url')}`
  const expiresAt = new Date(now.getTime() + ENROLLMENT_TTL_MS)
  const saved = await agentMachines().updateOne(
    { _id: machineId, generation },
    { $set: { codeHash: sha256(code), codeExpiresAt: expiresAt } },
  )

  if (!saved.matchedCount) throw moved()

  return { code, expiresAt, generation }
}

/** What both ends show the operator, to compare before the machine is verified. */
export const keyConfirmation = (publicKey: string) =>
  createHash('sha256').update(publicKey).digest('hex').slice(0, 12)

/**
 * Binds the code to the machine's own key. The same key may ask again while the code lasts, for
 * an answer lost on the way; any other key is refused. Null when the code is not usable.
 */
export async function redeemEnrollment(
  input: { code: string; publicKey: string },
  now = new Date(),
): Promise<{ generation: number; confirmation: string } | null> {
  const { code, publicKey } = input

  await ensureAgentIndexes()
  const usable = {
    codeHash: sha256(code),
    codeExpiresAt: { $gt: now },
    $or: [{ publicKey: { $exists: false } }, { publicKey }],
  }
  const machine = await agentMachines().findOne(usable)

  if (!machine) return null
  if ((await stockGeneration(machine._id)) !== machine.generation) return null
  try {
    const bound = await agentMachines().updateOne(
      { ...usable, _id: machine._id },
      { $set: { publicKey } },
    )

    if (!bound.matchedCount) return null
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) return null
    throw error
  }

  return { generation: machine.generation, confirmation: keyConfirmation(publicKey) }
}
