// After how long without use a computer on the team's own account pauses, asked of main, which
// holds the sign-in.
import { callJson } from '../agent/http.ts'

export async function setBoxIdle(
  deviceId: string,
  teamId: string,
  minutes: number,
): Promise<{ minutes: number }> {
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > 60) throw new Error('Invalid minutes')
  const { idle } = await callJson<{ idle: { minutes: number } }>(
    'PUT',
    `/agent/devices/${encodeURIComponent(deviceId)}/box/idle?teamId=${encodeURIComponent(teamId)}`,
    { minutes },
  )

  return idle
}

export const boxIdleChannels = {
  'agent:mexericaSetBoxIdle': (_e: unknown, ...args: Parameters<typeof setBoxIdle>) =>
    setBoxIdle(...args),
}
