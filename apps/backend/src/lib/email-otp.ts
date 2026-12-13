// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { createHash, createHmac, hkdfSync, randomInt, timingSafeEqual } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { config } from '@/config'
import { db } from '@/lib/db'
import { escapeHtml, InvalidRecipientError, isEmailConfigured, sendEmail } from '@/lib/email'
import { otpEmailHtml, requestedFrom } from '@/lib/email-otp-copy'
import { quotaEmailKey } from '@/lib/email-quota-key'
import { AppError } from '@/lib/errors'
import { signInWithVerifiedEmail } from '@/lib/identity'
import { consumePairQuotaOrLocal } from '@/lib/local-quota'
import { logError, logEvent } from '@/lib/observability'
import { BRAND_NAME } from '@/mexerica/brand'

import type { NuphosUser } from '@/lib/identity'
import type { SignInSource } from '@/lib/request-origin'
import type { Collection, ObjectId } from 'mongodb'

const CODE_TTL_MS = 10 * 60 * 1000
const RESEND_COOLDOWN_MS = 60 * 1000
const MAX_VERIFY_ATTEMPTS = 5
// Each sent code allows MAX_VERIFY_ATTEMPTS guesses, so the per-email daily
// send cap is what bounds brute force; the per-IP cap bounds mailbox flooding.
const EMAIL_SENDS_PER_DAY = 10
const IP_SENDS_PER_HOUR = 30

type EmailOtpDoc = {
  _id?: ObjectId
  email: string
  scope?: string
  codeHash: string
  attempts: number
  createdAt: Date
  expiresAt: Date
}

const otps = (): Collection<EmailOtpDoc> => db().collection<EmailOtpDoc>('email_otps')

/** What a scoped code is for. Each kind keeps its own code per address, apart from sign-in's. */
export type OtpScopeKind = 'social-link' | 'gestao'

const otpKey = (email: string, scope?: string, kind: OtpScopeKind = 'social-link') =>
  scope ? `${kind}:${sha256(email)}` : email

export const discardScopedEmailOtp = (
  email: string,
  scope: string,
  kind: OtpScopeKind = 'social-link',
) => otps().deleteOne({ email: otpKey(normalizeEmail(email), scope, kind), scope })

type ScopedOtp = {
  id: string
  kind?: OtpScopeKind
  expiresAt: Date
  message: (code: string) => { subject: string; text: string }
}

export const emailOtpDeliveryAvailable = () => config.email.devLogOtp || isEmailConfigured()

export async function setupEmailOtpIndexes(): Promise<void> {
  await Promise.all([
    otps().createIndex({ email: 1 }, { unique: true, background: true }),
    otps().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'email_otps_ttl' }),
  ])
}

/**
 * `ip` keys the per-IP send cap; `from` is shown in the email so a stranger's
 * request stands out.
 */
export async function requestEmailOtp(
  email: string,
  ip?: string,
  from: SignInSource = {},
  scope?: ScopedOtp,
): Promise<void> {
  const normalized = normalizeEmail(email)
  const key = otpKey(normalized, scope?.id, scope?.kind)

  if (!config.email.devLogOtp && !isEmailConfigured()) {
    // Nothing can be sent, but a code an operator issued (`mexerica-admin sign-in-code`) can be entered.
    if (!scope && (await otps().findOne({ email: normalized, expiresAt: { $gt: new Date() } })))
      return
    throw new AppError(503, 'email_not_configured', 'Email sign-in is not available on this server')
  }
  if (!SENDABLE_EMAIL.test(normalized)) throw invalidEmail()

  const code = newCode()
  const codeHash = hashCode(scope ? `${key}:${scope.id}` : key, code)
  const now = new Date()
  // Atomic cooldown: the filter only matches docs older than the cooldown, so
  // a fresh doc forces the upsert down the insert path, which the unique email
  // index rejects — concurrent requests can't each trigger a send.
  const cutoff = new Date(now.getTime() - RESEND_COOLDOWN_MS)

  try {
    await otps().updateOne(
      { email: key, createdAt: { $lt: cutoff } },
      {
        $set: {
          ...(scope ? { scope: scope.id } : {}),
          codeHash,
          attempts: 0,
          createdAt: now,
          expiresAt: scope?.expiresAt ?? new Date(now.getTime() + CODE_TTL_MS),
        },
      },
      { upsert: true },
    )
  } catch (err) {
    if (err instanceof MongoServerError && err.code === 11000) {
      throw new AppError(
        429,
        'otp_cooldown',
        'A code was sent recently — wait a minute before requesting another',
      )
    }
    throw err
  }

  // Counted only once the cooldown let the request through, so rejected
  // retries never spend the daily quota. Without Redis (some self-hosted
  // setups), or while it is down, the same caps are counted in this process.
  const quota = await consumePairQuotaOrLocal(
    {
      key: `email-otp:ip:${sha256(ip ?? 'unknown')}`,
      limit: IP_SENDS_PER_HOUR,
      windowSeconds: 3600,
    },
    {
      key: `email-otp:email:${sha256(quotaEmailKey(normalized))}`,
      limit: EMAIL_SENDS_PER_DAY,
      windowSeconds: 86_400,
    },
  )

  if (quota === 'limited') {
    // The code was stored but will never be sent: drop it so it cannot be guessed.
    await otps().deleteOne({ email: key, codeHash })
    throw new AppError(429, 'otp_cooldown', 'Too many codes requested — try again later')
  }

  if (config.email.devLogOtp) {
    logEvent('warn', 'auth.email_otp.dev_code', { email: normalized, sign_in_code: code })

    return
  }

  try {
    const message = scope?.message(code)

    await sendEmail({
      to: normalized,
      subject: message?.subject ?? `${code} is your ${BRAND_NAME} sign-in code`,
      html: message
        ? `<p>${escapeHtml(message.text).replaceAll('\n', '<br>')}</p>`
        : otpEmailHtml(code, from),
      text: message
        ? `${message.text}\n\n${requestedFrom(from)}`
        : `Your ${BRAND_NAME} sign-in code is ${code}. It expires in 10 minutes.\n\n${requestedFrom(from)}\n\nIf you didn't request this, you can ignore this email.`,
    })
  } catch (err) {
    // Undo the stored code so the cooldown doesn't lock the user out of
    // retrying after a delivery failure.
    await otps()
      .deleteOne({ email: key, codeHash })
      .catch(() => {})
    if (err instanceof InvalidRecipientError) throw invalidEmail()
    logError('email_otp.send_failed', err)
    throw new AppError(502, 'otp_send_failed', 'Failed to send the sign-in code — try again')
  }
}

