import { AtlasHttpError, callJson } from '../agent/http.ts'

import type { OpenChannelsPage } from '../../shared/mexerica/channels.ts'

export const teamChannels = {
  'mexerica:openChannels': async (
    _event: unknown,
    teamId: string,
    search?: string,
    cursor?: string,
  ) => {
    const params = new URLSearchParams({
      teamId,
      ...(search ? { search } : {}),
      ...(cursor ? { cursor } : {}),
    })

    try {
      return await callJson<OpenChannelsPage>('GET', `/agent/channels/open?${params.toString()}`)
    } catch (error) {
      if (error instanceof AtlasHttpError && error.status === 404) return null
      throw error
    }
  },
  'mexerica:createChannel': (
    _event: unknown,
    teamId: string,
    title: string,
    generalAccess: string,
  ) =>
    callJson<{ sessionId: string }>('POST', '/agent/channels', {
      teamId,
      group: true,
      title,
      generalAccess,
    }),
  'mexerica:setBotRole': (_event: unknown, teamId: string, bot: string, role: string) =>
    callJson<{ role: string }>('PATCH', `/agent/conversations/${encodeURIComponent(bot)}/role`, {
      teamId,
      role,
    }),
}
