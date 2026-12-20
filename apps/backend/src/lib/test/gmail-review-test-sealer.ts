// A sealer with a fixed test key, for the Gmail review store outside production.
import { createSealer } from '@/lib/byos/secrets/shared'

const KEY_ENV = 'MEXERICA_TEST_GMAIL_REVIEW_KEY'

process.env[KEY_ENV] ??= 'ab'.repeat(32)

export const testReviewSealer = createSealer({
  subject: 'test Gmail reviews',
  keyEnvs: [KEY_ENV],
  keyId: () => 'test',
  recovery: 'Ask again.',
})
