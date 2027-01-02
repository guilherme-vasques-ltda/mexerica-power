import { subscribeTo } from '../../../shared/mexerica/subscribe-to.ts'

const listeners = new Set<() => void>()

/** Runs before a meeting recording asks for the microphone, so nothing else keeps capturing. */
export const onMeetingStarting = subscribeTo(listeners)

export function announceMeetingStarting(): void {
  for (const listener of listeners) listener()
}
