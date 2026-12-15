// The fresh proof of identity that starting the Vault again takes (MEP-539, RC1/RC2): made for this
// act only, never the open session, a social sign-in that merely returned, or the step-up window.
// The password goes through the sign-in's own limits; a social provider must sign the person in
// again after the challenge began, as the account's own linked identity; Apple, or a provider that
// does not say when it signed them in, takes a code mailed to the account as well (or the second
// factor). With two-factor on, its code is always asked too. What it yields is a receipt: kept as
// a hash, good once, for this person, session and Vault generation, spent inside the restart.
import { randomBytes, randomUUID } from 'node:crypto'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { isMfaEnabled, verifySecondFactor } from '@/lib/identity/mfa'
import { signInWithPassword } from '@/lib/identity/password'
import { SOCIAL_ID_FIELDS } from '@/lib/identity/social'
import { generateOpaqueToken, hashToken } from '@/lib/oauth/tokens'
import { checkRestartReaders } from '@/mexerica/vault-readers'

import {
  ACT,
  CHALLENGES_PER_HOUR,
  CHALLENGE_TTL_MS,
  MAX_FAILURES,
  RECEIPT_TTL_MS,
  RESTART_EVERY_MS,
  account,
  challenges,
  emailCodeHash,
  failed,
  invalid,
  open,
  remaining,
  requireRestart,
  restarts,
  sameHex,
  sha256,
  tooSoon,
} from './challenge'
import { vaultGeneration } from './generation'

import type { ChallengeDoc, Method } from './challenge'

/** Starts the proof for one method the account has; a social one answers with the browser link. */
export async function startChallenge(
  userId: string,
  sessionId: string | undefined,
  method: Method,
) {
  requireRestart(sessionId)
  const { generation, restartedAt } = await vaultGeneration(userId)

  if (restartedAt && Date.now() - restartedAt.getTime() < RESTART_EVERY_MS) throw tooSoon()
  const person = await account(userId)
  const has = method === 'password' ? !!person.passwordHash : !!person[SOCIAL_ID_FIELDS[method]]

  if (!has)
    throw new AppError(400, 'vault_restart_method', 'This account does not sign in this way')
  await checkRestartReaders(userId)
  const now = new Date()
  const since = new Date(now.getTime() - 60 * 60 * 1000)

  if (
    (await challenges().countDocuments({
      kind: 'challenge',
      userId,
      startedAt: { $gte: since },
    })) >= CHALLENGES_PER_HOUR
  )
    throw new AppError(429, 'vault_restart_attempts', 'Too many attempts; try again in an hour')
  const browser = method === 'password' ? undefined : generateOpaqueToken()
  const doc: ChallengeDoc = {
    _id: randomUUID(),
    kind: 'challenge',
    act: ACT,
    userId,
    sessionId,
    generation,
    method,
    needsMfa: await isMfaEnabled(userId),
    startedAt: now,
    expiresAt: new Date(now.getTime() + CHALLENGE_TTL_MS),
    purgeAt: new Date(now.getTime() + 2 * 60 * 60 * 1000),
    failures: 0,
    ...(browser ? { browserToken: hashToken(browser) } : {}),
  }

  await challenges().insertOne(doc)

  return {
    challengeId: doc._id,
    expiresAt: doc.expiresAt.toISOString(),
    steps: remaining(doc),
    ...(browser
      ? {
          browserUrl: `${config.auth.publicBaseUrl}/auth/social/vault-restart/begin?t=${encodeURIComponent(browser)}`,
        }
      : {}),
  }
}

async function check(id: string, proof: () => Promise<boolean>, field: Partial<ChallengeDoc>) {
  const ok = await proof().catch(async (error: unknown) => {
    await failed(id)
    throw error
  })

  if (!ok) {
    await failed(id)
    throw new AppError(401, 'vault_restart_identity', 'That could not be confirmed')
  }
  await challenges().updateOne({ _id: id }, { $set: field })
}

export type Answers = { password?: string; mfaCode?: string; emailCode?: string }

/**
 * Checks what the person entered; once nothing is left, issues the receipt (once). Every wrong
 * answer counts, and MAX_FAILURES of them end the challenge.
 */
export async function answerChallenge(
  userId: string,
  sessionId: string | undefined,
  challengeId: string,
  answers: Answers,
  ip?: string,
) {
  requireRestart(sessionId)
  let doc = await open(userId, sessionId, challengeId)
  // Turned on since the challenge began: asked as well.
  const needsMfa = doc.needsMfa || (await isMfaEnabled(userId))

  if (needsMfa !== doc.needsMfa)
    await challenges().updateOne({ _id: doc._id }, { $set: { needsMfa } })
  if (answers.password !== undefined && doc.method === 'password' && !doc.passwordOk) {
    const { email } = await account(userId)

    await check(
      doc._id,
      async () =>
        (await signInWithPassword({ email, password: answers.password }, ip)).id === userId,
      { passwordOk: true },
    )
  }
  if (answers.mfaCode !== undefined && needsMfa && !doc.mfaOk)
    await check(doc._id, async () => !!(await verifySecondFactor(userId, answers.mfaCode)), {
      mfaOk: true,
    })
  if (answers.emailCode !== undefined && doc.emailCodeHash && !doc.emailOk) {
    const hash = doc.emailCodeHash

    await check(
      doc._id,
      async () => sameHex(hash, emailCodeHash(doc._id, answers.emailCode ?? '')),
      {
        emailOk: true,
      },
    )
  }
  doc = await open(userId, sessionId, challengeId)
  const steps = remaining(doc)

  if (steps.length) return { steps }
  const receipt = randomBytes(32).toString('base64url')
  const receiptExpiresAt = new Date(Date.now() + RECEIPT_TTL_MS)
  const issued = await challenges().updateOne(
    { _id: doc._id, receipt: { $exists: false }, used: { $exists: false } },
    { $set: { receipt: sha256(receipt), receiptExpiresAt } },
  )

  if (issued.modifiedCount !== 1) throw invalid()

  return { steps, receipt, expiresAt: receiptExpiresAt.toISOString() }
}

export async function setupVaultRestartIndexes(): Promise<void> {
  await Promise.all([
    restarts().createIndex({ purgeAt: 1 }, { expireAfterSeconds: 0 }),
    restarts().createIndex({ userId: 1, kind: 1, startedAt: 1 }),
    restarts().createIndex({ browserToken: 1 }, { sparse: true }),
    restarts().createIndex({ receipt: 1 }, { sparse: true }),
  ])
}
