import type { SocialClaims, SocialProvider } from '@/lib/identity/social'

/**
 * The name Apple posts beside the code, only the first time a person signs in. Apple does not
 * sign it, so it may name a new account and nothing else.
 */
export function applePostedName(user: unknown): string | undefined {
  if (typeof user !== 'string' || user.length > 2048) return undefined
  try {
    const { firstName, lastName } =
      (JSON.parse(user) as { name?: { firstName?: unknown; lastName?: unknown } } | null)?.name ??
      {}
    const name = [firstName, lastName]
      .filter((part) => typeof part === 'string')
      .join(' ')
      .replace(/[\s\p{Cc}]+/gu, ' ')
      .trim()

    return name.length <= 100 && name ? name : undefined
  } catch {
    return undefined
  }
}

export const withAppleName = (
  provider: SocialProvider,
  claims: SocialClaims,
  user: unknown,
): SocialClaims =>
  provider === 'apple' ? { ...claims, name: claims.name ?? applePostedName(user) } : claims
