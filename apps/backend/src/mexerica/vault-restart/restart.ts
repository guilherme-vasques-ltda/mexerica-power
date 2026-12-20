// Starting the Vault again (MEP-539, "start again now"), for someone who lost every device in it.
// In one transaction, under the Vault's lock: the receipt is spent, the generation moves, every
// device of the earlier one is retired and kept with its items, entries and files under the
// earlier generation's owner key (generation.ts), the earlier one's open device proofs go, and the
// session that proved who it is enrolls its new device as the first of the new Vault. Any failure
// undoes all of it, so no Vault is ever left empty for the next device to claim. Afterwards: the
// sessions tied to the retired devices end, and by default every other session too; the account
// is mailed; the event is recorded with no secret in it.
import { randomUUID } from 'node:crypto'

import { db, withTransaction } from '@/lib/db'
import { escapeHtml, isEmailConfigured, sendEmail } from '@/lib/email'
import { AppError } from '@/lib/errors'
import { revokeOtherUserSessions, revokeUserSession } from '@/lib/identity/sessions'
import { logEvent } from '@/lib/observability'
import { exclusive, listVaultDevices } from '@/lib/vault'
import { BRAND_NAME } from '@/mexerica/brand'
import { proofs } from '@/mexerica/vault-approval/proof'
import { checkRestartReaders } from '@/mexerica/vault-readers'

import { eraseVaultFiles } from '../vault-entries/files'

import { restartMail } from './copy'

import {
  GENERATION_COLLECTIONS,
  accountKey,
  accounts,
  archivedOwner,
  restartedElsewhere,
  retiredSession,
  vaultGeneration,
} from './generation'
import { RESTART_EVERY_MS, requireRestart, restarts, sha256, tooSoon } from './challenge'

import type { Mailer } from './email-code'
import type { ClientSession } from 'mongodb'

export const mailer: Mailer = {
  available: isEmailConfigured,
  send: (to, message) => sendEmail({ to, ...message }),
}

let mail = mailer

/** For tests: where the mail goes. */
export function useRestartMailer(next: Mailer) {
  mail = next
}

export const restartMailer = () => mail

export type RestartInput = {
  receipt: string
  name: string
  publicKey: string
  /** End every other session of the account; on unless the person unticks it. */
  endOtherSessions?: boolean
}

/** For tests: runs inside the transaction, after the retirement and before the enrollment. */
export type RestartHooks = { beforeEnroll?: (session: ClientSession) => Promise<void> }

type Tied = { _id: string; sessionId?: string; state?: string }

