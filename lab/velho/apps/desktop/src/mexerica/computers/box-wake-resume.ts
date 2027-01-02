// A resume is followed from the click, not from the backend's answer: a slow provider or a
// start held behind another one in the team keeps the request open, and the steps (15 s,
// 2 min) count that wait too. A request that fails stops being followed, so the card goes
// back to what the list says and its error is shown.
import { boxRestarts } from '../../views/settings/boxRestartStore'

export async function resumeFollowed(
  deviceId: string,
  teamId: string,
  request: () => Promise<unknown>,
  now = Date.now(),
): Promise<void> {
  boxRestarts.start(deviceId, teamId, 'resume', undefined, now)
  try {
    await request()
  } catch (error) {
    boxRestarts.end(deviceId, now)
    throw error
  }
}
