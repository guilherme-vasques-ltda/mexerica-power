import { redactSecrets } from '@/lib/secrets/scan'

/** Every text inside `value` with its keys masked, each read on its own. */
export async function withoutSecrets(value: unknown): Promise<unknown> {
  if (typeof value === 'string') return (await redactSecrets(value)).redacted
  if (Array.isArray(value)) return Promise.all(value.map(withoutSecrets))
  if (!value || typeof value !== 'object') return value

  return Object.fromEntries(
    await Promise.all(
      Object.entries(value).map(
        async ([key, child]) => [key, await withoutSecrets(child)] as const,
      ),
    ),
  )
}
