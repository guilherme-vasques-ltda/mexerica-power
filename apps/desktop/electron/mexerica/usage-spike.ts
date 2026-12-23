import { fetchUsageSpike, usageSpikePath } from '../../shared/mexerica/usage-spike.ts'
import { call } from '../atlas/client.ts'

/** The signed-in person's unusual-use notice and its switch (MEP-1775). */
export const usageSpikeChannels = {
  'mexerica:readUsageSpike': (_event: unknown, teamId: string, timeZone: string) =>
    fetchUsageSpike(teamId, timeZone, (path) => call('GET', path)),
  'mexerica:saveUsageSpike': async (_event: unknown, teamId: string, enabled: boolean) =>
    (await call<{ enabled: boolean }>('PUT', usageSpikePath(teamId), { enabled })).enabled,
  'mexerica:claimUsageSpike': async (_event: unknown, teamId: string, day: string) =>
    (
      await call<{ claimed: boolean }>(
        'POST',
        `${usageSpikePath(teamId)}/shown`,
        { day },
        { retry: false },
      )
    ).claimed,
}
