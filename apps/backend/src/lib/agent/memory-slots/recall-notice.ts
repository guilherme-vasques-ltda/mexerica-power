// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The runtime stores this provider-neutral notice with the owner’s reply.
export const PERSONAL_RECALL_UNAVAILABLE = {
  type: 'data-personal-memory-recall',
  data: { reason: 'unavailable' },
} as const

export function isPersonalRecallNotice(part: unknown): boolean {
  return (part as { type?: unknown } | null)?.type === PERSONAL_RECALL_UNAVAILABLE.type
}

export function withoutPersonalRecallNotice<T extends { parts: unknown[] }>(message: T): T {
  const parts = message.parts.filter((part) => !isPersonalRecallNotice(part))

  return parts.length === message.parts.length ? message : { ...message, parts }
}
