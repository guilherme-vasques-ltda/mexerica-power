import { createHmac } from 'node:crypto'

import { EncryptJWT, jwtDecrypt } from 'jose'

import { config } from '@/config'
import { nativeAuthSessions } from '@/lib/native-auth'
import { hashToken } from '@/lib/oauth/tokens'
import { findAccountSocialLink } from '@/mexerica/google-link'

const audience = 'mexerica-native-social-link-handoff-v1'
const algorithms = { alg: 'dir', enc: 'A256GCM' } as const
const retrySeconds = 60

export type NativeConfirmationFlow = 'sign-in' | 'social-link'

type SocialLinkReceipt = { handle: string; code: string; flow: NativeConfirmationFlow }

function receiptKey() {
  const secret = config.auth.jwtSecret

  return secret ? createHmac('sha256', secret).update(audience).digest() : null
}

export async function makeSocialLinkReceipt(
  handle: string,
  code: string,
  flow: NativeConfirmationFlow,
) {
  const key = receiptKey()

  if (!key) return null
  const value = await new EncryptJWT({ handle, code, flow })
    .setProtectedHeader(algorithms)
    .setAudience(audience)
    .setExpirationTime(Math.floor(Date.now() / 1000) + retrySeconds)
    .encrypt(key)

  return { value, maxAge: retrySeconds }
}

export async function readSocialLinkReceipt(token: string): Promise<SocialLinkReceipt | null> {
  const key = receiptKey()

  if (!key || token.length > 1024 || !token.includes('.')) return null
  try {
    const { payload } = await jwtDecrypt(token, key, {
      audience,
      keyManagementAlgorithms: [algorithms.alg],
      contentEncryptionAlgorithms: [algorithms.enc],
      requiredClaims: ['exp'],
    })
    const { handle, code, flow = 'social-link' } = payload

    if (
      typeof handle === 'string' &&
      typeof code === 'string' &&
      (flow === 'sign-in' || flow === 'social-link')
    )
      return { handle, code, flow }
  } catch {
    return null
  }

  return null
}

export async function findSocialLinkHandoff({ handle, code, flow }: SocialLinkReceipt) {
  const now = new Date()
  const criteria = {
    _id: hashToken(handle),
    status: 'ready' as const,
    deliveryCodeHash: hashToken(code),
    expiresAt: { $gt: now },
  }

  if (flow === 'sign-in')
    return nativeAuthSessions().findOne({ ...criteria, purpose: { $exists: false } })
  const link = await findAccountSocialLink(handle)

  if (link?.status !== 'ready' || !link.expiresAt || link.expiresAt <= now) return null

  return nativeAuthSessions().findOne({
    ...criteria,
    purpose: 'social-link',
    userId: link.userId,
  })
}
