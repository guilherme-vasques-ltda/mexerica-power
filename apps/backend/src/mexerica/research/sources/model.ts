import { redactSecretsSync } from '@/lib/secrets/scan'
import { evaluateDomainPolicy } from '@/mexerica/websearch/domain-policy'

import type { DomainPolicy } from '@/mexerica/websearch/domain-policy'

export const HOUR = 60 * 60 * 1000
export const QUIET_MS = 5 * 60 * 1000

export type SourceOwner = { teamId: string; userId: string; botId: string }
export type SourceSettings = { url: string; refreshHours: number; validHours: number }
export type SourceCopy = {
  title: string
  text: string
  truncated: boolean
  readAt: Date
}
export type ManagedSource = SourceOwner &
  SourceSettings & {
    _id: string
    revision: string
    attemptedAt?: Date
    attemptFailed?: boolean
    copy?: SourceCopy
  }

export type ManagedSourceStore = {
  get(owner: SourceOwner): Promise<ManagedSource | null>
  set(
    owner: SourceOwner,
    revision: string | null,
    settings: SourceSettings | null,
  ): Promise<boolean>
  claim(owner: SourceOwner, revision: string, before: Date, at: Date): Promise<boolean>
  settle(
    owner: SourceOwner,
    revision: string,
    at: Date,
    copy: SourceCopy | null | 'revoked',
  ): Promise<void>
}

export function sourceUrl(value: string, policy: DomainPolicy) {
  const result = evaluateDomainPolicy(value, policy, { enforceAllowlist: true })

  if (!result.ok) return null
  const { url } = result

  if (
    url.protocol !== 'https:' ||
    url.search ||
    url.hash ||
    redactSecretsSync(url.href) !== url.href
  )
    return null

  return url
}

export const expiresAt = (source: ManagedSource) =>
  source.copy ? new Date(source.copy.readAt.getTime() + source.validHours * HOUR) : undefined

export const view = (source: ManagedSource | null) =>
  source
    ? {
        url: source.url,
        revision: source.revision,
        refreshHours: source.refreshHours,
        validHours: source.validHours,
        attemptedAt: source.attemptedAt,
        readAt: source.copy?.readAt,
        expiresAt: expiresAt(source),
        attemptFailed: source.attemptFailed ?? false,
      }
    : null