/**
 * Stores a fresh code for `email` and returns it, replacing any earlier one, so
 * an operator can hand it over on a server that does not send email.
 */
export async function issueEmailOtpCode(email: string): Promise<string> {
  const normalized = normalizeEmail(email)
  const code = newCode()
  const now = new Date()

  await otps().updateOne(
    { email: normalized },
    {
      $set: {
        codeHash: hashCode(normalized, code),
        attempts: 0,
        createdAt: now,
        expiresAt: new Date(now.getTime() + CODE_TTL_MS),
      },
    },
    { upsert: true },
  )

  return code
}

export async function verifyEmailOtp(email: string, code: string): Promise<NuphosUser> {
  await consumeEmailOtp(email, code)

  return signInWithVerifiedEmail(normalizeEmail(email))
}

export async function consumeEmailOtp(
  email: string,
  code: string,
  scope?: string,
  kind: OtpScopeKind = 'social-link',
): Promise<void> {
  const normalized = normalizeEmail(email)
  const key = otpKey(normalized, scope, kind)
  const selector = { email: key, ...(scope ? { scope } : {}) }

  if (!/^\d{6}$/.test(code)) {
    throw new AppError(400, 'otp_invalid', 'Incorrect or expired code')
  }

  const doc = await otps().findOneAndUpdate(
    selector,
    { $inc: { attempts: 1 } },
    { returnDocument: 'after' },
  )

  // The TTL reaper is lazy (runs ~every 60s), so expiry must be checked here.
  if (!doc || doc.expiresAt.getTime() <= Date.now()) {
    throw new AppError(400, 'otp_invalid', 'Incorrect or expired code')
  }
  // Keep the locked doc: deleting it would also drop the resend cooldown.
  if (doc.attempts > MAX_VERIFY_ATTEMPTS) {
    throw new AppError(
      429,
      'otp_too_many_attempts',
      'Too many incorrect attempts — request a new code',
    )
  }
  if (!safeEqual(doc.codeHash, hashCode(scope ? `${key}:${scope}` : key, code))) {
    throw new AppError(400, 'otp_invalid', 'Incorrect or expired code')
  }

  const consumed = await otps().findOneAndDelete({
    ...selector,
    codeHash: doc.codeHash,
    attempts: { $lte: MAX_VERIFY_ATTEMPTS },
    expiresAt: { $gt: new Date() },
  })

  if (!consumed) throw new AppError(400, 'otp_invalid', 'Incorrect or expired code')
}

function newCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, '0')
}

const ADDRESS = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/
// What a code is mailed to: dot atoms, '@', hostname labels (RFC 5321 without
// quoted forms), so a typo is answered instead of failing the send. An address
// outside it still signs in with a code an operator issued.
const ATOM = "[a-z0-9!#$%&'*+/=?^_`{|}~-]+"
const LABEL = '[a-z0-9](?:[a-z0-9-]*[a-z0-9])?'
const TLD = '[a-z][a-z0-9-]*[a-z0-9]'
const SENDABLE_EMAIL = new RegExp(`^${ATOM}(?:\\.${ATOM})*@(?:${LABEL}\\.)+${TLD}$`)

function normalizeEmail(email: string): string {
  const normalized = email.trim().toLowerCase()

  if (normalized.length > 254 || !ADDRESS.test(normalized)) throw invalidEmail()

  return normalized
}

function invalidEmail(): AppError {
  return new AppError(
    400,
    'invalid_email',
    "That email address doesn't look right. Check it and try again.",
  )
}

// HMAC keyed with a secret so a leaked collection alone can't be brute forced
// offline across the 6-digit code space. The key is HKDF-derived from the JWT
// secret with an OTP-specific context, so the two domains stay separated
// without another env var.
let otpHmacKey: Buffer | null = null

function hashCode(email: string, code: string): string {
  if (!otpHmacKey) {
    const secret = config.auth.jwtSecret

    if (!secret) {
      throw new Error('MEXERICA_JWT_SECRET or JWT_SECRET_KEY is required for email OTP sign-in')
    }
    otpHmacKey = Buffer.from(hkdfSync('sha256', secret, '', 'nuphos-email-otp-v1', 32))
  }

  return createHmac('sha256', otpHmacKey).update(`${email}:${code}`).digest('hex')
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)

  return left.length === right.length && timingSafeEqual(left, right)
}
