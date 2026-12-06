import type { ObjectId } from 'mongodb'

export const WEBHOOK_KEY_ENV = 'MEXERICA_WEBHOOK_ENCRYPTION_KEY'

/** The key variables that seal webhook headers: ours first, then the origin's shared ones. */
export const webhookKeyEnvs = (shared: string[]): string[] => [WEBHOOK_KEY_ENV, ...shared]

/** Saved header values stay with the URL they were saved for; a new URL starts without them. */
export function urlChanged(savedUrl: string, nextUrl: string | undefined): boolean {
  return nextUrl !== undefined && nextUrl !== savedUrl
}

/** An update lands only on the saved state it was decided from, so URL and headers change together. */
export const savedState = (hook: { _id: ObjectId; url: string; updatedAt: Date }) => ({
  _id: hook._id,
  url: hook.url,
  updatedAt: hook.updatedAt,
})

/** Strictly later than the saved state, so two updates never share a revision. */
export const nextRevision = (savedAt: Date): Date =>
  new Date(Math.max(Date.now(), savedAt.getTime() + 1))
