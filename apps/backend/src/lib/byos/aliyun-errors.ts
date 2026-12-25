import { withRateLimitRetry } from './rate-limit-retry'

/** Alibaba SDK errors carry a dotted `code` (e.g. InvalidAccessKeyId.NotFound). */
export function aliyunErrorCode(e: unknown): string {
  return (e as { code?: string })?.code ?? ''
}

export function isAliyunAuthError(e: unknown): boolean {
  const code = aliyunErrorCode(e)

  return /InvalidAccessKeyId|SignatureDoesNotMatch|Forbidden|NoPermission|NotAuthorized|InvalidSecurityToken/i.test(
    code,
  )
}

/**
 * ACK's service-linked role isn't set up for this account (never used Container
 * Service). The key is valid and authenticated — the account just has no ACK
 * footprint yet, so there are simply no clusters to list.
 */
export function isAliyunAckNotInitialized(e: unknown): boolean {
  return (
    /EntityNotExist\.Role/i.test(aliyunErrorCode(e)) ||
    /aliyuncsdefaultrole|not been activated|not activated|service is not (open|enabled)/i.test(
      (e as Error)?.message ?? '',
    )
  )
}

export function isAliyunRateLimit(e: unknown): boolean {
  return (
    /Throttling|RequestLimitExceeded|ServiceUnavailable/i.test(aliyunErrorCode(e)) ||
    /throttl|rate limit|too many requests/i.test((e as Error)?.message ?? '')
  )
}

/**
 * Retry a call on Aliyun throttling. Exponential backoff with jitter so a burst
 * of throttled calls drains instead of re-bursting in lockstep. Shared by the
 * ACK and ECS paths.
 */
export const withAliyunRateLimitRetry = <T>(fn: () => Promise<T>): Promise<T> =>
  withRateLimitRetry(isAliyunRateLimit, fn)
