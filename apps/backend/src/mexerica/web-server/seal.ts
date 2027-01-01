// AES-256-GCM with a key made by HKDF from the cookie's number and the server's secret. The number
// is never stored, so what is in Redis cannot be read with Redis and the secret alone.
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto'

export const newId = () => randomBytes(32).toString('base64url')

export const digest = (value: string) => createHash('sha256').update(value).digest('base64url')

const keyOf = (number: string, secret: string) =>
  Buffer.from(hkdfSync('sha256', number, secret, 'mexerica-web-v1', 32))

/** `where` is bound in, so a value copied to another key does not open. */
export function seal(number: string, secret: string, where: string, value: unknown): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', keyOf(number, secret), iv)

  cipher.setAAD(Buffer.from(where))
  const body = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()])

  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url')
}

export function unseal<T>(number: string, secret: string, where: string, sealed: string): T | null {
  try {
    const bytes = Buffer.from(sealed, 'base64url')
    const decipher = createDecipheriv('aes-256-gcm', keyOf(number, secret), bytes.subarray(0, 12), {
      authTagLength: 16,
    })

    decipher.setAAD(Buffer.from(where))
    decipher.setAuthTag(bytes.subarray(12, 28))

    return JSON.parse(
      Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8'),
    ) as T
  } catch {
    return null
  }
}
