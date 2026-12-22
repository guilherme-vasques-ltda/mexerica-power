import {
  mcpIconPath,
  mcpIconsPath,
  mcpIconsUnavailable,
  parseMcpIcons,
} from '../../shared/mexerica/mcp-icons'
import { call } from '../atlas/client'
import { atlasErrorInfo } from '../atlas/error'

import { fetchIconLink } from './icon-link'
import { siteIcon } from './site-icon'

async function readMcpIcons(teamId: string) {
  try {
    return parseMcpIcons(await call('GET', mcpIconsPath(teamId)))
  } catch (err) {
    if (mcpIconsUnavailable(atlasErrorInfo(err).code)) return null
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
  'mexerica:mcpSiteIcon': (_e: unknown, address: string) => siteIcon(address),
}
