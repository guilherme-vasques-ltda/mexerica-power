export const WEBHOOK_KEY_ENV = 'MEXERICA_WEBHOOK_ENCRYPTION_KEY'

/** The key variables that seal webhook headers: ours first, then the origin's shared ones. */
export const webhookKeyEnvs = (shared: string[]): string[] => [WEBHOOK_KEY_ENV, ...shared]

/** Saved header values stay with the URL they were saved for; a new URL starts without them. */
export function urlChanged(savedUrl: string, nextUrl: string | undefined): boolean {
  return nextUrl !== undefined && nextUrl !== savedUrl
}
