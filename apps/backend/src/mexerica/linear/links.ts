// Small helpers for the Linear link and group wipe collections (MEP-1328/1329).
import { linearItemLinks, linearToolUsage } from './store'

/** Erases Linear links and temporary usage counters for a team or a person. */
export async function eraseLinearLinks(filter: {
  teamId?: string
  userId?: string
}): Promise<void> {
  await Promise.all([linearItemLinks().deleteMany(filter), linearToolUsage().deleteMany(filter)])
}
