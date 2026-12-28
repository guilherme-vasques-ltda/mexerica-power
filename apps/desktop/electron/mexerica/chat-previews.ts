import {
  chatPreviewSettingsPatch,
  parseChatPreviewSettings,
  parseLinkPreviewAnswer,
  parseStaticMapAnswer,
} from '../../shared/mexerica/chat-previews.ts'
import { call } from '../atlas/client'

import type { ChatPreviewSettings, MapPinRequest } from '../../shared/mexerica/chat-previews.ts'

const base = (teamId: string) => `/teams/${encodeURIComponent(teamId)}/mexerica-chat-previews`

/** Link previews' (MEP-1100) and maps' (MEP-1101) IPC channels, spread into main.ts's
 * (main-channels.ts). */
export const chatPreviewChannels = {
  /** What the server read from the page; null when it has no previews (an old server) or failed. */
  'mexerica:chatLinkPreview': async (_e: unknown, teamId: string, url: string) => {
    try {
      const query = new URLSearchParams({ url })

      return parseLinkPreviewAnswer(
        await call('GET', `${base(teamId)}/link?${query.toString()}`),
        url,
      )
    } catch {
      return null
    }
  },
  /** The map the server drew for these places; null when it has no maps (an old server) or failed. */
  'mexerica:chatMap': async (
    _e: unknown,
    teamId: string,
    pins: MapPinRequest[],
    zoom: number | undefined,
  ) => {
    try {
      const body = {
        pins: pins.map(({ lat, lng, label }) => ({ lat, lng, label })),
        ...(zoom === undefined ? {} : { zoom }),
      }

      return parseStaticMapAnswer(await call('POST', `${base(teamId)}/map`, body, { retry: true }))
    } catch {
      return null
    }
  },
  /** The team's switches; null when the server has none. */
  'mexerica:chatPreviewSettings': async (_e: unknown, teamId: string) => {
    try {
      return parseChatPreviewSettings(await call('GET', `${base(teamId)}/settings`))
    } catch {
      return null
    }
  },
  'mexerica:chatSavePreviewSettings': async (
    _e: unknown,
    teamId: string,
    settings: Partial<ChatPreviewSettings>,
  ) => {
    const saved = parseChatPreviewSettings(
      await call('PUT', `${base(teamId)}/settings`, chatPreviewSettingsPatch(settings)),
    )

    if (!saved) throw new Error('The server sent settings this app cannot read')

    return saved
  },
}
