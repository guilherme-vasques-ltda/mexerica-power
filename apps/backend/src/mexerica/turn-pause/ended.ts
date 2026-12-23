// MEP-1574: a person's decision that ends the paused work in its conversation (Cancel, Stop or
// Reassign) is told to who follows that work. Installed at boot: the app's Stop reaches this, so
// it must not import the Berga's dispatch.
import type { TurnPause } from './store'

type Ended = (task: { userId: string; teamId: string; sessionId: string }) => void

let told: Ended | null = null

export function installPauseEnded(listener: Ended | null): void {
  told = listener
}

export function pauseEnded(pause: TurnPause): void {
  told?.({ userId: pause.ownerUserId, teamId: pause.teamId, sessionId: pause.sessionId })
}