export async function restartVault(
  userId: string,
  sessionId: string | undefined,
  input: RestartInput,
  hooks: RestartHooks = {},
) {
  requireRestart(sessionId)
  if (await retiredSession(userId, sessionId)) throw restartedElsewhere()
  const _id = accountKey(userId)

  if (!_id) throw new AppError(404, 'not_found', 'Not found')
  const deviceId = randomUUID()
  let done = { generation: 0, retired: [] as Tied[], hadVault: false }

  await exclusive(userId, () =>
    withTransaction(async (session) => {
      const { generation, restartedAt } = await vaultGeneration(userId, session)

      await checkRestartReaders(userId, session)
      const now = new Date()
      const spent = await restarts().findOneAndUpdate(
        {
          kind: 'challenge',
          act: 'vault_restart',
          receipt: sha256(input.receipt),
          userId,
          sessionId,
          generation,
          used: { $exists: false },
          receiptExpiresAt: { $gt: now },
        },
        { $set: { used: true } },
        { session },
      )

      if (!spent)
        throw new AppError(
          403,
          'vault_restart_proof_invalid',
          'Confirm who you are again to start your Vault again',
        )
      if (restartedAt && now.getTime() - restartedAt.getTime() < RESTART_EVERY_MS) throw tooSoon()
      const next = generation + 1
      const moved = await accounts().updateOne(
        { _id, vaultGeneration: generation ? generation : { $exists: false } },
        { $set: { vaultGeneration: next, vaultRestartedAt: now } },
        { session },
      )

      if (moved.modifiedCount !== 1)
        throw new AppError(409, 'vault_restart_conflict', 'Your Vault changed; try again')
      const owner = archivedOwner(userId, generation)
      const archived = { userId: owner, vaultOwner: userId, vaultGeneration: generation }
      const retired = await db()
        .collection<Tied>('vault_devices')
        .find({ userId }, { session, projection: { _id: 1, sessionId: 1, state: 1 } })
        .toArray()

      await db()
        .collection('vault_devices')
        .updateMany(
          { userId },
          [{ $set: { ...archived, retiredFrom: '$state', state: 'retired', retiredAt: now } }],
          { session },
        )
      // A device that only waited for approval never held anything: it is no Vault to lose.
      let kept = retired.filter((one) => one.state === 'enrolled').length

      for (const name of GENERATION_COLLECTIONS.slice(1))
        kept += (
          await db().collection(name).updateMany({ userId }, { $set: archived }, { session })
        ).modifiedCount
      await proofs().deleteMany({ userId }, { session })
      await hooks.beforeEnroll?.(session)
      await db()
        .collection('vault_devices')
        .insertOne(
          {
            _id: deviceId as never,
            userId,
            name: input.name,
            publicKey: input.publicKey,
            state: 'enrolled',
            createdAt: now,
            enrolledAt: now,
            sessionId,
            vaultGeneration: next,
          },
          { session },
        )
      await restarts().insertOne(
        {
          _id: randomUUID(),
          kind: 'restart',
          userId,
          generation: next,
          deviceId,
          retiredDevices: retired.length,
          at: now,
        },
        { session },
      )
      done = { generation: next, retired, hadVault: kept > 0 }
    }),
  )
  const ended = await endSessions(userId, sessionId, done.retired, input.endOtherSessions !== false)
  const device = (await listVaultDevices(userId)).find((one) => one.id === deviceId)

  logEvent('info', 'vault.restart', {
    user_id: userId,
    generation: done.generation,
    device_id: deviceId,
    retired_devices: done.retired.length,
    sessions_ended: ended,
  })
  await notifyRestart(userId, input.name, done.hadVault)

  return { generation: done.generation, device, sessionsEnded: ended }
}

/** Never the caller's session: the retired devices' own, then (by default) every other one. */
async function endSessions(userId: string, keep: string, retired: Tied[], everyOther: boolean) {
  let ended = 0

  for (const { sessionId } of retired)
    if (
      sessionId &&
      sessionId !== keep &&
      (await revokeUserSession(userId, sessionId).catch(() => false))
    )
      ended++
  if (everyOther) ended += await revokeOtherUserSessions(userId, keep).catch(() => 0)

  return ended
}

/**
 * Best effort, as the other security mails: a failed mail never undoes the restart. No IP. In the
 * account's language; an account that had nothing before reads that its Vault was set up.
 */
async function notifyRestart(userId: string, deviceName: string, hadVault: boolean) {
  const _id = accountKey(userId)
  const person =
    _id &&
    (await db()
      .collection<{ _id: typeof _id; email: string; language?: string }>('users')
      .findOne({ _id }, { projection: { email: 1, language: 1 } }))

  if (!person || !mail.available()) return
  const copy = restartMail(person.language, {
    brand: BRAND_NAME,
    when: new Date().toUTCString(),
    device: deviceName,
    hadVault,
  })

  try {
    await mail.send(person.email, {
      subject: copy.subject,
      text: `${copy.line}\n\n${copy.notYou}`,
      html: `<p>${escapeHtml(copy.line)}</p><p style="color:#55555e">${escapeHtml(copy.notYou)}</p>`,
    })
  } catch (error) {
    logEvent('warn', 'vault.restart.notify_failed', {
      error: error instanceof Error ? error.message : String(error),
    })
  }
}

/** What any session of the account may read: whether the Vault was started again, and when. */
export async function restartNotice(userId: string, sessionId: string | undefined) {
  requireRestart(sessionId)
  const { generation, restartedAt } = await vaultGeneration(userId)

  return {
    generation,
    restartedAt: restartedAt?.toISOString() ?? null,
    retiredHere: await retiredSession(userId, sessionId),
  }
}

/** The account's earlier generations and restart records, for the account's erasure (RC9). */
export async function eraseVaultRestarts(userId: string) {
  const owners = await db()
    .collection('mexerica_vault_files')
    .distinct('userId', { vaultOwner: userId })

  for (const owner of owners) await eraseVaultFiles(String(owner))
  for (const name of GENERATION_COLLECTIONS)
    if (name !== 'mexerica_vault_files')
      await db().collection(name).deleteMany({ vaultOwner: userId })

  return restarts().deleteMany({ userId })
}
