// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isSkybergaGrant } from '../../../../../packages/skyberga/src/v1.2.ts'
import type { SkybergaGrant } from '../../../../../packages/skyberga/src/v1.2.ts'

export type SessionOwner = Pick<SkybergaGrant, 'deviceId' | 'userId' | 'conversationId'>
type Session = SkybergaGrant & { expiresAt: number; revoked: boolean; ended: boolean }

/** Authority supplied by the authenticated desktop session dispatcher. */
type GrantOptions = { enabled: () => boolean; now?: () => number; ttlMs?: number }

export function sameOwner(a: SessionOwner, b: SessionOwner): boolean {
  return a.deviceId === b.deviceId && a.userId === b.userId && a.conversationId === b.conversationId
}

export function sameGrant(a: SkybergaGrant, b: SkybergaGrant): boolean {
  return (
    sameOwner(a, b) &&
    a.sessionId === b.sessionId &&
    a.generation === b.generation &&
    a.mode === b.mode
  )
}

/** One authority per authenticated device controller. No inherited access grants. */
export function createSessionGrants(options: GrantOptions) {
  const now = options.now ?? Date.now
  const ttl = options.ttlMs ?? 5 * 60_000
  let current: Session | undefined

  if (!Number.isSafeInteger(ttl) || ttl <= 0)
    throw new RangeError('Invalid Skyberga grant lifespan')

  const fresh = (session: Session) => now() < session.expiresAt
  const live = (session: Session) => !session.ended && !session.revoked && fresh(session)

  function issue(owner: SessionOwner, grant: unknown): SkybergaGrant | null {
    if (!options.enabled() || !isSkybergaGrant(grant) || !sameOwner(owner, grant)) return null
    if (current?.sessionId === grant.sessionId) {
      if (
        current.ended ||
        !fresh(current) ||
        !sameOwner(current, grant) ||
        grant.generation <= current.generation
      )
        return null
    } else {
      // A paused or expired generation does not release the session lock.
      if (current && !current.ended) return null
      if (grant.mode !== 'show' || (current && grant.generation <= current.generation)) return null
    }
    current = { ...grant, revoked: false, ended: false, expiresAt: now() + ttl }

    return { ...grant }
  }

  function authorize(owner: SessionOwner, value: unknown): value is SkybergaGrant {
    return (
      options.enabled() &&
      isSkybergaGrant(value) &&
      !!current &&
      live(current) &&
      sameOwner(owner, value) &&
      sameGrant(current, value)
    )
  }

  function revoke(
    owner: SessionOwner,
    scope: Pick<SkybergaGrant, 'sessionId' | 'generation'>,
    ended = true,
  ): void {
    if (
      current &&
      sameOwner(current, owner) &&
      current.sessionId === scope.sessionId &&
      Number.isSafeInteger(scope.generation) &&
      scope.generation >= current.generation
    ) {
      current = {
        ...current,
        generation: scope.generation,
        revoked: true,
        ended: current.ended || ended,
      }
    }
  }

  return { issue, authorize, revoke }
}
