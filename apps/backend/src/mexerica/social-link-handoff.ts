import { createHmac } from 'node:crypto'

import { EncryptJWT, jwtDecrypt } from 'jose'

import { config } from '@/config'
import { nativeAuthSessions } from '@/lib/native-auth'
import { hashToken } from '@/lib/oauth/tokens'
import { findAccountSocialLink } from '@/mexerica/google-link'

const audience = 'mexerica-native-social-link-handoff-v1'
const algorithms = { alg: 'dir', enc: 'A256GCM' } as const
const retrySeconds = 60

function receiptKey() {
  const secret = config.auth.jwtSecret

  return secret ? createHmac('sha256', secret).update(audience).digest() : null
}

export async function makeSocialLinkReceipt(handle: string, code: string, deadline: Date) {
  const key = receiptKey()
  const now = Math.floor(Date.now() / 1000)
  const expires = Math.min(now + retrySeconds, Math.floor(deadline.getTime() / 1000))

  if (!key || expires <= now) return null
  const value = await new EncryptJWT({ handle, code })
    .setProtectedHeader(algorithms)
    .setAudience(audience)
    .setExpirationTime(expires)
    .encrypt(key)

  return { value, maxAge: expires - now }
}

export async function readSocialLinkReceipt(token: string) {
  const key = receiptKey()

  if (!key || token.length > 1024 || !token.includes('.')) return null
  try {
    const { payload } = await jwtDecrypt(token, key, {
      audience,
      keyManagementAlgorithms: [algorithms.alg],
      contentEncryptionAlgorithms: [algorithms.enc],
      requiredClaims: ['exp'],
    })
    const { handle, code } = payload

    if (typeof handle === 'string' && typeof code === 'string') return { handle, code }
  } catch {
    return null
  }

  return null
}

export async function findSocialLinkHandoff({ handle, code }: { handle: string; code: string }) {
  const link = await findAccountSocialLink(handle)
  const now = new Date()

  if (link?.status !== 'ready' || !link.expiresAt || link.expiresAt <= now) return null

  return nativeAuthSessions().findOne({
    _id: hashToken(handle),
    status: 'ready',
    purpose: 'social-link',
    userId: link.userId,
    deliveryCodeHash: hashToken(code),
    expiresAt: { $gt: now },
  })
}
