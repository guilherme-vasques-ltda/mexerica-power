import {
  mcpIconPath,
  mcpIconsPath,
  mcpIconsUnavailable,
  parseMcpIcons,
} from '../../src/mexerica/mcp-icons'
import { call } from '../atlas/client'

import { fetchIconLink } from './icon-link'

async function readMcpIcons(teamId: string) {
  try {
    return parseMcpIcons(await call('GET', mcpIconsPath(teamId)))
  } catch (err) {
    if (mcpIconsUnavailable(err)) return null
    throw err
  }
}

function saveMcpIcon(teamId: string, serverId: string, image: string | null): Promise<void> {
  return image === null
    ? call('DELETE', mcpIconPath(teamId, serverId), undefined, { retry: false })
    : call('PUT', mcpIconPath(teamId, serverId), { image }, { retry: false })
}

export const mcpIconChannels = {
  'mexerica:mcpIcons': (_e: unknown, teamId: string) => readMcpIcons(teamId),
  'mexerica:saveMcpIcon': (_e: unknown, teamId: string, serverId: string, image: string | null) =>
    saveMcpIcon(teamId, serverId, image),
  'mexerica:fetchIconLink': (_e: unknown, url: string) => fetchIconLink(url),
}
