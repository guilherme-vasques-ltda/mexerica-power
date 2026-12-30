// Reuse the deployment's content envelope for private results. Bind each ciphertext to its run.
import { config } from '@/config'
import { createSealer } from '@/lib/byos/secrets/shared'

import type { EncryptedSecret } from '@/lib/byos/secrets'

export const personalRunSealer = createSealer({
  subject: 'private automation results',
  keyEnvs: ['LINODE_BYOK_ENCRYPTION_KEY', 'CLOUDFLARE_BYOK_ENCRYPTION_KEY'],
  keyId: () => config.byos.linode.encryptionKeyId,
  recovery: 'Wait for the next automation run.',
})

export function openedPersonalResult(id: string, answer: EncryptedSecret): string | null {
  const parsed = JSON.parse(personalRunSealer.open(answer)) as { id?: unknown; text?: unknown }

  return parsed.id === id && typeof parsed.text === 'string' ? parsed.text : null
}
