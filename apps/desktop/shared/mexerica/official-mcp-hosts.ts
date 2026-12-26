import { OFFICIAL_MCP_IDS } from './official-mcp.ts'

import type { OfficialMcpId } from './official-mcp.ts'

/**
 * The host of each provider's MCP server, as the server pins it in `official-mcp/providers*.ts`; null
 * when that host also serves other products, so an address there is not this connector's.
 */
const OFFICIAL_MCP_HOST: Record<OfficialMcpId, string | null> = {
  titanos: 'www.titanos.com.br',
  otto: 'mcp.otto.doti.gg',
  visor: 'mcp.visorfinance.app',
  higgsfield: 'mcp.higgsfield.ai',
  helium10: 'mcp.helium10.com',
  junglescout: 'ai.junglescout.com',
  conty: 'mcp.appconty.com',
  himetrica: 'app.himetrica.com',
  dinzo: 'api.dinzo.com.br',
  keepa: 'keepa.com',
  confluence: null,
  rankagents: 'rankagents.app',
  bling: 'mcp.bling.com.br',
  monid: 'mcp.monid.ai',
  clerk: 'mcp.clerk.com',
  neon: 'mcp.neon.tech',
  trello: 'mcp.trello.com',
  treg: 'treg.to',
  basecamp: 'mcp.basecamp.com',
  bitbucket: null,
  mailchimp: 'mcp.mailchimp.com',
  monday: 'mcp.monday.com',
  granola: 'mcp.granola.ai',
  cal: 'mcp.cal.com',
  tally: null,
  beehiiv: 'mcp.beehiiv.com',
  googlesheets: 'sheetsmcp.googleapis.com',
}

/** The official connector a server added by address belongs to, by its exact https host. */
export function officialMcpAt(address: string): OfficialMcpId | null {
  const url = URL.canParse(address.trim()) ? new URL(address.trim()) : null

  if (url?.protocol !== 'https:') return null

  return OFFICIAL_MCP_IDS.find((id) => OFFICIAL_MCP_HOST[id] === url.host) ?? null
}
