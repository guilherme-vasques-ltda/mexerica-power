import { redactSecretsSync } from '@/lib/secrets/scan'

// The scan costs more than the rest of a line, and lines repeat methods, versions and error codes.
const SHORT = 64
const MAX_CLEAN = 2_000
/** Short strings scanned already and found to hold no secret. Never one that did. */
const clean = new Set<string>()

/** `redactSecretsSync` for text that repeats, as the fields of a log line do. */
export function redactRepeated(value: string): string {
  if (clean.has(value)) return value
  const safe = redactSecretsSync(value)

  if (safe === value && value.length <= SHORT) {
    if (clean.size >= MAX_CLEAN) clean.clear()
    clean.add(value)
  }

  return safe
}
