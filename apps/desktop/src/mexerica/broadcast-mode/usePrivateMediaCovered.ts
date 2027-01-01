import { useBroadcastModeEnabled } from './broadcastStore'
import { usePrivateMediaRevealed } from './privateMediaStore'

export function usePrivateMediaCovered(key: string): boolean {
  const on = useBroadcastModeEnabled()
  const revealed = usePrivateMediaRevealed(key)

  return on && !revealed
}
