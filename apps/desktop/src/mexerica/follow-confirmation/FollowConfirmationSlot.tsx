import { useFollowConfirmation } from './useFollowConfirmation'

/** Above the composer. Unmounted, it stops reading. */
export function FollowConfirmationSlot(props: Parameters<typeof useFollowConfirmation>[0]) {
  return useFollowConfirmation(props)
}
