import { optional } from '@/config/env'
import { createSealer } from '@/lib/byos/secrets/shared'
import { AppError } from '@/lib/errors'

/** The Otto keys at rest: their own key, or the server's BYOK key it falls back to. */
export const ottoSealer = createSealer({
  subject: 'Otto keys',
  keyEnvs: [
    'MEXERICA_OTTO_ENCRYPTION_KEY',
    'LINODE_BYOK_ENCRYPTION_KEY',
    'CLOUDFLARE_BYOK_ENCRYPTION_KEY',
  ],
  keyId: () => optional('MEXERICA_OTTO_ENCRYPTION_KEY_ID') ?? 'default',
  recovery: 'Connect the Otto account again.',
})

/** On by default; `MEXERICA_OTTO_ENABLED=false` turns it off for everyone on this server. */
export function ottoAvailable(): boolean {
  return optional('MEXERICA_OTTO_ENABLED')?.toLowerCase() !== 'false' && ottoSealer.available()
}

export function requireOtto(): void {
  if (!ottoAvailable()) throw new AppError(404, 'otto_unavailable', 'Otto is not available')
}
