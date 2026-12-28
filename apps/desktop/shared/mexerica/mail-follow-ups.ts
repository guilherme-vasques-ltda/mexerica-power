// People-only E-mail preview, behind the server capability. No send operation.
export type Mode = 'mine' | 'reply' | 'approval'
type Target = { accountId: string; messageId: string }
type Current = Target & { version: string }
type Schedule = { mode: Mode; dueAt: string; timeZone: string; reference?: string }
export type FollowUpAction =
  | { action: 'list' }
  | (Current & { action: 'dismiss' })
  | (Current & { action: 'snooze'; until: string })
  | (Target & Schedule & { action: 'save'; sentConsent: true; peer: string; version?: string })
export type FollowUpCard = Current &
  Schedule & {
    address: string
    state: 'pending' | 'review' | 'scheduled' | 'unavailable'
    peer?: string
    excerpt?: string
    nextAt: string
  }
export function followUpRequest(body: FollowUpAction) {
  const safe = (value: string, max: number) => {
    if (typeof value !== 'string' || !value || value.length > max)
      throw new Error('Invalid mail request')

    return value
  }

  if (body.action === 'list') return { action: body.action }
  const target = { accountId: safe(body.accountId, 64), messageId: safe(body.messageId, 32) }

  if (body.action === 'dismiss')
    return { ...target, action: body.action, version: safe(body.version, 64) }
  if (body.action === 'snooze')
    return {
      ...target,
      action: body.action,
      version: safe(body.version, 64),
      until: safe(body.until, 40),
    }
  if (
    body.action !== 'save' ||
    !body.sentConsent ||
    !['mine', 'reply', 'approval'].includes(body.mode)
  )
    throw new Error('Invalid mail request')

  return {
    ...target,
    action: body.action,
    mode: body.mode,
    peer: safe(body.peer, 254),
    dueAt: safe(body.dueAt, 40),
    timeZone: safe(body.timeZone, 80),
    sentConsent: true,
    ...(body.version === undefined ? {} : { version: safe(body.version, 64) }),
    ...(body.mode === 'approval' ? { reference: safe(body.reference ?? '', 16) } : {}),
  }
}
