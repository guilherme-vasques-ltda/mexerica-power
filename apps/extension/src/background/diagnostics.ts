// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

export type DiagEvent = {
  at: number
  level: 'info' | 'warn' | 'error'
  message: string
}

const MAX_EVENTS = 120
const events: DiagEvent[] = []

export function recordDiag(level: DiagEvent['level'], message: string): void {
  events.push({ at: Date.now(), level, message: message.slice(0, 300) })
  if (events.length > MAX_EVENTS) events.splice(0, events.length - MAX_EVENTS)
}

export function recentDiagEvents(): DiagEvent[] {
  return [...events]
}

export function clearDiagEvents(): void {
  events.length = 0
}
