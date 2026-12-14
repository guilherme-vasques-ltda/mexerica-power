import type { Grant } from './contract'

export type ReadProfile = Readonly<
  Pick<Grant, 'profile' | 'issuer' | 'resource' | 'fingerprint'> & {
    scopes: readonly string[]
    name: string
    arguments(value: unknown): Record<string, unknown>
    project(value: unknown): Record<string, unknown>
  }
>

export const reviewedProfiles: readonly ReadProfile[] = Object.freeze([])

export function resolveRead(grant: Grant, name: string, catalog: readonly ReadProfile[]) {
  const granted = new Set(grant.scopes)

  if (granted.size !== grant.scopes.length) return undefined
  const matches = catalog.filter(
    (profile) =>
      profile.profile === grant.profile &&
      profile.resource === grant.resource &&
      profile.issuer === grant.issuer &&
      profile.fingerprint === grant.fingerprint &&
      profile.name === name &&
      profile.scopes.length === grant.scopes.length &&
      new Set(profile.scopes).size === granted.size &&
      profile.scopes.every((scope) => granted.has(scope)),
  )

  return matches.length === 1 ? matches[0] : undefined
}
